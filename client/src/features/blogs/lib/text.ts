/** Splits plain text into paragraphs on blank lines. */
export function toParagraphs(body: string): string[] {
  return body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** About 220 words a minute, rounded up, never less than one. */
export function estimateReadTime(body: string): number {
  return Math.max(1, Math.ceil(countWords(body) / 220));
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/** "1 reply" / "3 replies". */
export function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString('en-IN')} ${count === 1 ? one : many}`;
}

/**
 * Binds a spaced dash to the words either side ("Blog - Tech" wraps as one unit), so a title's
 * line never ends on, or starts with, a dangling separator. Display only.
 */
export function keepDashTogether(title: string): string {
  return title.replace(/ ([-–—]) /g, ' $1 ');
}

/** The start of a text, on one line; if it is too long, cut between words with an ellipsis. */
export function summarise(text: string, maxLength: number): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (line.length <= maxLength) return line;
  return `${line.slice(0, maxLength - 1).replace(/\s+\S*$/, '')}…`;
}
