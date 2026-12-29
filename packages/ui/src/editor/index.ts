/**
 * `@fourjs/ui` code editor subsystem — Monaco-compatible text model,
 * piece-tree buffer, undo/redo history, decorations, and editor services.
 */

export {
  CancellationTokenSource,
  EndOfLinePreference,
  EndOfLineSequence,
  EventSignal,
  GlyphMarginLane,
  MarkerSeverity,
  MarkerTag,
  OverviewRulerLane,
  Position,
  Range,
  Selection,
  SelectionDirection,
  TrackedRangeStickiness,
  Uri,
  type CancellationToken,
  type CursorStateComputer,
  type EditorDisposable,
  type FindMatch,
  type IEvent,
  type IIdentifiedSingleEditOperation,
  type IMarkdownString,
  type IModelContentChange,
  type IModelContentChangedEvent,
  type IPosition,
  type IRange,
  type ISelection,
  type ITextModelUpdateOptions,
  type ITextSnapshot,
  type IValidEditOperation,
  type TextModelResolvedOptions,
  type UriComponents,
  type WordAtPosition,
} from "./types.js";

export {
  PieceTreeBuffer,
  PieceTreeBuilder,
  type PieceTreeChunk,
} from "./piece-tree.js";

export {
  DEFAULT_MAX_UNDO_STACK_SIZE,
  UndoRedoStack,
  type UndoRedoEditRecord,
  type UndoRedoEolChange,
  type UndoRedoEolSequence,
  type UndoRedoOptions,
  type UndoRedoStackElement,
  type UndoRedoStepResult,
} from "./undo-redo.js";

export {
  DecorationStore,
  type IEditorDecorationsCollection,
  type IModelDecoration,
  type IModelDecorationGlyphMarginOptions,
  type IModelDecorationMinimapOptions,
  type IModelDecorationOptions,
  type IModelDecorationOverviewRulerOptions,
  type IModelDecorationsChangedEvent,
  type IModelDeltaDecoration,
  type InjectedTextOptions,
} from "./decorations.js";

export {
  ModelRegistry,
  TextModel,
  createModel,
  getDefaultModelRegistry,
  getModel,
  getModels,
  onDidCreateModel,
  onWillDisposeModel,
  setModelLanguage,
  type IModelLanguageChangedEvent,
  type IModelOptionsChangedEvent,
  type ITextModel,
  type ITextModelOptions,
} from "./text-model.js";
