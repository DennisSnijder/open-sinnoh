/**
 * A yes/no question of OpenSinnoh's own, asked in OPTIONS (ui/options-screen.ts) or over the title (save-retry.ts): a short
 * title, what it means, what is lost as a sentence of its own, and two answers that name what they do (`no` is the safe one).
 */
export interface Question {
  title: string;
  text?: string;
  loss?: string;
  yes: string;
  no: string;
}
