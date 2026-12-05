"use client";

import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { cpp } from "@codemirror/lang-cpp";
import { go } from "@codemirror/lang-go";
import { java } from "@codemirror/lang-java";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import {
  bracketMatching,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  placeholder as placeholderExtension,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

/** Language support per stored solution language; others edit as plain text. */
function languageExtension(language: string): Extension {
  switch (language) {
    case "cpp":
    case "c":
      return cpp();
    case "python":
      return python();
    case "java":
    case "kotlin":
    case "csharp":
      return java();
    case "javascript":
      return javascript();
    case "typescript":
      return javascript({ typescript: true });
    case "go":
      return go();
    case "rust":
      return rust();
    default:
      return [];
  }
}

/*
 * Code panels on this site stay dark in both themes (see app/hl.css), so the
 * editor uses the same GitHub Dark palette instead of following the page.
 */
const githubDark = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.controlKeyword], color: "#ff7b72" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "#ffa657" },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: "#d2a8ff",
  },
  { tag: [tags.definition(tags.variableName)], color: "#ffa657" },
  {
    tag: [tags.number, tags.bool, tags.null, tags.atom, tags.operator],
    color: "#79c0ff",
  },
  { tag: [tags.string, tags.special(tags.string)], color: "#a5d6ff" },
  { tag: [tags.processingInstruction, tags.meta], color: "#ff7b72" },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment],
    color: "#8b949e",
    fontStyle: "italic",
  },
  { tag: tags.propertyName, color: "#79c0ff" },
  { tag: tags.invalid, color: "#f85149" },
]);

const editorTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      color: "#c9d1d9",
      backgroundColor: "#0d1117",
      fontSize: "14px",
    },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": {
      fontFamily: "var(--font-code)",
      lineHeight: "1.6",
      overflowX: "hidden",
    },
    ".cm-content": { caretColor: "#e6edf3", padding: "12px 0" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "#e6edf3" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
      { backgroundColor: "#264f78" },
    ".cm-activeLine": { backgroundColor: "#161b2280" },
    ".cm-gutters": {
      backgroundColor: "#0d1117",
      color: "#6e7681",
      border: "none",
      borderRight: "1px solid #21262d",
    },
    ".cm-activeLineGutter": { backgroundColor: "#161b22", color: "#c9d1d9" },
    ".cm-matchingBracket": {
      backgroundColor: "#3fb95033",
      outline: "1px solid #3fb95066",
    },
    ".cm-selectionMatch": { backgroundColor: "#3fb95026" },
    ".cm-placeholder": { color: "#6e7681" },
    ".cm-tooltip": {
      backgroundColor: "#161b22",
      border: "1px solid #30363d",
      color: "#c9d1d9",
    },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
      backgroundColor: "#1f6feb",
      color: "#ffffff",
    },
    ".cm-panels": { backgroundColor: "#161b22", color: "#c9d1d9" },
    ".cm-panels input, .cm-panels button": { fontSize: "12px" },
  },
  { dark: true },
);

interface CodeMirrorEditorProps {
  value: string;
  language: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  /** Changing this key resets undo history, e.g. when switching problems. */
  documentKey?: string;
}

/**
 * A CodeMirror 6 editor. Long lines wrap instead of scrolling sideways, so
 * the page never shows a horizontal scrollbar, even on phones.
 */
export function CodeMirrorEditor({
  value,
  language,
  onChange,
  placeholder,
  className,
  documentKey,
}: CodeMirrorEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const languageRef = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Create the view once per document; later value changes are synced below.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          history(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          autocompletion({ activateOnTyping: true }),
          highlightActiveLine(),
          highlightSelectionMatches(),
          indentUnit.of("    "),
          EditorState.tabSize.of(4),
          EditorView.lineWrapping,
          keymap.of([
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...completionKeymap,
            indentWithTab,
          ]),
          placeholderExtension(placeholder ?? ""),
          languageRef.current.of(languageExtension(language)),
          syntaxHighlighting(githubDark),
          editorTheme,
          EditorView.contentAttributes.of({
            spellcheck: "false",
            autocorrect: "off",
            autocapitalize: "off",
            "aria-label": "程式碼編輯器",
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              onChangeRef.current(update.state.doc.toString());
            }
          }),
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // The initial value and language are applied by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentKey, placeholder]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: languageRef.current.reconfigure(languageExtension(language)),
    });
  }, [language, documentKey]);

  // Push outside changes (reset, template, switching solutions) into the view.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value, documentKey]);

  return (
    <div
      ref={hostRef}
      lang="en"
      className={cn("min-h-0 overflow-hidden bg-[#0d1117]", className)}
    />
  );
}
