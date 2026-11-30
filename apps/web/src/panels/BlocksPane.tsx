import { useEffect, useRef } from "react";
import * as Blockly from "blockly/core";
import { defineArduinoBlocks, TOOLBOX } from "../blocks/arduino";
import { useStudio } from "../store/store";

type State = Record<string, unknown>;

function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** Workspace colours follow the app theme tokens (graphite / sage / brass). */
function rakitTheme(dark: boolean): Blockly.Theme {
  return Blockly.Theme.defineTheme(dark ? "rakit-dark" : "rakit-light", {
    name: dark ? "rakit-dark" : "rakit-light",
    base: Blockly.Themes.Classic,
    componentStyles: {
      workspaceBackgroundColour: cssVar("--canvas", dark ? "#1b1f1d" : "#f4f2ec"),
      toolboxBackgroundColour: cssVar("--surface-1", dark ? "#222725" : "#ffffff"),
      toolboxForegroundColour: cssVar("--text", dark ? "#e8e6df" : "#1d2220"),
      flyoutBackgroundColour: cssVar("--surface-2", dark ? "#2a302d" : "#efede6"),
      flyoutForegroundColour: cssVar("--text", dark ? "#e8e6df" : "#1d2220"),
      flyoutOpacity: 0.96,
      scrollbarColour: cssVar("--line-strong", "#5a625e"),
      insertionMarkerColour: cssVar("--accent", "#d8a650"),
      cursorColour: cssVar("--accent", "#d8a650"),
    },
    fontStyle: { family: "Segoe UI, system-ui, sans-serif", size: 11 },
  });
}

/**
 * Blockly editor (blocks mode). Every change regenerates sketch.ino; the generated code is shown
 * read-only beside the workspace. Undo/redo use the project history and reload the workspace.
 */
export function BlocksPane() {
  const host = useRef<HTMLDivElement>(null);
  const wsRef = useRef<Blockly.WorkspaceSvg | null>(null);
  const lastJson = useRef("");
  const blocks = useStudio((s) => s.doc.file?.blocks);
  const sketch = useStudio((s) => s.doc.sketch);
  const theme = useStudio((s) => s.ui.theme);
  const setBlocks = useStudio((s) => s.setBlocks);

  useEffect(() => {
    if (!host.current) return;
    defineArduinoBlocks();
    const ws = Blockly.inject(host.current, {
      toolbox: TOOLBOX,
      theme: rakitTheme(useStudio.getState().ui.theme === "dark"),
      renderer: "thrasos",
      trashcan: true,
      zoom: { controls: true, wheel: true, startScale: 0.9, maxScale: 2, minScale: 0.4 },
      grid: { spacing: 24, length: 2, colour: cssVar("--line", "#3a413e"), snap: true },
      move: { scrollbars: true, drag: true, wheel: false },
    });
    wsRef.current = ws;
    const initial = useStudio.getState().doc.file?.blocks;
    if (initial) {
      Blockly.Events.disable();
      try {
        Blockly.serialization.workspaces.load(initial, ws);
      } finally {
        Blockly.Events.enable();
      }
      lastJson.current = JSON.stringify(initial);
    }
    let timer: number | undefined;
    const onChange = (e: Blockly.Events.Abstract) => {
      if (e.isUiEvent) return;
      window.clearTimeout(timer);
      // Let a drag finish before recording one history step.
      timer = window.setTimeout(() => {
        const state = Blockly.serialization.workspaces.save(ws) as State;
        const json = JSON.stringify(state);
        if (json === lastJson.current) return;
        lastJson.current = json;
        setBlocks(state);
      }, 250);
    };
    ws.addChangeListener(onChange);
    const ro = new ResizeObserver(() => Blockly.svgResize(ws));
    ro.observe(host.current);
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
      ws.dispose();
      wsRef.current = null;
    };
  }, [setBlocks]);

  // Undo / redo / AI changes: reload the workspace when the stored blocks differ from what it shows.
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws || !blocks) return;
    const json = JSON.stringify(blocks);
    if (json === lastJson.current) return;
    lastJson.current = json;
    Blockly.Events.disable();
    try {
      ws.clear();
      Blockly.serialization.workspaces.load(blocks, ws);
    } finally {
      Blockly.Events.enable();
    }
  }, [blocks]);

  useEffect(() => {
    const id = requestAnimationFrame(() => wsRef.current?.setTheme(rakitTheme(theme === "dark")));
    return () => cancelAnimationFrame(id);
  }, [theme]);

  return (
    <div className="blocks-pane">
      <div ref={host} className="blocks-ws" aria-label="Block editor" />
      <div className="blocks-code">
        <p className="eyebrow">sketch.ino (generated)</p>
        <pre aria-label="Generated code">{sketch}</pre>
      </div>
    </div>
  );
}
