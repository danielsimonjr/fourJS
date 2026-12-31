import {
  CompletionItemInsertTextRule,
  CompletionItemKind,
  Range,
  getDefaultLanguageRegistry,
  getDefaultMarkerService,
  getDefaultModelRegistry,
  registerJsLanguageFeatures,
  type CompletionItem,
  type EditorDisposable,
  type LanguageRegistry,
  type MarkerService,
  type ModelRegistry,
} from "fourJS/ui/editor";

interface SymbolDoc {
  readonly label: string;
  readonly kind: CompletionItemKind;
  readonly detail: string;
  readonly documentation: string;
  readonly insertText?: string;
  readonly snippet?: boolean;
}

const THIS_MEMBERS: readonly SymbolDoc[] = [
  {
    label: "position",
    kind: CompletionItemKind.Property,
    detail: "FOUR.Vector3",
    documentation: "Local object position in scene units.",
  },
  {
    label: "rotation",
    kind: CompletionItemKind.Property,
    detail: "FOUR.Euler",
    documentation:
      "Local XYZ Euler rotation in radians (supports set, setScalar, multiplyScalar).",
  },
  {
    label: "scale",
    kind: CompletionItemKind.Property,
    detail: "FOUR.Vector3",
    documentation: "Local object scale (bounded to [0.001, 1000] per axis).",
  },
  {
    label: "quaternion",
    kind: CompletionItemKind.Property,
    detail: "FOUR.Quaternion",
    documentation: "Local orientation quaternion synchronized with rotation.",
  },
  {
    label: "visible",
    kind: CompletionItemKind.Property,
    detail: "boolean",
    documentation: "Show or hide this object during preview playback.",
  },
  {
    label: "material",
    kind: CompletionItemKind.Property,
    detail: "{ color: FOUR.Color; opacity: number }",
    documentation:
      "Editable preview paint on single-material shapes and meshes.",
  },
  {
    label: "intensity",
    kind: CompletionItemKind.Property,
    detail: "number",
    documentation:
      "Preview light intensity on Light objects (bounded to [0, 10000]).",
  },
  {
    label: "color",
    kind: CompletionItemKind.Property,
    detail: "FOUR.Color",
    documentation:
      "Preview light color on Light objects (linear RGB channels in [0, 1]).",
  },
  {
    label: "fov",
    kind: CompletionItemKind.Property,
    detail: "number",
    documentation:
      "Vertical field of view in degrees on Perspective Camera objects (1–179).",
  },
  {
    label: "zoom",
    kind: CompletionItemKind.Property,
    detail: "number",
    documentation:
      "Camera zoom multiplier on Perspective and Orthographic Cameras (0.01–100).",
  },
  {
    label: "lookAt",
    kind: CompletionItemKind.Method,
    detail: "(target: Vector3 | number, y?: number, z?: number) => void",
    documentation: "Rotate the object to face a world-space point.",
    insertText: "lookAt($1)",
    snippet: true,
  },
  {
    label: "translateZ",
    kind: CompletionItemKind.Method,
    detail: "(distance: number) => Object3D",
    documentation: "Translate the object along its local Z axis.",
    insertText: "translateZ($1)",
    snippet: true,
  },
];

