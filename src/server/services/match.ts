export const categories = ["taste", "emotion", "genre", "habit"] as const;
export type Category = (typeof categories)[number];
export type ScoredAnswer = {
  category: Category;
  questionId: string;
  answerId: string;
};

export function scoreMatch(first: ScoredAnswer[], second: ScoredAnswer[]) {
  const other = new Map(
    second.map((answer) => [answer.questionId, answer.answerId]),
  );
  const categoriesScored = categories.map((category) => {
    const comparable = first.filter(
      (answer) => answer.category === category && other.has(answer.questionId),
    );
    const equal = comparable.filter(
      (answer) => other.get(answer.questionId) === answer.answerId,
    ).length;
    return {
      category,
      score: comparable.length ? (equal / comparable.length) * 100 : null,
      equal,
      comparable: comparable.length,
    };
  });
  const completed = categoriesScored.filter(
    (entry): entry is typeof entry & { score: number } => entry.score !== null,
  );
  return {
    overall: completed.length
      ? completed.reduce((total, entry) => total + entry.score, 0) /
        completed.length
      : null,
    categories: categoriesScored,
  };
}
