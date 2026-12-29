/**
 * Model-scoped controller bundle and snapshot builder for {@link CodeEditor}.
 *
 * Encapsulates creation, subscription wiring, snapshot projection, and clean
 * teardown of all 14 model-bound editor controllers whenever a model is
 * attached to or detached from a {@link CodeEditor}.
 */

import { IMEController } from "./interaction/clipboard-ime.js";
import type { ContextKeyService } from "./interaction/context-keys.js";
import { CursorController } from "./interaction/cursor.js";
import type {
  ICursorPositionChangedEvent,
  ICursorSelectionChangedEvent,
} from "./interaction/cursor-helpers.js";
import { FindController } from "./interaction/find-replace.js";
import type { CommandRegistry } from "./interaction/keybindings.js";
import type { ComputedEditorOptions } from "./interaction/options-types.js";
import type { BracketController } from "./language/brackets.js";
import { FoldingController } from "./language/folding.js";
import type { BracketTokenScopeChecker } from "./language/language-config.js";
import type { LanguageRegistry } from "./language/language-registry.js";
import {
  CompletionTriggerKind,
  SignatureHelpTriggerKind,
} from "./language/provider-types.js";
import type { SemanticTokensController } from "./language/semantic-tokens.js";
import type { SnippetController } from "./language/snippets.js";
import type { ThemeService } from "./language/themes.js";
import { TokenizationController } from "./language/tokenization-controller.js";
import type { IModelDecorationsChangedEvent } from "./model/decorations.js";
import type { MarkerService } from "./model/markers.js";
import type { ModelRegistry } from "./model/model-registry.js";
import type {
  IModelLanguageChangedEvent,
  IModelOptionsChangedEvent,
  ITextModel,
} from "./model/text-model-types.js";
import type {
  EditorDisposable,
  IModelContentChangedEvent,
} from "./model/uri-events.js";
import type { MinimapModel } from "./view/minimap.js";
import {
  buildEditorViewSnapshot,
  type EditorViewSnapshot,
  type FoldGutterState,
  type RenderTokenSpan,
} from "./view/view-snapshot.js";
import { ViewportManager } from "./view/viewport.js";
import type { EditorLayoutInfo, IScrollEvent } from "./view/word-wrap.js";
import {
  CodeActionController,
  CodeLensController,
  InlayHintsController,
} from "./widgets/code-features-controllers.js";
import {
  HoverController,
  SignatureHelpController,
  SuggestController,
} from "./widgets/intellisense-controllers.js";
import {
  PeekController,
  RenameController,
} from "./widgets/navigation-controllers.js";
import type { ViewZoneManager } from "./widgets/widget-managers.js";

/** Shared editor services and callbacks passed to {@link CodeEditorModelSession}. */
export interface CodeEditorSessionHost {
  readonly ownerId: number;
  readonly models: ModelRegistry;
  readonly themes: ThemeService;
  readonly languages: LanguageRegistry;
  readonly markers: MarkerService;
  readonly contextKeys: ContextKeyService;
  readonly commands: CommandRegistry;
  readonly minimap: MinimapModel;
  readonly brackets: BracketController;
  readonly snippets: SnippetController;
  readonly semanticTokens: SemanticTokensController;
  readonly viewZones: ViewZoneManager;
  readonly onCursorPosition: (event: ICursorPositionChangedEvent) => void;
  readonly onCursorSelection: (event: ICursorSelectionChangedEvent) => void;
  readonly onScroll: (event: IScrollEvent) => void;
  readonly onLayout: (info: EditorLayoutInfo) => void;
  readonly onContent: (event: IModelContentChangedEvent) => void;
  readonly onLanguage: (event: IModelLanguageChangedEvent) => void;
  readonly onModelOptions: (event: IModelOptionsChangedEvent) => void;
  readonly onDecorations: (event: IModelDecorationsChangedEvent) => void;
  readonly onModelWillDispose: (model: ITextModel) => void;
  readonly onContentChanged: () => void;
  readonly onInteractiveWidgetChange?: () => void;
}

/**
 * Owns all model-bound controllers for an attached {@link ITextModel} inside a
 * {@link CodeEditor}.
 */
export class CodeEditorModelSession implements EditorDisposable {
  readonly model: ITextModel;
  readonly cursor: CursorController;
  readonly viewport: ViewportManager;
  readonly ime: IMEController;
  readonly tokenization: TokenizationController;
  readonly folding: FoldingController;
  readonly find: FindController;
  readonly suggest: SuggestController;
  readonly hover: HoverController;
  readonly signatureHelp: SignatureHelpController;
  readonly codeActions: CodeActionController;
  readonly codeLens: CodeLensController;
  readonly inlayHints: InlayHintsController;
  readonly peek: PeekController;
  readonly rename: RenameController;

