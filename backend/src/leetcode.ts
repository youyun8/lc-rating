/**
 * LeetCode relay for the quest workspace.
 *
 * Browsers cannot call leetcode.com / leetcode.cn directly (CORS), so the
 * Worker forwards a few requests on the user's behalf:
 *
 * - `GET  /question`  public problem data (statement, starter code, examples).
 * - `POST /whoami`    checks that the user's LeetCode cookie is valid.
 * - `POST /run`       runs code against custom input.
 * - `POST /submit`    submits code.
 * - `POST /check`     polls a run or submission for its verdict.
 *
 * Privacy: the user's LeetCode cookie lives only in their own browser. It is
 * sent in the JSON body of each request (never in a header or URL, so request
 * logs do not capture it), used for that single upstream call, and never
 * stored, cached or logged here.
 */
import { Hono } from "hono";

type Site = "com" | "cn";

const HOSTS: Record<Site, string> = {
  com: "https://leetcode.com",
  cn: "https://leetcode.cn",
};

/** LeetCode language slugs the workspace may submit. */
const LANGUAGES = new Set([
  "cpp",
  "python3",
  "java",
  "javascript",
  "typescript",
  "golang",
  "rust",
  "c",
  "csharp",
  "kotlin",
]);

const MAX_CODE_LENGTH = 100_000;
const MAX_INPUT_LENGTH = 20_000;
const QUESTION_CACHE_SECONDS = 24 * 60 * 60;
const SLUG_RE = /^[a-z0-9-]{1,120}$/;
// Cookie values: no separators, whitespace or control characters.
const TOKEN_RE = /^[A-Za-z0-9._\-]{1,4096}$/;
const CHECK_ID_RE = /^[A-Za-z0-9_\-]{1,80}$/;

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

interface Credentials {
  site: Site;
  session: string;
  csrf: string;
}

class RelayError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 403 | 404 | 429 | 502,
  ) {
    super(message);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseSite(value: unknown): Site {
  if (value === "com" || value === "cn") return value;
  throw new RelayError("site 必須是 com 或 cn", 400);
}

function parseSlug(value: unknown) {
  if (typeof value === "string" && SLUG_RE.test(value)) return value;
  throw new RelayError("題目 slug 格式不正確", 400);
}

function parseCredentials(body: Record<string, unknown>): Credentials {
  const site = parseSite(body.site);
  const { session, csrf } = body;
  if (
    typeof session !== "string" ||
    typeof csrf !== "string" ||
    !TOKEN_RE.test(session) ||
    !TOKEN_RE.test(csrf)
  ) {
    throw new RelayError("LEETCODE_SESSION 或 csrftoken 格式不正確", 400);
  }
  return { site, session, csrf };
}

function headersFor(site: Site, referer: string, credentials?: Credentials) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    Origin: HOSTS[site],
    Referer: referer,
    "User-Agent": USER_AGENT,
  };
  if (credentials) {
    headers.Cookie = `LEETCODE_SESSION=${credentials.session}; csrftoken=${credentials.csrf}`;
    headers["x-csrftoken"] = credentials.csrf;
  }
  return headers;
}

/** Fetch from LeetCode and decode JSON, turning blocks and HTML pages into errors. */
async function upstreamJson(url: string, init: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: "manual" });
  } catch {
    throw new RelayError("連不上 LeetCode，請稍後再試", 502);
  }
  if (response.status === 429) {
    throw new RelayError("LeetCode 表示請求太頻繁，請稍等一下再試", 429);
  }
  if (
    response.status === 401 ||
    response.status === 403 ||
    (response.status >= 300 && response.status < 400)
  ) {
    throw new RelayError(
      "LeetCode 拒絕了這個請求：cookie 可能已失效，或被 LeetCode 的防機器人機制擋下",
      403,
    );
  }
  const text = await response.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new RelayError(
      `LeetCode 回傳了非預期的內容（HTTP ${response.status}），可能被防機器人機制擋下`,
      502,
    );
  }
  if (!response.ok) {
    const detail =
      isRecord(data) && typeof data.error === "string" ? `：${data.error}` : "";
    throw new RelayError(
      `LeetCode 回傳錯誤（HTTP ${response.status}）${detail}`,
      response.status === 404 ? 404 : 502,
    );
  }
  return data;
}

