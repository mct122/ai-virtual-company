// Agent status lights (sidebar team list). Pure helpers, safe for client components.

export const AGENT_STATUSES = ["working", "needs_you", "idle"] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];
export type AgentStatusMap = Record<string, AgentStatus>;

/** Any value → a known status; unknown / missing values count as idle. */
export function normalizeStatus(value: unknown): AgentStatus {
  return (AGENT_STATUSES as readonly unknown[]).includes(value) ? (value as AgentStatus) : "idle";
}

/** Status of one agent from a (possibly partial or malformed) map. */
export function statusOf(map: unknown, key: string): AgentStatus {
  if (!map || typeof map !== "object" || Array.isArray(map)) return "idle";
  return normalizeStatus((map as Record<string, unknown>)[key]);
}

/** Pull "Morgan" out of "Morgan（PM）" / "Morgan (PM)" / "Morgan". */
export function agentKeyOf(name: string): string {
  return name.replace(/[（(].*$/, "").trim();
}
