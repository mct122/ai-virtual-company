// Numbers shown on the start page. Update them here only.
// Source: docs/testing/TEST_REPORT.md (section 1 "Summary of executed tests" and section 2 "Coverage").
export const PROJECT_STATS = {
  /** Automated tests executed in the last full test report, all suites. */
  automatedTests: 1017,
  /** Python backend line coverage, percent. */
  backendCoveragePct: 98.9,
} as const;

/** Agent and department counts, computed from the roster (never hard-coded). */
export function teamStats(agents: ReadonlyArray<{ department: string }>): { agents: number; departments: number } {
  return { agents: agents.length, departments: new Set(agents.map(a => a.department)).size };
}
