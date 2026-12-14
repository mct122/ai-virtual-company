import fs from "fs";
import path from "path";

// English siblings of Japanese text files: "brief.md" -> "brief.en.md", "x.txt" -> "x.en.txt".
// The demo data ships them so the JA/EN switch can show English; agent-written files have none.

/** True for an English sibling file name such as "brief.en.md" (skip these in directory listings). */
export function isEnSibling(name: string): boolean {
  return /\.en\.[^.]+$/i.test(name);
}

/** Path of the English sibling of a file. */
export function enSiblingPath(filePath: string): string {
  const ext = path.extname(filePath);
  return filePath.slice(0, filePath.length - ext.length) + ".en" + ext;
}

/** Contents of the English sibling of a file, or undefined when there is none. */
export function readEnSibling(filePath: string): string | undefined {
  try {
    return fs.readFileSync(enSiblingPath(filePath), "utf-8");
  } catch {
    return undefined;
  }
}
