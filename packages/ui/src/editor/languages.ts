/**
 * Monaco-compatible Language Provider Registry (`LanguageRegistry`, `languages`
 * facade) and TextMate-style Snippet Parser / Session Controller
 * (`parseSnippet`, `SnippetController`) for the `@fourjs/ui` code editor
 * subsystem.
 *
 * Original native TypeScript implementation for fourJS. Public provider
 * contracts, enum numbering, language metadata resolution, and snippet tabstop
 * semantics are designed to be compatible with the MIT-licensed Monaco Editor /
 * VS Code language services architecture.
 */

import {
  getBuiltinLanguageConfiguration,
  type DocumentFormattingEditProvider,
  type DocumentRangeFormattingEditProvider,
  type FormattingOptions,
  type LanguageConfiguration,
  type OnTypeFormattingEditProvider,
  type TextEdit,
} from "./brackets-indent.js";
import type {
  FoldingContext,
  FoldingRange,
  FoldingRangeProvider,
} from "./folding.js";
import {
  getBuiltinMonarchLanguage,
  MonarchTokenizer,
  type IMonarchLanguage,
  type ITokensProvider,
  type SemanticTokens,
  type SemanticTokensEdits,
  type SemanticTokensLegend,
} from "./monarch.js";
import type { ITextModel } from "./text-model.js";
import {
  Position,
  Range,
  Selection,
  type CancellationToken,
  type EditorDisposable,
  type IMarkdownString,
  type IModelContentChangedEvent,
  type IPosition,
  type IRange,
  type MarkerSeverity,
  type Uri,
} from "./types.js";

/** ASCII carriage return character code (`'\r'`). */
const CHAR_CR = 13;

/** ASCII line feed character code (`'\n'`). */
const CHAR_LF = 10;

/** Shared no-op disposable used by {@link NEVER_CANCELLED_TOKEN} and already-activated hooks. */
const NOOP_DISPOSABLE: EditorDisposable = {
  dispose(): void {},
};

/** Pure non-cancelled fallback token used when callers omit `token`. */
const NEVER_CANCELLED_TOKEN: CancellationToken = {
  isCancellationRequested: false,
  onCancellationRequested: () => NOOP_DISPOSABLE,
};

// ---------------------------------------------------------------------------
// Monaco-Compatible Enums & Kind Constants
// ---------------------------------------------------------------------------

/**
 * Semantic category of a {@link CompletionItem}, matching Monaco's
 * `CompletionItemKind` numeric values.
 */
export enum CompletionItemKind {
  /** Class or object method. */
  Method = 0,
  /** Standalone function. */
  Function = 1,
  /** Class constructor. */
  Constructor = 2,
  /** Class or struct field. */
  Field = 3,
  /** Local or global variable. */
  Variable = 4,
  /** Class declaration. */
  Class = 5,
  /** Struct declaration. */
  Struct = 6,
  /** Interface declaration. */
  Interface = 7,
  /** Module or namespace. */
  Module = 8,
  /** Object property. */
  Property = 9,
  /** Event member. */
  Event = 10,
  /** Language operator. */
  Operator = 11,
  /** Physical or CSS unit. */
  Unit = 12,
  /** Literal value. */
  Value = 13,
  /** Constant identifier. */
  Constant = 14,
  /** Enumeration type. */
  Enum = 15,
  /** Enumeration member. */
  EnumMember = 16,
  /** Language keyword. */
  Keyword = 17,
  /** Plain text suggestion. */
  Text = 18,
  /** Color value suggestion. */
  Color = 19,
  /** File path suggestion. */
  File = 20,
  /** Symbol reference. */
  Reference = 21,
  /** Custom color swatch. */
  Customcolor = 22,
  /** Folder path suggestion. */
  Folder = 23,
  /** Generic type parameter. */
  TypeParameter = 24,
  /** User mention or identity. */
  User = 25,
  /** Issue reference. */
  Issue = 26,
  /** TextMate-style code snippet. */
  Snippet = 27,
}

/**
 * Supplemental metadata tags for a {@link CompletionItem}.
 */
export enum CompletionItemTag {
  /** Marks a completion item as deprecated (typically rendered with strikethrough). */
  Deprecated = 1,
}

/**
 * Bitmask rules controlling how {@link CompletionItem.insertText} is applied.
 */
export enum CompletionItemInsertTextRule {
  /** Insert text literally with standard indentation adjustments. */
  None = 0,
  /** Preserve whitespace verbatim without re-indenting inserted lines. */
  KeepWhitespace = 1,
  /** Interpret `insertText` as a TextMate snippet template with tabstops and variables. */
  InsertAsSnippet = 4,
}

/**
 * Reason why completion suggestions were requested.
 */
export enum CompletionTriggerKind {
  /** Triggered manually or by typing an identifier character. */
  Invoke = 0,
  /** Triggered by typing one of a provider's trigger characters. */
  TriggerCharacter = 1,
  /** Re-triggered because a previous {@link CompletionList} was marked incomplete. */
  TriggerForIncompleteCompletions = 2,
}

/**
 * Kind of a {@link DocumentSymbol} in an outline or breadcrumb tree.
 */
export enum SymbolKind {
  /** Source file. */
  File = 0,
  /** Module declaration. */
  Module = 1,
  /** Namespace declaration. */
  Namespace = 2,
  /** Package declaration. */
  Package = 3,
  /** Class declaration. */
  Class = 4,
  /** Method member. */
  Method = 5,
  /** Property member. */
  Property = 6,
  /** Field member. */
  Field = 7,
  /** Constructor member. */
  Constructor = 8,
  /** Enumeration type. */
  Enum = 9,
  /** Interface declaration. */
  Interface = 10,
  /** Function declaration. */
  Function = 11,
  /** Variable declaration. */
  Variable = 12,
  /** Constant declaration. */
  Constant = 13,
  /** String value symbol. */
  String = 14,
  /** Numeric value symbol. */
  Number = 15,
  /** Boolean value symbol. */
  Boolean = 16,
  /** Array symbol. */
  Array = 17,
  /** Object literal symbol. */
  Object = 18,
  /** Key symbol. */
  Key = 19,
  /** Null literal symbol. */
  Null = 20,
  /** Enumeration member. */
  EnumMember = 21,
  /** Struct declaration. */
  Struct = 22,
  /** Event member. */
  Event = 23,
  /** Operator declaration. */
  Operator = 24,
  /** Generic type parameter. */
  TypeParameter = 25,
}

/**
 * Supplemental metadata tags for a {@link DocumentSymbol}.
 */
export enum SymbolTag {
  /** Marks a symbol as deprecated. */
  Deprecated = 1,
}

/**
 * Semantic access classification for a {@link DocumentHighlight}.
 */
export enum DocumentHighlightKind {
  /** Generic textual occurrence. */
  Text = 0,
  /** Read access of a symbol. */
  Read = 1,
  /** Write access of a symbol. */
  Write = 2,
}

/**
 * Semantic classification for an {@link InlayHint}.
 */
export enum InlayHintKind {
  /** Inferred or annotated type hint. */
  Type = 1,
  /** Call-site parameter name hint. */
  Parameter = 2,
}

/**
 * Reason why signature help was requested.
 */
export enum SignatureHelpTriggerKind {
  /** Manually invoked by the user. */
  Invoke = 1,
  /** Triggered by typing a signature trigger character (e.g. `"("` or `","`). */
  TriggerCharacter = 2,
  /** Re-evaluated after cursor movement or document edits while active. */
  ContentChange = 3,
}

/**
 * Reason why code actions were requested.
 */
export enum CodeActionTriggerType {
  /** Explicitly invoked by the user (e.g. Quick Fix shortcut). */
  Invoke = 1,
  /** Automatically requested by the editor (e.g. lightbulb update). */
  Auto = 2,
}

/**
 * Standard hierarchical kind identifiers for {@link CodeAction}s.
 */
export const CodeActionKind = {
  /** Quick fix for a diagnostic issue. */
  QuickFix: "quickfix",
  /** Base kind for refactoring actions. */
  Refactor: "refactor",
  /** Extract expression, method, or variable refactoring. */
  RefactorExtract: "refactor.extract",
  /** Inline variable or function refactoring. */
  RefactorInline: "refactor.inline",
  /** Rewrite or convert code structure refactoring. */
  RefactorRewrite: "refactor.rewrite",
  /** Whole-file source action. */
  Source: "source",
  /** Organize and sort imports source action. */
  SourceOrganizeImports: "source.organizeImports",
  /** Fix all auto-fixable problems in the file. */
  SourceFixAll: "source.fixAll",
} as const;

/**
 * Union of standard {@link CodeActionKind} literal values.
 */
export type CodeActionKind =
  (typeof CodeActionKind)[keyof typeof CodeActionKind];

// ---------------------------------------------------------------------------
// Core Selector, Result & Command Types
// ---------------------------------------------------------------------------

/**
 * Language identifier, list of language identifiers, or `"*"` wildcard matching
 * all languages.
 */
export type LanguageSelector = string | readonly string[];

/**
 * Synchronous or asynchronous return type produced by language providers.
 */
export type ProviderResult<T> =
  T | null | undefined | Promise<T | null | undefined>;

/**
 * Registration descriptor for a language in {@link LanguageRegistry}.
 */
export interface ILanguageExtensionPoint {
  /** Canonical unique language identifier (e.g. `"typescript"`). */
  readonly id: string;
  /** File extensions including leading dot (e.g. `[".ts", ".tsx"]`). */
  readonly extensions?: readonly string[];
  /** Exact file basenames associated with this language (e.g. `["Makefile"]`). */
  readonly filenames?: readonly string[];
  /** Human-readable display names and aliases (e.g. `["TypeScript", "ts"]`). */
  readonly aliases?: readonly string[];
  /** Associated MIME media types (e.g. `["text/typescript"]`). */
  readonly mimetypes?: readonly string[];
}

/**
 * Reference to an executable editor command attached to completions, code
 * actions, code lenses, or inlay hints.
 */
export interface EditorCommandRef {
  /** Unique registered command identifier. */
  readonly id: string;
  /** Human-readable command label. */
  readonly title: string;
  /** Optional tooltip text describing the command. */
  readonly tooltip?: string;
  /** Optional positional arguments forwarded when executing the command. */
  readonly arguments?: readonly unknown[];
}

// ---------------------------------------------------------------------------
// Completion Provider Types
// ---------------------------------------------------------------------------

/**
 * Label of a {@link CompletionItem}, either a plain string or structured label
 * with optional detail and description columns.
 */
export type CompletionItemLabel =
  | string
  | {
      /** Primary displayed completion text. */
      readonly label: string;
      /** Secondary inline detail (e.g. parameter signature). */
      readonly detail?: string;
      /** Right-aligned description (e.g. auto-import module path). */
      readonly description?: string;
    };

/**
 * Separate insert and replace ranges supported by {@link CompletionItem.range}.
 */
export interface CompletionItemRanges {
  /** Range used when inserting the completion without overwriting trailing identifier text. */
  readonly insert: IRange;
  /** Range used when replacing the full identifier under the cursor. */
  readonly replace: IRange;
}

/**
 * Single autocomplete suggestion returned by a {@link CompletionItemProvider}.
 */
export interface CompletionItem {
  /** Displayed label for this suggestion. */
  readonly label: CompletionItemLabel;
  /** Semantic item kind determining icon and grouping. */
  readonly kind: CompletionItemKind;
  /** Optional metadata tags such as {@link CompletionItemTag.Deprecated}. */
  readonly tags?: readonly CompletionItemTag[];
  /** Short type or signature summary shown alongside the item. */
  readonly detail?: string;
  /** Detailed plain-text or Markdown documentation. */
  readonly documentation?: string | IMarkdownString;
  /** Custom key used for sorting instead of `label`. */
  readonly sortText?: string;
  /** Custom key used for prefix/fuzzy filtering instead of `label`. */
  readonly filterText?: string;
  /** Whether this item should be preselected when the suggestion widget opens. */
  readonly preselect?: boolean;
  /** Text or snippet template inserted when the item is accepted. */
  readonly insertText: string;
  /** Bitmask controlling snippet expansion and whitespace preservation. */
  readonly insertTextRules?: CompletionItemInsertTextRule;
  /** Target document range(s) replaced by {@link insertText}. */
  readonly range: IRange | CompletionItemRanges;
  /** Characters that accept this completion item when typed. */
  readonly commitCharacters?: readonly string[];
  /** Additional edits applied alongside acceptance (e.g. auto-import). */
  readonly additionalTextEdits?: readonly TextEdit[];
  /** Optional command executed immediately after insertion. */
  readonly command?: EditorCommandRef;
}

/**
 * Collection of {@link CompletionItem}s returned by a
 * {@link CompletionItemProvider}.
 */
export interface CompletionList {
  /** Candidate completion items. */
  readonly suggestions: readonly CompletionItem[];
  /** When `true`, further typing should re-query the provider for updated items. */
  readonly incomplete?: boolean;
  /** Optional cleanup hook invoked when the completion list is discarded. */
  dispose?(): void;
}

/**
 * Context describing how completion was triggered.
 */
export interface CompletionContext {
  /** Mechanism that triggered completion. */
  readonly triggerKind: CompletionTriggerKind;
  /** Trigger character typed when `triggerKind` is {@link CompletionTriggerKind.TriggerCharacter}. */
  readonly triggerCharacter?: string;
}

/**
 * Provider supplying autocomplete suggestions for matching languages.
 */
