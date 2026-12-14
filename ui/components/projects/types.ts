export type Task = { text: string; text_en?: string; done: boolean };
export type FileItem = { name: string; content: string; content_en?: string; updatedAt: string };
export type ChatMessage = { id: string; role: "ceo" | "agent"; agent?: string; department?: string; content: string; content_en?: string; mentions?: string[]; createdAt: string };
export type AgentItem = { key: string; full_name: string; department: string; emoji: string };
export type Project = {
  name: string;
  name_en?: string;
  brief: string;
  brief_en?: string;
  tasks: Task[];
  totalTasks: number;
  doneTasks: number;
  deliverables: FileItem[];
  docs: FileItem[];
};

export const POLL_MS = 3_000; // Polling interval (ms)
