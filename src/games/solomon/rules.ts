// Solomon's Wisdom: the classic quiz show. No DOM here.

/** Choices on the game card: how many questions (0 = the whole set) and seconds for each one. */
export const QUESTION_STEPS = [5, 10, 15, 20, 30, 0];
export const SECOND_STEPS = [10, 15, 20, 30, 60];

/** Seconds the question is shown alone before the answers appear. */
export const READ_SECONDS = 2.5;

/** A right answer is worth from MAX_POINTS (instantly) down to half of it (at the last moment). */
export const MAX_POINTS = 1000;
/** Every right answer in a row after the first adds this much, up to MAX_STREAK_BONUS. */
export const STREAK_BONUS = 100;
export const MAX_STREAK_BONUS = 500;

/** Points for a right answer given after `elapsed` of `seconds`, being the `streak`-th right in a row. */
export function answerPoints(elapsed: number, seconds: number, streak: number): number {
  const speed = Math.round(MAX_POINTS * (1 - Math.min(1, Math.max(0, elapsed / seconds)) / 2));
  return speed + Math.min(MAX_STREAK_BONUS, STREAK_BONUS * Math.max(0, streak - 1));
}

/**
 * How a computer player answers one question: when (seconds) and whether it is right.
 * Better players are right more often and a bit quicker; everybody answers before the end.
 */
export function botAnswer(skill: number, seconds: number): { at: number; right: boolean } {
  const slow = Math.random() ** 1.4 * (0.75 - skill * 0.35);
  return { at: seconds * Math.min(0.92, 0.1 + slow), right: Math.random() < 0.3 + skill * 0.6 };
}
