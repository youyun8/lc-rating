/** Indented blank line where the cursor lands; explicit so formatters keep it. */
const BODY = "    ";

/**
 * Starter code per language. LeetCode's own snippets are not reachable from a
 * static site (CORS), so these are generic shells the user fills in.
 */
const TEMPLATES: Record<string, string> = {
  cpp: `class Solution {
public:
${BODY}
};
`,
  c: ``,
  python: `class Solution:
    def solve(self):
        pass
`,
  java: `class Solution {
${BODY}
}
`,
  javascript: `/**
 * @return {any}
 */
var solve = function () {
${BODY}
};
`,
  typescript: `function solve(): void {
${BODY}
}
`,
  go: `func solve() {
${BODY}
}
`,
  rust: `impl Solution {
${BODY}
}
`,
  csharp: `public class Solution {
${BODY}
}
`,
  kotlin: `class Solution {
${BODY}
}
`,
};

/** Languages the workspace offers, in menu order. */
export const WORKSPACE_LANGUAGES = [
  { value: "cpp", label: "C++" },
  { value: "python", label: "Python" },
  { value: "java", label: "Java" },
  { value: "javascript", label: "JavaScript" },
  { value: "typescript", label: "TypeScript" },
  { value: "go", label: "Go" },
  { value: "rust", label: "Rust" },
  { value: "c", label: "C" },
  { value: "csharp", label: "C#" },
  { value: "kotlin", label: "Kotlin" },
] as const;

/**
 * Starter code: LeetCode's official snippet when the relay fetched one
 * (keyed by LeetCode language slug), else the generic shell above.
 */
export function templateFor(
  language: string,
  snippets?: Record<string, string>,
  leetcodeLang?: string,
) {
  const official = leetcodeLang ? snippets?.[leetcodeLang] : undefined;
  return official ?? TEMPLATES[language] ?? "";
}

/**
 * True when the code is empty or still an untouched starter: a generic shell
 * or one of LeetCode's official snippets.
 */
export function isUntouched(code: string, snippets?: Record<string, string>) {
  const trimmed = code.trim();
  return (
    trimmed.length === 0 ||
    [...Object.values(TEMPLATES), ...Object.values(snippets ?? {})].some(
      (template) => template.trim() === trimmed,
    )
  );
}