  readonly #host: CodeEditorSessionHost;
  readonly #disposables: EditorDisposable[] = [];

  constructor(
    model: ITextModel,
    options: ComputedEditorOptions,
    viewportWidth: number,
    viewportHeight: number,
    host: CodeEditorSessionHost,
  ) {
    this.model = model;
    this.#host = host;

    const langId = model.getLanguageId();
    host.languages.triggerLanguageActivation(langId);

    this.cursor = new CursorController(model, {
      wordSeparators: options.wordSeparators,
      tabSize: options.tabSize,
      insertSpaces: options.insertSpaces,
      readOnly: options.readOnly,
    });
    this.viewport = new ViewportManager(
      model,
      options,
      viewportWidth,
      viewportHeight,
    );
    this.viewport.setViewZoneHeightProvider(
      host.viewZones.getHeightProvider(options.fontInfo.lineHeight),
    );
    this.ime = new IMEController(model, options.readOnly);
    this.tokenization = new TokenizationController(
      model,
      host.languages.getTokensProvider(langId),
    );
    const foldingProvider =
      host.languages.getFoldingRangeProviders(langId)[0] ?? null;
    this.folding = new FoldingController(model, { provider: foldingProvider });
    this.find = new FindController(model, {
      wordSeparators: options.wordSeparators,
      loop: options.find.loop,
      readOnly: options.readOnly,
      ownerId: host.ownerId,
    });
    this.suggest = new SuggestController(model, host.languages, host.snippets);
    this.hover = new HoverController(model, host.languages, host.markers);
    this.signatureHelp = new SignatureHelpController(model, host.languages);
    this.codeActions = new CodeActionController(
      model,
      host.languages,
      host.markers,
      host.models,
      host.commands,
    );
    this.codeLens = new CodeLensController(
      model,
      host.languages,
      host.viewZones,
      host.commands,
    );
    this.inlayHints = new InlayHintsController(model, host.languages);
    this.peek = new PeekController(
      model,
      host.languages,
      host.viewZones,
      host.models,
    );
    this.rename = new RenameController(model, host.languages, host.models);
    this.#setWidgetReadOnly(options.readOnly);

    this.viewport.setHiddenAreas(this.folding.getHiddenRanges());
    this.viewport.setStickyScopes(this.folding.getStickyScopes());

    host.contextKeys.setContext("editorLangId", langId);
    host.contextKeys.setContext("editorHasSelection", false);
    host.contextKeys.setContext("editorHasMultipleSelections", false);

    this.#disposables.push(
      this.cursor.onDidChangeCursorPosition((event) => {
        host.onCursorPosition(event);
        host.onContentChanged();
      }),
      this.cursor.onDidChangeCursorSelection((event) => {
        host.contextKeys.setContext(
          "editorHasSelection",
          !event.selection.isEmpty() ||
            event.secondarySelections.some((s) => !s.isEmpty()),
        );
        host.contextKeys.setContext(
          "editorHasMultipleSelections",
          event.secondarySelections.length > 0,
        );
        host.onCursorSelection(event);
        host.onContentChanged();
      }),
      this.viewport.onDidScrollChange((event) => {
        host.onScroll(event);
        host.onContentChanged();
      }),
      this.viewport.onDidLayoutChange((info) => {
        host.onLayout(info);
      }),
      this.folding.onDidChangeFolding(() => {
        this.viewport.setHiddenAreas(this.folding.getHiddenRanges());
        this.viewport.setStickyScopes(this.folding.getStickyScopes());
        host.onContentChanged();
      }),
      this.find.onDidChangeFindState((state) => {
        host.contextKeys.setContext("findWidgetVisible", state.isRevealed);
        host.onInteractiveWidgetChange?.();
        host.onContentChanged();
      }),
      this.suggest.onDidChangeState((state) => {
        host.contextKeys.setContext("suggestWidgetVisible", state.visible);
        host.onInteractiveWidgetChange?.();
        host.onContentChanged();
      }),
      this.hover.onDidChangeState(() => {
        host.onInteractiveWidgetChange?.();
        host.onContentChanged();
      }),
      this.signatureHelp.onDidChangeState((state) => {
        host.contextKeys.setContext("parameterHintsVisible", state.visible);
        host.onInteractiveWidgetChange?.();
        host.onContentChanged();
      }),
      this.codeActions.onDidChangeState(() => {
        host.onInteractiveWidgetChange?.();
        host.onContentChanged();
      }),
      this.peek.onDidChangeState((state) => {
        host.contextKeys.setContext("inReferenceSearchEditor", state.visible);
        host.onInteractiveWidgetChange?.();
        host.onContentChanged();
      }),
      this.rename.onDidChangeState((state) => {
        host.contextKeys.setContext("renameInputVisible", state.visible);
        host.onInteractiveWidgetChange?.();
        host.onContentChanged();
      }),
      model.onDidChangeContent((event) => {
        host.onContent(event);
        host.onContentChanged();
      }),
      model.onDidChangeLanguage((event) => {
        host.languages.triggerLanguageActivation(event.newLanguage);
        this.tokenization.setTokensProvider(
          host.languages.getTokensProvider(event.newLanguage),
        );
        this.folding.setProvider(
          host.languages.getFoldingRangeProviders(event.newLanguage)[0] ?? null,
        );
        host.semanticTokens.clear();
        host.contextKeys.setContext("editorLangId", event.newLanguage);
        host.onLanguage(event);
        host.onContentChanged();
      }),
      model.onDidChangeOptions((event) => {
        host.onModelOptions(event);
        host.onContentChanged();
      }),
      model.onDidChangeDecorations((event) => {
        host.onDecorations(event);
        host.onContentChanged();
      }),
      model.onWillDispose(() => {
        host.onModelWillDispose(model);
      }),
    );
  }

  /** Activates completion and signature providers registered for a typed character. */
  triggerProvidersOnChar(ch: string, options: ComputedEditorOptions): void {
    const langId = this.model.getLanguageId();
    const pos = this.cursor.getPosition();

    const compProviders =
      this.#host.languages.getCompletionItemProviders(langId);
    for (let i = 0; i < compProviders.length; i++) {
      if (compProviders[i].triggerCharacters?.includes(ch)) {
        void this.suggest.trigger(pos, {
          triggerKind: CompletionTriggerKind.TriggerCharacter,
          triggerCharacter: ch,
        });
        break;
      }
    }

    if (options.parameterHints.enabled) {
      const sigProviders =
        this.#host.languages.getSignatureHelpProviders(langId);
      for (let i = 0; i < sigProviders.length; i++) {
        const p = sigProviders[i];
        const isTrigger = p.signatureHelpTriggerCharacters?.includes(ch);
        const isRetrigger = p.signatureHelpRetriggerCharacters?.includes(ch);
        if (
          isTrigger ||
          (isRetrigger && this.signatureHelp.getState().visible)
        ) {
          void this.signatureHelp.trigger(pos, {
            triggerKind: SignatureHelpTriggerKind.TriggerCharacter,
            triggerCharacter: ch,
            isRetrigger: Boolean(isRetrigger && !isTrigger),
          });
          break;
        }
      }
    }
  }

  /** Updates model-scoped controllers after resolved editor options change. */
  updateOptions(next: ComputedEditorOptions): void {
    this.cursor.updateOptions({
      wordSeparators: next.wordSeparators,
      tabSize: next.tabSize,
      insertSpaces: next.insertSpaces,
      readOnly: next.readOnly,
    });
    this.viewport.updateOptions(next);
    this.viewport.setViewZoneHeightProvider(
      this.#host.viewZones.getHeightProvider(next.fontInfo.lineHeight),
    );
    this.ime.setReadOnly(next.readOnly);
    this.find.setReadOnly(next.readOnly);
    this.#setWidgetReadOnly(next.readOnly);
    this.find.setWordSeparators(next.wordSeparators);
    this.find.updateState({ loop: next.find.loop });
  }

  #setWidgetReadOnly(value: boolean): void {
    this.suggest.setReadOnly(value);
    this.codeActions.setReadOnly(value);
    this.rename.setReadOnly(value);
  }

  /** Returns a token-scope classifier for comment/string bracket filtering. */
  createTokenScopeChecker(): BracketTokenScopeChecker {
    const tokenization = this.tokenization;
    return (lineNumber: number, column: number): string | null => {
      const tokens = tokenization.getLineTokens(lineNumber);
      if (tokens.length === 0) return null;
      const offset = column - 1;
      let tokenType = "";
      for (let i = 0; i < tokens.length; i++) {
        if (tokens[i].offset <= offset) {
          tokenType = tokens[i].type;
        } else {
          break;
        }
      }
      if (tokenType.includes("comment")) return "comment";
      if (tokenType.includes("string")) return "string";
      return null;
    };
  }

  /** Builds a virtualized {@link EditorViewSnapshot} for this session. */
  buildSnapshot(options: ComputedEditorOptions): EditorViewSnapshot {
    const model = this.model;
    const viewport = this.viewport;
    const theme = this.#host.themes.getTheme();

    const slice = viewport.getVisibleSlice(0);
    const langConfig = this.#host.languages.getLanguageConfiguration(
      model.getLanguageId(),
    );
    const scopeChecker = this.createTokenScopeChecker();

    const bracketColorsByLine =
      options.bracketPairColorization.enabled &&
      slice.firstModelLine > 0 &&
      slice.lastModelLine >= slice.firstModelLine
        ? this.#host.brackets.computeLineBracketColorizations(
            model,
            slice.firstModelLine,
            slice.lastModelLine,
            langConfig,
            {
              independentColorPoolPerBracketType:
                options.bracketPairColorization
                  .independentColorPoolPerBracketType,
              scopeChecker,
            },
          )
        : null;

    const getLineTokens = (lineNumber: number): readonly RenderTokenSpan[] => {
      const lineLength = model.getLineLength(lineNumber);
      if (lineLength === 0) {
        return [];
      }

      const syntaxTokens = this.tokenization.getLineTokens(lineNumber);
      const effectiveTokens = options.semanticHighlighting
        ? this.#host.semanticTokens.mergeWithSyntaxTokens(
            lineNumber,
            lineLength,
            syntaxTokens,
          )
        : syntaxTokens;

      const spans: RenderTokenSpan[] = [];
      for (let i = 0; i < effectiveTokens.length; i++) {
        const tok = effectiveTokens[i];
        const startColumn = tok.offset + 1;
        const endColumn =
          (i + 1 < effectiveTokens.length
            ? effectiveTokens[i + 1].offset
            : lineLength) + 1;
        if (startColumn >= endColumn) continue;

        const style = this.#host.themes.resolveTokenStyle(tok.type);
        spans.push({
          startColumn,
          endColumn,
          ...(style.foreground !== null
            ? { foreground: style.foreground }
            : {}),
          ...(style.background !== null
            ? { background: style.background }
            : {}),
          ...(style.fontStyle !== null ? { fontStyle: style.fontStyle } : {}),
          ...(tok.type.length > 0 ? { className: tok.type } : {}),
        });
      }

      const bracketTokens = bracketColorsByLine?.get(lineNumber);
      if (bracketTokens !== undefined) {
        const unexpectedColor =
          this.#host.themes.getColor("editorError.foreground") ?? "#f14c4c";
        for (let i = 0; i < bracketTokens.length; i++) {
          const bt = bracketTokens[i];
          const color = bt.isUnexpected
            ? unexpectedColor
            : this.#host.themes.getBracketColor(bt.colorIndex);
          spans.push({
            startColumn: bt.startColumn,
            endColumn: bt.endColumn,
            foreground: color,
            className: bt.isUnexpected
              ? "bracket-highlighting-unexpected"
              : `bracket-highlighting-${bt.colorIndex}`,
          });
        }
      }

      return spans;
    };

    const getFoldState = (lineNumber: number): FoldGutterState =>
      this.folding.getFoldState(lineNumber);

    return buildEditorViewSnapshot({
      model,
      viewport,
      options,
      selections: this.cursor.getSelections(),
      getLineTokens,
      getFoldState,
      minimapModel: this.#host.minimap,
      darkTheme: theme.isDark,
    });
  }

  /** Disposes all model-scoped controllers and resets model context keys. */
  dispose(): void {
    for (let i = 0; i < this.#disposables.length; i++) {
      this.#disposables[i].dispose();
    }
    this.#disposables.length = 0;

    this.#host.snippets.cancel();
    this.#host.semanticTokens.clear();

    this.cursor.dispose();
    this.viewport.dispose();
    this.ime.dispose();
    this.tokenization.dispose();
    this.folding.dispose();
    this.find.dispose();
    this.suggest.dispose();
    this.hover.dispose();
    this.signatureHelp.dispose();
    this.codeActions.dispose();
    this.codeLens.dispose();
    this.inlayHints.dispose();
    this.peek.dispose();
    this.rename.dispose();

    this.#host.contextKeys.setContext("editorLangId", "");
    this.#host.contextKeys.setContext("editorHasSelection", false);
    this.#host.contextKeys.setContext("editorHasMultipleSelections", false);
    this.#host.contextKeys.setContext("inSnippetMode", false);
    this.#host.contextKeys.setContext("findWidgetVisible", false);
    this.#host.contextKeys.setContext("suggestWidgetVisible", false);
    this.#host.contextKeys.setContext("parameterHintsVisible", false);
    this.#host.contextKeys.setContext("renameInputVisible", false);
    this.#host.contextKeys.setContext("inReferenceSearchEditor", false);
  }
}
