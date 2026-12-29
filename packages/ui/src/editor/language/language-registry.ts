/**
 * Monaco-compatible central {@link LanguageRegistry} managing language
 * metadata, configurations, syntax tokenizers, activation hooks, and all 22
 * language intelligence provider families with cooperative cancellation.
 */

import type { Position, Range } from "../model/primitives.js";
import type { ITextModel } from "../model/text-model-types.js";
import type {
  CancellationToken,
  EditorDisposable,
} from "../model/uri-events.js";
import type {
  FoldingContext,
  FoldingRange,
  FoldingRangeProvider,
} from "./folding-indent.js";
import {
  getBuiltinLanguageConfiguration,
  type DocumentFormattingEditProvider,
  type DocumentRangeFormattingEditProvider,
  type FormattingOptions,
  type LanguageConfiguration,
  type OnTypeFormattingEditProvider,
  type TextEdit,
} from "./language-config.js";
import {
  BUILTIN_LANGUAGE_EXTENSION_POINTS,
  LanguageActivationStore,
  LanguageOverrideStack,
  NEVER_CANCELLED_TOKEN,
  ProviderStore,
  codeActionKindMatchesFilter,
  fanOutCompletionItems,
  fanOutDefinitions,
  fanOutList,
  fanOutSingle,
  firstProviderResult,
  mergeUniqueStrings,
  resolveLanguageIdByExtension,
  type MutableLanguageEntry,
} from "./language-registry-store.js";
import { getBuiltinMonarchLanguage } from "./monarch-grammars.js";
import {
  MonarchTokenizer,
  type IMonarchLanguage,
  type ITokensProvider,
} from "./monarch-tokenizer.js";
import type {
  CodeAction,
  CodeActionContext,
  CodeActionProvider,
  CodeLens,
  CodeLensProvider,
  ColorInformation,
  ColorPresentation,
  CompletionContext,
  CompletionItemProvider,
  CompletionList,
  DeclarationProvider,
  DefinitionProvider,
  DocumentColorProvider,
  DocumentHighlight,
  DocumentHighlightProvider,
  DocumentRangeSemanticTokensProvider,
  DocumentSemanticTokensProvider,
  DocumentSymbol,
  DocumentSymbolProvider,
  Hover,
  HoverProvider,
  ILanguageExtensionPoint,
  ILink,
  ImplementationProvider,
  InlayHint,
  InlayHintsProvider,
  LanguageSelector,
  LinkProvider,
  Location,
  LocationLink,
  ReferenceContext,
  ReferenceProvider,
  RenameLocation,
  RenameProvider,
  SignatureHelpContext,
  SignatureHelpProvider,
  SignatureHelpResult,
  TypeDefinitionProvider,
  WorkspaceEdit,
} from "./provider-types.js";
import type { SemanticTokens, SemanticTokensEdits } from "./semantic-tokens.js";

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

  readonly #activations = new LanguageActivationStore();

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
    return resolveLanguageIdByExtension(this.#languages, filenameOrExt);
  }

  // --- Language Activation -------------------------------------------------

  /**
   * Registers a callback invoked once when `languageId` is activated via
   * {@link triggerLanguageActivation} (or immediately if already activated).
   */
  onLanguage(languageId: string, callback: () => void): EditorDisposable {
    return this.#activations.onLanguage(languageId, callback);
  }

  /**
   * Marks `languageId` as activated and invokes any queued {@link onLanguage}
   * callbacks registered for that language.
   */
  triggerLanguageActivation(languageId: string): void {
    this.#activations.trigger(languageId);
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
    return fanOutCompletionItems(
      this.getCompletionItemProviders(model.getLanguageId()),
      model,
      position,
      context,
      token,
    );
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
    return fanOutSingle(
      this.getHoverProviders(model.getLanguageId()),
      (provider) => provider.provideHover(model, position, token),
      token,
    );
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
    return firstProviderResult(
      this.getSignatureHelpProviders(model.getLanguageId()),
      (provider) =>
        provider.provideSignatureHelp(model, position, token, context),
      token,
    );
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
    return fanOutList(
      this.getCodeActionProviders(model.getLanguageId()),
      (provider) => provider.provideCodeActions(model, range, context, token),
      (result) => result.actions,
      token,
      (provider) =>
        codeActionKindMatchesFilter(
          provider.providedCodeActionKinds,
          context.only,
        ),
    );
  }

  /**
   * Fans out code lens requests to all matching {@link CodeLensProvider}s and
   * returns all collected {@link CodeLens} items.
   */
  async provideCodeLenses(
    model: ITextModel,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<CodeLens[]> {
    return fanOutList(
      this.getCodeLensProviders(model.getLanguageId()),
      (provider) => provider.provideCodeLenses(model, token),
      (result) => result.lenses,
      token,
    );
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
    return fanOutList(
      this.getInlayHintsProviders(model.getLanguageId()),
      (provider) => provider.provideInlayHints(model, range, token),
      (result) => result.hints,
      token,
    );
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
    return fanOutDefinitions(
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
    return fanOutDefinitions(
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
    return fanOutDefinitions(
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
    return fanOutDefinitions(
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
    return fanOutList(
      this.getReferenceProviders(model.getLanguageId()),
      (provider) => provider.provideReferences(model, position, context, token),
      (result) => result,
      token,
    );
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
    return fanOutList(
      this.getDocumentHighlightProviders(model.getLanguageId()),
      (provider) => provider.provideDocumentHighlights(model, position, token),
      (result) => result,
      token,
    );
  }

  /**
   * Fans out document symbol outline requests across all matching
   * {@link DocumentSymbolProvider}s.
   */
  async provideDocumentSymbols(
    model: ITextModel,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<DocumentSymbol[]> {
    return fanOutList(
      this.getDocumentSymbolProviders(model.getLanguageId()),
      (provider) => provider.provideDocumentSymbols(model, token),
      (result) => result,
      token,
    );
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
    return firstProviderResult(
      this.getRenameProviders(model.getLanguageId()),
      (provider) => provider.resolveRenameLocation!(model, position, token),
      token,
      (provider) => typeof provider.resolveRenameLocation === "function",
    );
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
    return firstProviderResult(
      this.getRenameProviders(model.getLanguageId()),
      (provider) =>
        provider.provideRenameEdits(model, position, newName, token),
      token,
    );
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
    return fanOutList(
      this.getFoldingRangeProviders(model.getLanguageId()),
      (provider) => provider.provideFoldingRanges(model, context, token),
      (result) => result,
      token,
    );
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
    const result = await firstProviderResult(
      this.getDocumentFormattingEditProviders(model.getLanguageId()),
      (provider) =>
        provider.provideDocumentFormattingEdits(model, options, token),
      token,
    );
    return result ? [...result] : [];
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
    const result = await firstProviderResult(
      this.getDocumentRangeFormattingEditProviders(model.getLanguageId()),
      (provider) =>
        provider.provideDocumentRangeFormattingEdits(
          model,
          range,
          options,
          token,
        ),
      token,
    );
    return result ? [...result] : [];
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
    const result = await firstProviderResult(
      this.getOnTypeFormattingEditProviders(model.getLanguageId()),
      (provider) =>
        provider.provideOnTypeFormattingEdits(
          model,
          position,
          ch,
          options,
          token,
        ),
      token,
      (provider) => provider.autoFormatTriggerCharacters.includes(ch),
    );
    return result ? [...result] : [];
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
    return firstProviderResult(
      this.getDocumentSemanticTokensProviders(model.getLanguageId()),
      (provider) =>
        provider.provideDocumentSemanticTokens(model, lastResultId, token),
      token,
    );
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
    return firstProviderResult(
      this.getDocumentRangeSemanticTokensProviders(model.getLanguageId()),
      (provider) =>
        provider.provideDocumentRangeSemanticTokens(model, range, token),
      token,
    );
  }

  /**
   * Fans out color literal detection across all matching
   * {@link DocumentColorProvider}s.
   */
  async provideDocumentColors(
    model: ITextModel,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<ColorInformation[]> {
    return fanOutList(
      this.getColorProviders(model.getLanguageId()),
      (provider) => provider.provideDocumentColors(model, token),
      (result) => result,
      token,
    );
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
    return fanOutList(
      this.getColorProviders(model.getLanguageId()),
      (provider) => provider.provideColorPresentations(model, colorInfo, token),
      (result) => result,
      token,
    );
  }

  /**
   * Fans out hyperlink detection across all matching {@link LinkProvider}s.
   */
  async provideLinks(
    model: ITextModel,
    token: CancellationToken = NEVER_CANCELLED_TOKEN,
  ): Promise<ILink[]> {
    return fanOutList(
      this.getLinkProviders(model.getLanguageId()),
      (provider) => provider.provideLinks(model, token),
      (result) => result.links,
      token,
    );
  }

  /**
   * Clears all registered providers, configuration/tokenizer overrides,
   * activation listeners, and cached built-in tokenizers.
   */
  dispose(): void {
    this.#languageConfigs.clear();
    this.#tokenProviders.clear();
    this.#builtinTokenizers.clear();
    this.#activations.clear();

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
}
