"use client";
import { createContext, useContext } from "react";
import type { Agent } from "./types";

/**
 * The DM partner as the server already knows it from the roster, so the header shows the full name
 * ("Morgan (Project Manager)") and department on first paint instead of switching after /api/roster.
 */
const InitialAgentContext = createContext<Agent | null>(null);

export function InitialAgentProvider({ agent, children }: { agent: Agent | null; children: React.ReactNode }) {
  return <InitialAgentContext.Provider value={agent}>{children}</InitialAgentContext.Provider>;
}

export function useInitialAgent(): Agent | null {
  return useContext(InitialAgentContext);
}
