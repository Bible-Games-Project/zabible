import type { Question, QuestionSet } from "../../src/data/types";
import { Room } from "./room";

export { Room };

export interface Env {
  ROOMS: DurableObjectNamespace;
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json" } });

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

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

    if (url.pathname === "/rooms" && req.method === "POST") {
      let body: { set?: unknown };
      try {
        body = await req.json();
      } catch {
        return json({ error: "bad json" }, 400);
      }
      const set = cleanSet(body.set);
      if (!set) return json({ error: "bad set" }, 400);
      for (let attempt = 0; attempt < 10; attempt++) {
        const code = String(100000 + Math.floor(Math.random() * 900000));
        const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
        const res = await stub.fetch("https://room/init", { method: "POST", body: JSON.stringify({ code, set }) });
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

    if (url.pathname === "/") return json({ ok: true, service: "zabible-rooms" });
    return json({ error: "not found" }, 404);
  },
};