export interface CompletionItemProvider {
  /** Characters that automatically trigger completion when typed (e.g. `["."]`). */
  readonly triggerCharacters?: readonly string[];
  /** Computes completion items for `position` in `model`. */
  provideCompletionItems(
    model: ITextModel,
    position: Position,
    context: CompletionContext,
    token: CancellationToken,
  ): ProviderResult<CompletionList>;
  /** Lazily resolves additional details (such as documentation) for a focused item. */
  resolveCompletionItem?(
    item: CompletionItem,
    token: CancellationToken,
  ): ProviderResult<CompletionItem>;
}

// ---------------------------------------------------------------------------
// Hover & Signature Help Provider Types
// ---------------------------------------------------------------------------

/**
 * Hover tooltip payload returned by a {@link HoverProvider}.
 */
export interface Hover {
  /** Ordered Markdown blocks rendered inside the hover widget. */
  readonly contents: readonly IMarkdownString[];
  /** Optional source range highlighted while the hover is visible. */
  readonly range?: IRange;
}

/**
 * Provider supplying contextual hover documentation at a document position.
 */
export interface HoverProvider {
  /** Computes hover information for `position` in `model`. */
  provideHover(
    model: ITextModel,
    position: Position,
    token: CancellationToken,
  ): ProviderResult<Hover>;
}

/**
 * Metadata for a single parameter within a {@link SignatureInformation}.
 */
export interface ParameterInformation {
  /** Parameter label string or `[startOffset, endOffset]` slice within the parent signature label. */
  readonly label: string | readonly [number, number];
  /** Optional plain-text or Markdown documentation for this parameter. */
  readonly documentation?: string | IMarkdownString;
}

/**
 * Single callable signature overload displayed by signature help.
 */
export interface SignatureInformation {
  /** Complete signature label string. */
  readonly label: string;
  /** Optional plain-text or Markdown documentation for the callable. */
  readonly documentation?: string | IMarkdownString;
  /** Ordered parameter descriptors belonging to this signature. */
  readonly parameters: readonly ParameterInformation[];
  /** Optional override index of the active parameter for this signature. */
  readonly activeParameter?: number;
}

/**
 * Active signature help state containing overloads and active indices.
 */
export interface SignatureHelp {
  /** Available callable signatures. */
  readonly signatures: readonly SignatureInformation[];
  /** Zero-based index of the currently active signature. */
  readonly activeSignature: number;
  /** Zero-based index of the currently active parameter. */
  readonly activeParameter: number;
}

/**
 * Disposable wrapper returned by {@link SignatureHelpProvider.provideSignatureHelp}.
 */
export interface SignatureHelpResult {
  /** Resolved {@link SignatureHelp} payload. */
  readonly value: SignatureHelp;
  /** Optional cleanup hook invoked when the signature help session closes. */
  dispose?(): void;
}

/**
 * Context describing why signature help was invoked or updated.
 */
export interface SignatureHelpContext {
  /** Trigger kind for this request. */
  readonly triggerKind: SignatureHelpTriggerKind;
  /** Character typed when triggered by a trigger or retrigger character. */
  readonly triggerCharacter?: string;
  /** `true` when signature help was already visible before this request. */
  readonly isRetrigger: boolean;
  /** Previously displayed signature help payload, if any. */
  readonly activeSignatureHelp?: SignatureHelp;
}

/**
 * Provider supplying callable signature help at a document position.
 */
export interface SignatureHelpProvider {
  /** Characters that open signature help when typed (e.g. `["(", ","]`). */
  readonly signatureHelpTriggerCharacters?: readonly string[];
  /** Characters that re-evaluate an already-open signature help widget. */
  readonly signatureHelpRetriggerCharacters?: readonly string[];
  /** Computes signature help for `position` in `model`. */
  provideSignatureHelp(
    model: ITextModel,
    position: Position,
    token: CancellationToken,
    context: SignatureHelpContext,
  ): ProviderResult<SignatureHelpResult>;
}

// ---------------------------------------------------------------------------
// Workspace Edits & Code Action Provider Types
// ---------------------------------------------------------------------------

/**
 * Text edit targeting a specific model {@link Uri} within a {@link WorkspaceEdit}.
 */
export interface WorkspaceTextEdit {
  /** Target document URI. */
  readonly resource: Uri;
  /** Range replacement edit to apply. */
  readonly textEdit: TextEdit;
  /** Optional expected document version identifier for optimistic concurrency. */
  readonly versionId?: number;
}

/**
 * Multi-file atomic set of workspace text edits.
 */
export interface WorkspaceEdit {
  /** Ordered text edits across one or more document resources. */
  readonly edits: readonly WorkspaceTextEdit[];
}

/**
 * Structural diagnostic shape passed inside {@link CodeActionContext} and
 * {@link CodeAction}, compatible with `IMarkerData`.
 */
export interface CodeActionDiagnostic {
  /** Human-readable diagnostic message. */
  readonly message: string;
  /** Diagnostic severity level. */
  readonly severity: MarkerSeverity;
  /** 1-based starting line number. */
  readonly startLineNumber: number;
  /** 1-based starting column. */
  readonly startColumn: number;
  /** 1-based ending line number. */
  readonly endLineNumber: number;
  /** 1-based ending column. */
  readonly endColumn: number;
  /** Optional machine-readable error code or linkable code descriptor. */
  readonly code?: string | { readonly value: string; readonly target: Uri };
  /** Optional producer name (e.g. `"ts"` or `"eslint"`). */
  readonly source?: string;
}

/**
 * Context passed to {@link CodeActionProvider.provideCodeActions}.
 */
export interface CodeActionContext {
  /** Diagnostics intersecting the requested range. */
  readonly markers: readonly CodeActionDiagnostic[];
  /** Optional kind prefix filter (e.g. {@link CodeActionKind.QuickFix}). */
  readonly only?: string;
  /** How code actions were triggered. */
  readonly trigger: CodeActionTriggerType;
}

/**
 * Quick fix, refactoring, or source action returned by a {@link CodeActionProvider}.
 */
export interface CodeAction {
  /** Human-readable action label. */
  readonly title: string;
  /** Optional command executed after applying {@link edit}. */
  readonly command?: EditorCommandRef;
  /** Optional workspace edit applied when the action is chosen. */
  readonly edit?: WorkspaceEdit;
  /** Optional diagnostics resolved by this action. */
  readonly diagnostics?: readonly CodeActionDiagnostic[];
  /** Optional hierarchical kind identifier (see {@link CodeActionKind}). */
  readonly kind?: string;
  /** Marks this action as the preferred quick fix for auto-fix commands. */
  readonly isPreferred?: boolean;
  /** Optional reason explaining why this action is currently disabled. */
  readonly disabled?: string;
}

/**
 * Collection of {@link CodeAction}s returned by a {@link CodeActionProvider}.
 */
export interface CodeActionList {
  /** Available code actions. */
  readonly actions: readonly CodeAction[];
  /** Optional cleanup hook invoked when the list is discarded. */
  dispose?(): void;
}

/**
 * Provider supplying quick fixes, refactorings, and source actions.
 */
export interface CodeActionProvider {
  /** Optional list of code action kind prefixes this provider may return. */
  readonly providedCodeActionKinds?: readonly string[];
  /** Computes code actions for `range` in `model`. */
  provideCodeActions(
    model: ITextModel,
    range: Range,
    context: CodeActionContext,
    token: CancellationToken,
  ): ProviderResult<CodeActionList>;
  /** Lazily resolves edits or commands for a selected code action. */
  resolveCodeAction?(
    codeAction: CodeAction,
    token: CancellationToken,
  ): ProviderResult<CodeAction>;
}

// ---------------------------------------------------------------------------
// CodeLens & Inlay Hints Provider Types
// ---------------------------------------------------------------------------

/**
 * Actionable inline annotation rendered above a source range.
 */
export interface CodeLens {
  /** Target source range to which this lens applies. */
  readonly range: IRange;
  /** Optional stable provider-assigned lens identifier. */
  readonly id?: string;
  /** Command displayed and executed when clicking this lens (may be populated lazily). */
  readonly command?: EditorCommandRef;
}

/**
 * Collection of {@link CodeLens} items returned by a {@link CodeLensProvider}.
 */
export interface CodeLensList {
  /** Lenses for the document. */
  readonly lenses: readonly CodeLens[];
  /** Optional cleanup hook invoked when the list is discarded. */
  dispose?(): void;
}

/**
 * Provider supplying inline {@link CodeLens} annotations.
 */
export interface CodeLensProvider {
  /** Computes code lenses for `model`. */
  provideCodeLenses(
    model: ITextModel,
    token: CancellationToken,
  ): ProviderResult<CodeLensList>;
  /** Lazily resolves the command for an unresolved {@link CodeLens}. */
  resolveCodeLens?(
    model: ITextModel,
    codeLens: CodeLens,
    token: CancellationToken,
  ): ProviderResult<CodeLens>;
}

/**
 * Interactive segment within a structured {@link InlayHint.label}.
 */
export interface InlayHintLabelPart {
  /** Text rendered for this label segment. */
  readonly label: string;
  /** Optional tooltip displayed when hovering over this segment. */
  readonly tooltip?: string | IMarkdownString;
  /** Optional command executed on click. */
  readonly command?: EditorCommandRef;
  /** Optional source location navigated to on go-to-definition. */
  readonly location?: Location;
}

/**
 * Inline type or parameter annotation rendered within a line of code.
 */
export interface InlayHint {
  /** Plain string or structured interactive label parts. */
  readonly label: string | readonly InlayHintLabelPart[];
  /** Optional tooltip shown when hovering over the hint. */
  readonly tooltip?: string | IMarkdownString;
  /** 1-based anchor position where the hint is rendered. */
  readonly position: IPosition;
  /** Optional semantic kind ({@link InlayHintKind.Type} or {@link InlayHintKind.Parameter}). */
  readonly kind?: InlayHintKind;
  /** Whether to render spacing before the hint. */
  readonly paddingLeft?: boolean;
  /** Whether to render spacing after the hint. */
  readonly paddingRight?: boolean;
}

/**
 * Collection of {@link InlayHint} items returned by an {@link InlayHintsProvider}.
 */
export interface InlayHintList {
  /** Hints within the requested range. */
  readonly hints: readonly InlayHint[];
  /** Optional cleanup hook invoked when the list is discarded. */
  dispose?(): void;
}

/**
 * Provider supplying inline {@link InlayHint}s for a visible range of a model.
 */
export interface InlayHintsProvider {
  /** Computes inlay hints within `range` of `model`. */
  provideInlayHints(
    model: ITextModel,
    range: Range,
    token: CancellationToken,
  ): ProviderResult<InlayHintList>;
  /** Lazily resolves tooltips, commands, or locations for an inlay hint. */
  resolveInlayHint?(
    hint: InlayHint,
    token: CancellationToken,
  ): ProviderResult<InlayHint>;
}

// ---------------------------------------------------------------------------
// Navigation, References, Highlights, Symbols & Rename Provider Types
// ---------------------------------------------------------------------------

/**
 * Source location pairing a document {@link Uri} with a 1-based {@link IRange}.
 */
export interface Location {
  /** Target document URI. */
  readonly uri: Uri;
  /** 1-based target range within the document. */
  readonly range: IRange;
}

/**
 * Rich navigation link connecting an origin selection range to a target range.
 */
export interface LocationLink {
  /** Optional range of the symbol at the origin call/reference site. */
  readonly originSelectionRange?: IRange;
  /** Target document URI. */
  readonly uri: Uri;
  /** Full enclosing target range (e.g. entire function declaration). */
  readonly range: IRange;
  /** Optional narrower range to select on navigation (e.g. identifier name). */
  readonly targetSelectionRange?: IRange;
}

/**
 * Navigation target result returned by definition, declaration, type
 * definition, and implementation providers.
 */
export type Definition =
  Location | readonly Location[] | readonly LocationLink[];

/**
 * Provider resolving symbol definitions.
 */
export interface DefinitionProvider {
  /** Resolves definition location(s) for the symbol at `position` in `model`. */
  provideDefinition(
    model: ITextModel,
    position: Position,
    token: CancellationToken,
  ): ProviderResult<Definition>;
}

/**
 * Provider resolving symbol declarations.
 */
export interface DeclarationProvider {
  /** Resolves declaration location(s) for the symbol at `position` in `model`. */
  provideDeclaration(
    model: ITextModel,
    position: Position,
    token: CancellationToken,
  ): ProviderResult<Definition>;
}

/**
 * Provider resolving type definitions for the symbol at a position.
 */
export interface TypeDefinitionProvider {
  /** Resolves type definition location(s) for the symbol at `position` in `model`. */
  provideTypeDefinition(
    model: ITextModel,
    position: Position,
    token: CancellationToken,
  ): ProviderResult<Definition>;
}

/**
 * Provider resolving concrete implementations for an interface or abstract symbol.
 */
export interface ImplementationProvider {
  /** Resolves implementation location(s) for the symbol at `position` in `model`. */
  provideImplementation(
    model: ITextModel,
    position: Position,
    token: CancellationToken,
  ): ProviderResult<Definition>;
}

/**
 * Options passed to {@link ReferenceProvider.provideReferences}.
 */
export interface ReferenceContext {
  /** Whether to include the symbol's own declaration in the returned references. */
  readonly includeDeclaration: boolean;
}

/**
 * Provider finding all references to the symbol at a position.
 */
export interface ReferenceProvider {
  /** Finds reference locations for the symbol at `position` in `model`. */
  provideReferences(
    model: ITextModel,
    position: Position,
    context: ReferenceContext,
    token: CancellationToken,
  ): ProviderResult<readonly Location[]>;
}

/**
 * Highlighted occurrence of the symbol under the cursor in the same document.
 */
