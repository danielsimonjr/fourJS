import {
  MarkerSeverity,
  Range,
  createDiffEditor,
  createEditor,
  createModel,
  editor,
  setModelMarkers,
  type EditorDOMHost,
} from "@fourjs/ui/editor";

const host = document.createElement("div");
host.id = "code-editor-host";
host.style.width = "720px";
host.style.height = "360px";
document.body.appendChild(host);

const diffHost = document.createElement("div");
diffHost.id = "diff-editor-host";
diffHost.style.width = "720px";
diffHost.style.height = "260px";
document.body.appendChild(diffHost);

const codeEditor = createEditor(host as unknown as EditorDOMHost, {
  value: [
    "function add(a: number, b: number): number {",
    "  return a + b;",
    "}",
    "const total = add(20, 22);",
  ].join("\n"),
  language: "typescript",
  theme: "vs-dark",
  lineNumbers: "on",
  glyphMargin: true,
  rulers: [40],
  minimap: { enabled: true },
  ariaLabel: "fourJS Code Editor",
});
codeEditor.layout({ width: 720, height: 360 });
codeEditor.renderSnapshot();

const model = codeEditor.getModel()!;
setModelMarkers(model, "browser-probe", [
  {
    severity: MarkerSeverity.Warning,
    message: "Demo warning",
    startLineNumber: 4,
    startColumn: 7,
    endLineNumber: 4,
    endColumn: 12,
  },
]);
codeEditor.renderSnapshot();

const origModel = createModel("alpha\nbeta\ngamma\n", "plaintext");
const modModel = createModel("alpha\nBETA\ngamma\ndelta\n", "plaintext");
const diffEditor = createDiffEditor(diffHost as unknown as EditorDOMHost, {
  renderSideBySide: true,
  theme: "vs-dark",
});
diffEditor.setModel({ original: origModel, modified: modModel });
diffEditor.layout({ width: 720, height: 260 });

(window as unknown as Record<string, unknown>).__fourEditorProbe = {
  typeText(text: string): string {
    codeEditor.type(text);
    codeEditor.renderSnapshot();
    return codeEditor.getValue();
  },
  setTheme(name: string): string {
    editor.setTheme(name);
    codeEditor.renderSnapshot();
    return editor.getTheme().name;
  },
  toggleInlineDiff(inline: boolean): {
    sideBySide: boolean;
    changes: number;
    originalVisible: boolean;
  } {
    diffEditor.updateOptions({ renderSideBySide: !inline });
    diffEditor.layout({ width: 720, height: 260 });
    return {
      sideBySide: diffEditor.getDiffOptions().renderSideBySide,
      changes: diffEditor.getLineChanges()?.length ?? 0,
      originalVisible: diffEditor.getOriginalEditor().visible,
    };
  },
  getSnapshotStats(): {
    lines: number;
    pooled: number;
    themeBg: string | null;
    ariaLabel: string | null;
  } {
    const snap = codeEditor.renderSnapshot();
    const rootEl = codeEditor.domRenderer?.getRootElement();
    const inputEl = codeEditor.domRenderer?.getInputElement();
    const bg = rootEl?.style["--four-editor-bg"];
    return {
      lines: snap?.lines.length ?? 0,
      pooled: codeEditor.domRenderer?.getPooledLineCount() ?? 0,
      themeBg: typeof bg === "string" ? bg : null,
      ariaLabel: inputEl?.getAttribute("aria-label") ?? null,
    };
  },
  replaceLine1(): string {
    model.pushEditOperations(
      codeEditor.getSelections(),
      [{ range: new Range(1, 1, 1, 9), text: "export function" }],
      () => null,
    );
    codeEditor.renderSnapshot();
    return model.getLineContent(1);
  },
  disposeAll(): void {
    diffEditor.dispose();
    codeEditor.dispose();
    origModel.dispose();
    modModel.dispose();
  },
};
