/**
 * `@fourjs/ui/editor` — scene editing sessions and Monaco-compatible
 * code and diff editors for fourJS.
 *
 * Organized into five internal layers (`model/`, `interaction/`, `view/`,
 * `language/`, `widgets/`) plus standalone `CodeEditor` and `DiffEditor`
 * widgets, all re-exported through this single public entry point.
 */

export {
  SceneEditorSession,
  type SceneEditorProject,
  type SceneEditorSnapshot,
} from "./scene-editor.js";

export {
  Position,
  Range,
  Selection,
  SelectionDirection,
  type IPosition,
  type IRange,
  type ISelection,
} from "./model/primitives.js";

export {
  CancellationTokenSource,
  EndOfLinePreference,
  EndOfLineSequence,
  EventSignal,
  GlyphMarginLane,
  MarkerSeverity,
  MarkerTag,
  OverviewRulerLane,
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
  type ITextModelUpdateOptions,
  type ITextSnapshot,
  type IValidEditOperation,
  type TextModelResolvedOptions,
  type UriComponents,
  type WordAtPosition,
} from "./model/uri-events.js";

export {
  PieceTreeBuffer,
  PieceTreeBuilder,
  type PieceTreeChunk,
} from "./model/piece-tree.js";

export {
  DEFAULT_MAX_UNDO_STACK_SIZE,
  UndoRedoStack,
  type UndoRedoEditRecord,
  type UndoRedoEolChange,
  type UndoRedoEolSequence,
  type UndoRedoOptions,
  type UndoRedoStackElement,
  type UndoRedoStepResult,
} from "./model/undo-redo.js";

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
} from "./model/decorations.js";

export {
  type IModelLanguageChangedEvent,
  type IModelOptionsChangedEvent,
  type ITextModel,
  type ITextModelOptions,
} from "./model/text-model-types.js";

export { TextModel } from "./model/text-model.js";

export {
  ModelRegistry,
  createModel,
  getDefaultModelRegistry,
  getModel,
  getModels,
  onDidCreateModel,
  onWillDisposeModel,
  setModelLanguage,
} from "./model/model-registry.js";

export {
  MarkerService,
  getDefaultMarkerService,
  getModelMarkers,
  onDidChangeMarkers,
  removeAllMarkers,
  setModelMarkers,
  type IMarker,
  type IMarkerCode,
  type IMarkerData,
  type IMarkerFilter,
  type IRelatedInformation,
} from "./model/markers.js";

export {
  computeLineDiff,
  computeUnchangedRegions,
  type DiffComputationOptions,
  type DiffComputationResult,
  type ICharChange,
  type ILineChange,
  type UnchangedRegion,
} from "./model/diff-algorithm.js";

export {
  CursorChangeReason,
  DEFAULT_WORD_SEPARATORS,
  type CursorControllerOptions,
  type ICursorPositionChangedEvent,
  type ICursorSelectionChangedEvent,
} from "./interaction/cursor-helpers.js";

export { CursorController } from "./interaction/cursor.js";

export {
  KeyCode,
  KeyMod,
  decodeKeybinding,
  encodeKeybinding,
  formatKeybinding,
  keyCodeFromKey,
  type DecodedKeybinding,
  type KeybindingModifierFlags,
} from "./interaction/keycodes.js";

export {
  ContextKeyService,
  type ContextKeyValue,
  type IContextKey,
} from "./interaction/context-keys.js";

export {
  ActionRegistry,
  CommandPaletteModel,
  CommandRegistry,
  KeybindingService,
  type CommandHandler,
  type CommandPaletteItem,
  type IActionDescriptor,
  type ICommandExecutedEvent,
  type IEditorAction,
  type IKeybindingRule,
  type KeyEventLike,
  type KeybindingResolution,
} from "./interaction/keybindings.js";

export {
  ClipboardController,
  IMEController,
  MemoryClipboardAdapter,
  type ClipboardAdapter,
  type ClipboardPasteEdits,
  type ClipboardPayloadMetadata,
  type ClipboardResult,
  type IMECompositionCommitResult,
  type IMECompositionEvent,
  type IMECompositionState,
} from "./interaction/clipboard-ime.js";