export interface DocumentHighlight {
  /** 1-based range to highlight. */
  readonly range: IRange;
  /** Optional read/write/text classification. */
  readonly kind?: DocumentHighlightKind;
}

/**
 * Provider supplying same-document occurrence highlights for the symbol at a position.
 */
export interface DocumentHighlightProvider {
  /** Computes occurrence highlights for `position` in `model`. */
  provideDocumentHighlights(
    model: ITextModel,
    position: Position,
    token: CancellationToken,
  ): ProviderResult<readonly DocumentHighlight[]>;
}

/**
 * Hierarchical symbol entry returned by a {@link DocumentSymbolProvider}.
 */
export interface DocumentSymbol {
  /** Symbol identifier name. */
  readonly name: string;
  /** Supplemental detail string (e.g. type signature). */
  readonly detail: string;
  /** Semantic symbol kind. */
  readonly kind: SymbolKind;
  /** Optional metadata tags such as {@link SymbolTag.Deprecated}. */
  readonly tags?: readonly SymbolTag[];
  /** Enclosing source range of the symbol including body and comments. */
  readonly range: IRange;
  /** Narrower range selected when jumping to this symbol (typically its identifier). */
  readonly selectionRange: IRange;
  /** Optional nested child symbols (e.g. class methods). */
  readonly children?: readonly DocumentSymbol[];
}

/**
 * Provider supplying a hierarchical symbol outline for a text model.
 */
export interface DocumentSymbolProvider {
  /** Optional display name shown in outline/breadcrumb pickers. */
  readonly displayName?: string;
  /** Computes document symbols for `model`. */
  provideDocumentSymbols(
    model: ITextModel,
    token: CancellationToken,
  ): ProviderResult<readonly DocumentSymbol[]>;
}

/**
 * Prepared rename range and initial identifier text returned by
 * {@link RenameProvider.resolveRenameLocation}.
 */
export interface RenameLocation {
  /** 1-based range of the symbol to be renamed. */
  readonly range: IRange;
  /** Current text of the symbol used to prefill the rename input box. */
  readonly text: string;
}

/**
 * Provider supporting symbol rename preparation and workspace edit generation.
 */
export interface RenameProvider {
  /** Computes workspace edits renaming the symbol at `position` to `newName`. */
  provideRenameEdits(
    model: ITextModel,
    position: Position,
    newName: string,
    token: CancellationToken,
  ): ProviderResult<WorkspaceEdit>;
  /** Validates and resolves the renameable range and initial text at `position`. */
  resolveRenameLocation?(
    model: ITextModel,
    position: Position,
    token: CancellationToken,
  ): ProviderResult<RenameLocation>;
}

// ---------------------------------------------------------------------------
// Color, Link & Semantic Token Provider Types
// ---------------------------------------------------------------------------

/**
 * Normalized RGBA color with channel values in `[0, 1]`.
 */
export interface DocumentColor {
  /** Red channel in `[0, 1]`. */
  readonly red: number;
  /** Green channel in `[0, 1]`. */
  readonly green: number;
  /** Blue channel in `[0, 1]`. */
  readonly blue: number;
  /** Alpha opacity channel in `[0, 1]`. */
  readonly alpha: number;
}

/**
 * Color literal occurrence detected inside a text model.
 */
export interface ColorInformation {
  /** 1-based source range of the color literal. */
  readonly range: IRange;
  /** Normalized RGBA color value. */
  readonly color: DocumentColor;
}

/**
 * Formatted textual representation of a {@link DocumentColor} for color picker updates.
 */
export interface ColorPresentation {
  /** Formatted color string label (e.g. `"#ff0080"` or `"rgb(255, 0, 128)"`). */
  readonly label: string;
  /** Optional replacement text edit for the color range. */
  readonly textEdit?: TextEdit;
  /** Optional supplemental edits (e.g. adding a color helper import). */
  readonly additionalTextEdits?: readonly TextEdit[];
}

/**
 * Provider detecting color literals and formatting color picker presentations.
 */
export interface DocumentColorProvider {
  /** Finds all color literals in `model`. */
  provideDocumentColors(
    model: ITextModel,
    token: CancellationToken,
  ): ProviderResult<readonly ColorInformation[]>;
  /** Computes textual presentations for `colorInfo` in `model`. */
  provideColorPresentations(
    model: ITextModel,
    colorInfo: ColorInformation,
    token: CancellationToken,
  ): ProviderResult<readonly ColorPresentation[]>;
}

/**
 * Navigable hyperlink detected inside a text model.
 */
export interface ILink {
  /** 1-based range covering the clickable link text. */
  readonly range: IRange;
  /** Target URL string or {@link Uri} (may be populated lazily by `resolveLink`). */
  readonly url?: Uri | string;
  /** Optional tooltip shown when hovering over the link. */
  readonly tooltip?: string;
}

/**
 * Collection of {@link ILink} items returned by a {@link LinkProvider}.
 */
export interface ILinksList {
  /** Detected links in the document. */
  readonly links: readonly ILink[];
  /** Optional cleanup hook invoked when the list is discarded. */
  dispose?(): void;
}

/**
 * Provider detecting navigable hyperlinks inside a text model.
 */
export interface LinkProvider {
  /** Finds links within `model`. */
  provideLinks(
    model: ITextModel,
    token: CancellationToken,
  ): ProviderResult<ILinksList>;
  /** Lazily resolves the target URL of an unresolved link. */
  resolveLink?(link: ILink, token: CancellationToken): ProviderResult<ILink>;
}

/**
 * Provider supplying full or incremental document-wide semantic tokens.
 */
export interface DocumentSemanticTokensProvider {
  /** Returns the legend describing semantic token types and modifier bit flags. */
  getLegend(): SemanticTokensLegend;
  /** Computes full {@link SemanticTokens} or delta {@link SemanticTokensEdits} for `model`. */
  provideDocumentSemanticTokens(
    model: ITextModel,
    lastResultId: string | null,
    token: CancellationToken,
  ): ProviderResult<SemanticTokens | SemanticTokensEdits>;
  /** Notifies the provider that a cached `resultId` is no longer retained by the editor. */
  releaseDocumentSemanticTokens?(resultId: string | undefined): void;
}

/**
 * Provider supplying semantic tokens scoped to a specific document {@link Range}.
 */
export interface DocumentRangeSemanticTokensProvider {
  /** Returns the legend describing semantic token types and modifier bit flags. */
  getLegend(): SemanticTokensLegend;
  /** Computes {@link SemanticTokens} covering `range` in `model`. */
  provideDocumentRangeSemanticTokens(
    model: ITextModel,
    range: Range,
    token: CancellationToken,
  ): ProviderResult<SemanticTokens>;
}

// ---------------------------------------------------------------------------
// TextMate-Style Snippet Parser & Session Controller
// ---------------------------------------------------------------------------

/**
 * Variable values substituted into snippet templates (e.g. `$TM_SELECTED_TEXT`
 * or `${TM_FILENAME:untitled}`).
 */
export interface SnippetVariables {
  /** Text selected at the time the snippet was inserted. */
  readonly TM_SELECTED_TEXT?: string;
  /** Full contents of the line where the snippet was inserted. */
  readonly TM_CURRENT_LINE?: string;
  /** 1-based line number where the snippet was inserted. */
  readonly TM_LINE_NUMBER?: string;
  /** Base filename of the current document. */
  readonly TM_FILENAME?: string;
  /** Additional custom variables accessible by name. */
  readonly [key: string]: string | undefined;
}

/**
 * Single tabstop group inside a {@link ParsedSnippet}, combining all mirrored
 * occurrences of the same tabstop index.
 */
export interface SnippetTabstop {
  /** Numeric tabstop index (`1, 2, ..., N`, or `0` for the final exit tabstop). */
  readonly index: number;
  /** One or more 1-based document ranges belonging to this tabstop (multiple when mirrored). */
  readonly ranges: readonly Range[];
  /** Expanded default placeholder text for this tabstop. */
  readonly defaultText: string;
  /** Optional choice list for `${n|a,b,c|}` choice tabstops. */
  readonly choices?: readonly string[];
}

/**
 * Result of parsing and expanding a TextMate-style snippet template via
 * {@link parseSnippet}.
 */
export interface ParsedSnippet {
  /** Fully expanded text ready for insertion into a text model. */
  readonly text: string;
  /** Ordered tabstops (`1, 2, ..., N, 0`) with `$0` always positioned last. */
  readonly tabstops: readonly SnippetTabstop[];
}

type SnippetAstNode =
  | { readonly kind: "text"; readonly value: string }
  | {
      readonly kind: "tabstop";
      readonly index: number;
      readonly children: readonly SnippetAstNode[];
      readonly choices?: readonly string[];
    }
  | {
      readonly kind: "variable";
      readonly name: string;
      readonly fallback: readonly SnippetAstNode[];
    };

function isDigitChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57;
}

function isIdentStart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95
  );
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || isDigitChar(ch);
}

function parseSnippetNodes(
  template: string,
  startPos: number,
  stopOnCloseBrace: boolean,
): { readonly nodes: SnippetAstNode[]; readonly nextPos: number } {
  const nodes: SnippetAstNode[] = [];
  let pos = startPos;
  let plain = "";

  const flushPlain = (): void => {
    if (plain.length > 0) {
      nodes.push({ kind: "text", value: plain });
      plain = "";
    }
  };

  while (pos < template.length) {
    const ch = template[pos];

    if (stopOnCloseBrace && ch === "}") {
      break;
    }

    if (ch === "\\" && pos + 1 < template.length) {
      const next = template[pos + 1];
      if (next === "$" || next === "}" || next === "\\") {
        plain += next;
        pos += 2;
        continue;
      }
      plain += ch;
      pos += 1;
      continue;
    }

    if (ch === "$" && pos + 1 < template.length) {
      const next = template[pos + 1];

      // $0, $1, $12...
      if (isDigitChar(next)) {
        let end = pos + 1;
        while (end < template.length && isDigitChar(template[end])) {
          end++;
        }
        flushPlain();
        nodes.push({
          kind: "tabstop",
          index: Number(template.slice(pos + 1, end)),
          children: [],
        });
        pos = end;
        continue;
      }

      // $VAR
      if (isIdentStart(next)) {
        let end = pos + 1;
        while (end < template.length && isIdentPart(template[end])) {
          end++;
        }
        flushPlain();
        nodes.push({
          kind: "variable",
          name: template.slice(pos + 1, end),
          fallback: [],
        });
        pos = end;
        continue;
      }

      // ${...}
      if (next === "{") {
        const braced = parseBracedExpression(template, pos + 2);
        if (braced !== null) {
          flushPlain();
          nodes.push(braced.node);
          pos = braced.nextPos;
          continue;
        }
      }
    }

    plain += ch;
    pos += 1;
  }

  flushPlain();
  return { nodes, nextPos: pos };
}

function parseChoices(
  template: string,
  startPos: number,
): { readonly choices: string[]; readonly nextPos: number } | null {
  const choices: string[] = [];
  let current = "";
  let pos = startPos;

  while (pos < template.length) {
    const ch = template[pos];
    if (ch === "\\" && pos + 1 < template.length) {
      const escaped = template[pos + 1];
      if (escaped === "," || escaped === "|" || escaped === "\\") {
        current += escaped;
        pos += 2;
        continue;
      }
      current += ch;
      pos += 1;
      continue;
    }
    if (ch === ",") {
      choices.push(current);
      current = "";
      pos += 1;
      continue;
    }
    if (ch === "|" && pos + 1 < template.length && template[pos + 1] === "}") {
      choices.push(current);
      return { choices, nextPos: pos + 2 };
    }
    current += ch;
    pos += 1;
  }

  return null;
}

function parseBracedExpression(
  template: string,
  startPos: number,
): { readonly node: SnippetAstNode; readonly nextPos: number } | null {
  if (startPos >= template.length) {
    return null;
  }

  // Tabstop: ${1}, ${1:default}, ${1|a,b,c|}
  if (isDigitChar(template[startPos])) {
    let end = startPos;
    while (end < template.length && isDigitChar(template[end])) {
      end++;
    }
    const index = Number(template.slice(startPos, end));
    if (end >= template.length) {
      return null;
    }

    const delim = template[end];
    if (delim === "}") {
      return {
        node: { kind: "tabstop", index, children: [] },
        nextPos: end + 1,
      };
    }
    if (delim === ":") {
      const inner = parseSnippetNodes(template, end + 1, true);
      if (inner.nextPos < template.length && template[inner.nextPos] === "}") {
        return {
          node: { kind: "tabstop", index, children: inner.nodes },
          nextPos: inner.nextPos + 1,
        };
      }
      return null;
    }
    if (delim === "|") {
      const parsed = parseChoices(template, end + 1);
      if (parsed !== null) {
        const firstChoice = parsed.choices[0];
        return {
          node: {
            kind: "tabstop",
            index,
            children:
              firstChoice.length > 0
                ? [{ kind: "text", value: firstChoice }]
                : [],
            choices: parsed.choices,
          },
          nextPos: parsed.nextPos,
        };
      }
      return null;
    }
    return null;
  }

  // Variable: ${VAR}, ${VAR:fallback}
  if (isIdentStart(template[startPos])) {
    let end = startPos;
    while (end < template.length && isIdentPart(template[end])) {
      end++;
    }
    const name = template.slice(startPos, end);
    if (end >= template.length) {
      return null;
    }

    const delim = template[end];
    if (delim === "}") {
      return {
        node: { kind: "variable", name, fallback: [] },
        nextPos: end + 1,
      };
    }
    if (delim === ":") {
      const inner = parseSnippetNodes(template, end + 1, true);
      if (inner.nextPos < template.length && template[inner.nextPos] === "}") {
        return {
          node: { kind: "variable", name, fallback: inner.nodes },
          nextPos: inner.nextPos + 1,
        };
      }
      return null;
    }
    return null;
  }

  return null;
}

