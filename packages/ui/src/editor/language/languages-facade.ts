/**
 * Lazy default {@link LanguageRegistry} singleton and Monaco-compatible
 * `languages` namespace facade for the `@fourjs/ui` code editor subsystem.
 */

import type { EditorDisposable } from "../model/uri-events.js";
import type { FoldingRangeProvider } from "./folding-indent.js";
import type {
  DocumentFormattingEditProvider,
  DocumentRangeFormattingEditProvider,
  LanguageConfiguration,
  OnTypeFormattingEditProvider,
} from "./language-config.js";
import { LanguageRegistry } from "./language-registry.js";
import type { IMonarchLanguage, ITokensProvider } from "./monarch-tokenizer.js";
import type {
  CodeActionProvider,
  CodeLensProvider,
  CompletionItemProvider,
  DeclarationProvider,
  DefinitionProvider,
  DocumentColorProvider,
  DocumentHighlightProvider,
  DocumentRangeSemanticTokensProvider,
  DocumentSemanticTokensProvider,
  DocumentSymbolProvider,
  HoverProvider,
  ILanguageExtensionPoint,
  ImplementationProvider,
  InlayHintsProvider,
  LanguageSelector,
  LinkProvider,
  ReferenceProvider,
  RenameProvider,
  SignatureHelpProvider,
  TypeDefinitionProvider,
} from "./provider-types.js";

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
