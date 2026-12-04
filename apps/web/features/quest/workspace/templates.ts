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

export function templateFor(language: string) {
  return TEMPLATES[language] ?? "";
}

/** True when the code is empty or still the untouched starter for any language. */
export function isUntouched(code: string) {
  const trimmed = code.trim();
  return (
    trimmed.length === 0 ||
    Object.values(TEMPLATES).some((template) => template.trim() === trimmed)
  );
}
