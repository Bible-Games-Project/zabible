import type { Question, QuestionSet } from "./types";
import { newId } from "./storage";

/** Public address used for share links when the game runs inside the app shell. */
const PUBLIC_URL = "https://bgp-zabible.pages.dev/";

interface Packed {
  t: string;
  d?: string;
  q: [string, string[], number][];
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(code: string): string {
  const b64 = code.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function encodeSet(set: QuestionSet): string {
  const packed: Packed = {
    t: set.title,
    d: set.description || undefined,
    q: set.questions.map((q) => [q.text, q.options, q.correct]),
  };
  return toBase64Url(JSON.stringify(packed));
}

export function decodeSet(code: string): QuestionSet | null {
  try {
    const p = JSON.parse(fromBase64Url(code.trim())) as Packed;
    if (typeof p.t !== "string" || !Array.isArray(p.q)) return null;
    const questions: Question[] = p.q
      .filter((x) => Array.isArray(x) && typeof x[0] === "string" && Array.isArray(x[1]))
      .map(([text, options, correct]) => ({
        text: String(text),
        options: options.slice(0, 4).map(String),
        correct: Math.max(0, Math.min(options.length - 1, Number(correct) || 0)),
      }))
      .filter((q) => q.text && q.options.length >= 2);
    if (!questions.length) return null;
    return { id: newId(), title: p.t.slice(0, 80), description: (p.d ?? "").slice(0, 200), questions, updatedAt: Date.now() };
  } catch {
    return null;
  }
}

/** Address of this game other people can open (the public site inside the app shell or on localhost). */
export function publicBase(): string {
  const { protocol, hostname, origin, pathname } = location;
  const isWeb = protocol.startsWith("http") && hostname !== "localhost" && hostname !== "127.0.0.1";
  return isWeb ? origin + pathname : PUBLIC_URL;
}

export function shareLink(set: QuestionSet): string {
  return `${publicBase()}#set=${encodeSet(set)}`;
}

/** Accepts either a full share link or the bare code. */
export function decodeLinkOrCode(input: string): QuestionSet | null {
  const m = input.match(/#set=([A-Za-z0-9_-]+)/);
  return decodeSet(m ? m[1] : input);
}
