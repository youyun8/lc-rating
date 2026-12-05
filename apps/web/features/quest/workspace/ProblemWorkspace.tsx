"use client";

import { ProblemNoteButton } from "@/components/common/ProblemNoteButton";
import { ratingInfo } from "@/components/common/RatingCircle";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LC_HOST_EN, LC_HOST_ZH } from "@/config/constants";
import {
  signIn,
  useProblemProgress,
  useProblemSolutions,
  useSyncState,
  type ProblemSolution,
} from "@/features/userData";
import { useGlobalSettingsStore } from "@/hooks/useGlobalSettings";
import { useProblems } from "@/hooks/useProblems";
import { useSolutions } from "@/hooks/useSolutions";
import { useTags } from "@/hooks/useTags";
import { cn } from "@/lib/utils";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpenText,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Copy,
  Crown,
  ExternalLink,
  Link2,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Send,
  SquareTerminal,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { SOLVED_KEY, type QuestProblem } from "../engine";
import { useQuestStore } from "../store";
import { CodeMirrorEditor } from "./CodeMirrorEditor";
import { JudgePanel, type JudgeKind, type JudgeState } from "./JudgePanel";
import { LeetCodeConnectDialog } from "./LeetCodeConnectDialog";
import {
  ACCEPTED_STATUS,
  fetchQuestion,
  LEETCODE_LANG,
  LEETCODE_SITE_LABEL,
  RELAY_AVAILABLE,
  startJudge,
  useLeetCodeAuthStore,
  waitForVerdict,
  type LeetCodeSite,
} from "./leetcodeApi";
import { ProblemStatement } from "./ProblemStatement";
import { isUntouched, templateFor, WORKSPACE_LANGUAGES } from "./templates";

export interface WorkspaceTarget {
  problemId: string;
  /** Problems of the stage the workspace was opened from, for navigation. */
  problems: QuestProblem[];
  /** Stage title shown above the problem title. */
  contextLabel: string;
  bossId: string | null;
}

interface ProblemWorkspaceProps {
  target: WorkspaceTarget | null;
  theme: { accent: string; gradient: string };
  onNavigate: (problemId: string) => void;
  onClose: () => void;
}

type Snippets = Record<string, string> | undefined;

const SAVE_DELAY_MS = 600;