function resolveVariableValue(
  name: string,
  variables: SnippetVariables | undefined,
): string | undefined {
  if (!variables) {
    return undefined;
  }
  if (Object.prototype.hasOwnProperty.call(variables, name)) {
    return variables[name];
  }
  return undefined;
}

function previewNodesText(
  nodes: readonly SnippetAstNode[],
  variables: SnippetVariables | undefined,
): string {
  let out = "";
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.kind === "text") {
      out += node.value;
    } else if (node.kind === "tabstop") {
      out += previewNodesText(node.children, variables);
    } else {
      const val = resolveVariableValue(node.name, variables);
      if (val !== undefined && (val.length > 0 || node.fallback.length === 0)) {
        out += val;
      } else {
        out += previewNodesText(node.fallback, variables);
      }
    }
  }
  return out;
}

function collectCanonicalDefaults(
  nodes: readonly SnippetAstNode[],
  variables: SnippetVariables | undefined,
  defaults: Map<number, string>,
  choicesMap: Map<number, readonly string[]>,
): void {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.kind === "tabstop") {
      if (node.choices !== undefined && !choicesMap.has(node.index)) {
        choicesMap.set(node.index, node.choices);
      }
      if (node.children.length > 0) {
        if (!defaults.has(node.index)) {
          defaults.set(node.index, previewNodesText(node.children, variables));
        }
        collectCanonicalDefaults(
          node.children,
          variables,
          defaults,
          choicesMap,
        );
      }
    } else if (node.kind === "variable") {
      const val = resolveVariableValue(node.name, variables);
      if ((val === undefined || val.length === 0) && node.fallback.length > 0) {
        collectCanonicalDefaults(
          node.fallback,
          variables,
          defaults,
          choicesMap,
        );
      }
    }
  }
}

/**
 * Parses and expands a TextMate/Monaco snippet `template` anchored at 1-based
 * `basePosition`, resolving `$1`, `${1:default}`, `${1|a,b,c|}`, `$0`, `$VAR`,
 * `${VAR:fallback}`, escaped `\$`/`\}`/`\\`, multi-line coordinate offsets,
 * and mirrored tabstops.
 *
 * Returned tabstops are ordered `1, 2, ..., N, 0` with `$0` always positioned
 * last (an implicit `$0` is appended at the end of the expanded snippet when
 * omitted from `template`).
 */
export function parseSnippet(
  template: string,
  basePosition: IPosition,
  variables?: SnippetVariables,
): ParsedSnippet {
  const { nodes } = parseSnippetNodes(template, 0, false);
  const canonicalDefaults = new Map<number, string>();
  const canonicalChoices = new Map<number, readonly string[]>();
  collectCanonicalDefaults(
    nodes,
    variables,
    canonicalDefaults,
    canonicalChoices,
  );

  const chunks: string[] = [];
  let line = basePosition.lineNumber;
  let col = basePosition.column;

  const tabstopBuckets = new Map<
    number,
    {
      readonly ranges: Range[];
      defaultText: string;
      choices?: readonly string[];
    }
  >();

  const emitText = (value: string): void => {
    if (value.length === 0) {
      return;
    }
    chunks.push(value);
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      if (code === CHAR_CR) {
        if (i + 1 < value.length && value.charCodeAt(i + 1) === CHAR_LF) {
          i++;
        }
        line += 1;
        col = 1;
      } else if (code === CHAR_LF) {
        line += 1;
        col = 1;
      } else {
        col += 1;
      }
    }
  };

  const renderNodes = (list: readonly SnippetAstNode[]): void => {
    for (let i = 0; i < list.length; i++) {
      const node = list[i];
      if (node.kind === "text") {
        emitText(node.value);
      } else if (node.kind === "variable") {
        const val = resolveVariableValue(node.name, variables);
        if (
          val !== undefined &&
          (val.length > 0 || node.fallback.length === 0)
        ) {
          emitText(val);
        } else if (node.fallback.length > 0) {
          renderNodes(node.fallback);
        }
      } else {
        const startLine = line;
        const startCol = col;
        const startChunkLen = chunks.length;

        if (node.children.length > 0) {
          renderNodes(node.children);
        } else {
          const mirrored = canonicalDefaults.get(node.index);
          if (mirrored !== undefined && mirrored.length > 0) {
            emitText(mirrored);
          }
        }

        const range = new Range(startLine, startCol, line, col);
        const emitted = chunks.slice(startChunkLen).join("");
        const bucket = tabstopBuckets.get(node.index);
        if (bucket) {
          bucket.ranges.push(range);
        } else {
          const choices = canonicalChoices.get(node.index);
          tabstopBuckets.set(
            node.index,
            choices !== undefined
              ? { ranges: [range], defaultText: emitted, choices }
              : { ranges: [range], defaultText: emitted },
          );
        }
      }
    }
  };

  renderNodes(nodes);

  if (!tabstopBuckets.has(0)) {
    tabstopBuckets.set(0, {
      ranges: [new Range(line, col, line, col)],
      defaultText: "",
    });
  }

  const sortedIndices = Array.from(tabstopBuckets.keys()).sort((a, b) => {
    if (a === 0) return 1;
    if (b === 0) return -1;
    return a - b;
  });

  const tabstops: SnippetTabstop[] = [];
  for (let i = 0; i < sortedIndices.length; i++) {
    const idx = sortedIndices[i];
    const bucket = tabstopBuckets.get(idx)!;
    tabstops.push(
      bucket.choices !== undefined
        ? {
            index: idx,
            ranges: bucket.ranges,
            defaultText: bucket.defaultText,
            choices: bucket.choices,
          }
        : {
            index: idx,
            ranges: bucket.ranges,
            defaultText: bucket.defaultText,
          },
    );
  }

  return {
    text: chunks.join(""),
    tabstops,
  };
}

function indentMultilineTemplate(template: string, lineIndent: string): string {
  if (lineIndent.length === 0) {
    return template;
  }
  return template.replace(/\r\n|\n/g, (newline) => `${newline}${lineIndent}`);
}

function extractFilenameFromUri(uri: Uri): string {
  const path = uri.path;
  if (path.length === 0) {
    return "";
  }
  const slashIdx = path.lastIndexOf("/");
  return slashIdx >= 0 ? path.slice(slashIdx + 1) : path;
}

interface TrackedSnippetTabstop {
  readonly index: number;
  readonly defaultText: string;
  readonly choices?: readonly string[];
  ranges: Range[];
}

interface ActiveSnippetSession {
  readonly model: ITextModel;
  readonly contentListener: EditorDisposable;
  readonly disposeListener: EditorDisposable;
  readonly tabstops: readonly TrackedSnippetTabstop[];
  activeTabstopPos: number;
}

function computeTextEndPosition(start: IPosition, text: string): IPosition {
  if (text.length === 0) {
    return { lineNumber: start.lineNumber, column: start.column };
  }
  let lineDelta = 0;
  let lastLineStart = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === CHAR_CR) {
      if (i + 1 < text.length && text.charCodeAt(i + 1) === CHAR_LF) {
        i++;
      }
      lineDelta++;
      lastLineStart = i + 1;
    } else if (code === CHAR_LF) {
      lineDelta++;
      lastLineStart = i + 1;
    }
  }
  if (lineDelta === 0) {
    return {
      lineNumber: start.lineNumber,
      column: start.column + text.length,
    };
  }
  return {
    lineNumber: start.lineNumber + lineDelta,
    column: 1 + (text.length - lastLineStart),
  };
}

function shiftPosAfterEdit(
  pos: IPosition,
  editEnd: IPosition,
  newEnd: IPosition,
): IPosition {
  if (pos.lineNumber > editEnd.lineNumber) {
    return {
      lineNumber: pos.lineNumber + (newEnd.lineNumber - editEnd.lineNumber),
      column: pos.column,
    };
  }
  return {
    lineNumber: newEnd.lineNumber,
    column: newEnd.column + (pos.column - editEnd.column),
  };
}

function adjustTabstopRangeForEdit(
  range: Range,
  editStart: IPosition,
  editEnd: IPosition,
  newEnd: IPosition,
): Range {
  const start = range.getStartPosition();
  const end = range.getEndPosition();
  const isPureInsert = Position.equals(editStart, editEnd);

  // Pure insertion at an empty tabstop expands it to cover the typed text.
  if (
    isPureInsert &&
    Position.equals(start, end) &&
    Position.equals(editStart, start)
  ) {
    return Range.fromPositions(start, newEnd);
  }

  // Edit strictly before (or ending right at) this range -> shift both ends.
  if (Position.compare(editEnd, start) <= 0) {
    return Range.fromPositions(
      shiftPosAfterEdit(start, editEnd, newEnd),
      shiftPosAfterEdit(end, editEnd, newEnd),
    );
  }

  // Edit strictly after (or starting right at) this range -> unaffected.
  if (Position.compare(end, editStart) <= 0) {
    return range;
  }

  // Exact replacement of the tabstop range -> update range to the new text.
  if (Position.equals(editStart, start) && Position.equals(editEnd, end)) {
    return Range.fromPositions(editStart, newEnd);
  }

  // Edit inside the range -> keep start and shift end.
  if (
    Position.compare(start, editStart) <= 0 &&
    Position.compare(editEnd, end) <= 0
  ) {
    return Range.fromPositions(start, shiftPosAfterEdit(end, editEnd, newEnd));
  }

  // Edit spans across start or end -> clamp conservatively.
  const nextStart = Position.compare(editStart, start) <= 0 ? newEnd : start;
  const nextEnd =
    Position.compare(editEnd, end) < 0
      ? shiftPosAfterEdit(end, editEnd, newEnd)
      : newEnd;
  return Range.fromPositions(nextStart, nextEnd);
}

/**
 * Manages an interactive TextMate/Monaco snippet expansion session on an
 * {@link ITextModel}, tracking tabstop ranges through live document edits and
 * advancing or rewinding across tabstops until `$0` is reached.
 */
export class SnippetController implements EditorDisposable {
  #session: ActiveSnippetSession | null = null;

  /**
   * Expands `template`, replaces `selection` in `model`, starts a tracked
   * tabstop session when numbered tabstops (`$1`..`$N`) exist, and returns the
   * initial cursor {@link Selection}s for the first tabstop (or `$0`).
   */
  insertSnippet(
    model: ITextModel,
    selection: Selection,
    template: string,
    variables?: SnippetVariables,
  ): Selection[] {
    this.cancel();

    const startPos = selection.getStartPosition();
    const currentLine = model.getLineContent(startPos.lineNumber);
    const prefix = currentLine.slice(0, startPos.column - 1);
    const indentMatch = /^([ \t]*)/.exec(prefix);
    const lineIndent = indentMatch ? indentMatch[1] : "";

    const mergedVariables: Record<string, string | undefined> = {
      TM_SELECTED_TEXT: model.getValueInRange(selection),
      TM_CURRENT_LINE: currentLine,
      TM_LINE_NUMBER: String(startPos.lineNumber),
      TM_FILENAME: extractFilenameFromUri(model.uri),
      ...variables,
    };

    const preparedTemplate = indentMultilineTemplate(template, lineIndent);
    const parsed = parseSnippet(preparedTemplate, startPos, mergedVariables);

    const firstTabstop = parsed.tabstops[0];
    const initialSelections = firstTabstop.ranges.map((r) =>
      Selection.fromRange(r),
    );

    model.pushEditOperations(
      [selection],
      [
        {
          range: selection,
          text: parsed.text,
          forceMoveMarkers: true,
        },
      ],
      () => initialSelections,
    );

    if (firstTabstop.index === 0) {
      return initialSelections;
    }

    const trackedTabstops: TrackedSnippetTabstop[] = parsed.tabstops.map(
      (ts) =>
        ts.choices !== undefined
          ? {
              index: ts.index,
              defaultText: ts.defaultText,
              choices: ts.choices,
              ranges: [...ts.ranges],
            }
          : {
              index: ts.index,
              defaultText: ts.defaultText,
              ranges: [...ts.ranges],
            },
    );

    const contentListener = model.onDidChangeContent((event) => {
      this.#handleModelContentChanged(event);
    });
    const disposeListener = model.onWillDispose(() => {
      this.cancel();
    });

    this.#session = {
      model,
      contentListener,
      disposeListener,
      tabstops: trackedTabstops,
      activeTabstopPos: 0,
    };