async function graphql(
  site: Site,
  query: string,
  variables: Record<string, unknown>,
  referer: string,
  credentials?: Credentials,
) {
  const data = await upstreamJson(`${HOSTS[site]}/graphql/`, {
    method: "POST",
    headers: headersFor(site, referer, credentials),
    body: JSON.stringify({ query, variables }),
  });
  if (!isRecord(data) || !isRecord(data.data)) {
    throw new RelayError("LeetCode GraphQL 回應格式不正確", 502);
  }
  return data.data;
}

const QUESTION_QUERY: Record<Site, string> = {
  com: `query question($titleSlug: String!) {
    question(titleSlug: $titleSlug) {
      questionId questionFrontendId title isPaidOnly difficulty content
      exampleTestcaseList codeSnippets { langSlug code }
    }
  }`,
  cn: `query question($titleSlug: String!) {
    question(titleSlug: $titleSlug) {
      questionId questionFrontendId title translatedTitle isPaidOnly difficulty
      content translatedContent exampleTestcaseList codeSnippets { langSlug code }
    }
  }`,
};

interface QuestionInfo {
  questionId: string;
  frontendId: string;
  title: string;
  difficulty: string | null;
  isPaidOnly: boolean;
  /** Statement HTML; null for premium problems without access. */
  content: string | null;
  exampleTestcases: string[];
  codeSnippets: Record<string, string>;
}

async function loadQuestion(site: Site, slug: string): Promise<QuestionInfo> {
  const data = await graphql(
    site,
    QUESTION_QUERY[site],
    { titleSlug: slug },
    `${HOSTS[site]}/problems/${slug}/`,
  );
  const question = data.question;
  if (!isRecord(question) || typeof question.questionId !== "string") {
    throw new RelayError("找不到這道題目", 404);
  }
  const text = (value: unknown) =>
    typeof value === "string" && value.length > 0 ? value : null;
  const codeSnippets: Record<string, string> = {};
  if (Array.isArray(question.codeSnippets)) {
    for (const snippet of question.codeSnippets) {
      if (
        isRecord(snippet) &&
        typeof snippet.langSlug === "string" &&
        typeof snippet.code === "string" &&
        LANGUAGES.has(snippet.langSlug)
      ) {
        codeSnippets[snippet.langSlug] = snippet.code;
      }
    }
  }
  return {
    questionId: question.questionId,
    frontendId: text(question.questionFrontendId) ?? "",
    title: text(question.translatedTitle) ?? text(question.title) ?? slug,
    difficulty: text(question.difficulty),
    isPaidOnly: question.isPaidOnly === true,
    content: text(question.translatedContent) ?? text(question.content),
    exampleTestcases: Array.isArray(question.exampleTestcaseList)
      ? question.exampleTestcaseList.filter(
          (item): item is string => typeof item === "string",
        )
      : [],
    codeSnippets,
  };
}

/** Public question data, cached at the edge so repeated opens stay cheap. */
async function cachedQuestion(
  site: Site,
  slug: string,
  waitUntil: (promise: Promise<unknown>) => void,
) {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(
    `https://lc-rating-cache.internal/question/${site}/${slug}`,
  );
  const hit = await cache.match(key);
  if (hit) return (await hit.json()) as QuestionInfo;
  const question = await loadQuestion(site, slug);
  waitUntil(
    cache.put(
      key,
      new Response(JSON.stringify(question), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": `max-age=${QUESTION_CACHE_SECONDS}`,
        },
      }),
    ),
  );
  return question;
}

async function readBody(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new RelayError("請求內容不是 JSON", 400);
  }
  if (!isRecord(body)) throw new RelayError("請求內容格式不正確", 400);
  return body;
}

function parseCode(body: Record<string, unknown>) {
  const { lang, code } = body;
  if (typeof lang !== "string" || !LANGUAGES.has(lang)) {
    throw new RelayError("不支援這個程式語言", 400);
  }
  if (typeof code !== "string" || code.trim().length === 0) {
    throw new RelayError("程式碼是空的", 400);
  }
  if (code.length > MAX_CODE_LENGTH) {
    throw new RelayError("程式碼太長", 400);
  }
  return { lang, code };
}

export const leetcode = new Hono<{ Bindings: Env & Record<string, unknown> }>();

leetcode.onError((error, c) => {
  if (error instanceof RelayError) {
    return c.json({ success: false, message: error.message }, error.status);
  }
  // Deliberately log only the message: request bodies carry user cookies.
  console.error("LeetCode relay error:", error.message);
  return c.json({ success: false, message: "LeetCode 轉送失敗" }, 502);
});

