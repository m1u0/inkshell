const words = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length

/**
 * Dictation puts its words in all at once; fingers add them one letter at a time.
 * Anything pasted counts, and so does any single insertion of more than one word.
 */
export const arrivedAtOnce = (before: string, after: string, pasted: boolean): boolean => pasted || words(after) - words(before) > 1

/** Adds text to what is already there, with a space between the two when one is needed. */
export const spaced = (before: string, text: string): string => (before && !/\s$/.test(before) && !/^[\s.,;:!?)]/.test(text) ? ` ${text}` : text)
