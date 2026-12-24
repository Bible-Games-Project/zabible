import type { Question, QuestionSet } from "../../src/data/types";
import { isLang } from "../../src/i18n/langs";
import { DONKEY_PEOPLE, DONKEY_QUESTION_COUNT } from "../../src/games/party/donkeyData";
import { SCROLL_PIECES } from "../../src/games/party/rules";
import { LIVE_GAMES, PARTY_LIVE, type LiveGame, type LiveOptions } from "../../src/net/protocol";
import { AI_BATCH, AI_MAX_QUESTIONS, flagged, generateSet, type AiProviders, type WorkersAi } from "./ai";
import { Library } from "./library";
import { Room } from "./room";

export { Library, Room };

export interface Env {
  ROOMS: DurableObjectNamespace;
  LIBRARY: DurableObjectNamespace;
  /** Secret (wrangler secret put GEMINI_API_KEY): writes AI sets on Gemini's free tier. */
  GEMINI_API_KEY?: string;
  /** Workers AI binding: free backup writer when Gemini is busy or used up. */
  AI?: WorkersAi;
  /** "1" lets the paid OpenAI model write sets too (off: kept for a future premium plan). */
  AI_PAID?: string;
  /** Secret (wrangler secret put OPENAI_API_KEY): moderation (free), and AI sets when AI_PAID is "1". */
  OPENAI_API_KEY?: string;
  /** Local testing only: where to send OpenAI requests instead of api.openai.com. */
  OPENAI_BASE_URL?: string;
}

const openAi = (env: Env) => ({ key: env.OPENAI_API_KEY ?? "", base: env.OPENAI_BASE_URL || "https://api.openai.com" });
const aiProviders = (env: Env): AiProviders => ({
  gemini: env.GEMINI_API_KEY || undefined,
  cf: env.AI,
  openai: env.AI_PAID === "1" && env.OPENAI_API_KEY ? openAi(env) : undefined,
});

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** Limits that keep within the free AI tiers and stop abuse of the endpoint. */
/** AI quotas count batches of up to AI_BATCH questions plus one for the plan of a big set (a 150-question set uses 4). */
const AI_PER_IP_HOUR = 12;
const AI_PER_DAY = 600;
const PUBLISH_PER_IP_DAY = 30;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Keeps only a well-formed question set, with sane sizes. Returns null if unusable. */
function cleanSet(raw: unknown): QuestionSet | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.questions)) return null;
  const questions: Question[] = [];
  for (const q of r.questions.slice(0, 300)) {
    if (!q || typeof q !== "object") continue;
    const text = clip(q.text, 400);
    const options = Array.isArray(q.options) ? q.options.slice(0, 4).map((o: unknown) => clip(o, 200)) : [];
    const correct = Number(q.correct);
    if (!text || options.length < 2 || !Number.isInteger(correct) || !options[correct]) continue;
    questions.push({ text, options, correct });
  }
  if (!questions.length) return null;
  return {
    id: clip(r.id, 60) || "live",
    title: clip(r.title, 120) || "ZaBible",
    description: clip(r.description, 300),
    questions,
    updatedAt: Date.now(),
  };
}

const liveGame = (g: unknown): LiveGame => (LIVE_GAMES.includes(g as LiveGame) ? (g as LiveGame) : "ark");

/** Only the game choices a room understands, within sane limits. */
function liveOptions(raw: unknown): LiveOptions {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const num = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : undefined);
  return {
    questions: num(o.questions, 0, 300),
    seconds: num(o.seconds, 5, 300),
    rounds: num(o.rounds, 1, 30),
    scenes: scenes(o.scenes),
    words: texts(o.words, 40, 4),
    hints: Array.isArray(o.hints) ? o.hints.slice(0, 300).map((x) => clip(x, 200)) : undefined,
    vague: texts(o.vague, 30, 1),
    facts: facts(o.facts),
    prompts: texts(o.prompts, 140, 3),
    people: exactly(o.people, 40, DONKEY_PEOPLE.length),
    asks: exactly(o.asks, 120, DONKEY_QUESTION_COUNT),
    stories: stories(o.stories),
    track: num(o.track, 1000, 100000),
    endOnFirst: typeof o.endOnFirst === "boolean" ? o.endOnFirst : undefined,
    test: o.test === true ? true : undefined,
  };
}

