import type { QuestionSet } from "../data/types";
import { ROOMS_URL } from "./rooms";

/** One set in the public list (Discover). */
export interface LibraryEntry {
  id: string;
  title: string;
  description: string;
  count: number;
  plays: number;
  updated: number;
  lang: string;
}

/** Why a request failed, in terms the screens can show. */
export type ApiError = "moderation" | "limit" | "tomorrow" | "refused" | "failed" | "network";

export class ApiFailure extends Error {
  constructor(public reason: ApiError) {
    super(reason);
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${ROOMS_URL}${path}`, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new ApiFailure("network");
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    const e = data.error;
    throw new ApiFailure(e === "moderation" || e === "limit" || e === "tomorrow" || e === "refused" ? e : "failed");
  }
  return data as T;
}

export const listLibrary = (lang: string, q: string, sort: "popular" | "new", offset: number) =>
  call<LibraryEntry[]>(`/library?${new URLSearchParams({ lang, q, sort, offset: String(offset) })}`);

export const getLibrarySet = (id: string) => call<{ set: QuestionSet; lang: string }>(`/library/${id}`);

export const publishSet = (set: QuestionSet, lang: string, id?: string, key?: string) =>
  call<{ id: string; key: string }>("/library", { set, lang, id, key });

export const unpublishSet = (id: string, key: string) => call<{ ok: boolean }>(`/library/${id}/delete`, { key });

export const countPlay = (id: string) => call<{ ok: boolean }>(`/library/${id}/play`, {}).catch(() => undefined);

export const reportSet = (id: string, reason = "") => call<{ ok: boolean }>(`/library/${id}/report`, { reason });

export const aiSet = (topic: string, count: number, lang: string) => call<{ set: QuestionSet }>("/ai/set", { topic, count, lang });