function createId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `sol-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function starter(language: string, snippets: Snippets) {
  return templateFor(language, snippets, LEETCODE_LANG[language]);
}

function newDraft(language: string, snippets: Snippets): ProblemSolution {
  return {
    id: createId(),
    title: "",
    code: starter(language, snippets),
    language,
  };
}

function siteHost(site: LeetCodeSite) {
  return site === "cn" ? LC_HOST_ZH : LC_HOST_EN;
}

/** Full-screen solving workspace: the problem on one side, the editor on the other. */
export default function ProblemWorkspace({
  target,
  theme,
  onNavigate,
  onClose,
}: ProblemWorkspaceProps) {
  const problem = target?.problems.find((p) => p.id === target.problemId);
  return (
    <DialogPrimitive.Root
      open={Boolean(target && problem)}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <DialogPrimitive.Content
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-background font-han outline-none"
          data-quest-workspace
          onOpenAutoFocus={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => {
            // Escape inside the editor closes autocomplete or search, not the page.
            if ((event.target as HTMLElement | null)?.closest(".cm-editor")) {
              event.preventDefault();
            }
          }}
        >
          {target && problem && (
            <WorkspaceBody
              key={problem.id}
              problem={problem}
              target={target}
              theme={theme}
              onNavigate={onNavigate}
              onClose={onClose}
            />
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function WorkspaceBody({
  problem,
  target,
  theme,
  onNavigate,
  onClose,
}: {
  problem: QuestProblem;
  target: WorkspaceTarget;
  theme: { accent: string; gradient: string };
  onNavigate: (problemId: string) => void;
  onClose: () => void;
}) {
  const linkLanguage = useGlobalSettingsStore((state) => state.linkLanguage);
  const preferredLanguage = useQuestStore((state) => state.editorLanguage);
  const setPreferredLanguage = useQuestStore(
    (state) => state.setEditorLanguage,
  );
  const auth = useLeetCodeAuthStore((state) => state.auth);
  const { setStatus, clearStatus } = useProblemProgress();
  const { solutions, setSolutions } = useProblemSolutions(problem.id);

  // A connected account decides the site; otherwise follow the link setting.
  const site: LeetCodeSite =
    auth?.site ?? (linkLanguage === "zh" ? "cn" : "com");
  const problemUrl = `${siteHost(site)}/problems/${problem.slug}/`;

  const question = useQuery({
    queryKey: ["leetcode-question", site, problem.slug],
    queryFn: () => fetchQuestion(site, problem.slug),
    enabled: RELAY_AVAILABLE,
    staleTime: Infinity,
    retry: 1,
  });
  const snippets = question.data?.codeSnippets;
  const snippetsRef = useRef<Snippets>(snippets);
  useEffect(() => {
    snippetsRef.current = snippets;
  }, [snippets]);

  const [drafts, setDrafts] = useState<ProblemSolution[]>(() =>
    solutions && solutions.length > 0
      ? solutions.map((solution) => ({ ...solution }))
      : [newDraft(preferredLanguage, snippets)],
  );
  const [activeId, setActiveId] = useState(() => drafts[0]!.id);
  const [saveState, setSaveState] = useState<"idle" | "pending" | "saved">(
    "idle",
  );
  const [mobilePane, setMobilePane] = useState<"problem" | "code">("problem");
  const [connectOpen, setConnectOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<"input" | "result">("input");
  const [customInput, setCustomInput] = useState<string | null>(null);
  const [judge, setJudge] = useState<JudgeState>({ phase: "idle" });

  const active = drafts.find((draft) => draft.id === activeId) ?? drafts[0]!;
  const testInput =
    customInput ?? question.data?.exampleTestcases.join("\n") ?? "";
  const index = target.problems.findIndex((p) => p.id === problem.id);
  const prev = target.problems[index - 1];
  const next = target.problems[index + 1];
  const isBoss = problem.id === target.bossId;

  // Once LeetCode's official starter code arrives, swap it in for any
  // untouched generic shell. Starters are never saved, so this is not an edit.
  useEffect(() => {
    if (!snippets) return;
    setDrafts((list) => {
      let changed = false;
      const updated = list.map((draft) => {
        const official = snippets[LEETCODE_LANG[draft.language] ?? ""];
        if (
          official &&
          draft.code !== official &&
          isUntouched(draft.code, snippets)
        ) {
          changed = true;
          return { ...draft, code: official };
        }
        return draft;
      });
      return changed ? updated : list;
    });
  }, [snippets]);

  // Debounced autosave into the synced per-problem solutions store. Starter
  // code nobody touched is not worth saving.
  const pendingRef = useRef<ProblemSolution[] | null>(null);
  const setSolutionsRef = useRef(setSolutions);
  useEffect(() => {
    setSolutionsRef.current = setSolutions;
  }, [setSolutions]);
  const persist = useCallback((list: ProblemSolution[]) => {
    setSolutionsRef.current(
      list.filter((draft) => !isUntouched(draft.code, snippetsRef.current)),
    );
    pendingRef.current = null;
  }, []);

  useEffect(() => {
    if (saveState !== "pending") return;
    pendingRef.current = drafts;
    const timer = window.setTimeout(() => {
      persist(drafts);
      setSaveState("saved");
    }, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [drafts, saveState, persist]);

  // Leaving the problem (close, next, prev) must not drop the last keystrokes,
  // and must stop polling for a verdict nobody will see.
  const unmountedRef = useRef(false);
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (pendingRef.current) persist(pendingRef.current);
    };
  }, [persist]);

  const updateDrafts = (
    update: (list: ProblemSolution[]) => ProblemSolution[],
  ) => {
    setDrafts(update);
    setSaveState("pending");
  };

  const changeCode = (code: string) => {
    if (code === active.code) return;
    updateDrafts((list) =>
      list.map((draft) =>
        draft.id === active.id ? { ...draft, code } : draft,
      ),
    );
  };

  const changeLanguage = (language: string) => {
    setPreferredLanguage(language);
    updateDrafts((list) =>
      list.map((draft) =>
        draft.id === active.id
          ? {
              ...draft,
              language,
              code: isUntouched(draft.code, snippets)
                ? starter(language, snippets)
                : draft.code,
            }
          : draft,
      ),
    );
  };

  const addSolution = () => {
    const draft = newDraft(active.language, snippets);
    updateDrafts((list) => [...list, draft]);
    setActiveId(draft.id);
  };

  const removeActive = () => {
    if (drafts.length === 1) {
      updateDrafts(() => [
        { ...active, code: starter(active.language, snippets) },
      ]);
      return;
    }
    const rest = drafts.filter((draft) => draft.id !== active.id);
    updateDrafts(() => rest);
    setActiveId(rest[0]!.id);
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(active.code);
      return true;
    } catch {
      return false;
    }
  };

  const copyAndOpen = async () => {
    // Open first: a popup opened after an await may be blocked.
    window.open(problemUrl, "_blank", "noopener,noreferrer");
    const copied = await copyCode();
    toast[copied ? "success" : "error"](
      copied
        ? "已複製程式碼，到 LeetCode 貼上後提交"
        : "無法存取剪貼簿，請手動複製程式碼",
    );
  };

  const toggleSolved = () => {
    if (problem.solved) {
      clearStatus(problem.id);
    } else {
      setStatus(problem.id, SOLVED_KEY);
      toast.success(`${problem.id}. ${problem.title} 已標記 AC`);
    }
  };

  const runJudge = async (kind: JudgeKind) => {
    if (!auth) {
      setConnectOpen(true);
      return;
    }
    if (judge.phase === "pending") return;
    const input = testInput;
    setMobilePane("code");
    setPanelOpen(true);
    setPanelTab("result");
    setJudge({ phase: "pending", kind });
    try {
      const id = await startJudge(
        kind,
        auth,
        problem.slug,
        active.language,
        active.code,
        kind === "run" ? input : undefined,
      );
      const result = await waitForVerdict(
        auth,
        problem.slug,
        id,
        () => unmountedRef.current,
      );
      if (!result || unmountedRef.current) return;
      setJudge({ phase: "done", kind, result, input });
      if (kind === "submit" && result.status_code === ACCEPTED_STATUS) {
        if (!problem.solved) setStatus(problem.id, SOLVED_KEY);
        toast.success(`Accepted！${problem.id}. ${problem.title} 已記錄 AC`);
      }
    } catch (reason) {
      if (unmountedRef.current) return;
      setJudge({
        phase: "error",
        kind,
        message: reason instanceof Error ? reason.message : String(reason),
      });
    }
  };

  const judging = judge.phase === "pending";

  return (
    <>
      <header className="flex items-center gap-2 border-b border-border/60 bg-card px-2 py-2 sm:px-4">
        <DialogPrimitive.Close
          className="flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="回到地圖"
        >
          <ChevronLeft className="h-5 w-5" />
          <span className="hidden sm:inline">地圖</span>
        </DialogPrimitive.Close>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] text-muted-foreground">
            {target.contextLabel} · 第 {index + 1}/{target.problems.length} 題
          </p>
          <DialogPrimitive.Title className="truncate text-sm font-bold sm:text-base">
            <span className="font-num text-muted-foreground">
              {problem.id}.
            </span>{" "}
            {problem.title}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            閱讀題目、撰寫程式碼，並執行或提交到 LeetCode。
          </DialogPrimitive.Description>
        </div>
        <a
          href={problemUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border/70 px-2.5 text-sm hover:bg-muted"
          title="在 LeetCode 開啟"
        >
          <ExternalLink className="h-4 w-4" />
          <span className="hidden sm:inline">LeetCode</span>
        </a>
        <button
          type="button"
          onClick={toggleSolved}
          className={cn(
            "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-bold transition-colors",
            problem.solved
              ? "bg-success text-white"
              : "border border-success/60 text-success hover:bg-success/10",
          )}
          title={problem.solved ? "取消 AC 標記" : "在 LeetCode AC 後按這裡"}
        >
          <Check className="h-4 w-4" strokeWidth={3} />
          <span className="hidden sm:inline">
            {problem.solved ? "已 AC" : "我 AC 了"}
          </span>
        </button>
        <DialogPrimitive.Close
          className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:flex"
          aria-label="關閉"
        >
          <X className="h-5 w-5" />
        </DialogPrimitive.Close>
      </header>

      {/* Phones show one pane at a time; large screens show both side by side. */}
      <div className="grid grid-cols-2 gap-1 border-b border-border/60 bg-card p-1 lg:hidden">
        {(
          [
            ["problem", "題目"],
            ["code", "程式碼"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setMobilePane(value)}
            aria-pressed={mobilePane === value}
            className={cn(
              "rounded-md py-1.5 text-sm font-medium",
              mobilePane === value
                ? "bg-foreground text-background"
                : "text-muted-foreground",
            )}
          >
            {label}
            {value === "code" && judging && (
              <Loader2 className="ml-1 inline h-3.5 w-3.5 animate-spin" />
            )}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(22rem,2fr)_minmax(0,3fr)]">
        <aside
          className={cn(
            "min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-4 lg:block lg:border-r lg:border-border/60",
            mobilePane === "problem" ? "block" : "hidden",
          )}
        >
          <ProblemFacts problem={problem} isBoss={isBoss} />
          <StatementSection
            loading={RELAY_AVAILABLE && question.isPending}
            error={question.error}
            content={question.data?.content}
            problemUrl={problemUrl}
          />
          <HowTo theme={theme} connected={Boolean(auth)} />
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <ProblemNoteButton problemId={problem.id} title={problem.title} />
            題目筆記
          </div>
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              本關題目
            </p>
            <ul className="space-y-0.5">
              {target.problems.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onNavigate(item.id)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm",
                      item.id === problem.id
                        ? "bg-muted font-semibold"
                        : "hover:bg-muted/60",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                        item.solved
                          ? "border-success bg-success text-white"
                          : "border-border",
                      )}
                    >
                      {item.solved && (
                        <Check className="h-2.5 w-2.5" strokeWidth={4} />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-num text-muted-foreground">
                        {item.id}.
                      </span>{" "}
                      {item.title}
                    </span>
                    {item.id === target.bossId && (
                      <Crown className="h-3.5 w-3.5 shrink-0 text-gold" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-lg border border-border/70 py-2 text-sm hover:bg-muted lg:hidden"
          >
            回到地圖
          </button>
        </aside>

        <section
          className={cn(
            "min-h-0 flex-1 flex-col lg:flex",
            mobilePane === "code" ? "flex" : "hidden",
          )}
        >
          <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-card px-3 py-2">
            <div className="flex flex-wrap items-center gap-1">
              {drafts.map((draft, i) => (
                <button
                  key={draft.id}
                  type="button"
                  onClick={() => setActiveId(draft.id)}
                  className={cn(
                    "rounded-md px-2 py-1 text-xs font-medium",
                    draft.id === active.id
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  {draft.title || `解法 ${i + 1}`}
                </button>
              ))}
              <button
                type="button"
                onClick={addSolution}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="新增解法"
                title="新增解法"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <Select value={active.language} onValueChange={changeLanguage}>
              <SelectTrigger
                className="h-8 w-[7.5rem] text-xs"
                aria-label="程式語言"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {WORKSPACE_LANGUAGES.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={removeActive}
                className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={drafts.length > 1 ? "刪除這個解法" : "重設為模板"}
                title={drafts.length > 1 ? "刪除這個解法" : "重設為模板"}
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={async () =>
                  (await copyCode())
                    ? toast.success("已複製程式碼")
                    : toast.error("無法存取剪貼簿")
                }
                className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="複製程式碼"
                title="複製程式碼"
              >
                <Copy className="h-4 w-4" />
              </button>
              {RELAY_AVAILABLE && (
                <button
                  type="button"
                  onClick={() => {
                    setPanelOpen((open) => !open || panelTab !== "input");
                    setPanelTab("input");
                  }}
                  className={cn(
                    "rounded-md p-1.5 hover:bg-muted hover:text-foreground",
                    panelOpen ? "text-foreground" : "text-muted-foreground",
                  )}
                  aria-label="測資與結果"
                  title="測資與結果"
                >
                  <SquareTerminal className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="ml-auto flex items-center gap-1.5">
              {RELAY_AVAILABLE && auth ? (
                <>
                  <button
                    type="button"
                    disabled={judging}
                    onClick={() => runJudge("run")}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 px-3 py-1.5 text-xs font-bold hover:bg-muted disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    執行
                  </button>
                  <button
                    type="button"
                    disabled={judging}
                    onClick={() => runJudge("submit")}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-sm disabled:opacity-50"
                    style={{ background: theme.gradient }}
                  >
                    {judging ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    提交
                  </button>
                </>
              ) : (
                <>
                  {RELAY_AVAILABLE && (
                    <button
                      type="button"
                      onClick={() => setConnectOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 px-3 py-1.5 text-xs font-bold hover:bg-muted"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      連結 LeetCode 直接提交
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={copyAndOpen}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-sm"
                    style={{ background: theme.gradient }}
                  >
                    <Send className="h-3.5 w-3.5" />
                    複製並前往提交
                  </button>
                </>
              )}
            </div>
          </div>

          <CodeMirrorEditor
            documentKey={`${problem.id}:${active.id}`}
            value={active.code}
            language={active.language}
            onChange={changeCode}
            placeholder="在這裡寫你的解法…"
            className="min-h-[10rem] flex-1"
          />

          {panelOpen && (
            <JudgePanel
              tab={panelTab}
              onTabChange={setPanelTab}
              input={testInput}
              onInputChange={setCustomInput}
              state={judge}
            />
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 bg-card px-3 py-1.5 text-[11px] text-muted-foreground">
            <span>
              {saveState === "pending"
                ? "儲存中…"
                : saveState === "saved"
                  ? "已自動儲存"
                  : "編輯後自動儲存"}
            </span>
            <SyncHint />
            {RELAY_AVAILABLE && (
              <button
                type="button"
                onClick={() => setConnectOpen(true)}
                className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
              >
                <Link2 className="h-3 w-3" />
                {auth
                  ? `LeetCode：${auth.username || "已連結"} · ${LEETCODE_SITE_LABEL[auth.site]}`
                  : "未連結 LeetCode"}
              </button>
            )}
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                disabled={!prev}
                onClick={() => prev && onNavigate(prev.id)}
                className="inline-flex items-center rounded-md px-1.5 py-1 hover:bg-muted hover:text-foreground disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                上一題
              </button>
              <button
                type="button"
                disabled={!next}
                onClick={() => next && onNavigate(next.id)}
                className="inline-flex items-center rounded-md px-1.5 py-1 hover:bg-muted hover:text-foreground disabled:opacity-40"
              >
                下一題
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>
      </div>

      {RELAY_AVAILABLE && (
        <LeetCodeConnectDialog
          open={connectOpen}
          onOpenChange={setConnectOpen}
          defaultSite={site}
        />
      )}
    </>
  );
}

function StatementSection({
  loading,
  error,
  content,
  problemUrl,
}: {
  loading: boolean;
  error: Error | null;
  content: string | null | undefined;
  problemUrl: string;
}) {
  const fallback = (message: string) => (
    <div className="rounded-xl border border-dashed border-border/80 p-4 text-sm text-muted-foreground">
      <p>{message}</p>
      <a
        href={problemUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 inline-flex items-center gap-1 font-medium text-primary hover:underline"
      >
        <BookOpenText className="h-4 w-4" />到 LeetCode 讀題
      </a>
    </div>
  );
  if (!RELAY_AVAILABLE)
    return fallback("這個部署沒有設定後端，請到 LeetCode 讀題。");
  if (loading) {
    return (
      <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        載入題目中…
      </p>
    );
  }
  if (error) return fallback(`無法載入題目敘述：${error.message}`);
  if (!content) return fallback("這是會員題，題目敘述只能在 LeetCode 上看。");
  return <ProblemStatement html={content} />;
}

function ProblemFacts({
  problem,
  isBoss,
}: {
  problem: QuestProblem;
  isBoss: boolean;
}) {
  const tagLanguage = useGlobalSettingsStore((state) => state.tagLanguage);
  const linkLanguage = useGlobalSettingsStore((state) => state.linkLanguage);
  const { problemMap } = useProblems();
  const { tagMap } = useTags();
  const { solutionMap } = useSolutions();
  const meta = problemMap?.[problem.id];
  const tags = (meta?.tagIds ?? [])
    .map((id) => tagMap?.[id])
    .filter((tag) => tag !== undefined);
  const solution = meta ? solutionMap?.[meta._hash] : undefined;
  const host = linkLanguage === "zh" ? LC_HOST_ZH : LC_HOST_EN;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {problem.rating !== null && (
          <span
            className="font-num rounded-full bg-muted px-2 py-0.5 font-semibold"
            style={{ color: ratingInfo(problem.rating).color }}
          >
            分數 {Math.round(problem.rating)}
          </span>
        )}
        {isBoss && (
          <span className="inline-flex items-center gap-0.5 rounded-full bg-gold-soft px-2 py-0.5 font-semibold text-gold-ink">
            <Crown className="h-3 w-3" />
            魔王 +200 XP
          </span>
        )}
        {problem.isPremium && (
          <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
            會員題
          </span>
        )}
      </div>
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {tags.map((tag) => (
            <span
              key={tag.id}
              className="rounded-md border border-border/70 px-1.5 py-0.5 text-[11px] text-muted-foreground"
            >
              {tag[tagLanguage]}
            </span>
          ))}
        </div>
      )}
      {solution && (
        <a
          href={`${host}/problems/${problem.slug}/solution/${solution.titleSlug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-start gap-1 text-xs text-primary hover:underline"
        >
          <span>題解：{solution.title}</span>
          <ExternalLink className="mt-0.5 h-3 w-3 shrink-0" />
        </a>
      )}
    </div>
  );
}