/** Draw the Word's scenes: [text, reference] pairs. */
function scenes(raw: unknown): [string, string][] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: [string, string][] = [];
  for (const s of raw.slice(0, 300)) {
    if (!Array.isArray(s)) continue;
    const text = clip(s[0], 120);
    if (text) out.push([text, clip(s[1], 40)]);
  }
  return out.length >= 4 ? out : undefined;
}

/** The Intruder's characters, Most Likely To's questions: short texts. */
function texts(raw: unknown, max: number, least: number): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.slice(0, 300).map((x) => clip(x, max)).filter(Boolean);
  return out.length >= least ? out : undefined;
}

/** Balaam's Donkey's names and questions: exactly `count` short texts (they go by index). */
function exactly(raw: unknown, max: number, count: number): string[] | undefined {
  if (!Array.isArray(raw) || raw.length !== count) return undefined;
  const out = raw.map((x) => clip(x, max));
  return out.every(Boolean) ? out : undefined;
}

/** The Broken Scroll's stories: [title, reference, the events in order]. */
function stories(raw: unknown): string[][] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[][] = [];
  for (const s of raw.slice(0, 100)) {
    if (!Array.isArray(s) || s.length !== 2 + SCROLL_PIECES) continue;
    const story = [clip(s[0], 60), clip(s[1], 40), ...s.slice(2).map((x) => clip(x, 100))];
    if (story[0] && story.slice(2).every(Boolean)) out.push(story);
  }
  return out.length ? out : undefined;
}

/** Truth or Tale's facts: [beginning, true ending, reference]. */
function facts(raw: unknown): [string, string, string][] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: [string, string, string][] = [];
  for (const f of raw.slice(0, 300)) {
    if (!Array.isArray(f)) continue;
    const start = clip(f[0], 160);
    const end = clip(f[1], 80);
    if (start && end) out.push([start, end, clip(f[2], 40)]);
  }
  return out.length >= 1 ? out : undefined;
}

/** What each party game needs in its options to be played. */
const PARTY_CONTENT: Partial<Record<LiveGame, (o: LiveOptions) => unknown>> = {
  draw: (o) => o.scenes,
  emoji: (o) => o.scenes,
  intruder: (o) => o.words,
  bluff: (o) => o.facts,
  likely: (o) => o.prompts,
  donkey: (o) => o.people && o.asks,
  scroll: (o) => o.stories,
};

const library = (env: Env) => env.LIBRARY.get(env.LIBRARY.idFromName("main"));

async function callLibrary(env: Env, path: string, body?: unknown): Promise<Response> {
  return library(env).fetch(`https://library${path}`, body === undefined ? undefined : { method: "POST", body: JSON.stringify(body) });
}

/** True while the caller is under the limit (and counts this use). */
async function underQuota(env: Env, k: string, max: number, windowMs: number, cost = 1): Promise<boolean> {
  const res = await callLibrary(env, "/quota", { k, max, windowMs, cost });
  return (await res.json<{ ok: boolean }>()).ok;
}

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function handleLibrary(req: Request, env: Env, url: URL, ip: string): Promise<Response | null> {
  if (url.pathname === "/library" && req.method === "GET") {
    const res = await library(env).fetch(`https://library/list${url.search}`);
    return json(await res.json());
  }
  if (url.pathname === "/library" && req.method === "POST") {
    const body = await readJson(req);
    const set = cleanSet(body?.set);
    const lang = body?.lang;
    if (!set || !isLang(lang)) return json({ error: "bad set" }, 400);
    if (!env.OPENAI_API_KEY) return json({ error: "failed" }, 503);
    if (!(await underQuota(env, `pub:${ip}`, PUBLISH_PER_IP_DAY, DAY))) return json({ error: "limit" }, 429);
    const text = [set.title, set.description, ...set.questions.flatMap((q) => [q.text, ...q.options])].join("\n");
    const bad = await flagged(openAi(env), text);
    if (bad === null) return json({ error: "failed" }, 503);
    if (bad) return json({ error: "moderation" }, 422);
    const res = await callLibrary(env, "/publish", { set, lang, id: clip(body?.id, 20), key: clip(body?.key, 60) });
    return json(await res.json());
  }
  const one = url.pathname.match(/^\/library\/([a-z0-9]{4,20})(?:\/(play|report|delete))?$/);
  if (!one) return null;
  const [, id, action] = one;
  if (!action && req.method === "GET") {
    const res = await library(env).fetch(`https://library/get?id=${id}`);
    return json(await res.json(), res.status);
  }
  if (req.method !== "POST") return null;
  if (action === "play") {
    if (await underQuota(env, `play:${ip}:${id}`, 1, 10 * 60 * 1000)) await callLibrary(env, "/play", { id });
    return json({ ok: true });
  }
  if (action === "report") return json(await (await callLibrary(env, "/report", { id, who: ip })).json());
  if (action === "delete") {
    const body = await readJson(req);
    return json(await (await callLibrary(env, "/delete", { id, key: clip(body?.key, 60) })).json());
  }
  return null;
}