leetcode.get("/question", async (c) => {
  const site = parseSite(c.req.query("site"));
  const slug = parseSlug(c.req.query("slug"));
  const question = await cachedQuestion(site, slug, (promise) =>
    c.executionCtx.waitUntil(promise),
  );
  return c.json({ success: true, result: question });
});

leetcode.post("/whoami", async (c) => {
  const credentials = parseCredentials(await readBody(c.req.raw));
  const data = await graphql(
    credentials.site,
    "query { userStatus { isSignedIn username } }",
    {},
    `${HOSTS[credentials.site]}/`,
    credentials,
  );
  const status = data.userStatus;
  if (!isRecord(status) || status.isSignedIn !== true) {
    throw new RelayError("這組 cookie 沒有登入狀態，請重新複製", 401);
  }
  return c.json({
    success: true,
    result: {
      username: typeof status.username === "string" ? status.username : "",
    },
  });
});

async function startJudge(
  body: Record<string, unknown>,
  kind: "run" | "submit",
  waitUntil: (promise: Promise<unknown>) => void,
) {
  const credentials = parseCredentials(body);
  const slug = parseSlug(body.slug);
  const { lang, code } = parseCode(body);
  const { site } = credentials;
  const question = await cachedQuestion(site, slug, waitUntil);
  const referer = `${HOSTS[site]}/problems/${slug}/`;
  const payload: Record<string, unknown> = {
    lang,
    question_id: question.questionId,
    typed_code: code,
  };
  if (kind === "run") {
    const input = body.input;
    if (typeof input !== "string" || input.length > MAX_INPUT_LENGTH) {
      throw new RelayError("測資格式不正確或太長", 400);
    }
    payload.data_input = input;
  }
  const data = await upstreamJson(
    `${HOSTS[site]}/problems/${slug}/${kind === "run" ? "interpret_solution" : "submit"}/`,
    {
      method: "POST",
      headers: headersFor(site, referer, credentials),
      body: JSON.stringify(payload),
    },
  );
  const id = isRecord(data)
    ? kind === "run"
      ? data.interpret_id
      : data.submission_id
    : undefined;
  if (typeof id !== "string" && typeof id !== "number") {
    throw new RelayError("LeetCode 沒有回傳評測編號", 502);
  }
  return String(id);
}

leetcode.post("/run", async (c) => {
  const id = await startJudge(await readBody(c.req.raw), "run", (promise) =>
    c.executionCtx.waitUntil(promise),
  );
  return c.json({ success: true, result: { id } });
});

leetcode.post("/submit", async (c) => {
  const id = await startJudge(await readBody(c.req.raw), "submit", (promise) =>
    c.executionCtx.waitUntil(promise),
  );
  return c.json({ success: true, result: { id } });
});

/** Fields of LeetCode's check response the workspace shows. */
const CHECK_FIELDS = [
  "state",
  "status_code",
  "status_msg",
  "run_success",
  "status_runtime",
  "status_memory",
  "runtime_percentile",
  "memory_percentile",
  "total_correct",
  "total_testcases",
  "compile_error",
  "full_compile_error",
  "runtime_error",
  "full_runtime_error",
  "last_testcase",
  "expected_output",
  "code_output",
  "std_output",
  "code_answer",
  "expected_code_answer",
  "std_output_list",
  "correct_answer",
  "compare_result",
] as const;

leetcode.post("/check", async (c) => {
  const body = await readBody(c.req.raw);
  const credentials = parseCredentials(body);
  const { id } = body;
  if (typeof id !== "string" || !CHECK_ID_RE.test(id)) {
    throw new RelayError("評測編號格式不正確", 400);
  }
  const slug = parseSlug(body.slug);
  const data = await upstreamJson(
    `${HOSTS[credentials.site]}/submissions/detail/${id}/check/`,
    {
      method: "GET",
      headers: headersFor(
        credentials.site,
        `${HOSTS[credentials.site]}/problems/${slug}/`,
        credentials,
      ),
    },
  );
  if (!isRecord(data)) throw new RelayError("評測結果格式不正確", 502);
  const result: Record<string, unknown> = {};
  for (const field of CHECK_FIELDS) {
    if (field in data) result[field] = data[field];
  }
  return c.json({ success: true, result });
});