const FOUR_MEMBERS: readonly SymbolDoc[] = [
  {
    label: "Vector2",
    kind: CompletionItemKind.Class,
    detail: "class Vector2",
    documentation: "2D mutable vector.",
  },
  {
    label: "Vector3",
    kind: CompletionItemKind.Class,
    detail: "class Vector3",
    documentation: "3D mutable vector.",
  },
  {
    label: "Vector4",
    kind: CompletionItemKind.Class,
    detail: "class Vector4",
    documentation: "4D mutable vector.",
  },
  {
    label: "Euler",
    kind: CompletionItemKind.Class,
    detail: "class Euler",
    documentation: "Euler rotation angles in radians.",
  },
  {
    label: "Quaternion",
    kind: CompletionItemKind.Class,
    detail: "class Quaternion",
    documentation: "Unit quaternion orientation.",
  },
  {
    label: "Matrix3",
    kind: CompletionItemKind.Class,
    detail: "class Matrix3",
    documentation: "3x3 column-major matrix.",
  },
  {
    label: "Matrix4",
    kind: CompletionItemKind.Class,
    detail: "class Matrix4",
    documentation: "4x4 column-major transform matrix.",
  },
  {
    label: "Color",
    kind: CompletionItemKind.Class,
    detail: "class Color",
    documentation:
      "Linear RGB color with setHex(), setRGB(), lerp(), and clone().",
  },
  {
    label: "MathUtils",
    kind: CompletionItemKind.Module,
    detail: "namespace MathUtils",
    documentation: "clamp, lerp, degToRad, radToDeg, smoothstep, and helpers.",
  },
  {
    label: "Object3D",
    kind: CompletionItemKind.Class,
    detail: "class Object3D",
    documentation: "Base 3D scene graph node.",
  },
];

const SCENE_MEMBERS: readonly SymbolDoc[] = [
  {
    label: "getObjectByName",
    kind: CompletionItemKind.Method,
    detail: "(name: string) => Object3D | undefined",
    documentation: "Find the first preview object with the given name.",
    insertText: 'getObjectByName("$1")',
    snippet: true,
  },
  {
    label: "getObjectById",
    kind: CompletionItemKind.Method,
    detail: "(id: string) => Object3D | undefined",
    documentation: "Find a preview object by its scene identifier.",
    insertText: 'getObjectById("$1")',
    snippet: true,
  },
  {
    label: "traverse",
    kind: CompletionItemKind.Method,
    detail: "(callback: (object: Object3D) => void) => void",
    documentation: "Visit this node and every descendant in hierarchy order.",
    insertText: "traverse((obj) => {\n  $1\n})",
    snippet: true,
  },
];

const MATERIAL_MEMBERS: readonly SymbolDoc[] = [
  {
    label: "color",
    kind: CompletionItemKind.Property,
    detail: "FOUR.Color",
    documentation: "Editable material tint color (linear RGB in [0, 1]).",
  },
  {
    label: "opacity",
    kind: CompletionItemKind.Property,
    detail: "number",
    documentation:
      "Editable material opacity from 0 (transparent) to 1 (opaque).",
  },
];

const GLOBALS_AND_LIFECYCLE: readonly SymbolDoc[] = [
  {
    label: "FOUR",
    kind: CompletionItemKind.Module,
    detail: "namespace FOUR",
    documentation:
      "Allowlisted fourJS math and scene constructors inside the isolated script worker.",
  },
  {
    label: "THREE",
    kind: CompletionItemKind.Module,
    detail: "alias of FOUR",
    documentation: "Legacy alias pointing to the same fourJS worker namespace.",
  },
  {
    label: "scene",
    kind: CompletionItemKind.Variable,
    detail: "FOUR.Scene",
    documentation: "Root preview scene containing every object copy.",
  },
  {
    label: "camera",
    kind: CompletionItemKind.Variable,
    detail: "PerspectiveCamera | OrthographicCamera | null",
    documentation:
      "Preview copy of the active scene camera, or null when using the editor view.",
  },
  {
    label: "init",
    kind: CompletionItemKind.Function,
    detail: "function init()",
    documentation: "Runs once after all preview objects are created.",
    insertText: "function init() {\n  $1\n}",
    snippet: true,
  },
  {
    label: "start",
    kind: CompletionItemKind.Function,
    detail: "function start()",
    documentation: "Runs once immediately after init().",
    insertText: "function start() {\n  $1\n}",
    snippet: true,
  },
  {
    label: "update",
    kind: CompletionItemKind.Function,
    detail: "function update(event: { time: number; delta: number })",
    documentation:
      "Runs on every playback frame. event.time and event.delta are in milliseconds.",
    insertText: "function update(event) {\n  $1\n}",
    snippet: true,
  },
  {
    label: "stop",
    kind: CompletionItemKind.Function,
    detail: "function stop()",
    documentation: "Runs when normal playback ends.",
    insertText: "function stop() {\n  $1\n}",
    snippet: true,
  },
  {
    label: "pointerdown",
    kind: CompletionItemKind.Function,
    detail: "function pointerdown(event)",
    documentation: "Runs when a pointer presses on the viewport canvas.",
    insertText: "function pointerdown(event) {\n  $1\n}",
    snippet: true,
  },
  {
    label: "keydown",
    kind: CompletionItemKind.Function,
    detail: "function keydown(event)",
    documentation:
      "Runs on playback key presses (event.key, event.code, event.repeat).",
    insertText: "function keydown(event) {\n  $1\n}",
    snippet: true,
  },
];