export {
  type AccessibilitySupportMode,
  type AutoClosingBehavior,
  type AutoIndentMode,
  type AutoSurroundBehavior,
  type ComputedEditorOptions,
  type CursorBlinkingStyle,
  type CursorStyle,
  type EditorFontInfo,
  type IEditorBracketPairColorizationOptions,
  type IEditorFindOptions,
  type IEditorGuidesOptions,
  type IEditorHoverOptions,
  type IEditorInlayHintsOptions,
  type IEditorLightbulbOptions,
  type IEditorMinimapOptions,
  type IEditorOptions,
  type IEditorPaddingOptions,
  type IEditorParameterHintOptions,
  type IEditorQuickSuggestionsOptions,
  type IEditorScrollbarOptions,
  type IEditorStickyScrollOptions,
  type IRulerOption,
  type IStandaloneEditorConstructionOptions,
  type LineNumbersType,
  type RenderLineHighlightMode,
  type RenderWhitespaceMode,
  type ResolvedBracketPairColorizationOptions,
  type ResolvedFindOptions,
  type ResolvedGuidesOptions,
  type ResolvedHoverOptions,
  type ResolvedInlayHintsOptions,
  type ResolvedLightbulbOptions,
  type ResolvedMinimapOptions,
  type ResolvedPaddingOptions,
  type ResolvedParameterHintOptions,
  type ResolvedQuickSuggestionsOptions,
  type ResolvedRulerOption,
  type ResolvedScrollbarOptions,
  type ResolvedStickyScrollOptions,
  type WordWrapMode,
  type WrappingIndent,
} from "./interaction/options-types.js";

export {
  DEFAULT_EDITOR_FONT_FAMILY,
  DEFAULT_EDITOR_OPTIONS,
  diffComputedOptions,
  mergeEditorOptions,
  resolveEditorOptions,
} from "./interaction/options.js";

export {
  DEFAULT_FIND_MATCH_LIMIT,
  FIND_CURRENT_MATCH_CLASS_NAME,
  FIND_MATCH_CLASS_NAME,
  expandRegexReplacement,
  preserveCaseReplace,
  type FindControllerOptions,
  type FindState,
  type FindStateSnapshot,
  type FindStateUpdate,
} from "./interaction/find-helpers.js";

export { FindController } from "./interaction/find-replace.js";

export {
  DEFAULT_EDITOR_ARIA_LABEL,
  DEFAULT_SCREEN_READER_PAGE_SIZE,
  EditorAccessibilityController,
  MAX_ANNOUNCEMENT_HISTORY,
  type AccessibilityAnnouncement,
  type AriaLivePoliteness,
  type EditorAccessibilityOptions,
  type EditorAriaAttributes,
  type EditorAriaContext,
  type ScreenReaderPage,
} from "./interaction/accessibility.js";

export {
  ScrollType,
  WordWrapLayout,
  type EditorLayoutInfo,
  type EditorPositionCoordinates,
  type HiddenLineRange,
  type IScrollEvent,
  type ScrollPositionInput,
  type StickyScrollScope,
  type ViewLineMapping,
  type VisibleViewportSlice,
  type WrappedLineSegment,
} from "./view/word-wrap.js";

export { ViewportManager } from "./view/viewport.js";

export {
  MinimapModel,
  type MinimapLineRun,
  type MinimapLineStrip,
  type MinimapLineTokenizer,
  type MinimapSliderGeometry,
  type MinimapViewportInput,
  type OverviewRulerMarker,
} from "./view/minimap.js";

export {
  buildEditorViewSnapshot,
  formatLineNumber,
  type ControlCharMarker,
  type CursorRect,
  type EditorViewRenderInput,
  type EditorViewSnapshot,
  type FoldGutterState,
  type IndentGuide,
  type RenderGutterLine,
  type RenderInlineSpan,
  type RenderLineModel,
  type RenderTokenSpan,
  type RenderedRuler,
  type SelectionRect,
  type StickyScrollLineModel,
  type WhitespaceMarker,
} from "./view/view-snapshot.js";

export { EDITOR_BASE_CSS } from "./view/editor-styles.js";

export {
  EditorDOMRenderer,
  type EditorDOMDocumentLike,
  type EditorDOMElementLike,
  type EditorDOMHost,
  type EditorDOMRendererOptions,
  type EditorDOMStyleLike,
} from "./view/dom-renderer.js";

export {
  BUILTIN_THEMES,
  ThemeService,
  defineTheme,
  getDefaultThemeService,
  getTheme,
  normalizeHexColor,
  onDidChangeTheme,
  setTheme,
  type BuiltinTheme,
  type IStandaloneThemeData,
  type ITokenThemeRule,
  type ResolvedTheme,
  type ResolvedTokenStyle,
} from "./language/themes.js";

