"use client";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { AlertTriangle, Loader2, LogOut, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import {
  cleanCookieValue,
  LEETCODE_SITE_LABEL,
  useLeetCodeAuthStore,
  verifyLeetCodeAuth,
  type LeetCodeSite,
} from "./leetcodeApi";

interface LeetCodeConnectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultSite: LeetCodeSite;
}

const RISKS = [
  "這組 cookie 等同你 LeetCode 帳號的登入權限：任何拿到它的人都能以你的身分操作帳號。",
  "它只存在這個瀏覽器的 localStorage，不會跟著 GitHub 雲端同步，也不會寫進備份檔。",
  "每次執行或提交時，它會隨請求經過本站後端（Cloudflare Worker）轉送到 LeetCode；後端不儲存、不記錄它。",
  "這不是 LeetCode 官方開放的 API，屬於服務條款的灰色地帶；可能被防機器人機制擋下，也可能隨時失效。",
  "請勿在共用電腦上使用。用完可以按「中斷連結」清除；在 LeetCode 登出也會讓這組 cookie 失效。",
];

/** Connect (or disconnect) the user's LeetCode account by pasting its cookies. */
export function LeetCodeConnectDialog({
  open,
  onOpenChange,
  defaultSite,
}: LeetCodeConnectDialogProps) {
  const auth = useLeetCodeAuthStore((state) => state.auth);
  const setAuth = useLeetCodeAuthStore((state) => state.setAuth);
  const clearAuth = useLeetCodeAuthStore((state) => state.clearAuth);
  const [site, setSite] = useState<LeetCodeSite>(auth?.site ?? defaultSite);
  const [session, setSession] = useState("");
  const [csrf, setCsrf] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const host = LEETCODE_SITE_LABEL[site];
  const canSubmit = acknowledged && session.trim() && csrf.trim() && !verifying;

  const connect = async () => {
    const cleanSession = cleanCookieValue(session, "LEETCODE_SESSION");
    const cleanCsrf = cleanCookieValue(csrf, "csrftoken");
    setVerifying(true);
    setError(null);
    try {
      const username = await verifyLeetCodeAuth(site, cleanSession, cleanCsrf);
      setAuth({ site, session: cleanSession, csrf: cleanCsrf, username });
      setSession("");
      setCsrf("");
      toast.success(`已連結 ${host}：${username}`);
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setVerifying(false);
    }
  };

  const disconnect = () => {
    clearAuth();
    toast.success("已中斷連結，這台裝置上的 LeetCode cookie 已清除");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto font-han sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>連結 LeetCode 帳號</DialogTitle>
          <DialogDescription>
            連結後可以在這裡直接執行測資、提交程式碼並看到評測結果，AC
            會自動記錄。
          </DialogDescription>
        </DialogHeader>

        {auth && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-success/40 bg-success/10 p-3 text-sm">
            <ShieldCheck className="h-5 w-5 shrink-0 text-success" />
            <span className="min-w-0 flex-1">
              已連結 <strong>{auth.username || "（未知帳號）"}</strong> ·{" "}
              {LEETCODE_SITE_LABEL[auth.site]}
            </span>
            <Button variant="outline" size="sm" onClick={disconnect}>
              <LogOut className="h-4 w-4" />
              中斷連結
            </Button>
          </div>
        )}

        <div className="rounded-xl border border-warning/50 bg-warning/10 p-3 text-sm">
          <p className="mb-2 flex items-center gap-1.5 font-bold">
            <AlertTriangle className="h-4 w-4 text-warning" />
            使用前請先了解風險
          </p>
          <ul className="list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-muted-foreground">
            {RISKS.map((risk) => (
              <li key={risk}>{risk}</li>
            ))}
          </ul>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-semibold">
            {auth ? "換一組帳號或更新 cookie" : "要連結的網站"}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {(["com", "cn"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setSite(option)}
                aria-pressed={site === option}
                className={cn(
                  "rounded-lg border px-3 py-2 text-sm font-medium",
                  site === option
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border/70 hover:bg-muted",
                )}
              >
                {LEETCODE_SITE_LABEL[option]}
              </button>
            ))}
          </div>
        </div>

        <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-muted-foreground">
          <li>在這個瀏覽器登入 {host}。</li>
          <li>
            在 {host} 的頁面按 F12 開啟開發者工具 → Application（應用程式）→
            Cookies → https://{host}。
          </li>
          <li>
            分別複製 <code className="font-num">LEETCODE_SESSION</code> 和{" "}
            <code className="font-num">csrftoken</code> 的 Value，貼到下面。
          </li>
        </ol>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="lc-session">LEETCODE_SESSION</Label>
            <Input
              id="lc-session"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={session}
              onChange={(event) => setSession(event.target.value)}
              placeholder="eyJ0eXAiOiJKV1Qi…"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lc-csrf">csrftoken</Label>
            <Input
              id="lc-csrf"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={csrf}
              onChange={(event) => setCsrf(event.target.value)}
            />
          </div>
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <Checkbox
              checked={acknowledged}
              onCheckedChange={(checked) => setAcknowledged(checked === true)}
              className="mt-0.5"
            />
            我了解上述風險，並同意把 cookie 存在這個瀏覽器
          </label>
          {error && (
            <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button onClick={connect} disabled={!canSubmit}>
            {verifying && <Loader2 className="h-4 w-4 animate-spin" />}
            驗證並連結
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