const HOVER_INDEX = new Map<string, SymbolDoc>();
for (const group of [
  GLOBALS_AND_LIFECYCLE,
  THIS_MEMBERS,
  FOUR_MEMBERS,
  SCENE_MEMBERS,
  MATERIAL_MEMBERS,
]) {
  for (const item of group) {
    if (!HOVER_INDEX.has(item.label)) HOVER_INDEX.set(item.label, item);
  }
}

function toCompletionItem(doc: SymbolDoc, range: Range): CompletionItem {
  return {
    label: doc.label,
    kind: doc.kind,
    detail: doc.detail,
    documentation: doc.documentation,
    insertText: doc.insertText ?? doc.label,
    insertTextRules: doc.snippet
      ? CompletionItemInsertTextRule.InsertAsSnippet
      : CompletionItemInsertTextRule.None,
    range,
  };
}

/**
 * Registers live JavaScript language features (syntax diagnostics, document
 * symbols, folding, highlights) plus completion and hover providers for the
 * isolated fourJS editor script API in `@fourjs/ui/editor`.
 */
export function registerEditorScriptIntelliSense(
  registry: LanguageRegistry = getDefaultLanguageRegistry(),
  modelRegistry: ModelRegistry = getDefaultModelRegistry(),
  markerService: MarkerService = getDefaultMarkerService(),
): EditorDisposable {
  const jsFeatures = registerJsLanguageFeatures({
    registry,
    modelRegistry,
    markerService,
    languageIds: ["javascript"],
  });
  const completion = registry.registerCompletionItemProvider("javascript", {
    triggerCharacters: ["."],
    provideCompletionItems(model, position) {
      const line = model.getLineContent(position.lineNumber);
      const before = line.slice(0, position.column - 1);
      const word = model.getWordUntilPosition(position);
      const range = new Range(
        position.lineNumber,
        word.startColumn,
        position.lineNumber,
        word.endColumn,
      );

      let list: readonly SymbolDoc[] = GLOBALS_AND_LIFECYCLE;
      if (/(?:^|[^\w$])this\.material\.\w*$/.test(before)) {
        list = MATERIAL_MEMBERS;
      } else if (/(?:^|[^\w$])this\.\w*$/.test(before)) {
        list = THIS_MEMBERS;
      } else if (/(?:^|[^\w$])(?:FOUR|THREE)\.\w*$/.test(before)) {
        list = FOUR_MEMBERS;
      } else if (/(?:^|[^\w$])scene\.\w*$/.test(before)) {
        list = SCENE_MEMBERS;
      }

      return {
        suggestions: list.map((entry) => toCompletionItem(entry, range)),
      };
    },
  });

  const hover = registry.registerHoverProvider("javascript", {
    provideHover(model, position) {
      const word = model.getWordAtPosition(position);
      if (!word) return null;
      const entry = HOVER_INDEX.get(word.word);
      if (!entry) return null;
      return {
        range: new Range(
          position.lineNumber,
          word.startColumn,
          position.lineNumber,
          word.endColumn,
        ),
        contents: [
          {
            value: `**${entry.label}** — \`${entry.detail}\`\n\n${entry.documentation}`,
          },
        ],
      };
    },
  });

  return {
    dispose() {
      jsFeatures.dispose();
      completion.dispose();
      hover.dispose();
    },
  };
}
