import { randomToken, sha256 } from "../services/security";
import {
  scoreMatch,
  type Category,
  type ScoredAnswer,
} from "../services/match";

const MATCH_MS = 7 * 86_400_000;
export type Question = {
  id: string;
  version: number;
  category: Category;
  position: number;
  promptJson: string;
  optionsJson: string;
};
type MatchRow = {
  id: string;
  creatorId: string;
  status: "open" | "complete";
  questionVersion: number;
  expiresAt: number;
};
type Participant = {
  id: string;
  userId: string;
  slot: number;
  completedAt: number | null;
  shareConsent: number;
};

export async function questionsForVersion(db: D1Database, version: number) {
  const rows = await db
    .prepare(
      "SELECT id,version,category,position,prompt_json AS promptJson,options_json AS optionsJson FROM match_questions WHERE version=? ORDER BY position LIMIT 13",
    )
    .bind(version)
    .all<Question>();
  return rows.results;
}
export function questionDto(question: Question) {
  return {
    id: question.id,
    category: question.category,
    position: question.position,
    prompt: JSON.parse(question.promptJson) as Record<"en" | "am", string>,
    options: JSON.parse(question.optionsJson) as {
      id: string;
      en: string;
      am: string;
    }[],
  };
}
export async function createMatch(
  db: D1Database,
  creatorId: string,
  key: string | null,
) {
  const id = crypto.randomUUID();
  const token = randomToken();
  const now = Date.now();
  try {
    await db.batch([
      db
        .prepare(
          "INSERT INTO matches(id,creator_id,token_hash,question_version,created_at,expires_at,idempotency_key) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(id, creatorId, await sha256(token), 1, now, now + MATCH_MS, key),
      db
        .prepare(
          "INSERT INTO match_participants(id,match_id,user_id,slot) VALUES(?,?,?,1)",
        )
        .bind(crypto.randomUUID(), id, creatorId),
    ]);
  } catch (error) {
    if (key) {
      const existing = await db
        .prepare(
          "SELECT id FROM matches WHERE creator_id=? AND idempotency_key=?",
        )
        .bind(creatorId, key)
        .first();
      if (existing) return { status: "conflict" as const };
    }
    throw error;
  }
  return { status: "created" as const, id, token, expiresAt: now + MATCH_MS };
}
export async function matchByToken(
  db: D1Database,
  token: string,
  now = Date.now(),
) {
  return db
    .prepare(
      "SELECT id,creator_id AS creatorId,status,question_version AS questionVersion,expires_at AS expiresAt FROM matches WHERE token_hash=? AND expires_at>? LIMIT 1",
    )
    .bind(await sha256(token), now)
    .first<MatchRow>();
}
export async function participants(db: D1Database, matchId: string) {
  const rows = await db
    .prepare(
      "SELECT id,user_id AS userId,slot,completed_at AS completedAt,share_consent AS shareConsent FROM match_participants WHERE match_id=? ORDER BY slot LIMIT 2",
    )
    .bind(matchId)
    .all<Participant>();
  return rows.results;
}
export async function joinMatch(
  db: D1Database,
  matchId: string,
  userId: string,
) {
  const existing = await db
    .prepare("SELECT id FROM match_participants WHERE match_id=? AND user_id=?")
    .bind(matchId, userId)
    .first();
  if (existing) return "joined" as const;
  const result = await db
    .prepare(
      "INSERT INTO match_participants(id,match_id,user_id,slot) SELECT ?,m.id,?,2 FROM matches m WHERE m.id=? AND m.expires_at>? AND m.status='open' AND m.creator_id<>? AND NOT EXISTS(SELECT 1 FROM match_participants p WHERE p.match_id=m.id AND (p.slot=2 OR p.user_id=?)) ON CONFLICT DO NOTHING RETURNING id",
    )
    .bind(crypto.randomUUID(), userId, matchId, Date.now(), userId, userId)
    .first();
  if (result) return "joined" as const;
  const retry = await db
    .prepare("SELECT id FROM match_participants WHERE match_id=? AND user_id=?")
    .bind(matchId, userId)
    .first();
  return retry ? ("joined" as const) : ("full" as const);
}
export async function submitAnswers(
  db: D1Database,
  match: MatchRow,
  participant: Participant,
  answers: { questionId: string; answerId: string }[],
  consent: boolean,
) {
  const now = Date.now();
  const claim = db
    .prepare(
      "UPDATE match_participants SET completed_at=?,share_consent=? WHERE id=? AND completed_at IS NULL AND EXISTS(SELECT 1 FROM matches WHERE id=? AND expires_at>? AND status='open') RETURNING id",
    )
    .bind(now, Number(consent), participant.id, match.id, now);
  const insert = answers.map((answer) =>
    db
      .prepare(
        "INSERT INTO match_answers(participant_id,question_version,question_id,answer_id) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM match_participants WHERE id=? AND completed_at=?)",
      )
      .bind(
        participant.id,
        match.questionVersion,
        answer.questionId,
        answer.answerId,
        participant.id,
        now,
      ),
  );
  try {
    await db.batch([claim, ...insert]);
  } catch {
    return false;
  }
  const updated = await db
    .prepare(
      "SELECT completed_at AS completedAt FROM match_participants WHERE id=?",
    )
    .bind(participant.id)
    .first<{ completedAt: number | null }>();
  if (updated?.completedAt !== now) return false;
  await db
    .prepare(
      "UPDATE matches SET status='complete' WHERE id=? AND (SELECT COUNT(*) FROM match_participants WHERE match_id=? AND completed_at IS NOT NULL)=2",
    )
    .bind(match.id, match.id)
    .run();
  return true;
}
export async function revokeConsent(
  db: D1Database,
  matchId: string,
  userId: string,
) {
  const result = await db
    .prepare(
      "UPDATE match_participants SET share_consent=0 WHERE match_id=? AND user_id=? AND completed_at IS NOT NULL RETURNING id",
    )
    .bind(matchId, userId)
    .first();
  return Boolean(result);
}
export async function resultForMatch(
  db: D1Database,
  matchId: string,
  people: Participant[],
) {
  const rows = await db
    .prepare(
      "SELECT p.slot,q.category,a.question_id AS questionId,a.answer_id AS answerId FROM match_answers a JOIN match_participants p ON p.id=a.participant_id JOIN matches m ON m.id=p.match_id JOIN match_questions q ON q.version=m.question_version AND q.id=a.question_id WHERE p.match_id=? ORDER BY p.slot,q.position LIMIT 24",
    )
    .bind(matchId)
    .all<ScoredAnswer & { slot: number }>();
  const first = rows.results.filter((row) => row.slot === 1);
  const second = rows.results.filter((row) => row.slot === 2);
  if (people.length !== 2 || first.length !== 12 || second.length !== 12)
    return null;
  return scoreMatch(first, second);
}
