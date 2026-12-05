"use client";

import { useTheme } from "next-themes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * LeetCode statement HTML rendered in a sandboxed iframe: no scripts run, and
 * the page's styles cannot leak in either direction. The frame grows to its
 * content so the surrounding panel does the scrolling.
 */
export function ProblemStatement({ html }: { html: string }) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(240);
  const { resolvedTheme } = useTheme();

  const srcDoc = useMemo(() => {
    const css = getComputedStyle(document.documentElement);
    const color = (name: string, fallback: string) =>
      css.getPropertyValue(name).trim() || fallback;
    const foreground = color("--foreground", "#17212b");
    const muted = color("--muted", "#eef2f5");
    const border = color("--border", "#d8dee4");
    const primary = color("--primary", "#0c7183");
    return `<!doctype html><html><head><meta charset="utf-8"><base target="_blank">
<style>
  html, body { margin: 0; padding: 0; background: transparent; overflow: hidden; }
  body {
    color: ${foreground};
    font: 14px/1.7 "Noto Sans TC", system-ui, -apple-system, "Segoe UI", sans-serif;
    overflow-wrap: anywhere;
  }
  p { margin: 0 0 0.75em; }
  a { color: ${primary}; }
  img { max-width: 100%; height: auto; }
  code {
    font-family: "Ubuntu Mono", ui-monospace, monospace;
    background: ${muted};
    border-radius: 4px;
    padding: 0.1em 0.35em;
    font-size: 0.95em;
  }
  pre {
    background: ${muted};
    border: 1px solid ${border};
    border-radius: 8px;
    padding: 0.75em 1em;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-family: "Ubuntu Mono", ui-monospace, monospace;
  }
  pre code { background: none; padding: 0; }
  table { width: 100%; table-layout: fixed; border-collapse: collapse; }
  td, th { border: 1px solid ${border}; padding: 4px 6px; overflow-wrap: anywhere; }
  ul, ol { padding-left: 1.4em; }
</style></head><body>${html}</body></html>`;
    // Recompute colors when the theme flips.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, resolvedTheme]);

  const measure = useCallback(() => {
    const doc = frameRef.current?.contentDocument;
    if (doc?.body) setHeight(doc.body.scrollHeight + 8);
  }, []);

  // Width changes (panel resize, rotation) reflow the text.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [measure]);

  return (
    <iframe
      ref={frameRef}
      title="題目敘述"
      srcDoc={srcDoc}
      // allow-same-origin lets the parent measure height; scripts stay off.
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      onLoad={() => {
        measure();
        const images = frameRef.current?.contentDocument?.images ?? [];
        for (const image of Array.from(images)) {
          image.addEventListener("load", measure);
        }
      }}
      className="block w-full border-0"
      style={{ height }}
    />
  );
}
