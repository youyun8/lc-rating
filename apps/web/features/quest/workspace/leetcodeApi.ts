"use client";

import { API_BASE } from "@/config/constants";
import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * Client for the Worker's LeetCode relay (backend/src/leetcode.ts).
 *
 * The user's LeetCode cookie is kept in its own localStorage entry, separate
 * from the site data, so cloud sync and backup files never include it. It is
 * sent in the body of each relay request and nowhere else.
 */

export type LeetCodeSite = "com" | "cn";

export const LEETCODE_SITE_LABEL: Record<LeetCodeSite, string> = {
  com: "leetcode.com",
  cn: "leetcode.cn",
};

export const LC_RATING_LEETCODE_AUTH_KEY = "lc-rating-leetcode-auth";

export interface LeetCodeAuth {
  site: LeetCodeSite;
  session: string;
  csrf: string;
  username: string;
}

interface LeetCodeAuthStore {
  auth: LeetCodeAuth | null;
  setAuth: (auth: LeetCodeAuth) => void;
  clearAuth: () => void;
}

export const useLeetCodeAuthStore = create<LeetCodeAuthStore>()(
  persist(
    (set) => ({
      auth: null,
      setAuth: (auth) => set({ auth }),
      clearAuth: () => set({ auth: null }),
    }),
    { name: LC_RATING_LEETCODE_AUTH_KEY, version: 1 },
  ),
);

/** Whether a relay backend is configured for this build. */
export const RELAY_AVAILABLE = Boolean(API_BASE);

/** Workspace language value → LeetCode language slug. */
export const LEETCODE_LANG: Record<string, string> = {
  cpp: "cpp",
  python: "python3",
  java: "java",
  javascript: "javascript",
  typescript: "typescript",
  go: "golang",
  rust: "rust",
  c: "c",
  csharp: "csharp",
  kotlin: "kotlin",
};

export interface QuestionInfo {
  questionId: string;
  frontendId: string;
  title: string;
  difficulty: string | null;
  isPaidOnly: boolean;
  content: string | null;
  exampleTestcases: string[];
  /** Keyed by LeetCode language slug. */
  codeSnippets: Record<string, string>;
}

/** The subset of LeetCode's check response the relay passes through. */
export interface JudgeResult {
  state?: string;
  status_code?: number;
  status_msg?: string;
  run_success?: boolean;
  status_runtime?: string;
  status_memory?: string;
  runtime_percentile?: number | null;
  memory_percentile?: number | null;
  total_correct?: number | null;
  total_testcases?: number | null;
  compile_error?: string;
  full_compile_error?: string;
  runtime_error?: string;
  full_runtime_error?: string;
  last_testcase?: string;
  expected_output?: string;
  code_output?: string | string[];
  std_output?: string;
  code_answer?: string[];
  expected_code_answer?: string[];
  std_output_list?: string[];
  correct_answer?: boolean;
  compare_result?: string;
}

export const ACCEPTED_STATUS = 10;

async function relay<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}/api/leetcode${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch {
    throw new Error("連不上本站後端，請稍後再試");
  }
  let data: { success?: boolean; message?: string; result?: T } | null = null;
  try {
    data = await response.json();
  } catch {
    // Fall through to the generic error below.
  }
  if (!response.ok || !data?.success || data.result === undefined) {
    throw new Error(data?.message ?? `後端回應錯誤（HTTP ${response.status}）`);
  }
  return data.result;
}

function credentials(auth: LeetCodeAuth) {
  return { site: auth.site, session: auth.session, csrf: auth.csrf };
}

export function fetchQuestion(site: LeetCodeSite, slug: string) {
  const query = new URLSearchParams({ site, slug });
  return relay<QuestionInfo>(`/question?${query}`);
}

export async function verifyLeetCodeAuth(
  site: LeetCodeSite,
  session: string,
  csrf: string,
) {
  const result = await relay<{ username: string }>("/whoami", {
    method: "POST",
    body: JSON.stringify({ site, session, csrf }),
  });
  return result.username;
}

export async function startJudge(
  kind: "run" | "submit",
  auth: LeetCodeAuth,
  slug: string,
  language: string,
  code: string,
  input?: string,
) {
  const lang = LEETCODE_LANG[language];
  if (!lang) throw new Error("LeetCode 不支援這個語言");
  const result = await relay<{ id: string }>(`/${kind}`, {
    method: "POST",
    body: JSON.stringify({ ...credentials(auth), slug, lang, code, input }),
  });
  return result.id;
}

const POLL_INTERVAL_MS = 1200;
const POLL_LIMIT = 60;

/** Poll a run or submission until LeetCode has a verdict. */
export async function waitForVerdict(
  auth: LeetCodeAuth,
  slug: string,
  id: string,
  isCancelled: () => boolean,
): Promise<JudgeResult | null> {
  for (let attempt = 0; attempt < POLL_LIMIT; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    if (isCancelled()) return null;
    const result = await relay<JudgeResult>("/check", {
      method: "POST",
      body: JSON.stringify({ ...credentials(auth), slug, id }),
    });
    if (result.state === "SUCCESS" || result.state === "FAILURE") {
      return result;
    }
  }
  throw new Error("等太久了，LeetCode 還沒有回傳結果，請到 LeetCode 查看");
}

/** Accept either the bare cookie value or a pasted `NAME=value` pair. */
export function cleanCookieValue(raw: string, name: string) {
  const trimmed = raw.trim().replace(/^["']|["';]$/g, "");
  const prefix = `${name}=`;
  return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed;
}