export {
  MonarchState,
  MonarchTokenizer,
  type IMonarchLanguage,
  type IMonarchLanguageAction,
  type IMonarchLanguageActionObject,
  type IMonarchLanguageBracket,
  type IMonarchLanguageRule,
  type ITokenizationState,
  type ITokenizeLineResult,
  type ITokensProvider,
  type LineToken,
} from "./language/monarch-tokenizer.js";

export {
  TokenizationController,
  type ITokensChangedEvent,
  type ITokensChangedRange,
  type RevalidationResult,
} from "./language/tokenization-controller.js";

export {
  BUILTIN_MONARCH_LANGUAGES,
  getBuiltinMonarchLanguage,
  tokenizeText,
} from "./language/monarch-grammars.js";

export {
  SemanticTokensController,
  type SemanticLineToken,
  type SemanticTokens,
  type SemanticTokensEdit,
  type SemanticTokensEdits,
  type SemanticTokensLegend,
} from "./language/semantic-tokens.js";

export {
  DEFAULT_FOLDING_MARKERS,
  FoldingRangeKind,
  computeIndentFoldingRanges,
  type FoldingContext,
  type FoldingControllerOptions,
  type FoldingMarkers,
  type FoldingRange,
  type FoldingRangeProvider,
  type FoldingRegion,
  type IFoldingChangedEvent,
  type IndentFoldingOptions,
} from "./language/folding-indent.js";

export { FoldingController } from "./language/folding.js";

export {
  BUILTIN_LANGUAGE_CONFIGURATIONS,
  IndentAction,
  getBuiltinLanguageConfiguration,
  type AutoClosingEditPlan,
  type AutoIndentEnterResult,
  type BracketColorizationOptions,
  type BracketGuideRange,
  type BracketMatchResult,
  type BracketTokenScopeChecker,
  type CharacterPair,
  type ColorizedBracketToken,
  type CommentRule,
  type DocumentFormattingEditProvider,
  type DocumentRangeFormattingEditProvider,
  type EnterAction,
  type FormattingOptions,
  type IAutoClosingPair,
  type IndentationRule,
  type LanguageConfiguration,
  type OnEnterRule,
  type OnTypeFormattingEditProvider,
  type TextEdit,
} from "./language/language-config.js";

export { BracketController } from "./language/brackets.js";

export {
  AutoClosingController,
  AutoIndentController,
} from "./language/auto-edit.js";

export {
  CodeActionKind,
  CodeActionTriggerType,
  CompletionItemInsertTextRule,
  CompletionItemKind,
  CompletionItemTag,
  CompletionTriggerKind,
  DocumentHighlightKind,
  InlayHintKind,
  SignatureHelpTriggerKind,
  SymbolKind,
  SymbolTag,
  type CodeAction,
  type CodeActionContext,
  type CodeActionDiagnostic,
  type CodeActionList,
  type CodeActionProvider,
  type CodeLens,
  type CodeLensList,
  type CodeLensProvider,
  type ColorInformation,
  type ColorPresentation,
  type CompletionContext,
  type CompletionItem,
  type CompletionItemLabel,
  type CompletionItemProvider,
  type CompletionItemRanges,
  type CompletionList,
  type DeclarationProvider,
  type Definition,
  type DefinitionProvider,
  type DocumentColor,
  type DocumentColorProvider,
  type DocumentHighlight,
  type DocumentHighlightProvider,
  type DocumentRangeSemanticTokensProvider,
  type DocumentSemanticTokensProvider,
  type DocumentSymbol,
  type DocumentSymbolProvider,
  type EditorCommandRef,
  type Hover,
  type HoverProvider,
  type ILanguageExtensionPoint,
  type ILink,
  type ILinksList,
  type ImplementationProvider,
  type InlayHint,
  type InlayHintLabelPart,
  type InlayHintList,
  type InlayHintsProvider,
  type LanguageSelector,
  type LinkProvider,
  type Location,
  type LocationLink,
  type ParameterInformation,
  type ProviderResult,
  type ReferenceContext,
  type ReferenceProvider,
  type RenameLocation,
  type RenameProvider,
  type SignatureHelp,
  type SignatureHelpContext,
  type SignatureHelpProvider,
  type SignatureHelpResult,
  type SignatureInformation,
  type TypeDefinitionProvider,
  type WorkspaceEdit,
  type WorkspaceTextEdit,
} from "./language/provider-types.js";

