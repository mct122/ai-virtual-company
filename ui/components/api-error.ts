// Turn an API error body into text for the current language.
// In demo mode every write answers 403 { demo: true, error: "<English> / <日本語>" }; show only the
// half for the active language instead of the mixed-language server string.
type Tr = (ja: string, en: string) => string;

export function apiError(data: unknown, tr: Tr, fallback: string): string {
  const body = (data && typeof data === "object" ? data : {}) as { demo?: boolean; error?: unknown };
  if (body.demo) {
    return tr(
      "デモモードのため保存されません（読み取り専用）。",
      "Read-only demo: this change was not saved.",
    );
  }
  return typeof body.error === "string" && body.error ? body.error : fallback;
}
