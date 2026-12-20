"use client";
import NumberFlow from "@number-flow/react";

/**
 * A count whose changed digits roll into place (NumberFlow), for numbers that change
 * when the user does something: search results, reactions. The plain text sits in a
 * visually hidden span, so screen readers and text search read it once; the rolling
 * copy is decoration. NumberFlow skips the roll when the OS asks for reduced motion.
 */
export function CountFlow({ value, text, prefix, suffix, locale }: {
  value: number;
  /** The same count as plain text, as it would be shown without the roll ("3 results"). */
  text: string;
  prefix?: string;
  suffix?: string;
  locale: string;
}) {
  return (
    <span className="count-flow">
      <NumberFlow aria-hidden="true" value={value} prefix={prefix} suffix={suffix} locales={locale} willChange={false} />
      <span className="sr-only">{text}</span>
    </span>
  );
}