export {
  SnippetController,
  parseSnippet,
  type ParsedSnippet,
  type SnippetTabstop,
  type SnippetVariables,
} from "./language/snippets.js";

export { LanguageRegistry } from "./language/language-registry.js";

export {
  getDefaultLanguageRegistry,
  languages,
} from "./language/languages-facade.js";

export {
  ContentWidgetManager,
  ContentWidgetPositionPreference,
  OverlayWidgetManager,
  OverlayWidgetPositionPreference,
  ViewZoneManager,
  applyWorkspaceEdit,
  type IContentWidget,
  type IContentWidgetPosition,
  type IOverlayWidget,
  type IOverlayWidgetPosition,
  type IViewZone,
  type IViewZoneChangeAccessor,
  type ManagedViewZone,
} from "./widgets/widget-managers.js";

export {
  HoverController,
  SignatureHelpController,
  SuggestController,
  type HoverWidgetState,
  type SignatureHelpWidgetState,
  type SuggestAcceptResult,
  type SuggestItemModel,
  type SuggestWidgetState,
} from "./widgets/intellisense-controllers.js";

export {
  CodeActionController,
  CodeLensController,
  InlayHintsController,
  type CodeActionWidgetState,
} from "./widgets/code-features-controllers.js";

export {
  CommandPaletteController,
  PeekController,
  RenameController,
  type CommandPaletteWidgetState,
  type PeekResultItem,
  type PeekWidgetState,
  type RenameCommitResult,
  type RenameWidgetState,
} from "./widgets/navigation-controllers.js";

export {
  ContextMenuController,
  type ContextMenuItem,
  type ContextMenuWidgetState,
} from "./widgets/context-menu.js";

export { renderMarkdownToElement } from "./widgets/dom-markdown.js";

export {
  EditorPopupSurfaceWidget,
  EditorWidgetsHost,
  type EditorPopupSurfaceKind,
  type EditorWidgetSurfaceMap,
  type EditorWidgetsHostCallbacks,
  type EditorWidgetsSyncSnapshot,
} from "./widgets/editor-widgets-host.js";

export {
  type CodeEditorServices,
  type EditorDimension,
  type EditorGetValueOptions,
  type EditorMouseEventOptions,
  type ICodeEditorViewState,
  type IConfigurationChangedEvent,
  type IEditorMouseEvent,
  type IModelChangedEvent,
  type IStandaloneCodeEditor,
} from "./code-editor-types.js";

export { CodeEditor, createEditor } from "./code-editor.js";

export {
  type DiffInlineDeletedZoneData,
  type DiffSpacerZoneData,
  type IDiffEditorHideUnchangedRegionsOptions,
  type IDiffEditorModel,
  type IDiffEditorOptions,
  type IDiffEditorViewState,
  type IDiffUpdateEvent,
  type IStandaloneDiffEditor,
  type IStandaloneDiffEditorConstructionOptions,
  type ResolvedDiffEditorOptions,
  type ResolvedHideUnchangedRegionsOptions,
} from "./diff-editor-helpers.js";

export { DiffEditor, createDiffEditor } from "./diff-editor.js";

export {
  analyzeJsonText,
  formatJsonText,
  registerJsonLanguageFeatures,
  type JsonAnalysisOptions,
  type JsonFormatOptions,
  type JsonLanguageServiceOptions,
  type JsonSchemaNode,
  type JsonValidationResult,
  type JsonValueType,
} from "./language/json-language-service.js";

export {
  analyzeCssText,
  formatCssText,
  registerCssLanguageFeatures,
  type CssAnalysisResult,
  type CssFormatOptions,
  type CssLanguageServiceOptions,
} from "./language/css-language-service.js";

export {
  analyzeHtmlText,
  formatHtmlText,
  registerHtmlLanguageFeatures,
  type HtmlAnalysisResult,
  type HtmlFormatOptions,
  type HtmlLanguageServiceOptions,
} from "./language/html-language-service.js";

export {
  analyzeJsText,
  registerJsLanguageFeatures,
  type JsAnalysisResult,
  type JsLanguageServiceOptions,
} from "./language/js-language-service.js";

