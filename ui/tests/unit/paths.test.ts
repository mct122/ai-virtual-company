import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import path from "node:path";

const execSync = vi.fn();
vi.mock("child_process", () => ({ execSync, default: { execSync } }));

const saved = { ...process.env };
beforeEach(() => {
  vi.resetModules();
  execSync.mockReset();
  delete process.env.DEMO_MODE;
  delete process.env.COMPANY_ROOT;
  delete process.env.PYTHON_PATH;
});
afterEach(() => { process.env = { ...saved }; });

describe("lib/paths", () => {
  it("UT-UI-090 demo mode reads ui/demo-data and never looks up python", async () => {
    process.env.DEMO_MODE = "true";
    const { ROOT, PYTHON, PATHS } = await import("@/lib/paths");
    expect(ROOT).toBe(path.resolve(process.cwd(), "demo-data"));
    expect(PYTHON).toBe("python");
    expect(PATHS.channels).toBe(path.join(ROOT, "channels"));
    expect(execSync).not.toHaveBeenCalled();
  });

  it("UT-UI-091 COMPANY_ROOT overrides the root; PYTHON_PATH overrides python", async () => {
    const root = path.resolve("some", "company");
    process.env.COMPANY_ROOT = root;
    process.env.PYTHON_PATH = "/venv/bin/python";
    const { ROOT, PYTHON, PATHS } = await import("@/lib/paths");
    expect(ROOT).toBe(root);
    expect(PYTHON).toBe("/venv/bin/python");
    expect(PATHS.companyState).toBe(path.join(root, "company", "agents", "state", "company_state.json"));
    expect(PATHS.dm).toBe(path.join(root, "company", "agents", "dm"));
    expect(execSync).not.toHaveBeenCalled();
  });

  it("UT-UI-092 defaults to the parent of ui/ and uses the first python found on PATH", async () => {
    execSync.mockReturnValue(Buffer.from("C:\\Python\\python.exe\r\nC:\\Other\\python.exe\r\n"));
    const { ROOT, PYTHON } = await import("@/lib/paths");
    expect(ROOT).toBe(path.resolve(process.cwd(), ".."));
    expect(PYTHON).toBe("C:\\Python\\python.exe");
  });

  it("UT-UI-093 falls back to 'python' when the lookup fails or prints nothing", async () => {
    execSync.mockImplementation(() => { throw new Error("not found"); });
    expect((await import("@/lib/paths")).PYTHON).toBe("python");
    vi.resetModules();
    execSync.mockReset().mockReturnValue(Buffer.from("\n"));
    expect((await import("@/lib/paths")).PYTHON).toBe("python");
  });
});