async function handleAi(req: Request, env: Env, ip: string): Promise<Response> {
  const body = await readJson(req);
  const topic = clip(body?.topic, 300);
  const count = Math.max(1, Math.min(AI_MAX_QUESTIONS, Math.round(Number(body?.count) || 10)));
  const lang = body?.lang;
  if (!topic || !isLang(lang)) return json({ error: "bad request" }, 400);
  const ai = aiProviders(env);
  if (!ai.gemini && !ai.cf && !ai.openai) return json({ error: "failed" }, 503);
  const cost = count <= AI_BATCH ? 1 : Math.ceil(count / AI_BATCH) + 1;
  if (!(await underQuota(env, `ai:${ip}`, AI_PER_IP_HOUR, HOUR, cost))) return json({ error: "limit" }, 429);
  if (!(await underQuota(env, "ai:all", AI_PER_DAY, DAY, cost))) return json({ error: "tomorrow" }, 429);
  const out = await generateSet(ai, topic, count, lang);
  return json(out, "set" in out ? 200 : out.error === "refused" ? 422 : out.error === "tomorrow" ? 429 : 502);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

    if (url.pathname === "/rooms" && req.method === "POST") {
      let body: { set?: unknown; game?: unknown; opts?: unknown };
      try {
        body = await req.json();
      } catch {
        return json({ error: "bad json" }, 400);
      }
      const game = liveGame(body.game);
      const opts = liveOptions(body.opts);
      // party games play with the content in their options, not with questions
      const set = PARTY_LIVE.includes(game)
        ? PARTY_CONTENT[game]?.(opts)
          ? { id: game, title: clip((body.set as { title?: unknown })?.title, 120) || "ZaBible", description: "", questions: [], updatedAt: Date.now() }
            : null
          : cleanSet(body.set);
      if (!set) return json({ error: "bad set" }, 400);
      for (let attempt = 0; attempt < 10; attempt++) {
        const code = String(100000 + Math.floor(Math.random() * 900000));
        const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
        const res = await stub.fetch("https://room/init", {
          method: "POST",
          body: JSON.stringify({ code, set, game, opts }),
        });
        if (res.status === 409) continue;
        if (!res.ok) return json({ error: "room init failed" }, 500);
        return json(await res.json());
      }
      return json({ error: "no free code" }, 503);
    }

    const ws = url.pathname.match(/^\/rooms\/(\d{6})\/ws$/);
    if (ws) {
      if (req.headers.get("Upgrade") !== "websocket") return json({ error: "expected websocket" }, 426);
      return env.ROOMS.get(env.ROOMS.idFromName(ws[1])).fetch(req);
    }

    const info = url.pathname.match(/^\/rooms\/(\d{6})$/);
    if (info && req.method === "GET") {
      const res = await env.ROOMS.get(env.ROOMS.idFromName(info[1])).fetch("https://room/info");
      return json(await res.json(), res.status);
    }

    const ip = req.headers.get("CF-Connecting-IP") ?? "unknown";
    if (url.pathname.startsWith("/library")) {
      const res = await handleLibrary(req, env, url, ip);
      if (res) return res;
    }
    if (url.pathname === "/ai/set" && req.method === "POST") return handleAi(req, env, ip);

    if (url.pathname === "/") return json({ ok: true, service: "zabible-rooms" });
    return json({ error: "not found" }, 404);
  },
};