export {
  analyzeMarkdownText,
  formatMarkdownText,
  registerMarkdownLanguageFeatures,
  type MarkdownAnalysisResult,
  type MarkdownHeading,
  type MarkdownLanguageFeaturesHandle,
  type MarkdownLanguageFeaturesOptions,
} from "./language/markdown-language-service.js";

export {
  analyzePythonText,
  registerPythonLanguageFeatures,
  type PythonAnalysisResult,
  type PythonDeclaration,
  type PythonLanguageFeaturesHandle,
  type PythonLanguageFeaturesOptions,
} from "./language/python-language-service.js";

export {
  YAML_LANGUAGE_CONFIGURATION,
  YAML_MONARCH_LANGUAGE,
  analyzeYamlText,
  formatYamlText,
  registerYamlLanguage,
  registerYamlLanguageFeatures,
  type YamlAliasUsage,
  type YamlAnalysisResult,
  type YamlAnchorInfo,
  type YamlFormatOptions,
  type YamlLanguageFeaturesHandle,
  type YamlLanguageFeaturesOptions,
} from "./language/yaml-language-service.js";

export {
  DEFAULT_WORKSPACE_SEARCH_LIMIT,
  DEFAULT_WORKSPACE_SYMBOL_LIMIT,
  collectWorkspaceProblems,
  matchUriGlob,
  queryWorkspaceSymbols,
  replaceInWorkspace,
  searchWorkspace,
  type WorkspaceFileMatches,
  type WorkspaceFileProblems,
  type WorkspaceFileReplacement,
  type WorkspaceFilterOptions,
  type WorkspaceMatch,
  type WorkspaceProblemsOptions,
  type WorkspaceProblemsResult,
  type WorkspaceReplaceOptions,
  type WorkspaceReplaceResult,
  type WorkspaceSearchOptions,
  type WorkspaceSearchResult,
  type WorkspaceSymbolMatch,
  type WorkspaceSymbolQueryOptions,
} from "./workspace/workspace-service.js";

export {
  TOML_LANGUAGE_CONFIGURATION,
  TOML_MONARCH_LANGUAGE,
  analyzeTomlText,
  formatTomlText,
  registerTomlLanguage,
  registerTomlLanguageFeatures,
  type TomlAnalysisResult,
  type TomlLanguageFeaturesHandle,
  type TomlLanguageFeaturesOptions,
} from "./language/toml-language-service.js";

export {
  EditorTabGroupModel,
  EditorWorkbenchLayout,
  type CloseAllTabsOptions,
  type EditorTabEntry,
  type EditorTabGroupChangeEvent,
  type EditorTabGroupChangeReason,
  type EditorWorkbenchChangeEvent,
  type OpenEditorTabInput,
} from "./workspace/editor-tabs.js";

export {
  XML_LANGUAGE_CONFIGURATION,
  XML_MONARCH_LANGUAGE,
  analyzeXmlText,
  formatXmlText,
  registerXmlLanguage,
  registerXmlLanguageFeatures,
  type XmlAnalysisResult,
  type XmlElementRecord,
  type XmlFormatOptions,
  type XmlLanguageFeaturesHandle,
  type XmlLanguageFeaturesOptions,
} from "./language/xml-language-service.js";

export {
  EditorOutlineModel,
  type OutlineChangeEvent,
  type OutlineChangeReason,
  type OutlineSortMode,
  type OutlineTreeItem,
} from "./workspace/editor-outline.js";

export {
  DiffPatchConflictError,
  DiffReviewSession,
  createUnifiedDiffFromText,
  formatUnifiedDiff,
  parseUnifiedDiff,
  type CreateUnifiedDiffOptions,
  type DiffCommentSide,
  type DiffFileStatus,
  type DiffLineKind,
  type DiffReviewChangeEvent,
  type DiffReviewChangeReason,
  type DiffReviewComment,
  type DiffReviewSummary,
  type DiffReviewThread,
  type DiffThreadFilter,
  type HunkReviewStatus,
  type ParsedDiffFile,
  type ParsedDiffHunk,
  type ParsedDiffLine,
} from "./workspace/diff-review.js";

export {
  INI_LANGUAGE_CONFIGURATION,
  INI_MONARCH_LANGUAGE,
  analyzeIniText,
  formatIniText,
  registerIniLanguage,
  registerIniLanguageFeatures,
  type IniAnalysisResult,
  type IniEntry,
  type IniFormatOptions,
  type IniLanguageFeaturesHandle,
  type IniLanguageFeaturesOptions,
  type IniSection,
} from "./language/ini-language-service.js";

