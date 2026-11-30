import Editor, { type OnMount } from "@monaco-editor/react";
import { useEffect, useRef } from "react";
import { defineRakitTheme, monaco } from "../components/monacoSetup";
import { useStudio } from "../store/store";

/** Monaco editor for sketch.ino with compile diagnostics as markers. */
export function CodePane() {
  const sketch = useStudio((s) => s.doc.sketch);
  const setSketch = useStudio((s) => s.setSketch);
  const theme = useStudio((s) => s.ui.theme);
  const result = useStudio((s) => s.build.result);
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);

  // Keep the editor in sync when undo/redo changes the sketch from outside.
  useEffect(() => {
    const ed = editorRef.current;
    if (ed && ed.getValue() !== sketch) {
      const pos = ed.getPosition();
      ed.setValue(sketch);
      if (pos) ed.setPosition(pos);
    }
  }, [sketch]);

  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (!model) return;
    const markers = (result?.diagnostics ?? [])
      .filter((d) => d.file.endsWith(".ino"))
      .map((d) => ({
        severity:
          d.severity === "error"
            ? monaco.MarkerSeverity.Error
            : d.severity === "warning"
              ? monaco.MarkerSeverity.Warning
              : monaco.MarkerSeverity.Info,
        message: d.message,
        startLineNumber: d.line,
        startColumn: Math.max(1, d.column),
        endLineNumber: d.line,
        endColumn: d.column > 0 ? d.column + 1 : model.getLineMaxColumn(d.line),
      }));
    monaco.editor.setModelMarkers(model, "arduino-cli", markers);
  }, [result]);

  useEffect(() => {
    monaco.editor.setTheme(defineRakitTheme(theme));
  }, [theme]);

  return (
    <Editor
      language="cpp"
      path="sketch.ino"
      defaultValue={sketch}
      theme={defineRakitTheme(theme)}
      onMount={(ed) => {
        editorRef.current = ed;
        // Ctrl+Z / Ctrl+Y inside the editor use the project-wide history.
        ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyZ, () => useStudio.getState().undo());
        ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyY, () => useStudio.getState().redo());
        ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyZ, () => useStudio.getState().redo());
      }}
      onChange={(v) => setSketch(v ?? "")}
      options={{
        fontFamily: "Consolas, 'Courier New', monospace",
        fontSize: 13,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        automaticLayout: true,
        tabSize: 2,
        renderLineHighlight: "line",
      }}
    />
  );
}
