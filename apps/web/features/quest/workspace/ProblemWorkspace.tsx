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
import { getLeetCodeProblemUrl } from "@/utils/leetcodeLinks";
import * as DialogPrimitive from "@radix-ui/react-dialog";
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
  Plus,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { SOLVED_KEY, type QuestProblem } from "../engine";
import { useQuestStore } from "../store";
import { CodeMirrorEditor } from "./CodeMirrorEditor";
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

const SAVE_DELAY_MS = 600;

function createId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `sol-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function newDraft(language: string): ProblemSolution {
  return { id: createId(), title: "", code: templateFor(language), language };
}

/** Full-screen solving workspace: problem info on one side, editor on the other. */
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
  const { setStatus, clearStatus } = useProblemProgress();
  const { solutions, setSolutions } = useProblemSolutions(problem.id);

  const [drafts, setDrafts] = useState<ProblemSolution[]>(() =>
    solutions && solutions.length > 0
      ? solutions.map((solution) => ({ ...solution }))
      : [newDraft(preferredLanguage)],
  );
  const [activeId, setActiveId] = useState(() => drafts[0]!.id);
  const [saveState, setSaveState] = useState<"idle" | "pending" | "saved">(
    "idle",
  );

  const active = drafts.find((draft) => draft.id === activeId) ?? drafts[0]!;
  const problemUrl = getLeetCodeProblemUrl(problem.slug, linkLanguage);
  const index = target.problems.findIndex((p) => p.id === problem.id);
  const prev = target.problems[index - 1];
  const next = target.problems[index + 1];

  // Debounced autosave into the synced per-problem solutions store. Starter
  // templates nobody touched are not worth saving.
  const pendingRef = useRef<ProblemSolution[] | null>(null);
  const setSolutionsRef = useRef(setSolutions);
  useEffect(() => {
    setSolutionsRef.current = setSolutions;
  }, [setSolutions]);
  const persist = useCallback((list: ProblemSolution[]) => {
    setSolutionsRef.current(list.filter((draft) => !isUntouched(draft.code)));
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

  // Leaving the problem (close, next, prev) must not drop the last keystrokes.
  useEffect(
    () => () => {
      if (pendingRef.current) persist(pendingRef.current);
    },
    [persist],
  );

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
              code: isUntouched(draft.code)
                ? templateFor(language)
                : draft.code,
            }
          : draft,
      ),
    );
  };

  const addSolution = () => {
    const draft = newDraft(active.language);
    updateDrafts((list) => [...list, draft]);
    setActiveId(draft.id);
  };

  const removeActive = () => {
    if (drafts.length === 1) {
      updateDrafts(() => [{ ...active, code: templateFor(active.language) }]);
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

  const copyAndSubmit = async () => {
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

  const isBoss = problem.id === target.bossId;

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
            在這裡撰寫程式碼，完成後複製到 LeetCode 提交。
          </DialogPrimitive.Description>
        </div>
        <a
          href={problemUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border/70 px-2.5 text-sm hover:bg-muted"
          title="在 LeetCode 讀題"
        >
          <BookOpenText className="h-4 w-4" />
          <span className="hidden sm:inline">讀題</span>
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
          title={problem.solved ? "取消 AC 標記" : "提交通過後按這裡"}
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

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden lg:grid lg:grid-cols-[19rem_minmax(0,1fr)] lg:overflow-hidden">
        <section className="flex h-[78dvh] min-h-[22rem] flex-col border-b border-border/60 lg:order-2 lg:h-auto lg:min-h-0 lg:border-b-0">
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
            <div className="ml-auto flex items-center gap-1">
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
                  toast[(await copyCode()) ? "success" : "error"](
                    "已複製程式碼",
                  )
                }
                className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="複製程式碼"
                title="複製程式碼"
              >
                <Copy className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={copyAndSubmit}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-sm"
                style={{ background: theme.gradient }}
              >
                <Send className="h-3.5 w-3.5" />
                複製並前往提交
              </button>
            </div>
          </div>

          <CodeMirrorEditor
            documentKey={`${problem.id}:${active.id}`}
            value={active.code}
            language={active.language}
            onChange={changeCode}
            placeholder="在這裡寫你的解法…"
            className="flex-1"
          />

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/60 bg-card px-3 py-1.5 text-[11px] text-muted-foreground">
            <span>
              {saveState === "pending"
                ? "儲存中…"
                : saveState === "saved"
                  ? "已自動儲存"
                  : "編輯後自動儲存"}
            </span>
            <SyncHint />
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

        <aside className="space-y-4 p-4 lg:order-1 lg:overflow-y-auto lg:border-r lg:border-border/60">
          <ProblemFacts problem={problem} isBoss={isBoss} />
          <HowTo theme={theme} />
          <div className="flex flex-wrap gap-2">
            <ProblemNoteButton problemId={problem.id} title={problem.title} />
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
      </div>
    </>
  );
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

function HowTo({ theme }: { theme: { accent: string } }) {
  const steps = [
    ["讀題", "按上方「讀題」在 LeetCode 開啟題目"],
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
