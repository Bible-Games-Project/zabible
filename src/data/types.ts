export interface Question {
  text: string;
  /** 2 to 4 answer options. */
  options: string[];
  /** Index into `options` of the right answer. */
  correct: number;
}

export interface QuestionSet {
  id: string;
  title: string;
  description: string;
  questions: Question[];
  /** Built-in sets ship with the game and cannot be edited, only duplicated. */
  builtin?: boolean;
  updatedAt: number;
}
