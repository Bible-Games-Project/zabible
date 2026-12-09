import type { Question, QuestionSet } from "../data/types";

export interface DealtQuestion {
  text: string;
  options: string[];
  correct: number;
}

function shuffle<T>(items: T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Endless supply of questions from a set: shuffled, and reshuffled when it runs out,
 * never repeating the last question right away. Answer order is shuffled each time.
 */
export class QuestionDeck {
  private pile: Question[] = [];
  private last: Question | null = null;

  constructor(private readonly set: QuestionSet) {}

  next(): DealtQuestion {
    if (!this.pile.length) {
      this.pile = shuffle(this.set.questions);
      if (this.pile.length > 1 && this.pile[this.pile.length - 1] === this.last) this.pile.unshift(this.pile.pop()!);
    }
    const q = this.pile.pop()!;
    this.last = q;
    const order = shuffle(q.options.map((_, i) => i));
    return { text: q.text, options: order.map((i) => q.options[i]), correct: order.indexOf(q.correct) };
  }
}
