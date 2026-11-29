import { describe, expect, it } from "vitest";
import { scoreMatch, type ScoredAnswer } from "../../src/server/services/match";

describe("Frequency Match scoring", () => {
  it("uses equal question scores and equal completed category weights", () => {
    const first: ScoredAnswer[] = [
      { category: "taste", questionId: "a", answerId: "x" },
      { category: "taste", questionId: "b", answerId: "x" },
      { category: "emotion", questionId: "c", answerId: "x" },
    ];
    const second: ScoredAnswer[] = [
      { category: "taste", questionId: "a", answerId: "x" },
      { category: "taste", questionId: "b", answerId: "y" },
      { category: "emotion", questionId: "c", answerId: "x" },
    ];
    const result = scoreMatch(first, second);
    expect(result.overall).toBe(75);
    expect(result.categories.map((entry) => entry.score)).toEqual([
      50,
      100,
      null,
      null,
    ]);
  });
  it("does not turn missing comparable answers into a match", () => {
    expect(scoreMatch([], []).overall).toBeNull();
  });
});
