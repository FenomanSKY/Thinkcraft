// Bundle Monaco locally (no CDN): the app must work offline on localhost.
import * as monaco from "monaco-editor";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import { loader } from "@monaco-editor/react";

self.MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};

loader.config({ monaco });

function css(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#000000";
}

/** Define Monaco themes from the design tokens currently applied to <html>. */
export function defineRakitTheme(theme: "dark" | "light"): string {
  const id = `rakit-${theme}`;
  monaco.editor.defineTheme(id, {
    base: theme === "dark" ? "vs-dark" : "vs",
    inherit: true,
    rules: [
      { token: "keyword", foreground: css("--code-key").replace("#", "") },
      { token: "number", foreground: css("--code-number").replace("#", "") },
      { token: "type", foreground: css("--code-type").replace("#", "") },
      { token: "comment", foreground: css("--text-subtle").replace("#", ""), fontStyle: "italic" },
    ],
    colors: {
      "editor.background": css("--surface-1"),
      "editor.foreground": css("--text"),
      "editorLineNumber.foreground": css("--text-subtle"),
      "editor.selectionBackground": css("--accent-wash"),
      "editorCursor.foreground": css("--accent"),
    },
  });
  return id;
}

export { monaco };
