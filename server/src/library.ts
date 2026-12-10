import type { QuestionSet } from "../../src/data/types";

/** One row of the public list (no questions, so the list stays small). */
export interface LibraryEntry {
  id: string;
  title: string;
  description: string;
  count: number;
  plays: number;
  updated: number;
  lang: string;
}

/** Sets reported this many times disappear from Discover. */
const HIDE_AFTER_REPORTS = 3;
const PAGE = 30;

const newId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map((b) => (b % 36).toString(36)).join("");
};

/**
 * The public library ("Discover"): sets that players chose to publish, plus the usage
 * counters that rate-limit publishing and AI generation. A single instance ("main")
 * keeps everything in its SQLite storage.
 */
export class Library implements DurableObject {
  private sql: SqlStorage;

  constructor(private state: DurableObjectState) {
    this.sql = state.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS sets (
      id TEXT PRIMARY KEY,
      key TEXT NOT NULL,
      lang TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      search TEXT NOT NULL,
      count INTEGER NOT NULL,
      data TEXT NOT NULL,
      created INTEGER NOT NULL,
      updated INTEGER NOT NULL,
      plays INTEGER NOT NULL DEFAULT 0,
      reports INTEGER NOT NULL DEFAULT 0
    )`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS sets_lang_plays ON sets (lang, plays DESC)`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS sets_lang_updated ON sets (lang, updated DESC)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS quota (k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset INTEGER NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS reporters (id TEXT NOT NULL, who TEXT NOT NULL, PRIMARY KEY (id, who))`);
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const body = req.method === "POST" ? await req.json<Record<string, unknown>>() : {};
    switch (url.pathname) {
      case "/list":
        return Response.json(this.list(url.searchParams));
      case "/get": {
        const row = this.sql.exec<{ data: string; lang: string }>(`SELECT data, lang FROM sets WHERE id = ? AND reports < ?`, url.searchParams.get("id") ?? "", HIDE_AFTER_REPORTS).toArray()[0];
        return row ? Response.json({ set: JSON.parse(row.data), lang: row.lang }) : Response.json({ error: "not found" }, { status: 404 });
      }
      case "/publish":
        return this.publish(body.set as QuestionSet, String(body.lang), body.id ? String(body.id) : "", body.key ? String(body.key) : "");
      case "/delete": {
        const r = this.sql.exec(`DELETE FROM sets WHERE id = ? AND key = ?`, String(body.id), String(body.key));
        return Response.json({ ok: r.rowsWritten > 0 });
      }
      case "/play":
        this.sql.exec(`UPDATE sets SET plays = plays + 1 WHERE id = ?`, String(body.id));
        return Response.json({ ok: true });
      case "/report": {
        const id = String(body.id);
        const who = String(body.who);
        const seen = this.sql.exec(`SELECT 1 FROM reporters WHERE id = ? AND who = ?`, id, who).toArray().length > 0;
        if (!seen) {
          this.sql.exec(`INSERT INTO reporters (id, who) VALUES (?, ?)`, id, who);
          this.sql.exec(`UPDATE sets SET reports = reports + 1 WHERE id = ?`, id);
        }
        return Response.json({ ok: true });
      }
      case "/quota":
        return Response.json({ ok: this.take(String(body.k), Number(body.max), Number(body.windowMs), Math.max(1, Number(body.cost) || 1)) });
    }
    return Response.json({ error: "not found" }, { status: 404 });
  }

  private list(q: URLSearchParams): LibraryEntry[] {
    const lang = q.get("lang") ?? "en";
    const words = (q.get("q") ?? "").toLowerCase().trim().slice(0, 60);
    const order = q.get("sort") === "new" ? "updated DESC" : "plays DESC, updated DESC";
    const offset = Math.max(0, Math.min(3000, Number(q.get("offset")) || 0));
    const args: (string | number)[] = [HIDE_AFTER_REPORTS];
    let where = "reports < ?";
    if (lang !== "all") {
      where += " AND lang = ?";
      args.push(lang);
    }
    if (words) {
      where += " AND search LIKE ? ESCAPE '\\'";
      args.push(`%${words.replace(/[\\%_]/g, (c) => "\\" + c)}%`);
    }
    return this.sql
      .exec<{ id: string; title: string; description: string; count: number; plays: number; updated: number; lang: string }>(
        `SELECT id, title, description, count, plays, updated, lang FROM sets WHERE ${where} ORDER BY ${order} LIMIT ${PAGE} OFFSET ${offset}`,
        ...args,
      )
      .toArray()
      .map((r) => ({ ...r }));
  }

  private publish(set: QuestionSet, lang: string, id: string, key: string): Response {
    const now = Date.now();
    const data = JSON.stringify({ ...set, id: "", builtin: false });
    const search = `${set.title} ${set.description}`.toLowerCase();
    if (id) {
      const r = this.sql.exec(
        `UPDATE sets SET lang = ?, title = ?, description = ?, search = ?, count = ?, data = ?, updated = ? WHERE id = ? AND key = ?`,
        lang, set.title, set.description, search, set.questions.length, data, now, id, key,
      );
      if (r.rowsWritten > 0) return Response.json({ id, key });
    }
    const newKey = crypto.randomUUID();
    let fresh = newId();
    while (this.sql.exec(`SELECT 1 FROM sets WHERE id = ?`, fresh).toArray().length) fresh = newId();
    this.sql.exec(
      `INSERT INTO sets (id, key, lang, title, description, search, count, data, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      fresh, newKey, lang, set.title, set.description, search, set.questions.length, data, now, now,
    );
    return Response.json({ id: fresh, key: newKey });
  }

  /** Counts one use of `k`; false once `max` uses happened inside the current window. */
  /** Uses `cost` units of a quota of `max` per window; false when it would go over. */
  private take(k: string, max: number, windowMs: number, cost = 1): boolean {
    const now = Date.now();
    const row = this.sql.exec<{ n: number; reset: number }>(`SELECT n, reset FROM quota WHERE k = ?`, k).toArray()[0];
    if (!row || row.reset <= now) {
      if (cost > max) return false;
      this.sql.exec(`INSERT OR REPLACE INTO quota (k, n, reset) VALUES (?, ?, ?)`, k, cost, now + windowMs);
      if (Math.random() < 0.02) this.sql.exec(`DELETE FROM quota WHERE reset <= ?`, now);
      return true;
    }
    if (row.n + cost > max) return false;
    this.sql.exec(`UPDATE quota SET n = n + ? WHERE k = ?`, cost, k);
    return true;
  }
}