    return this.#readTabstopSelections(this.#session, 0);
  }

  /**
   * Returns `true` when an interactive snippet tabstop session is active.
   */
  isActive(): boolean {
    return this.#session !== null;
  }

  /**
   * Returns the currently active {@link SnippetTabstop} with live tracked
   * ranges, or `null` when no snippet session is active.
   */
  getActiveTabstop(): SnippetTabstop | null {
    if (this.#session === null) {
      return null;
    }
    return this.#materializeTabstop(
      this.#session,
      this.#session.activeTabstopPos,
    );
  }

  /**
   * Advances to the next tabstop and returns {@link Selection}s covering all
   * of its (possibly mirrored) ranges. Reaching `$0` ends the snippet session.
   * Returns `null` when no session is active.
   */
  nextTabstop(): Selection[] | null {
    const session = this.#session;
    if (session === null) {
      return null;
    }

    const nextPos = session.activeTabstopPos + 1;
    session.activeTabstopPos = nextPos;
    const selections = this.#readTabstopSelections(session, nextPos);
    const target = session.tabstops[nextPos];

    if (target.index === 0) {
      this.cancel();
    }

    return selections;
  }

  /**
   * Moves backward to the previous tabstop (clamped at the first tabstop) and
   * returns {@link Selection}s covering all of its ranges. Returns `null` when
   * no session is active.
   */
  prevTabstop(): Selection[] | null {
    const session = this.#session;
    if (session === null) {
      return null;
    }

    if (session.activeTabstopPos > 0) {
      session.activeTabstopPos -= 1;
    }
    return this.#readTabstopSelections(session, session.activeTabstopPos);
  }

  /**
   * Cancels the active snippet session and unsubscribes from model events.
   * Safe to call when no session is active.
   */
  cancel(): void {
    const session = this.#session;
    if (session === null) {
      return;
    }
    this.#session = null;
    session.contentListener.dispose();
    session.disposeListener.dispose();
  }

  /**
   * Disposes the controller and cancels any active snippet session.
   */
  dispose(): void {
    this.cancel();
  }

  #handleModelContentChanged(event: IModelContentChangedEvent): void {
    const session = this.#session!;
    if (event.isFlush) {
      this.cancel();
      return;
    }
    for (let c = 0; c < event.changes.length; c++) {
      const change = event.changes[c];
      const editStart = change.range.getStartPosition();
      const editEnd = change.range.getEndPosition();
      const newEnd = computeTextEndPosition(editStart, change.text);

      for (let t = 0; t < session.tabstops.length; t++) {
        const ts = session.tabstops[t];
        ts.ranges = ts.ranges.map((r) =>
          adjustTabstopRangeForEdit(r, editStart, editEnd, newEnd),
        );
      }
    }
  }

  #readTabstopSelections(
    session: ActiveSnippetSession,
    tabstopPos: number,
  ): Selection[] {
    return session.tabstops[tabstopPos].ranges.map((r) =>
      Selection.fromRange(r),
    );
  }

  #materializeTabstop(
    session: ActiveSnippetSession,
    tabstopPos: number,
  ): SnippetTabstop {
    const ts = session.tabstops[tabstopPos];
    const ranges = [...ts.ranges];
    return ts.choices !== undefined
      ? {
          index: ts.index,
          ranges,
          defaultText: ts.defaultText,
          choices: ts.choices,
        }
      : {
          index: ts.index,
          ranges,
          defaultText: ts.defaultText,
        };
  }
}

// ---------------------------------------------------------------------------
// Built-In Language Metadata & Internal Provider Store
// ---------------------------------------------------------------------------

const BUILTIN_LANGUAGE_EXTENSION_POINTS: readonly ILanguageExtensionPoint[] = [
  {
    id: "plaintext",
    extensions: [".txt", ".text", ".log"],
    aliases: ["Plain Text", "plaintext", "text"],
    mimetypes: ["text/plain"],
  },
  {
    id: "javascript",
    extensions: [".js", ".mjs", ".cjs", ".jsx", ".es6"],
    aliases: ["JavaScript", "javascript", "js"],
    mimetypes: ["text/javascript", "application/javascript"],
  },
  {
    id: "typescript",
    extensions: [".ts", ".mts", ".cts", ".tsx"],
    aliases: ["TypeScript", "typescript", "ts"],
    mimetypes: ["text/typescript"],
  },
  {
    id: "json",
    extensions: [".json", ".jsonc", ".webmanifest"],
    aliases: ["JSON", "json"],
    mimetypes: ["application/json"],
  },
  {
    id: "html",
    extensions: [".html", ".htm", ".shtml", ".xhtml"],
    aliases: ["HTML", "html", "htm"],
    mimetypes: ["text/html"],
  },
  {
    id: "css",
    extensions: [".css"],
    aliases: ["CSS", "css"],
    mimetypes: ["text/css"],
  },
  {
    id: "markdown",
    extensions: [".md", ".markdown", ".mdown", ".mkd", ".mdx"],
    aliases: ["Markdown", "markdown", "md"],
    mimetypes: ["text/markdown"],
  },
  {
    id: "python",
    extensions: [".py", ".pyw", ".pyi"],
    aliases: ["Python", "python", "py"],
    mimetypes: ["text/x-python"],
  },
  {
    id: "glsl",
    extensions: [
      ".glsl",
      ".vert",
      ".frag",
      ".geom",
      ".comp",
      ".tesc",
      ".tese",
      ".vs",
      ".fs",
    ],
    aliases: ["GLSL", "glsl"],
    mimetypes: ["text/x-glsl"],
  },
  {
    id: "wgsl",
    extensions: [".wgsl"],
    aliases: ["WGSL", "wgsl"],
    mimetypes: ["text/wgsl"],
  },
];

interface MutableLanguageEntry {
  readonly id: string;
  readonly encodedId: number;
  readonly extensions: string[];
  readonly filenames: string[];
  readonly aliases: string[];
  readonly mimetypes: string[];
}

interface ProviderRegistration<T> {
  readonly id: number;
  readonly selector: LanguageSelector;
  readonly provider: T;
}

function selectorMatches(
  selector: LanguageSelector,
  languageId: string,
): boolean {
  if (typeof selector === "string") {
    return selector === "*" || selector === languageId;
  }
  for (let i = 0; i < selector.length; i++) {
    const entry = selector[i];
    if (entry === "*" || entry === languageId) {
      return true;
    }
  }
  return false;
}

class ProviderStore<T> {
  #nextId = 1;
  #entries: ProviderRegistration<T>[] = [];

  add(selector: LanguageSelector, provider: T): EditorDisposable {
    const id = this.#nextId++;
    this.#entries.push({ id, selector, provider });
    let active = true;
    return {
      dispose: (): void => {
        if (!active) return;
        active = false;
        this.#entries = this.#entries.filter((entry) => entry.id !== id);
      },
    };
  }

  get(languageId: string): T[] {
    const result: T[] = [];
    for (let i = 0; i < this.#entries.length; i++) {
      const entry = this.#entries[i];
      if (selectorMatches(entry.selector, languageId)) {
        result.push(entry.provider);
      }
    }
    return result;
  }

  clear(): void {
    this.#entries = [];
  }
}

interface StackedOverride<T> {
  readonly id: number;
  readonly value: T;
}

class LanguageOverrideStack<T> {
  #nextId = 1;
  readonly #stacks = new Map<string, StackedOverride<T>[]>();

  push(languageId: string, value: T): EditorDisposable {
    const id = this.#nextId++;
    let stack = this.#stacks.get(languageId);
    if (!stack) {
      stack = [];
      this.#stacks.set(languageId, stack);
    }
    stack.push({ id, value });

    let active = true;
    return {
      dispose: (): void => {
        if (!active) return;
        active = false;
        const current = this.#stacks.get(languageId);
        if (!current) return;
        const next = current.filter((item) => item.id !== id);
        if (next.length === 0) {
          this.#stacks.delete(languageId);
        } else {
          this.#stacks.set(languageId, next);
        }
      },
    };
  }

  peek(languageId: string): T | null {
    const stack = this.#stacks.get(languageId);
    if (!stack || stack.length === 0) {
      return null;
    }
    return stack[stack.length - 1].value;
  }

  clear(): void {
    this.#stacks.clear();
  }
}

function mergeUniqueStrings(
  target: string[],
  incoming: readonly string[] | undefined,
): void {
  if (!incoming) return;
  for (let i = 0; i < incoming.length; i++) {
    const item = incoming[i];
    if (!target.includes(item)) {
      target.push(item);
    }
  }
}

function isDefinitionArray(
  def: Definition,
): def is readonly Location[] | readonly LocationLink[] {
  return Array.isArray(def);
}

