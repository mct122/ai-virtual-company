export type SidebarChannel = { id: string; name: string; type: string; description: string; lastMessageAt?: string };
export type SidebarAgent = { key: string; full_name: string; emoji: string; department: string };
export type DmSummary = Record<string, { lastMessageAt: string }>;
