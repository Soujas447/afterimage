/** `a` or `an` for the word that follows: "an order", "a refund". */
export function withArticle(word: string): string {
  return /^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`;
}
