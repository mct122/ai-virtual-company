export type { Agent, Attachment, PendingFile } from "@/components/channel/types";
import type { Attachment } from "@/components/channel/types";

export type DmMessage = {
  id: string;
  role: "ceo" | "agent";
  agent?: string;
  emoji?: string;
  department?: string;
  content: string;
  content_en?: string;
  attachments?: Attachment[];
  createdAt: string;
  editedAt?: string;
};
