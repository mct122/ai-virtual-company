export type Attachment = { url: string; name: string; type: string; size: number };
export type PendingFile = { id: string; file: File; preview: string | null };
export type Reaction = { emoji: string; users: string[] };

export type Message = {
  id: string;
  role: "ceo" | "agent";
  author: string;
  emoji: string;
  department?: string;
  content: string;
  content_en?: string;
  mentions: string[];
  attachments?: Attachment[];
  reactions?: Reaction[];
  createdAt: string;
  editedAt?: string;
};

export type Channel = {
  id: string; name: string; type: string; description: string; description_en?: string;
  members: string[]; projectMembers?: string[]; lastMessageAt?: string;
};

export type Agent = { key: string; full_name: string; emoji: string; department: string };
