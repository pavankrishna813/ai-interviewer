/**
 * Randomly samples a subset of questions from a larger interview question bank
 * so each candidate receives a unique, non-repeating interview while preserving
 * the opening warm-up, closing wrap-up, and at least one coding question.
 */
export function sampleInterviewQuestions<T extends { type?: string }>(
  questions: T[],
  targetCount = 7,
): T[] {
  if (!Array.isArray(questions) || questions.length <= targetCount || targetCount < 3) {
    return questions;
  }

  const first = questions[0];
  const last = questions[questions.length - 1];
  const middle = questions.slice(1, -1);

  const codingPool: T[] = [];
  const otherPool: T[] = [];

  for (const q of middle) {
    if (q.type === "CODING") {
      codingPool.push(q);
    } else {
      otherPool.push(q);
    }
  }

  const selectedMiddle: T[] = [];

  // Guarantee at least 1 coding question if available in the bank
  if (codingPool.length > 0) {
    const pickIdx = Math.floor(Math.random() * codingPool.length);
    selectedMiddle.push(codingPool[pickIdx]);
    codingPool.splice(pickIdx, 1);
  }

  const remainingPool = [...otherPool, ...codingPool];
  // Fisher-Yates shuffle
  for (let i = remainingPool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [remainingPool[i], remainingPool[j]] = [remainingPool[j], remainingPool[i]];
  }

  const slotsLeft = Math.max(0, targetCount - 2 - selectedMiddle.length);
  selectedMiddle.push(...remainingPool.slice(0, slotsLeft));

  // Shuffle selectedMiddle so the coding question isn't always in the exact same slot
  for (let i = selectedMiddle.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [selectedMiddle[i], selectedMiddle[j]] = [selectedMiddle[j], selectedMiddle[i]];
  }

  return [first, ...selectedMiddle, last];
}
