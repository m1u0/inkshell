/** How many letters fit on a line of the small card. */
const LINE = 41
/** With this many lines of text, the small card would be taller than it is wide. */
const MANY = 12

/**
 * Whether the card should be wider for this message. Only words that go on over several lines count: they take fewer lines
 * then, and the card covers about as much of the board as before. Formulas and short lines would stay as tall.
 *
 * It is told from the text and not measured, so the width is known before the words are on the screen. What is not
 * closed yet counts as if it were, so more words never make a long message short again.
 */
export function isLong(text: string): boolean {
  const letters = text
    .replace(/\$\$[\s\S]*?(?:\$\$|$)|\\\[[\s\S]*?(?:\\\]|$)/g, '\n')
    // Most of TeX is not seen: a command is about one sign, and braces are none.
    .replace(/\$[^$\n]+\$|\\\(.*?(?:\\\)|$)/gm, (tex) => tex.replace(/\\[a-z]+/gi, 'x').replace(/[\\{}^_$\s]/g, ''))
    .replace(/\]\([^)\s]*\)?/g, '')
    // Chinese, Japanese and Korean signs are twice as wide.
    .replace(/[\u2e80-\uffef]/g, 'xx')
    .split('\n')
    .map((row) => row.trim().length)
    .filter((length) => length > LINE)
    .reduce((sum, length) => sum + length, 0)
  return letters >= MANY * LINE
}
