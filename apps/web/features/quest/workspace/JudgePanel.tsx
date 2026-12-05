"use client";

import { cn } from "@/lib/utils";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import type { ReactNode } from "react";

import { ACCEPTED_STATUS, type JudgeResult } from "./leetcodeApi";

export type JudgeKind = "run" | "submit";

export type JudgeState =
  | { phase: "idle" }
  | { phase: "pending"; kind: JudgeKind }
  | { phase: "done"; kind: JudgeKind; result: JudgeResult; input: string }
  | { phase: "error"; kind: JudgeKind; message: string };

interface JudgePanelProps {
  tab: "input" | "result";
  onTabChange: (tab: "input" | "result") => void;
  input: string;
  onInputChange: (value: string) => void;
  state: JudgeState;
}

/** Custom test input and the latest verdict, under the editor. */
export function JudgePanel({
  tab,
  onTabChange,
  input,
  onInputChange,
  state,
}: JudgePanelProps) {
  return (
    <div className="flex max-h-[45%] min-h-[9rem] shrink-0 flex-col border-t border-border/60 bg-card">
      <div className="flex items-center gap-1 border-b border-border/60 px-2 py-1">
        {(
          [
            ["input", "測資"],
            ["result", "結果"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => onTabChange(value)}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium",
              tab === value
                ? "bg-muted text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
            {value === "result" && state.phase === "pending" && (
              <Loader2 className="ml-1 inline h-3 w-3 animate-spin" />
            )}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3">
        {tab === "input" ? (
          <div className="space-y-1.5">
            <p className="text-[11px] text-muted-foreground">
              每行一個參數，按 LeetCode 的格式；「執行」會用這些測資跑。
            </p>
            <textarea
              value={input}
              onChange={(event) => onInputChange(event.target.value)}
              spellCheck={false}
              rows={5}
              className="font-num w-full resize-y rounded-lg border border-border/70 bg-background p-2 text-xs leading-relaxed outline-none [overflow-wrap:anywhere] focus:border-primary/60"
              style={{ whiteSpace: "pre-wrap" }}
            />
          </div>
        ) : (
          <JudgeResultView state={state} />
        )}
      </div>
    </div>
  );
}

function Block({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-[11px] font-semibold text-muted-foreground">{label}</p>
      <pre className="font-num rounded-lg bg-muted/60 p-2 text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
        {children}
      </pre>
    </div>
  );
}

function asText(value: string | string[] | undefined) {
  return Array.isArray(value) ? value.join("\n") : (value ?? "");
}

function JudgeResultView({ state }: { state: JudgeState }) {
  if (state.phase === "idle") {
    return (
      <p className="text-xs text-muted-foreground">
        按「執行」用測資試跑，或按「提交」送出評測，結果會顯示在這裡。
      </p>
    );
  }
  if (state.phase === "pending") {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {state.kind === "run" ? "執行中…" : "評測中…"}
      </p>
    );
  }
  if (state.phase === "error") {
    return (
      <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
        {state.message}
      </p>
    );
  }

  const { result, kind } = state;
  const compileError = result.full_compile_error || result.compile_error;
  const runtimeError = result.full_runtime_error || result.runtime_error;
  // A run's status_msg is "Accepted" when the code ran, even if answers differ.
  const answers = result.code_answer ?? [];
  const expected = result.expected_code_answer ?? [];
  const runPassed =
    kind === "run" &&
    result.status_code === ACCEPTED_STATUS &&
    (result.correct_answer ??
      answers.every((answer, i) => answer === expected[i]));
  const accepted =
    kind === "submit" ? result.status_code === ACCEPTED_STATUS : runPassed;
  const title =
    kind === "run" && result.status_code === ACCEPTED_STATUS
      ? runPassed
        ? "測資全部通過"
        : "答案不符"
      : (result.status_msg ?? "未知結果");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p
          className={cn(
            "flex items-center gap-1.5 text-base font-bold",
            accepted ? "text-success" : "text-danger",
          )}
        >
          {accepted ? (
            <CheckCircle2 className="h-5 w-5" />
          ) : (
            <XCircle className="h-5 w-5" />
          )}
          {title}
        </p>
        {typeof result.total_testcases === "number" &&
          result.total_testcases > 0 && (
            <span className="font-num text-xs text-muted-foreground">
              {result.total_correct ?? 0}/{result.total_testcases} 筆測資通過
            </span>
          )}
      </div>

      {kind === "submit" && accepted && (
        <div className="font-num flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {result.status_runtime && (
            <span>
              執行時間 {result.status_runtime}
              {typeof result.runtime_percentile === "number" &&
                ` · 擊敗 ${result.runtime_percentile.toFixed(1)}%`}
            </span>
          )}
          {result.status_memory && (
            <span>
              記憶體 {result.status_memory}
              {typeof result.memory_percentile === "number" &&
                ` · 擊敗 ${result.memory_percentile.toFixed(1)}%`}
            </span>
          )}
        </div>
      )}

      {compileError && <Block label="編譯錯誤">{compileError}</Block>}
      {runtimeError && <Block label="執行錯誤">{runtimeError}</Block>}

      {kind === "submit" && !accepted && result.last_testcase && (
        <>
          <Block label="未通過的測資">{result.last_testcase}</Block>
          {result.code_output !== undefined && (
            <Block label="你的輸出">{asText(result.code_output)}</Block>
          )}
          {result.expected_output !== undefined && (
            <Block label="預期輸出">{result.expected_output}</Block>
          )}
          {result.std_output && (
            <Block label="stdout">{result.std_output}</Block>
          )}
        </>
      )}

      {kind === "run" && !compileError && answers.length > 0 && (
        <>
          <Block label="輸入">{state.input}</Block>
          {answers.map((answer, i) => {
            const ok = answer === expected[i];
            return (
              <div
                key={i}
                className={cn(
                  "space-y-2 rounded-lg border p-2",
                  ok ? "border-success/40" : "border-danger/40",
                )}
              >
                <p
                  className={cn(
                    "text-xs font-semibold",
                    ok ? "text-success" : "text-danger",
                  )}
                >
                  測資 {i + 1} {ok ? "✓" : "✗"}
                </p>
                <Block label="你的輸出">{answer}</Block>
                {expected[i] !== undefined && (
                  <Block label="預期輸出">{expected[i]}</Block>
                )}
                {result.std_output_list?.[i] && (
                  <Block label="stdout">{result.std_output_list[i]}</Block>
                )}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