function codeActionKindMatchesFilter(
  providedKinds: readonly string[] | undefined,
  only: string | undefined,
): boolean {
  if (!only || !providedKinds || providedKinds.length === 0) {
    return true;
  }
  for (let i = 0; i < providedKinds.length; i++) {
    const kind = providedKinds[i];
    if (
      kind === only ||
      kind.startsWith(`${only}.`) ||
      only.startsWith(`${kind}.`)
    ) {
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// LanguageRegistry
// ---------------------------------------------------------------------------

/**
 * Central Monaco-compatible registry for language metadata, language
 * configurations, syntax tokenizers, activation hooks, and all 22 language
 * intelligence provider families with cooperative cancellation and fan-out
 * query helpers.
 */
export class LanguageRegistry implements EditorDisposable {
  #nextEncodedLanguageId = 1;
  readonly #languages = new Map<string, MutableLanguageEntry>();
  readonly #languageConfigs =
    new LanguageOverrideStack<LanguageConfiguration>();
  readonly #tokenProviders = new LanguageOverrideStack<ITokensProvider>();
  readonly #builtinTokenizers = new Map<string, ITokensProvider>();

  readonly #activatedLanguages = new Set<string>();
  #nextActivationListenerId = 1;
  readonly #activationListeners = new Map<
    string,
    Array<{ readonly id: number; readonly callback: () => void }>
  >();

  readonly #completionProviders = new ProviderStore<CompletionItemProvider>();
  readonly #hoverProviders = new ProviderStore<HoverProvider>();
  readonly #signatureHelpProviders = new ProviderStore<SignatureHelpProvider>();
  readonly #codeActionProviders = new ProviderStore<CodeActionProvider>();
  readonly #codeLensProviders = new ProviderStore<CodeLensProvider>();
  readonly #inlayHintsProviders = new ProviderStore<InlayHintsProvider>();
  readonly #definitionProviders = new ProviderStore<DefinitionProvider>();
  readonly #declarationProviders = new ProviderStore<DeclarationProvider>();
  readonly #typeDefinitionProviders =
    new ProviderStore<TypeDefinitionProvider>();
  readonly #implementationProviders =
    new ProviderStore<ImplementationProvider>();
  readonly #referenceProviders = new ProviderStore<ReferenceProvider>();
  readonly #documentHighlightProviders =
    new ProviderStore<DocumentHighlightProvider>();
  readonly #documentSymbolProviders =
    new ProviderStore<DocumentSymbolProvider>();
  readonly #renameProviders = new ProviderStore<RenameProvider>();
  readonly #foldingRangeProviders = new ProviderStore<FoldingRangeProvider>();
  readonly #documentFormattingProviders =
    new ProviderStore<DocumentFormattingEditProvider>();
  readonly #documentRangeFormattingProviders =
    new ProviderStore<DocumentRangeFormattingEditProvider>();
  readonly #onTypeFormattingProviders =
    new ProviderStore<OnTypeFormattingEditProvider>();
  readonly #documentSemanticTokensProviders =
    new ProviderStore<DocumentSemanticTokensProvider>();
  readonly #documentRangeSemanticTokensProviders =
    new ProviderStore<DocumentRangeSemanticTokensProvider>();
  readonly #colorProviders = new ProviderStore<DocumentColorProvider>();
  readonly #linkProviders = new ProviderStore<LinkProvider>();

  /**
   * Creates a new {@link LanguageRegistry} pre-seeded with the 10 built-in
   * fourJS editor languages (`plaintext`, `javascript`, `typescript`, `json`,
   * `html`, `css`, `markdown`, `python`, `glsl`, `wgsl`).
   */
  constructor() {
    for (let i = 0; i < BUILTIN_LANGUAGE_EXTENSION_POINTS.length; i++) {
      this.register(BUILTIN_LANGUAGE_EXTENSION_POINTS[i]);
    }
  }

  // --- Language Registration & Resolution ----------------------------------

  /**
   * Registers a language extension point, merging extensions, filenames,
   * aliases, and MIME types if `language.id` is already registered.
   */
  register(language: ILanguageExtensionPoint): void {
    const existing = this.#languages.get(language.id);
    if (existing) {
      mergeUniqueStrings(existing.extensions, language.extensions);
      mergeUniqueStrings(existing.filenames, language.filenames);
      mergeUniqueStrings(existing.aliases, language.aliases);
      mergeUniqueStrings(existing.mimetypes, language.mimetypes);
      return;
    }

    const entry: MutableLanguageEntry = {
      id: language.id,
      encodedId: this.#nextEncodedLanguageId++,
      extensions: language.extensions ? [...language.extensions] : [],
      filenames: language.filenames ? [...language.filenames] : [],
      aliases: language.aliases ? [...language.aliases] : [],
      mimetypes: language.mimetypes ? [...language.mimetypes] : [],
    };
    this.#languages.set(language.id, entry);
  }

  /**
   * Returns a snapshot array of all registered {@link ILanguageExtensionPoint}s.
   */
  getLanguages(): ILanguageExtensionPoint[] {
    const list: ILanguageExtensionPoint[] = [];
    for (const entry of this.#languages.values()) {
      list.push({
        id: entry.id,
        extensions:
          entry.extensions.length > 0 ? [...entry.extensions] : undefined,
        filenames:
          entry.filenames.length > 0 ? [...entry.filenames] : undefined,
        aliases: entry.aliases.length > 0 ? [...entry.aliases] : undefined,
        mimetypes:
          entry.mimetypes.length > 0 ? [...entry.mimetypes] : undefined,
      });
    }
    return list;
  }

  /**
   * Returns the deterministic numeric language identifier assigned to
   * `languageId`, or `0` when `languageId` has not been registered.
   */
  getEncodedLanguageId(languageId: string): number {
    return this.#languages.get(languageId)?.encodedId ?? 0;
  }

  /**
   * Resolves a registered language identifier from a file path, filename, or
   * file extension (with or without leading dot), returning `null` if no
   * registered language matches.
   */
  resolveLanguageByExtension(filenameOrExt: string): string | null {
    const trimmed = filenameOrExt.trim();
    if (trimmed.length === 0) {
      return null;
    }

    const normalizedPath = trimmed.replace(/\\/g, "/");
    const lastSlash = normalizedPath.lastIndexOf("/");
    const basename =
      lastSlash >= 0 ? normalizedPath.slice(lastSlash + 1) : normalizedPath;
    const lowerBasename = basename.toLowerCase();

    // 1. Exact filename match (e.g. "Makefile", "Dockerfile").
    for (const entry of this.#languages.values()) {
      for (let i = 0; i < entry.filenames.length; i++) {
        if (entry.filenames[i].toLowerCase() === lowerBasename) {
          return entry.id;
        }
      }
    }

    // 2. Determine candidate extensions (supporting ".ts", "ts", and "foo.d.ts").
    const candidateExts: string[] = [];
    if (lowerBasename.startsWith(".") && lowerBasename.indexOf(".", 1) === -1) {
      candidateExts.push(lowerBasename);
    } else if (lowerBasename.includes(".")) {
      let dotIdx = lowerBasename.indexOf(".");
      while (dotIdx !== -1) {
        if (dotIdx > 0) {
          candidateExts.push(lowerBasename.slice(dotIdx));
        }
        dotIdx = lowerBasename.indexOf(".", dotIdx + 1);
      }
      // Prefer longest matching extension (e.g. ".d.ts" over ".ts") if registered.
      candidateExts.sort((a, b) => b.length - a.length);
    } else {
      candidateExts.push(`.${lowerBasename}`);
    }

    for (let c = 0; c < candidateExts.length; c++) {
      const ext = candidateExts[c];
      for (const entry of this.#languages.values()) {
        for (let i = 0; i < entry.extensions.length; i++) {
          if (entry.extensions[i].toLowerCase() === ext) {
            return entry.id;
          }
        }
      }
    }

    return null;
  }

  // --- Language Activation -------------------------------------------------

  /**
   * Registers a callback invoked once when `languageId` is activated via
   * {@link triggerLanguageActivation} (or immediately if already activated).
   */
  onLanguage(languageId: string, callback: () => void): EditorDisposable {
    if (this.#activatedLanguages.has(languageId)) {
      callback();
      return NOOP_DISPOSABLE;
    }

    const id = this.#nextActivationListenerId++;
    let listeners = this.#activationListeners.get(languageId);
    if (!listeners) {
      listeners = [];
      this.#activationListeners.set(languageId, listeners);
    }
    listeners.push({ id, callback });

    let active = true;
    return {
      dispose: (): void => {
        if (!active) return;
        active = false;
        const current = this.#activationListeners.get(languageId);
        if (!current) return;
        const remaining = current.filter((item) => item.id !== id);
        if (remaining.length === 0) {
          this.#activationListeners.delete(languageId);
        } else {
          this.#activationListeners.set(languageId, remaining);
        }
      },
    };
  }

  /**
   * Marks `languageId` as activated and invokes any queued {@link onLanguage}
   * callbacks registered for that language.
   */
  triggerLanguageActivation(languageId: string): void {
    if (this.#activatedLanguages.has(languageId)) {
      return;
    }
    this.#activatedLanguages.add(languageId);
    const listeners = this.#activationListeners.get(languageId);
    if (!listeners) {
      return;
    }
    this.#activationListeners.delete(languageId);
    for (let i = 0; i < listeners.length; i++) {
      listeners[i].callback();
    }
  }

  // --- Language Configuration & Tokenization -------------------------------

  /**
   * Registers a {@link LanguageConfiguration} override for `languageId`.
   * Disposing the returned handle restores the previous configuration or
   * built-in default.
   */
  setLanguageConfiguration(
    languageId: string,
    config: LanguageConfiguration,
  ): EditorDisposable {
    return this.#languageConfigs.push(languageId, config);
  }

  /**
   * Returns the active {@link LanguageConfiguration} for `languageId`, falling
   * back to {@link getBuiltinLanguageConfiguration}.
   */
  getLanguageConfiguration(languageId: string): LanguageConfiguration {
    return (
      this.#languageConfigs.peek(languageId) ??
      getBuiltinLanguageConfiguration(languageId)
    );
  }

  /**
   * Compiles `languageDef` into a {@link MonarchTokenizer} and registers it as
   * the active tokens provider for `languageId`.
   */
  setMonarchTokensProvider(
    languageId: string,
    languageDef: IMonarchLanguage,
  ): EditorDisposable {
    return this.setTokensProvider(
      languageId,
      new MonarchTokenizer(languageId, languageDef),
    );
  }

  /**
   * Registers a custom {@link ITokensProvider} for `languageId`. Disposing the
   * returned handle restores the previous provider or built-in Monarch grammar.
   */
  setTokensProvider(
    languageId: string,
    provider: ITokensProvider,
  ): EditorDisposable {
    return this.#tokenProviders.push(languageId, provider);
  }

  /**
   * Returns the active {@link ITokensProvider} for `languageId`, lazily
   * instantiating a built-in {@link MonarchTokenizer} when available, or `null`
   * if neither a custom provider nor a built-in grammar exists.
   */
  getTokensProvider(languageId: string): ITokensProvider | null {
    const custom = this.#tokenProviders.peek(languageId);
    if (custom !== null) {
      return custom;
    }

    const cached = this.#builtinTokenizers.get(languageId);
    if (cached !== undefined) {
      return cached;
    }

    const builtin = getBuiltinMonarchLanguage(languageId);
    if (builtin === null) {
      return null;
    }

    const tokenizer = new MonarchTokenizer(languageId, builtin);
    this.#builtinTokenizers.set(languageId, tokenizer);
    return tokenizer;
  }

  // --- Provider Registrations ----------------------------------------------

  /** Registers a {@link CompletionItemProvider} for `selector`. */
  registerCompletionItemProvider(
    selector: LanguageSelector,
    provider: CompletionItemProvider,
  ): EditorDisposable {
    return this.#completionProviders.add(selector, provider);
  }

  /** Registers a {@link HoverProvider} for `selector`. */
  registerHoverProvider(
    selector: LanguageSelector,
    provider: HoverProvider,
  ): EditorDisposable {
    return this.#hoverProviders.add(selector, provider);
  }

  /** Registers a {@link SignatureHelpProvider} for `selector`. */
  registerSignatureHelpProvider(
    selector: LanguageSelector,
    provider: SignatureHelpProvider,
  ): EditorDisposable {
    return this.#signatureHelpProviders.add(selector, provider);
  }

  /** Registers a {@link CodeActionProvider} for `selector`. */
  registerCodeActionProvider(
    selector: LanguageSelector,
    provider: CodeActionProvider,
  ): EditorDisposable {
    return this.#codeActionProviders.add(selector, provider);
  }

  /** Registers a {@link CodeLensProvider} for `selector`. */
  registerCodeLensProvider(
    selector: LanguageSelector,
    provider: CodeLensProvider,
  ): EditorDisposable {
    return this.#codeLensProviders.add(selector, provider);
  }

  /** Registers an {@link InlayHintsProvider} for `selector`. */
  registerInlayHintsProvider(
    selector: LanguageSelector,
    provider: InlayHintsProvider,
  ): EditorDisposable {
    return this.#inlayHintsProviders.add(selector, provider);
  }

  /** Registers a {@link DefinitionProvider} for `selector`. */
  registerDefinitionProvider(
    selector: LanguageSelector,
    provider: DefinitionProvider,
  ): EditorDisposable {
    return this.#definitionProviders.add(selector, provider);
  }

  /** Registers a {@link DeclarationProvider} for `selector`. */
  registerDeclarationProvider(
    selector: LanguageSelector,
    provider: DeclarationProvider,
  ): EditorDisposable {
    return this.#declarationProviders.add(selector, provider);
  }

  /** Registers a {@link TypeDefinitionProvider} for `selector`. */
  registerTypeDefinitionProvider(
    selector: LanguageSelector,
    provider: TypeDefinitionProvider,
  ): EditorDisposable {
    return this.#typeDefinitionProviders.add(selector, provider);
  }

  /** Registers an {@link ImplementationProvider} for `selector`. */
  registerImplementationProvider(
    selector: LanguageSelector,
    provider: ImplementationProvider,
  ): EditorDisposable {
    return this.#implementationProviders.add(selector, provider);
  }

  /** Registers a {@link ReferenceProvider} for `selector`. */
  registerReferenceProvider(
    selector: LanguageSelector,
    provider: ReferenceProvider,
  ): EditorDisposable {
    return this.#referenceProviders.add(selector, provider);
  }

  /** Registers a {@link DocumentHighlightProvider} for `selector`. */
  registerDocumentHighlightProvider(
    selector: LanguageSelector,
    provider: DocumentHighlightProvider,
  ): EditorDisposable {
    return this.#documentHighlightProviders.add(selector, provider);
  }

  /** Registers a {@link DocumentSymbolProvider} for `selector`. */
  registerDocumentSymbolProvider(
    selector: LanguageSelector,
    provider: DocumentSymbolProvider,
  ): EditorDisposable {
    return this.#documentSymbolProviders.add(selector, provider);
  }

  /** Registers a {@link RenameProvider} for `selector`. */
  registerRenameProvider(
    selector: LanguageSelector,
    provider: RenameProvider,
  ): EditorDisposable {
    return this.#renameProviders.add(selector, provider);
  }

  /** Registers a {@link FoldingRangeProvider} for `selector`. */
  registerFoldingRangeProvider(
    selector: LanguageSelector,
    provider: FoldingRangeProvider,
  ): EditorDisposable {
    return this.#foldingRangeProviders.add(selector, provider);
  }

  /** Registers a {@link DocumentFormattingEditProvider} for `selector`. */
  registerDocumentFormattingEditProvider(
    selector: LanguageSelector,
    provider: DocumentFormattingEditProvider,
  ): EditorDisposable {
    return this.#documentFormattingProviders.add(selector, provider);
  }

  /** Registers a {@link DocumentRangeFormattingEditProvider} for `selector`. */
  registerDocumentRangeFormattingEditProvider(
    selector: LanguageSelector,
    provider: DocumentRangeFormattingEditProvider,
  ): EditorDisposable {
    return this.#documentRangeFormattingProviders.add(selector, provider);
  }

  /** Registers an {@link OnTypeFormattingEditProvider} for `selector`. */
  registerOnTypeFormattingEditProvider(
    selector: LanguageSelector,
    provider: OnTypeFormattingEditProvider,
  ): EditorDisposable {
    return this.#onTypeFormattingProviders.add(selector, provider);
  }

  /** Registers a {@link DocumentSemanticTokensProvider} for `selector`. */
  registerDocumentSemanticTokensProvider(
    selector: LanguageSelector,
    provider: DocumentSemanticTokensProvider,
  ): EditorDisposable {
    return this.#documentSemanticTokensProviders.add(selector, provider);
  }

  /** Registers a {@link DocumentRangeSemanticTokensProvider} for `selector`. */
  registerDocumentRangeSemanticTokensProvider(
    selector: LanguageSelector,
    provider: DocumentRangeSemanticTokensProvider,
  ): EditorDisposable {
    return this.#documentRangeSemanticTokensProviders.add(selector, provider);
  }

  /** Registers a {@link DocumentColorProvider} for `selector`. */
  registerColorProvider(
    selector: LanguageSelector,
    provider: DocumentColorProvider,
  ): EditorDisposable {
    return this.#colorProviders.add(selector, provider);
  }

  /** Registers a {@link LinkProvider} for `selector`. */
  registerLinkProvider(
    selector: LanguageSelector,
    provider: LinkProvider,
  ): EditorDisposable {
    return this.#linkProviders.add(selector, provider);
  }

  // --- Provider Getters ----------------------------------------------------

  /** Returns all {@link CompletionItemProvider}s matching `languageId`. */
  getCompletionItemProviders(languageId: string): CompletionItemProvider[] {
    return this.#completionProviders.get(languageId);
  }

  /** Returns all {@link HoverProvider}s matching `languageId`. */
  getHoverProviders(languageId: string): HoverProvider[] {
    return this.#hoverProviders.get(languageId);
  }

  /** Returns all {@link SignatureHelpProvider}s matching `languageId`. */
  getSignatureHelpProviders(languageId: string): SignatureHelpProvider[] {
    return this.#signatureHelpProviders.get(languageId);
  }

  /** Returns all {@link CodeActionProvider}s matching `languageId`. */
  getCodeActionProviders(languageId: string): CodeActionProvider[] {
    return this.#codeActionProviders.get(languageId);
  }

  /** Returns all {@link CodeLensProvider}s matching `languageId`. */
  getCodeLensProviders(languageId: string): CodeLensProvider[] {
    return this.#codeLensProviders.get(languageId);
  }

  /** Returns all {@link InlayHintsProvider}s matching `languageId`. */
  getInlayHintsProviders(languageId: string): InlayHintsProvider[] {
    return this.#inlayHintsProviders.get(languageId);
  }

  /** Returns all {@link DefinitionProvider}s matching `languageId`. */
  getDefinitionProviders(languageId: string): DefinitionProvider[] {
    return this.#definitionProviders.get(languageId);
  }

  /** Returns all {@link DeclarationProvider}s matching `languageId`. */
  getDeclarationProviders(languageId: string): DeclarationProvider[] {
    return this.#declarationProviders.get(languageId);
  }

  /** Returns all {@link TypeDefinitionProvider}s matching `languageId`. */
  getTypeDefinitionProviders(languageId: string): TypeDefinitionProvider[] {
    return this.#typeDefinitionProviders.get(languageId);
  }

  /** Returns all {@link ImplementationProvider}s matching `languageId`. */
  getImplementationProviders(languageId: string): ImplementationProvider[] {
    return this.#implementationProviders.get(languageId);
  }

  /** Returns all {@link ReferenceProvider}s matching `languageId`. */
  getReferenceProviders(languageId: string): ReferenceProvider[] {
    return this.#referenceProviders.get(languageId);
  }

  /** Returns all {@link DocumentHighlightProvider}s matching `languageId`. */
  getDocumentHighlightProviders(
    languageId: string,
  ): DocumentHighlightProvider[] {
    return this.#documentHighlightProviders.get(languageId);
  }

  /** Returns all {@link DocumentSymbolProvider}s matching `languageId`. */
  getDocumentSymbolProviders(languageId: string): DocumentSymbolProvider[] {
    return this.#documentSymbolProviders.get(languageId);
  }

  /** Returns all {@link RenameProvider}s matching `languageId`. */
  getRenameProviders(languageId: string): RenameProvider[] {
    return this.#renameProviders.get(languageId);
  }

  /** Returns all {@link FoldingRangeProvider}s matching `languageId`. */
  getFoldingRangeProviders(languageId: string): FoldingRangeProvider[] {
    return this.#foldingRangeProviders.get(languageId);
  }

  /** Returns all {@link DocumentFormattingEditProvider}s matching `languageId`. */
  getDocumentFormattingEditProviders(
    languageId: string,
  ): DocumentFormattingEditProvider[] {
    return this.#documentFormattingProviders.get(languageId);
  }

  /** Returns all {@link DocumentRangeFormattingEditProvider}s matching `languageId`. */
  getDocumentRangeFormattingEditProviders(
    languageId: string,
  ): DocumentRangeFormattingEditProvider[] {
    return this.#documentRangeFormattingProviders.get(languageId);
  }

  /** Returns all {@link OnTypeFormattingEditProvider}s matching `languageId`. */
  getOnTypeFormattingEditProviders(
    languageId: string,
  ): OnTypeFormattingEditProvider[] {
    return this.#onTypeFormattingProviders.get(languageId);
  }

  /** Returns all {@link DocumentSemanticTokensProvider}s matching `languageId`. */
  getDocumentSemanticTokensProviders(
    languageId: string,
  ): DocumentSemanticTokensProvider[] {
    return this.#documentSemanticTokensProviders.get(languageId);
  }

  /** Returns all {@link DocumentRangeSemanticTokensProvider}s matching `languageId`. */
  getDocumentRangeSemanticTokensProviders(
    languageId: string,
  ): DocumentRangeSemanticTokensProvider[] {
    return this.#documentRangeSemanticTokensProviders.get(languageId);
  }

  /** Returns all {@link DocumentColorProvider}s matching `languageId`. */
  getColorProviders(languageId: string): DocumentColorProvider[] {
    return this.#colorProviders.get(languageId);
  }

  /** Returns all {@link LinkProvider}s matching `languageId`. */
  getLinkProviders(languageId: string): LinkProvider[] {
    return this.#linkProviders.get(languageId);
  }

  // --- Asynchronous Fan-Out Query Methods ----------------------------------

  /**
   * Fans out completion requests to all matching {@link CompletionItemProvider}s
   * and merges their suggestions into a single {@link CompletionList}.
   */
  async provideCompletionItems(
    model: ITextModel,
    position: Position,
    context: CompletionContext,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<CompletionList> {
    const suggestions: CompletionItem[] = [];
    let incomplete = false;
    const disposers: (() => void)[] = [];

    if (!token.isCancellationRequested) {
      const providers = this.getCompletionItemProviders(model.getLanguageId());
      for (let i = 0; i < providers.length; i++) {
        const result = await providers[i].provideCompletionItems(
          model,
          position,
          context,
          token,
        );
        if (token.isCancellationRequested) break;
        if (result) {
          suggestions.push(...result.suggestions);
          if (result.incomplete) {
            incomplete = true;
          }
          if (result.dispose) {
            const listToDispose = result;
            disposers.push(() => {
              listToDispose.dispose?.();
            });
          }
        }
      }
    }

    return {
      suggestions,
      incomplete,
      dispose(): void {
        for (let i = 0; i < disposers.length; i++) {
          disposers[i]();
        }
      },
    };
  }

  /**
   * Fans out hover requests to all matching {@link HoverProvider}s and returns
   * all non-empty {@link Hover} payloads.
   */
  async provideHover(
    model: ITextModel,
    position: Position,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<Hover[]> {
    const hovers: Hover[] = [];
    if (token.isCancellationRequested) {
      return hovers;
    }
    const providers = this.getHoverProviders(model.getLanguageId());
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideHover(model, position, token);
      if (token.isCancellationRequested) break;
      if (result) {
        hovers.push(result);
      }
    }
    return hovers;
  }

  /**
   * Queries matching {@link SignatureHelpProvider}s and returns the first
   * non-null {@link SignatureHelpResult}, or `null` if none apply.
   */
  async provideSignatureHelp(
    model: ITextModel,
    position: Position,
    context: SignatureHelpContext,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<SignatureHelpResult | null> {
    if (token.isCancellationRequested) {
      return null;
    }
    const providers = this.getSignatureHelpProviders(model.getLanguageId());
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideSignatureHelp(
        model,
        position,
        token,
        context,
      );
      if (token.isCancellationRequested) break;
      if (result) {
        return result;
      }
    }
    return null;
  }

  /**
   * Fans out code action requests to matching {@link CodeActionProvider}s
   * (honoring `providedCodeActionKinds` vs `context.only`) and collects all
   * returned {@link CodeAction}s.
   */
  async provideCodeActions(
    model: ITextModel,
    range: Range,
    context: CodeActionContext,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<CodeAction[]> {
    const actions: CodeAction[] = [];
    if (token.isCancellationRequested) {
      return actions;
    }
    const providers = this.getCodeActionProviders(model.getLanguageId());
    for (let i = 0; i < providers.length; i++) {
      const provider = providers[i];
      if (
        !codeActionKindMatchesFilter(
          provider.providedCodeActionKinds,
          context.only,
        )
      ) {
        continue;
      }
      const result = await provider.provideCodeActions(
        model,
        range,
        context,
        token,
      );
      if (token.isCancellationRequested) break;
      if (result) {
        actions.push(...result.actions);
      }
    }
    return actions;
  }

  /**
   * Fans out code lens requests to all matching {@link CodeLensProvider}s and
   * returns all collected {@link CodeLens} items.
   */
  async provideCodeLenses(
    model: ITextModel,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<CodeLens[]> {
    const lenses: CodeLens[] = [];
    if (token.isCancellationRequested) {
      return lenses;
    }
    const providers = this.getCodeLensProviders(model.getLanguageId());
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideCodeLenses(model, token);
      if (token.isCancellationRequested) break;
      if (result) {
        lenses.push(...result.lenses);
      }
    }
    return lenses;
  }

  /**
   * Fans out inlay hint requests to all matching {@link InlayHintsProvider}s
   * and returns all collected {@link InlayHint} items.
   */
  async provideInlayHints(
    model: ITextModel,
    range: Range,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<InlayHint[]> {
    const hints: InlayHint[] = [];
    if (token.isCancellationRequested) {
      return hints;
    }
    const providers = this.getInlayHintsProviders(model.getLanguageId());
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideInlayHints(model, range, token);
      if (token.isCancellationRequested) break;
      if (result) {
        hints.push(...result.hints);
      }
    }
    return hints;
  }

  /**
   * Fans out definition lookups across all matching {@link DefinitionProvider}s
   * and flattens single or array results into `(Location | LocationLink)[]`.
   */
  async provideDefinition(
    model: ITextModel,
    position: Position,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<(Location | LocationLink)[]> {
    return this.#fanOutDefinitions(
      this.getDefinitionProviders(model.getLanguageId()),
      (provider) => provider.provideDefinition(model, position, token),
      token,
    );
  }

  /**
   * Fans out declaration lookups across all matching
   * {@link DeclarationProvider}s and flattens results into
   * `(Location | LocationLink)[]`.
   */
  async provideDeclaration(
    model: ITextModel,
    position: Position,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<(Location | LocationLink)[]> {
    return this.#fanOutDefinitions(
      this.getDeclarationProviders(model.getLanguageId()),
      (provider) => provider.provideDeclaration(model, position, token),
      token,
    );
  }

  /**
   * Fans out type definition lookups across all matching
   * {@link TypeDefinitionProvider}s and flattens results into
   * `(Location | LocationLink)[]`.
   */
  async provideTypeDefinition(
    model: ITextModel,
    position: Position,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<(Location | LocationLink)[]> {
    return this.#fanOutDefinitions(
      this.getTypeDefinitionProviders(model.getLanguageId()),
      (provider) => provider.provideTypeDefinition(model, position, token),
      token,
    );
  }

  /**
   * Fans out implementation lookups across all matching
   * {@link ImplementationProvider}s and flattens results into
   * `(Location | LocationLink)[]`.
   */
  async provideImplementation(
    model: ITextModel,
    position: Position,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<(Location | LocationLink)[]> {
    return this.#fanOutDefinitions(
      this.getImplementationProviders(model.getLanguageId()),
      (provider) => provider.provideImplementation(model, position, token),
      token,
    );
  }

  /**
   * Fans out reference lookups across all matching {@link ReferenceProvider}s.
   */
  async provideReferences(
    model: ITextModel,
    position: Position,
    context: ReferenceContext,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<Location[]> {
    const locations: Location[] = [];
    if (token.isCancellationRequested) {
      return locations;
    }
    const providers = this.getReferenceProviders(model.getLanguageId());
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideReferences(
        model,
        position,
        context,
        token,
      );
      if (token.isCancellationRequested) break;
      if (result) {
        locations.push(...result);
      }
    }
    return locations;
  }

  /**
   * Fans out occurrence highlight requests across all matching
   * {@link DocumentHighlightProvider}s.
   */
  async provideDocumentHighlights(
    model: ITextModel,
    position: Position,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<DocumentHighlight[]> {
    const highlights: DocumentHighlight[] = [];
    if (token.isCancellationRequested) {
      return highlights;
    }
    const providers = this.getDocumentHighlightProviders(model.getLanguageId());
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideDocumentHighlights(
        model,
        position,
        token,
      );
      if (token.isCancellationRequested) break;
      if (result) {
        highlights.push(...result);
      }
    }
    return highlights;
  }

  /**
   * Fans out document symbol outline requests across all matching
   * {@link DocumentSymbolProvider}s.
   */
  async provideDocumentSymbols(
    model: ITextModel,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<DocumentSymbol[]> {
    const symbols: DocumentSymbol[] = [];
    if (token.isCancellationRequested) {
      return symbols;
    }
    const providers = this.getDocumentSymbolProviders(model.getLanguageId());
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideDocumentSymbols(model, token);
      if (token.isCancellationRequested) break;
      if (result) {
        symbols.push(...result);
      }
    }
    return symbols;
  }

  /**
   * Queries matching {@link RenameProvider}s implementing
   * `resolveRenameLocation` and returns the first non-null
   * {@link RenameLocation}, or `null`.
   */
  async resolveRenameLocation(
    model: ITextModel,
    position: Position,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<RenameLocation | null> {
    if (token.isCancellationRequested) {
      return null;
    }
    const providers = this.getRenameProviders(model.getLanguageId());
    for (let i = 0; i < providers.length; i++) {
      const provider = providers[i];
      if (!provider.resolveRenameLocation) {
        continue;
      }
      const result = await provider.resolveRenameLocation(
        model,
        position,
        token,
      );
      if (token.isCancellationRequested) break;
      if (result) {
        return result;
      }
    }
    return null;
  }

  /**
   * Queries matching {@link RenameProvider}s and returns the first non-null
   * {@link WorkspaceEdit}, or `null`.
   */
  async provideRenameEdits(
    model: ITextModel,
    position: Position,
    newName: string,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<WorkspaceEdit | null> {
    if (token.isCancellationRequested) {
      return null;
    }
    const providers = this.getRenameProviders(model.getLanguageId());
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideRenameEdits(
        model,
        position,
        newName,
        token,
      );
      if (token.isCancellationRequested) break;
      if (result) {
        return result;
      }
    }
    return null;
  }

  /**
   * Fans out folding range requests across all matching
   * {@link FoldingRangeProvider}s.
   */
  async provideFoldingRanges(
    model: ITextModel,
    context: FoldingContext = {},
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<FoldingRange[]> {
    const ranges: FoldingRange[] = [];
    if (token.isCancellationRequested) {
      return ranges;
    }
    const providers = this.getFoldingRangeProviders(model.getLanguageId());
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideFoldingRanges(
        model,
        context,
        token,
      );
      if (token.isCancellationRequested) break;
      if (result) {
        ranges.push(...result);
      }
    }
    return ranges;
  }

  /**
   * Queries matching {@link DocumentFormattingEditProvider}s and returns the
   * first non-null list of {@link TextEdit}s, or an empty array.
   */
  async provideDocumentFormattingEdits(
    model: ITextModel,
    options: FormattingOptions,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<TextEdit[]> {
    if (token.isCancellationRequested) {
      return [];
    }
    const providers = this.getDocumentFormattingEditProviders(
      model.getLanguageId(),
    );
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideDocumentFormattingEdits(
        model,
        options,
        token,
      );
      if (token.isCancellationRequested) break;
      if (result) {
        return [...result];
      }
    }
    return [];
  }

  /**
   * Queries matching {@link DocumentRangeFormattingEditProvider}s and returns
   * the first non-null list of {@link TextEdit}s, or an empty array.
   */
  async provideDocumentRangeFormattingEdits(
    model: ITextModel,
    range: Range,
    options: FormattingOptions,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<TextEdit[]> {
    if (token.isCancellationRequested) {
      return [];
    }
    const providers = this.getDocumentRangeFormattingEditProviders(
      model.getLanguageId(),
    );
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideDocumentRangeFormattingEdits(
        model,
        range,
        options,
        token,
      );
      if (token.isCancellationRequested) break;
      if (result) {
        return [...result];
      }
    }
    return [];
  }

  /**
   * Queries matching {@link OnTypeFormattingEditProvider}s whose
   * `autoFormatTriggerCharacters` includes `ch`, returning the first non-null
   * list of {@link TextEdit}s, or an empty array.
   */
  async provideOnTypeFormattingEdits(
    model: ITextModel,
    position: Position,
    ch: string,
    options: FormattingOptions,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<TextEdit[]> {
    if (token.isCancellationRequested) {
      return [];
    }
    const providers = this.getOnTypeFormattingEditProviders(
      model.getLanguageId(),
    );
    for (let i = 0; i < providers.length; i++) {
      const provider = providers[i];
      if (!provider.autoFormatTriggerCharacters.includes(ch)) {
        continue;
      }
      const result = await provider.provideOnTypeFormattingEdits(
        model,
        position,
        ch,
        options,
        token,
      );
      if (token.isCancellationRequested) break;
      if (result) {
        return [...result];
      }
    }
    return [];
  }

  /**
   * Queries matching {@link DocumentSemanticTokensProvider}s and returns the
   * first non-null {@link SemanticTokens} or {@link SemanticTokensEdits}
   * payload, or `null`.
   */
  async provideDocumentSemanticTokens(
    model: ITextModel,
    lastResultId: string | null = null,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<SemanticTokens | SemanticTokensEdits | null> {
    if (token.isCancellationRequested) {
      return null;
    }
    const providers = this.getDocumentSemanticTokensProviders(
      model.getLanguageId(),
    );
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideDocumentSemanticTokens(
        model,
        lastResultId,
        token,
      );
      if (token.isCancellationRequested) break;
      if (result) {
        return result;
      }
    }
    return null;
  }

  /**
   * Queries matching {@link DocumentRangeSemanticTokensProvider}s and returns
   * the first non-null {@link SemanticTokens} payload, or `null`.
   */
  async provideDocumentRangeSemanticTokens(
    model: ITextModel,
    range: Range,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<SemanticTokens | null> {
    if (token.isCancellationRequested) {
      return null;
    }
    const providers = this.getDocumentRangeSemanticTokensProviders(
      model.getLanguageId(),
    );
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideDocumentRangeSemanticTokens(
        model,
        range,
        token,
      );
      if (token.isCancellationRequested) break;
      if (result) {
        return result;
      }
    }
    return null;
  }

  /**
   * Fans out color literal detection across all matching
   * {@link DocumentColorProvider}s.
   */
  async provideDocumentColors(
    model: ITextModel,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<ColorInformation[]> {
    const colors: ColorInformation[] = [];
    if (token.isCancellationRequested) {
      return colors;
    }
    const providers = this.getColorProviders(model.getLanguageId());
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideDocumentColors(model, token);
      if (token.isCancellationRequested) break;
      if (result) {
        colors.push(...result);
      }
    }
    return colors;
  }

  /**
   * Fans out color presentation formatting across all matching
   * {@link DocumentColorProvider}s.
   */
  async provideColorPresentations(
    model: ITextModel,
    colorInfo: ColorInformation,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<ColorPresentation[]> {
    const presentations: ColorPresentation[] = [];
    if (token.isCancellationRequested) {
      return presentations;
    }
    const providers = this.getColorProviders(model.getLanguageId());
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideColorPresentations(
        model,
        colorInfo,
        token,
      );
      if (token.isCancellationRequested) break;
      if (result) {
        presentations.push(...result);
      }
    }
    return presentations;
  }

  /**
   * Fans out hyperlink detection across all matching {@link LinkProvider}s.
   */
  async provideLinks(
    model: ITextModel,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<ILink[]> {
    const links: ILink[] = [];
    if (token.isCancellationRequested) {
      return links;
    }
    const providers = this.getLinkProviders(model.getLanguageId());
    for (let i = 0; i < providers.length; i++) {
      const result = await providers[i].provideLinks(model, token);
      if (token.isCancellationRequested) break;
      if (result) {
        links.push(...result.links);
      }
    }
    return links;
  }

  /**
   * Clears all registered providers, configuration/tokenizer overrides,
   * activation listeners, and cached built-in tokenizers.
   */
  dispose(): void {
    this.#languageConfigs.clear();
    this.#tokenProviders.clear();
    this.#builtinTokenizers.clear();
    this.#activationListeners.clear();
    this.#activatedLanguages.clear();

    this.#completionProviders.clear();
    this.#hoverProviders.clear();
    this.#signatureHelpProviders.clear();
    this.#codeActionProviders.clear();
    this.#codeLensProviders.clear();
    this.#inlayHintsProviders.clear();
    this.#definitionProviders.clear();
    this.#declarationProviders.clear();
    this.#typeDefinitionProviders.clear();
    this.#implementationProviders.clear();
    this.#referenceProviders.clear();
    this.#documentHighlightProviders.clear();
    this.#documentSymbolProviders.clear();
    this.#renameProviders.clear();
    this.#foldingRangeProviders.clear();
    this.#documentFormattingProviders.clear();
    this.#documentRangeFormattingProviders.clear();
    this.#onTypeFormattingProviders.clear();
    this.#documentSemanticTokensProviders.clear();
    this.#documentRangeSemanticTokensProviders.clear();
    this.#colorProviders.clear();
    this.#linkProviders.clear();
  }

  async #fanOutDefinitions<P>(
    providers: readonly P[],
    invoke: (provider: P) => ProviderResult<Definition>,
    token: CancellationToken,
  ): Promise<(Location | LocationLink)[]> {
    const results: (Location | LocationLink)[] = [];
    if (token.isCancellationRequested) {
      return results;
    }
    for (let i = 0; i < providers.length; i++) {
      const def = await invoke(providers[i]);
      if (token.isCancellationRequested) break;
      if (!def) {
        continue;
      }
      if (isDefinitionArray(def)) {
        results.push(...def);
      } else {
        results.push(def);
      }
    }
    return results;
  }
}

// ---------------------------------------------------------------------------
// Lazy Default Registry & Monaco-Compatible `languages` Facade
// ---------------------------------------------------------------------------

/** Lazy singleton backing {@link getDefaultLanguageRegistry} and {@link languages}. */
let defaultLanguageRegistry: LanguageRegistry | null = null;

/**
 * Returns the lazily created default {@link LanguageRegistry} singleton used
 * by the {@link languages} facade. Calling this function has no side effects at
 * module import time.
 */
export function getDefaultLanguageRegistry(): LanguageRegistry {
  if (defaultLanguageRegistry === null) {
    defaultLanguageRegistry = new LanguageRegistry();
  }
  return defaultLanguageRegistry;
}

/**
 * Monaco-familiar `languages` namespace facade lazily delegating language
 * registration, configuration, tokenization, activation, and provider APIs to
 * {@link getDefaultLanguageRegistry}.
 */
export const languages = {
  /** Registers a language extension point in the default registry. */
  register(language: ILanguageExtensionPoint): void {
    getDefaultLanguageRegistry().register(language);
  },

  /** Returns all registered languages from the default registry. */
  getLanguages(): ILanguageExtensionPoint[] {
    return getDefaultLanguageRegistry().getLanguages();
  },

  /** Returns the deterministic numeric language ID from the default registry. */
  getEncodedLanguageId(languageId: string): number {
    return getDefaultLanguageRegistry().getEncodedLanguageId(languageId);
  },

  /** Resolves a language ID from a filename or extension via the default registry. */
  resolveLanguageByExtension(filenameOrExt: string): string | null {
    return getDefaultLanguageRegistry().resolveLanguageByExtension(
      filenameOrExt,
    );
  },

  /** Subscribes to first activation of `languageId` on the default registry. */
  onLanguage(languageId: string, callback: () => void): EditorDisposable {
    return getDefaultLanguageRegistry().onLanguage(languageId, callback);
  },

  /** Triggers language activation for `languageId` on the default registry. */
  triggerLanguageActivation(languageId: string): void {
    getDefaultLanguageRegistry().triggerLanguageActivation(languageId);
  },

  /** Sets a {@link LanguageConfiguration} override in the default registry. */
  setLanguageConfiguration(
    languageId: string,
    configuration: LanguageConfiguration,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().setLanguageConfiguration(
      languageId,
      configuration,
    );
  },

  /** Returns the effective {@link LanguageConfiguration} from the default registry. */
  getLanguageConfiguration(languageId: string): LanguageConfiguration {
    return getDefaultLanguageRegistry().getLanguageConfiguration(languageId);
  },

  /** Sets a Monarch tokenizer grammar for `languageId` in the default registry. */
  setMonarchTokensProvider(
    languageId: string,
    languageDef: IMonarchLanguage,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().setMonarchTokensProvider(
      languageId,
      languageDef,
    );
  },

  /** Sets a custom {@link ITokensProvider} for `languageId` in the default registry. */
  setTokensProvider(
    languageId: string,
    provider: ITokensProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().setTokensProvider(languageId, provider);
  },

  /** Returns the active {@link ITokensProvider} for `languageId` from the default registry. */
  getTokensProvider(languageId: string): ITokensProvider | null {
    return getDefaultLanguageRegistry().getTokensProvider(languageId);
  },

  /** Registers a {@link CompletionItemProvider} on the default registry. */
  registerCompletionItemProvider(
    selector: LanguageSelector,
    provider: CompletionItemProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerCompletionItemProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link HoverProvider} on the default registry. */
  registerHoverProvider(
    selector: LanguageSelector,
    provider: HoverProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerHoverProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link SignatureHelpProvider} on the default registry. */
  registerSignatureHelpProvider(
    selector: LanguageSelector,
    provider: SignatureHelpProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerSignatureHelpProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link CodeActionProvider} on the default registry. */
  registerCodeActionProvider(
    selector: LanguageSelector,
    provider: CodeActionProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerCodeActionProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link CodeLensProvider} on the default registry. */
  registerCodeLensProvider(
    selector: LanguageSelector,
    provider: CodeLensProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerCodeLensProvider(
      selector,
      provider,
    );
  },

  /** Registers an {@link InlayHintsProvider} on the default registry. */
  registerInlayHintsProvider(
    selector: LanguageSelector,
    provider: InlayHintsProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerInlayHintsProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link DefinitionProvider} on the default registry. */
  registerDefinitionProvider(
    selector: LanguageSelector,
    provider: DefinitionProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerDefinitionProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link DeclarationProvider} on the default registry. */
  registerDeclarationProvider(
    selector: LanguageSelector,
    provider: DeclarationProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerDeclarationProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link TypeDefinitionProvider} on the default registry. */
  registerTypeDefinitionProvider(
    selector: LanguageSelector,
    provider: TypeDefinitionProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerTypeDefinitionProvider(
      selector,
      provider,
    );
  },

  /** Registers an {@link ImplementationProvider} on the default registry. */
  registerImplementationProvider(
    selector: LanguageSelector,
    provider: ImplementationProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerImplementationProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link ReferenceProvider} on the default registry. */
  registerReferenceProvider(
    selector: LanguageSelector,
    provider: ReferenceProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerReferenceProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link DocumentHighlightProvider} on the default registry. */
  registerDocumentHighlightProvider(
    selector: LanguageSelector,
    provider: DocumentHighlightProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerDocumentHighlightProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link DocumentSymbolProvider} on the default registry. */
  registerDocumentSymbolProvider(
    selector: LanguageSelector,
    provider: DocumentSymbolProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerDocumentSymbolProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link RenameProvider} on the default registry. */
  registerRenameProvider(
    selector: LanguageSelector,
    provider: RenameProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerRenameProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link FoldingRangeProvider} on the default registry. */
  registerFoldingRangeProvider(
    selector: LanguageSelector,
    provider: FoldingRangeProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerFoldingRangeProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link DocumentFormattingEditProvider} on the default registry. */
  registerDocumentFormattingEditProvider(
    selector: LanguageSelector,
    provider: DocumentFormattingEditProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerDocumentFormattingEditProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link DocumentRangeFormattingEditProvider} on the default registry. */
  registerDocumentRangeFormattingEditProvider(
    selector: LanguageSelector,
    provider: DocumentRangeFormattingEditProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerDocumentRangeFormattingEditProvider(
      selector,
      provider,
    );
  },

  /** Registers an {@link OnTypeFormattingEditProvider} on the default registry. */
  registerOnTypeFormattingEditProvider(
    selector: LanguageSelector,
    provider: OnTypeFormattingEditProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerOnTypeFormattingEditProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link DocumentSemanticTokensProvider} on the default registry. */
  registerDocumentSemanticTokensProvider(
    selector: LanguageSelector,
    provider: DocumentSemanticTokensProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerDocumentSemanticTokensProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link DocumentRangeSemanticTokensProvider} on the default registry. */
  registerDocumentRangeSemanticTokensProvider(
    selector: LanguageSelector,
    provider: DocumentRangeSemanticTokensProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerDocumentRangeSemanticTokensProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link DocumentColorProvider} on the default registry. */
  registerColorProvider(
    selector: LanguageSelector,
    provider: DocumentColorProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerColorProvider(
      selector,
      provider,
    );
  },

  /** Registers a {@link LinkProvider} on the default registry. */
  registerLinkProvider(
    selector: LanguageSelector,
    provider: LinkProvider,
  ): EditorDisposable {
    return getDefaultLanguageRegistry().registerLinkProvider(
      selector,
      provider,
    );
  },
};
