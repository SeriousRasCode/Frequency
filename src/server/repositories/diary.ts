import { byId, frequencyDto } from "./frequencies";
import { dayStart, localDate, nextDate } from "../services/calendar";

export type DiaryFilter = {
  from?: string;
  to?: string;
  moodId?: string;
  trackId?: string;
};
export async function diaryPage(
  db: D1Database,
  userId: string,
  zone: string,
  filter: DiaryFilter,
  limit: number,
  cursor?: { createdAt: number; id: string },
) {
  const clauses = ["f.user_id=?", "f.status<>'removed'"];
  const args: (string | number)[] = [userId];
  if (filter.from) {
    clauses.push("f.created_at>=?");
    args.push(dayStart(filter.from, zone));
  }
  if (filter.to) {
    clauses.push("f.created_at<?");
    args.push(dayStart(nextDate(filter.to), zone));
  }
  if (filter.moodId) {
    clauses.push(
      "EXISTS(SELECT 1 FROM frequency_moods fm WHERE fm.frequency_id=f.id AND fm.mood_id=?)",
    );
    args.push(filter.moodId);
  }
  if (filter.trackId) {
    clauses.push("f.track_id=?");
    args.push(filter.trackId);
  }
  if (cursor) {
    clauses.push("(f.created_at<? OR (f.created_at=? AND f.id<?))");
    args.push(cursor.createdAt, cursor.createdAt, cursor.id);
  }
  const rows = (
    await db
      .prepare(
        `SELECT f.id,f.created_at AS createdAt FROM frequencies f WHERE ${clauses.join(" AND ")} ORDER BY f.created_at DESC,f.id DESC LIMIT ?`,
      )
      .bind(...args, limit + 1)
      .all<{ id: string; createdAt: number }>()
  ).results;
  const page = rows.slice(0, limit);
  const items = await Promise.all(
    page.map(async (entry) => ({
      ...(await frequencyDto(db, (await byId(db, entry.id))!, true)),
      localDate: localDate(entry.createdAt, zone),
    })),
  );
  return {
    items,
    nextCursor: rows.length > limit ? btoa(JSON.stringify(page.at(-1))) : null,
  };
}

export async function monthSummary(
  db: D1Database,
  userId: string,
  zone: string,
  month: string,
) {
  const first = `${month}-01`;
  const next =
    month === "9999-12"
      ? null
      : new Date(Date.parse(`${first}T00:00:00Z`) + 32 * 86_400_000)
          .toISOString()
          .slice(0, 7) + "-01";
  if (!next) throw new Error("INVALID_MONTH");
  const days: {
    date: string;
    count: number;
    moods: { id: string; count: number }[];
  }[] = [];
  for (let date = first; date < next; date = nextDate(date)) {
    const start = dayStart(date, zone),
      end = dayStart(nextDate(date), zone);
    const count =
      (
        await db
          .prepare(
            "SELECT count(*) AS n FROM frequencies WHERE user_id=? AND status<>'removed' AND created_at>=? AND created_at<?",
          )
          .bind(userId, start, end)
          .first<{ n: number }>()
      )?.n ?? 0;
    if (!count) continue;
    const moods = (
      await db
        .prepare(
          "SELECT fm.mood_id AS id,count(*) AS count FROM frequency_moods fm JOIN frequencies f ON f.id=fm.frequency_id WHERE f.user_id=? AND f.status<>'removed' AND f.created_at>=? AND f.created_at<? GROUP BY fm.mood_id ORDER BY count DESC,id LIMIT 3",
        )
        .bind(userId, start, end)
        .all<{ id: string; count: number }>()
    ).results;
    days.push({ date, count, moods });
  }
  const moodTotals = (
    await db
      .prepare(
        "SELECT fm.mood_id AS id,count(*) AS count FROM frequency_moods fm JOIN frequencies f ON f.id=fm.frequency_id WHERE f.user_id=? AND f.status<>'removed' AND f.created_at>=? AND f.created_at<? GROUP BY fm.mood_id ORDER BY count DESC,id LIMIT 10",
      )
      .bind(userId, dayStart(first, zone), dayStart(next, zone))
      .all<{ id: string; count: number }>()
  ).results;
  return {
    month,
    timezone: zone,
    count: days.reduce((sum, day) => sum + day.count, 0),
    days,
    moods: moodTotals,
  };
}
