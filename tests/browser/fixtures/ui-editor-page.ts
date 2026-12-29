import {
  CompletionItemKind,
  MarkerSeverity,
  Position,
  Range,
  Uri,
  createDiffEditor,
  createEditor,
  createModel,
  editor,
  languages,
  setModelMarkers,
  type EditorDOMHost,
} from "@fourjs/ui/editor";

const host = document.createElement("div");
host.id = "code-editor-host";
host.style.width = "760px";
host.style.height = "380px";
host.style.position = "relative";
document.body.appendChild(host);

const diffHost = document.createElement("div");
diffHost.id = "diff-editor-host";
diffHost.style.width = "760px";
diffHost.style.height = "260px";
diffHost.style.position = "relative";
diffHost.style.marginTop = "16px";
document.body.appendChild(diffHost);

const docUri = Uri.parse("file:///probe/app.ts");
const mainModel = createModel(
  [
    "function add(a: number, b: number): number {",
    "  return a + b;",
    "}",
    "const total = add(20, 22);",
  ].join("\n"),
  "typescript",
  docUri,
);

const compSub = languages.registerCompletionItemProvider("typescript", {
  triggerCharacters: ["."],
  provideCompletionItems(_model, position) {
    return {
      suggestions: [
        {
          label: "computeSum",
          kind: CompletionItemKind.Function,
          insertText: "computeSum",
          detail: "(a: number, b: number) => number",
          documentation: { value: "Computes the **sum** of two values." },
          range: new Range(
            position.lineNumber,
            position.column,
            position.lineNumber,
            position.column,
          ),
        },
        {
          label: "consoleLog",
          kind: CompletionItemKind.Method,
          insertText: "consoleLog",
          detail: "(msg: string) => void",
          range: new Range(
            position.lineNumber,
            position.column,
            position.lineNumber,
            position.column,
          ),
        },
      ],
    };
  },
});

const hoverSub = languages.registerHoverProvider("typescript", {
  provideHover() {
    return {
      contents: [
        {
          value:
            "```ts\nfunction add(a: number, b: number): number\n```\nAdds two operands. <img src=x onerror=window.__xss=1>",
        },
      ],
    };
  },
});

const sigSub = languages.registerSignatureHelpProvider("typescript", {
  signatureHelpTriggerCharacters: ["("],
  signatureHelpRetriggerCharacters: [","],
  provideSignatureHelp() {
    return {
      value: {
        activeSignature: 0,
        activeParameter: 1,
        signatures: [
          {
            label: "add(a: number, b: number): number",
            documentation: { value: "Numeric addition." },
            parameters: [
              { label: "a: number", documentation: "Left addend" },
              { label: "b: number", documentation: "Right addend" },
            ],
          },
          {
            label: "add(a: string, b: string): string",
            documentation: { value: "String concatenation." },
            parameters: [{ label: "a: string" }, { label: "b: string" }],
          },
        ],
      },
      dispose: () => {},
    };
  },
});

const defSub = languages.registerDefinitionProvider("typescript", {
  provideDefinition() {
    return [
      { uri: docUri, range: new Range(1, 10, 1, 13) },
      { uri: docUri, range: new Range(4, 15, 4, 18) },
    ];
  },
});

const codeEditor = createEditor(host as unknown as EditorDOMHost, {
  model: mainModel,
  theme: "vs-dark",
  lineNumbers: "on",
  glyphMargin: true,
  rulers: [40],
  minimap: { enabled: true },
  ariaLabel: "fourJS Code Editor",
});
codeEditor.layout({ width: 760, height: 380 });

let customActionRuns = 0;
codeEditor.addAction({
  id: "probe.customAction",
  label: "Probe Custom Command",
  run: () => {
    customActionRuns++;
  },
});

setModelMarkers(mainModel, "browser-probe", [
  {
    severity: MarkerSeverity.Warning,
    message: "Demo warning diagnostic",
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
diffEditor.layout({ width: 760, height: 260 });

(window as unknown as Record<string, unknown>).__fourEditorProbe = {
  getValue(): string {
    return codeEditor.getValue();
  },
  getCursorLine(): number {
    return codeEditor.getPosition()?.lineNumber ?? 0;
  },
  setCursor(line: number, col: number): void {
    codeEditor.setPosition(new Position(line, col));
    codeEditor.focus();
  },
  getCustomActionRuns(): number {
    return customActionRuns;
  },
  async triggerHoverAt(line: number, col: number): Promise<void> {
    await codeEditor.hover!.showAtPosition(new Position(line, col));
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
    diffEditor.layout({ width: 760, height: 260 });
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
    mainModel.pushEditOperations(
      codeEditor.getSelections(),
      [{ range: new Range(1, 1, 1, 9), text: "export function" }],
      () => null,
    );
    codeEditor.renderSnapshot();
    return mainModel.getLineContent(1);
  },
  disposeAll(): void {
    compSub.dispose();
    hoverSub.dispose();
    sigSub.dispose();
    defSub.dispose();
    diffEditor.dispose();
    codeEditor.dispose();
    mainModel.dispose();
    origModel.dispose();
    modModel.dispose();
  },
};
