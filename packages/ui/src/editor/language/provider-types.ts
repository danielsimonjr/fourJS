/**
 * Monaco-compatible language service enums, kind constants, and provider
 * interfaces for the `@fourjs/ui` code editor subsystem.
 *
 * Original native TypeScript implementation for fourJS. Public provider
 * contracts and enum numbering are designed to be compatible with the
 * MIT-licensed Monaco Editor / VS Code language services architecture.
 */

import type {
  IPosition,
  IRange,
  Position,
  Range,
} from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import type {
  CancellationToken,
  IMarkdownString,
  MarkerSeverity,
  Uri,
} from "../model/uri-events.js";
import type { TextEdit } from "./language-config.js";
import type {
  SemanticTokens,
  SemanticTokensEdits,
  SemanticTokensLegend,
} from "./semantic-tokens.js";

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