function HowTo({
  theme,
  connected,
}: {
  theme: { accent: string };
  connected: boolean;
}) {
  const steps = connected
    ? [
        ["讀題", "題目敘述就在這裡；也可以到 LeetCode 看"],
        ["寫程式", "在編輯器寫解法，會自動存檔"],
        ["執行", "按「執行」用測資試跑，測資可以自己改"],
        ["提交", "按「提交」送評測，Accepted 會自動記錄 AC"],
      ]
    : [
        ["讀題", "題目敘述就在這裡；也可以到 LeetCode 看"],
        ["寫程式", "在編輯器寫解法，會自動存檔"],
        ["提交", "按「複製並前往提交」，到 LeetCode 貼上送出"],
        ["回報", "AC 後按「我 AC 了」，拿星星與經驗值"],
      ];
  return (
    <ol className="space-y-2 rounded-xl border border-border/70 bg-card p-3">
      {steps.map(([title, body], i) => (
        <li key={title} className="flex gap-2.5 text-xs">
          <span
            className="font-num flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
            style={{ background: theme.accent }}
          >
            {i + 1}
          </span>
          <span className="leading-5">
            <strong className="text-foreground">{title}</strong>
            <span className="text-muted-foreground">：{body}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function SyncHint() {
  const { isConfigured, status, account } = useSyncState();
  if (!isConfigured) return null;
  if (status === "synced") {
    return (
      <span className="inline-flex items-center gap-1">
        <Cloud className="h-3 w-3" />
        {account ? `${account} · ` : ""}會同步到雲端
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => signIn()}
      className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
    >
      <CloudOff className="h-3 w-3" />
      只存在這台裝置 · 登入 GitHub 同步
    </button>
  );
}