export {
  DEFAULT_MAX_MACRO_REPLAY_STEPS,
  EditorMacroRecorder,
  EditorMacroRegistry,
  type EditorMacroDefinition,
  type EditorMacroReplayOptions,
  type EditorMacroReplayResult,
  type EditorMacroReplayTarget,
  type EditorMacroStep,
} from "./workspace/editor-macros.js";

export {
  SnippetLibrary,
  expandUserSnippet,
  type SnippetExpansionContext,
  type UserSnippetDefinition,
  type UserSnippetJsonMap,
} from "./workspace/snippet-library.js";

export {
  EditorBookmarkManager,
  type EditorBookmark,
} from "./workspace/editor-bookmarks.js";

export {
  SHELL_LANGUAGE_CONFIGURATION,
  SHELL_MONARCH_LANGUAGE,
  analyzeShellText,
  registerShellLanguage,
  registerShellLanguageFeatures,
  type ShellAnalysisResult,
  type ShellFunctionDecl,
  type ShellLanguageFeaturesHandle,
  type ShellLanguageFeaturesOptions,
  type ShellVariableDecl,
} from "./language/shell-language-service.js";

export {
  SQL_LANGUAGE_CONFIGURATION,
  SQL_MONARCH_LANGUAGE,
  analyzeSqlText,
  formatSqlText,
  registerSqlLanguage,
  registerSqlLanguageFeatures,
  type SqlAnalysisResult,
  type SqlLanguageFeaturesHandle,
  type SqlLanguageFeaturesOptions,
  type SqlSchemaObject,
} from "./language/sql-language-service.js";

import { createEditor } from "./code-editor.js";
import { createDiffEditor } from "./diff-editor.js";
import { CursorChangeReason } from "./interaction/cursor-helpers.js";
import { tokenizeText } from "./language/monarch-grammars.js";
import {
  defineTheme,
  getTheme,
  onDidChangeTheme,
  setTheme,
} from "./language/themes.js";
import {
  getModelMarkers,
  onDidChangeMarkers,
  removeAllMarkers,
  setModelMarkers,
} from "./model/markers.js";
import {
  createModel,
  getModel,
  getModels,
  onDidCreateModel,
  onWillDisposeModel,
  setModelLanguage,
} from "./model/model-registry.js";
import {
  EndOfLinePreference,
  EndOfLineSequence,
  GlyphMarginLane,
  MarkerSeverity,
  MarkerTag,
  OverviewRulerLane,
  TrackedRangeStickiness,
} from "./model/uri-events.js";
import { ScrollType } from "./view/word-wrap.js";
import {
  ContentWidgetPositionPreference,
  OverlayWidgetPositionPreference,
} from "./widgets/widget-managers.js";

export {
  analyzeShaderText,
  formatShaderText,
  registerShaderLanguageFeatures,
  type ShaderAnalysisResult,
  type ShaderDialect,
  type ShaderLanguageFeaturesHandle,
  type ShaderLanguageFeaturesOptions,
} from "./language/shader-language-service.js";

/**
 * Monaco-familiar `editor` namespace facade grouping standalone editor, diff
 * editor, model registry, theme, marker, and tokenization APIs.
 */
export const editor = {
  create: createEditor,
  createDiffEditor,
  createModel,
  getModel,
  getModels,
  setModelLanguage,
  onDidCreateModel,
  onWillDisposeModel,
  defineTheme,
  setTheme,
  getTheme,
  onDidChangeTheme,
  setModelMarkers,
  getModelMarkers,
  removeAllMarkers,
  onDidChangeMarkers,
  tokenize: tokenizeText,
  EndOfLineSequence,
  EndOfLinePreference,
  TrackedRangeStickiness,
  OverviewRulerLane,
  GlyphMarginLane,
  MarkerSeverity,
  MarkerTag,
  ScrollType,
  CursorChangeReason,
  ContentWidgetPositionPreference,
  OverlayWidgetPositionPreference,
} as const;

export {
  analyzeJsTsText,
  formatJsTsText,
  registerJsTsLanguageFeatures,
  type JsTsAnalysisResult,
  type JsTsDeclaration,
  type JsTsDeclarationKind,
  type JsTsFormatOptions,
  type JsTsLanguageFeaturesHandle,
  type JsTsLanguageFeaturesOptions,
  type JsTsLanguageId,
} from "./language/js-ts-language-service.js";
