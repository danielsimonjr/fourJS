import { describe, expect, it, vi } from "vitest";

import {
  CodeActionKind,
  CodeActionTriggerType,
  CompletionItemInsertTextRule,
  CompletionItemKind,
  CompletionItemTag,
  CompletionTriggerKind,
  DocumentHighlightKind,
  getDefaultLanguageRegistry,
  InlayHintKind,
  LanguageRegistry,
  languages,
  parseSnippet,
  SignatureHelpTriggerKind,
  SnippetController,
  SymbolKind,
  SymbolTag,
  type CodeActionProvider,
  type CodeLensProvider,
  type ColorInformation,
  type CompletionContext,
  type CompletionItemProvider,
  type DeclarationProvider,
  type DefinitionProvider,
  type DocumentColorProvider,
  type DocumentHighlightProvider,
  type DocumentRangeSemanticTokensProvider,
  type DocumentSemanticTokensProvider,
  type DocumentSymbolProvider,
  type HoverProvider,
  type ImplementationProvider,
  type InlayHintsProvider,
  type LinkProvider,
  type ReferenceProvider,
  type RenameProvider,
  type SignatureHelpContext,
  type SignatureHelpProvider,
  type TypeDefinitionProvider,
} from "../src/editor/languages.js";
import type {
  DocumentFormattingEditProvider,
  DocumentRangeFormattingEditProvider,
  FormattingOptions,
  OnTypeFormattingEditProvider,
} from "../src/editor/brackets-indent.js";
import type { FoldingRangeProvider } from "../src/editor/folding.js";
import type {
  ITokensProvider,
  ITokenizationState,
} from "../src/editor/monarch.js";
import { TextModel } from "../src/editor/text-model.js";
import {
  CancellationTokenSource,
  MarkerSeverity,
  Position,
  Range,
  Selection,
  Uri,
} from "../src/editor/types.js";

function createModel(
  content: string,
  languageId = "typescript",
  uriPath = "file:///workspace/app.ts",
): TextModel {
  return new TextModel(content, languageId, Uri.parse(uriPath));
}

describe("editor/languages enums and constants", () => {
  it("exposes Monaco-compatible numeric enum values and CodeActionKind constants", () => {
    expect(CompletionItemKind.Method).toBe(0);
    expect(CompletionItemKind.Function).toBe(1);
    expect(CompletionItemKind.Keyword).toBe(17);
    expect(CompletionItemKind.Snippet).toBe(27);

    expect(CompletionItemTag.Deprecated).toBe(1);
    expect(CompletionItemInsertTextRule.None).toBe(0);
    expect(CompletionItemInsertTextRule.KeepWhitespace).toBe(1);
    expect(CompletionItemInsertTextRule.InsertAsSnippet).toBe(4);
    expect(CompletionTriggerKind.Invoke).toBe(0);
    expect(CompletionTriggerKind.TriggerCharacter).toBe(1);
    expect(CompletionTriggerKind.TriggerForIncompleteCompletions).toBe(2);

    expect(SymbolKind.File).toBe(0);
    expect(SymbolKind.Function).toBe(11);
    expect(SymbolKind.TypeParameter).toBe(25);
    expect(SymbolTag.Deprecated).toBe(1);

    expect(DocumentHighlightKind.Text).toBe(0);
    expect(DocumentHighlightKind.Read).toBe(1);
    expect(DocumentHighlightKind.Write).toBe(2);

    expect(InlayHintKind.Type).toBe(1);
    expect(InlayHintKind.Parameter).toBe(2);

    expect(SignatureHelpTriggerKind.Invoke).toBe(1);
    expect(SignatureHelpTriggerKind.TriggerCharacter).toBe(2);
    expect(SignatureHelpTriggerKind.ContentChange).toBe(3);

    expect(CodeActionTriggerType.Invoke).toBe(1);
    expect(CodeActionTriggerType.Auto).toBe(2);

    expect(CodeActionKind.QuickFix).toBe("quickfix");
    expect(CodeActionKind.Refactor).toBe("refactor");
    expect(CodeActionKind.RefactorExtract).toBe("refactor.extract");
    expect(CodeActionKind.RefactorInline).toBe("refactor.inline");
    expect(CodeActionKind.RefactorRewrite).toBe("refactor.rewrite");
    expect(CodeActionKind.Source).toBe("source");
    expect(CodeActionKind.SourceOrganizeImports).toBe("source.organizeImports");
    expect(CodeActionKind.SourceFixAll).toBe("source.fixAll");
  });
});

describe("LanguageRegistry metadata, activation, config & tokenization", () => {
  it("seeds all 10 built-in languages with deterministic encoded IDs", () => {
    const registry = new LanguageRegistry();
    const langs = registry.getLanguages();
    const ids = langs.map((l) => l.id);

    expect(ids).toEqual([
      "plaintext",
      "javascript",
      "typescript",
      "json",
      "html",
      "css",
      "markdown",
      "python",
      "glsl",
      "wgsl",
    ]);

    expect(registry.getEncodedLanguageId("plaintext")).toBe(1);
    expect(registry.getEncodedLanguageId("typescript")).toBe(3);
    expect(registry.getEncodedLanguageId("wgsl")).toBe(10);
    expect(registry.getEncodedLanguageId("unknown-lang")).toBe(0);
  });

  it("registers new languages and merges duplicate registrations", () => {
    const registry = new LanguageRegistry();

    registry.register({ id: "minimal" });
    const minimalId = registry.getEncodedLanguageId("minimal");
    expect(minimalId).toBe(11);
    const minimalEntry = registry
      .getLanguages()
      .find((l) => l.id === "minimal");
    expect(minimalEntry).toEqual({
      id: "minimal",
      extensions: undefined,
      filenames: undefined,
      aliases: undefined,
      mimetypes: undefined,
    });

    registry.register({
      id: "makefile",
      extensions: [".mk"],
      filenames: ["Makefile"],
      aliases: ["Make"],
      mimetypes: ["text/x-makefile"],
    });
    const makeId = registry.getEncodedLanguageId("makefile");
    expect(makeId).toBe(12);

    // Merging keeps encodedId and deduplicates arrays.
    registry.register({
      id: "makefile",
      extensions: [".mk", ".mak"],
      filenames: ["Makefile", "GNUmakefile"],
      aliases: ["Make", "Makefile"],
      mimetypes: ["text/x-makefile", "text/makefile"],
    });
    expect(registry.getEncodedLanguageId("makefile")).toBe(makeId);
    const merged = registry.getLanguages().find((l) => l.id === "makefile");
    expect(merged?.extensions).toEqual([".mk", ".mak"]);
    expect(merged?.filenames).toEqual(["Makefile", "GNUmakefile"]);
    expect(merged?.aliases).toEqual(["Make", "Makefile"]);
    expect(merged?.mimetypes).toEqual(["text/x-makefile", "text/makefile"]);
  });

  it("resolves languages by filename, dotted extension, bare extension, and multi-dot extension", () => {
    const registry = new LanguageRegistry();
    registry.register({
      id: "makefile",
      filenames: ["Makefile"],
      extensions: [".mk"],
    });
    registry.register({
      id: "ts-declaration",
      extensions: [".d.ts"],
    });

    expect(registry.resolveLanguageByExtension("")).toBeNull();
    expect(registry.resolveLanguageByExtension("   ")).toBeNull();
    expect(registry.resolveLanguageByExtension("Makefile")).toBe("makefile");
    expect(registry.resolveLanguageByExtension("/src/build/makefile")).toBe(
      "makefile",
    );
    expect(registry.resolveLanguageByExtension("C:\\proj\\Makefile")).toBe(
      "makefile",
    );
    expect(registry.resolveLanguageByExtension(".ts")).toBe("typescript");
    expect(registry.resolveLanguageByExtension(".WGSL")).toBe("wgsl");
    expect(registry.resolveLanguageByExtension("py")).toBe("python");
    expect(registry.resolveLanguageByExtension("shaders/water.frag")).toBe(
      "glsl",
    );
    expect(registry.resolveLanguageByExtension("types/index.d.ts")).toBe(
      "ts-declaration",
    );
    expect(registry.resolveLanguageByExtension("README.md")).toBe("markdown");
    expect(registry.resolveLanguageByExtension("unknown.xyz")).toBeNull();
  });

  it("supports onLanguage activation before, during, and after triggerLanguageActivation", () => {
    const registry = new LanguageRegistry();
    const calls: string[] = [];

    const sub1 = registry.onLanguage("rust", () => calls.push("first"));
    const sub2 = registry.onLanguage("rust", () => calls.push("second"));
    const sub3 = registry.onLanguage("rust", () => calls.push("disposed"));
    sub3.dispose();
    sub3.dispose(); // idempotent

    // Disposing the only listener for another language cleans up its bucket.
    const solo = registry.onLanguage("go", () => calls.push("go"));
    solo.dispose();

    // Triggering activation when no listeners exist is safe.
    registry.triggerLanguageActivation("go");
    expect(calls).toEqual([]);

    registry.triggerLanguageActivation("rust");
    expect(calls).toEqual(["first", "second"]);

    // Repeated trigger does nothing.
    registry.triggerLanguageActivation("rust");
    expect(calls).toEqual(["first", "second"]);

    // Disposing already-fired listener is safe.
    sub1.dispose();
    sub2.dispose();

    // Subscribing after activation invokes immediately and returns a no-op disposable.
    const lateSub = registry.onLanguage("rust", () => calls.push("late"));
    expect(calls).toEqual(["first", "second", "late"]);
    lateSub.dispose();
  });

  it("manages stacked LanguageConfiguration overrides with fallback to built-ins", () => {
    const registry = new LanguageRegistry();

    const builtinTs = registry.getLanguageConfiguration("typescript");
    expect(builtinTs.comments?.lineComment).toBe("//");

    const custom1 = { comments: { lineComment: "#" } };
    const custom2 = { comments: { lineComment: "--" } };

    const d1 = registry.setLanguageConfiguration("typescript", custom1);
    expect(registry.getLanguageConfiguration("typescript")).toBe(custom1);

    const d2 = registry.setLanguageConfiguration("typescript", custom2);
    expect(registry.getLanguageConfiguration("typescript")).toBe(custom2);

    d2.dispose();
    d2.dispose(); // idempotent
    expect(registry.getLanguageConfiguration("typescript")).toBe(custom1);

    d1.dispose();
    expect(registry.getLanguageConfiguration("typescript")).toBe(builtinTs);

    // Unknown language falls back to plaintext built-in config.
    expect(registry.getLanguageConfiguration("nonexistent").brackets).toEqual(
      [],
    );
  });

  it("manages Monarch and custom ITokensProvider overrides with lazy built-in caching", () => {
    const registry = new LanguageRegistry();

    const tsProvider1 = registry.getTokensProvider("typescript");
    const tsProvider2 = registry.getTokensProvider("typescript");
    expect(tsProvider1).not.toBeNull();
    expect(tsProvider1).toBe(tsProvider2);
    expect(registry.getTokensProvider("unknown-custom")).toBeNull();

    const monarchDisp = registry.setMonarchTokensProvider("unknown-custom", {
      tokenizer: {
        root: [[/hello/, "keyword"]],
      },
    });
    const compiled = registry.getTokensProvider("unknown-custom");
    expect(compiled).not.toBeNull();
    const tokenized = compiled!.tokenize("hello", compiled!.getInitialState());
    expect(tokenized.tokens[0]?.type).toBe("keyword");

    const dummyState: ITokenizationState = {
      clone: () => dummyState,
      equals: (other) => other === dummyState,
    };
    const customProvider: ITokensProvider = {
      getInitialState: () => dummyState,
      tokenize: () => ({
        tokens: [{ offset: 0, type: "custom", language: "unknown-custom" }],
        endState: dummyState,
      }),
    };
    const customDisp = registry.setTokensProvider(
      "unknown-custom",
      customProvider,
    );
    expect(registry.getTokensProvider("unknown-custom")).toBe(customProvider);

    customDisp.dispose();
    expect(registry.getTokensProvider("unknown-custom")).toBe(compiled);

    monarchDisp.dispose();
    expect(registry.getTokensProvider("unknown-custom")).toBeNull();
  });

  it("disposes overrides safely even after registry.dispose()", () => {
    const registry = new LanguageRegistry();
    const d1 = registry.setLanguageConfiguration("typescript", {
      comments: { lineComment: ";" },
    });
    const d2 = registry.onLanguage("zig", () => {});
    registry.dispose();

    // Disposing stale handles after clear() should be a safe no-op.
    expect(() => d1.dispose()).not.toThrow();
    expect(() => d2.dispose()).not.toThrow();
  });
});

describe("LanguageRegistry provider registration, selectors, cancellation & fan-out", () => {
  it("matches single language, array selector, wildcard '*', and array containing '*'", async () => {
    const registry = new LanguageRegistry();
    const model = createModel("const x = 1;", "typescript");
    const pos = new Position(1, 7);

    const dExact = registry.registerHoverProvider("typescript", {
      provideHover: () => ({ contents: [{ value: "exact" }] }),
    });
    const dArray = registry.registerHoverProvider(
      ["javascript", "typescript"],
      {
        provideHover: () => ({ contents: [{ value: "array" }] }),
      },
    );
    const dWild = registry.registerHoverProvider("*", {
      provideHover: () => ({ contents: [{ value: "wildcard" }] }),
    });
    const dArrayWild = registry.registerHoverProvider(["python", "*"], {
      provideHover: () => ({ contents: [{ value: "array-wildcard" }] }),
    });
    const dOther = registry.registerHoverProvider(["python", "css"], {
      provideHover: () => ({ contents: [{ value: "other" }] }),
    });

    expect(registry.getHoverProviders("typescript")).toHaveLength(4);
    const hovers = await registry.provideHover(model, pos);
    expect(hovers.map((h) => h.contents[0].value)).toEqual([
      "exact",
      "array",
      "wildcard",
      "array-wildcard",
    ]);

    dExact.dispose();
    dExact.dispose(); // idempotent
    dArray.dispose();
    dWild.dispose();
    dArrayWild.dispose();
    dOther.dispose();

    expect(registry.getHoverProviders("typescript")).toHaveLength(0);
    expect(await registry.provideHover(model, pos)).toEqual([]);
    model.dispose();
  });

  it("fans out CompletionItemProvider (sync/async, incomplete, dispose, null, cancellation)", async () => {
    const registry = new LanguageRegistry();
    const model = createModel("foo.", "typescript");
    const pos = new Position(1, 5);
    const ctx: CompletionContext = {
      triggerKind: CompletionTriggerKind.TriggerCharacter,
      triggerCharacter: ".",
    };
    const childDispose = vi.fn();

    const p1: CompletionItemProvider = {
      triggerCharacters: ["."],
      provideCompletionItems: () => ({
        suggestions: [
          {
            label: "bar",
            kind: CompletionItemKind.Method,
            insertText: "bar()",
            range: new Range(1, 5, 1, 5),
          },
        ],
        dispose: childDispose,
      }),
    };
    const p2: CompletionItemProvider = {
      provideCompletionItems: async () => {
        await Promise.resolve();
        return null;
      },
    };
    const p3: CompletionItemProvider = {
      provideCompletionItems: async () => {
        await Promise.resolve();
        return {
          suggestions: [
            {
              label: { label: "baz", detail: "(): void" },
              kind: CompletionItemKind.Function,
              insertText: "baz()",
              range: new Range(1, 5, 1, 5),
            },
          ],
          incomplete: true,
        };
      },
    };

    registry.registerCompletionItemProvider("typescript", p1);
    registry.registerCompletionItemProvider("*", p2);
    registry.registerCompletionItemProvider(["typescript"], p3);
    expect(registry.getCompletionItemProviders("typescript")).toHaveLength(3);

    const list = await registry.provideCompletionItems(model, pos, ctx);
    expect(list.suggestions).toHaveLength(2);
    expect(list.incomplete).toBe(true);
    list.dispose?.();
    expect(childDispose).toHaveBeenCalledTimes(1);

    // Pre-cancelled token short-circuits without invoking providers.
    const preCancel = new CancellationTokenSource();
    preCancel.cancel();
    const cancelledList = await registry.provideCompletionItems(
      model,
      pos,
      ctx,
      preCancel.token,
    );
    expect(cancelledList.suggestions).toEqual([]);
    expect(cancelledList.incomplete).toBe(false);

    // Mid-flight cancellation stops before remaining providers and discards late results.
    const midCts = new CancellationTokenSource();
    const regMid = new LanguageRegistry();
    const secondSpy = vi.fn(() => ({ suggestions: [] }));
    regMid.registerCompletionItemProvider("typescript", {
      provideCompletionItems: async () => {
        midCts.cancel();
        await Promise.resolve();
        return {
          suggestions: [
            {
              label: "late",
              kind: CompletionItemKind.Text,
              insertText: "late",
              range: new Range(1, 1, 1, 1),
            },
          ],
        };
      },
    });
    regMid.registerCompletionItemProvider("typescript", {
      provideCompletionItems: secondSpy,
    });
    const midRes = await regMid.provideCompletionItems(
      model,
      pos,
      ctx,
      midCts.token,
    );
    expect(midRes.suggestions).toEqual([]);
    expect(secondSpy).not.toHaveBeenCalled();

    preCancel.dispose();
    midCts.dispose();
    model.dispose();
  });

  it("fans out HoverProvider with null returns and cancellation", async () => {
    const registry = new LanguageRegistry();
    const model = createModel("const a = 1;", "typescript");
    const pos = new Position(1, 7);

    const p1: HoverProvider = {
      provideHover: (_m, _p, token) => {
        const sub = token.onCancellationRequested(() => {});
        sub.dispose();
        return null;
      },
    };
    const p2: HoverProvider = {
      provideHover: async () => {
        await Promise.resolve();
        return {
          contents: [{ value: "number" }],
          range: new Range(1, 7, 1, 8),
        };
      },
    };
    registry.registerHoverProvider("typescript", p1);
    registry.registerHoverProvider("typescript", p2);

    const hovers = await registry.provideHover(model, pos);
    expect(hovers).toHaveLength(1);
    expect(hovers[0].contents[0].value).toBe("number");

    // Pre-cancelled
    const cts = new CancellationTokenSource();
    cts.cancel();
    expect(await registry.provideHover(model, pos, cts.token)).toEqual([]);

    // Cancelled mid-await
    const cts2 = new CancellationTokenSource();
    const reg2 = new LanguageRegistry();
    reg2.registerHoverProvider("typescript", {
      provideHover: async () => {
        cts2.cancel();
        await Promise.resolve();
        return { contents: [{ value: "ignored" }] };
      },
    });
    expect(await reg2.provideHover(model, pos, cts2.token)).toEqual([]);

    cts.dispose();
    cts2.dispose();
    model.dispose();
  });

  it("queries SignatureHelpProvider returning first non-null winner and respecting cancellation", async () => {
    const registry = new LanguageRegistry();
    const model = createModel("fn(1, )", "typescript");
    const pos = new Position(1, 7);
    const ctx: SignatureHelpContext = {
      triggerKind: SignatureHelpTriggerKind.TriggerCharacter,
      triggerCharacter: ",",
      isRetrigger: true,
    };

    const pNull: SignatureHelpProvider = {
      provideSignatureHelp: () => null,
    };
    const pMatch: SignatureHelpProvider = {
      signatureHelpTriggerCharacters: ["(", ","],
      provideSignatureHelp: async () => {
        await Promise.resolve();
        return {
          value: {
            signatures: [
              {
                label: "fn(a: number, b: string)",
                parameters: [{ label: "a: number" }, { label: "b: string" }],
              },
            ],
            activeSignature: 0,
            activeParameter: 1,
          },
        };
      },
    };

    registry.registerSignatureHelpProvider("typescript", pNull);
    expect(await registry.provideSignatureHelp(model, pos, ctx)).toBeNull();

    registry.registerSignatureHelpProvider("typescript", pMatch);
    expect(registry.getSignatureHelpProviders("typescript")).toHaveLength(2);
    const sig = await registry.provideSignatureHelp(model, pos, ctx);
    expect(sig?.value.activeParameter).toBe(1);

    const cts = new CancellationTokenSource();
    cts.cancel();
    expect(
      await registry.provideSignatureHelp(model, pos, ctx, cts.token),
    ).toBeNull();

    const cts2 = new CancellationTokenSource();
    const reg2 = new LanguageRegistry();
    reg2.registerSignatureHelpProvider("typescript", {
      provideSignatureHelp: async () => {
        cts2.cancel();
        await Promise.resolve();
        return {
          value: { signatures: [], activeSignature: 0, activeParameter: 0 },
        };
      },
    });
    expect(
      await reg2.provideSignatureHelp(model, pos, ctx, cts2.token),
    ).toBeNull();

    cts.dispose();
    cts2.dispose();
    model.dispose();
  });

  it("fans out CodeActionProvider with providedCodeActionKinds filtering and cancellation", async () => {
    const registry = new LanguageRegistry();
    const model = createModel("const unused = 1;", "typescript");
    const range = new Range(1, 7, 1, 13);

    const quickFixProvider: CodeActionProvider = {
      providedCodeActionKinds: [CodeActionKind.QuickFix],
      provideCodeActions: () => ({
        actions: [{ title: "Remove unused", kind: CodeActionKind.QuickFix }],
      }),
    };
    const refactorProvider: CodeActionProvider = {
      providedCodeActionKinds: [CodeActionKind.RefactorExtract],
      provideCodeActions: async () => {
        await Promise.resolve();
        return {
          actions: [
            { title: "Extract constant", kind: CodeActionKind.RefactorExtract },
          ],
        };
      },
    };
    const genericProvider: CodeActionProvider = {
      provideCodeActions: () => null,
    };

    registry.registerCodeActionProvider("typescript", quickFixProvider);
    registry.registerCodeActionProvider("typescript", refactorProvider);
    registry.registerCodeActionProvider("typescript", genericProvider);
    expect(registry.getCodeActionProviders("typescript")).toHaveLength(3);

    // No `only` filter -> both providers run.
    const all = await registry.provideCodeActions(model, range, {
      markers: [
        {
          message: "Unused",
          severity: MarkerSeverity.Warning,
          startLineNumber: 1,
          startColumn: 7,
          endLineNumber: 1,
          endColumn: 13,
          source: "ts",
        },
      ],
      trigger: CodeActionTriggerType.Invoke,
    });
    expect(all.map((a) => a.title)).toEqual([
      "Remove unused",
      "Extract constant",
    ]);

    // `only: "refactor"` matches `refactor.extract` and skips `quickfix`.
    const refactors = await registry.provideCodeActions(model, range, {
      markers: [],
      only: CodeActionKind.Refactor,
      trigger: CodeActionTriggerType.Invoke,
    });
    expect(refactors.map((a) => a.title)).toEqual(["Extract constant"]);

    // `only: "quickfix.strict"` matches parent kind `"quickfix"`.
    const subQuickFix = await registry.provideCodeActions(model, range, {
      markers: [],
      only: "quickfix.strict",
      trigger: CodeActionTriggerType.Auto,
    });
    expect(subQuickFix.map((a) => a.title)).toEqual(["Remove unused"]);

    // Cancellation
    const cts = new CancellationTokenSource();
    cts.cancel();
    expect(
      await registry.provideCodeActions(
        model,
        range,
        { markers: [], trigger: CodeActionTriggerType.Auto },
        cts.token,
      ),
    ).toEqual([]);

    const cts2 = new CancellationTokenSource();
    const reg2 = new LanguageRegistry();
    reg2.registerCodeActionProvider("typescript", {
      provideCodeActions: async () => {
        cts2.cancel();
        await Promise.resolve();
        return { actions: [{ title: "Ignored" }] };
      },
    });
    expect(
      await reg2.provideCodeActions(
        model,
        range,
        { markers: [], trigger: CodeActionTriggerType.Auto },
        cts2.token,
      ),
    ).toEqual([]);

    cts.dispose();
    cts2.dispose();
    model.dispose();
  });

  it("fans out CodeLensProvider and InlayHintsProvider", async () => {
    const registry = new LanguageRegistry();
    const model = createModel(
      "function add(a, b) { return a + b; }",
      "typescript",
    );
    const range = new Range(1, 1, 1, 37);

    const lensP1: CodeLensProvider = {
      provideCodeLenses: () => ({
        lenses: [
          {
            range: new Range(1, 1, 1, 12),
            command: { id: "refs", title: "2 references" },
          },
        ],
      }),
    };
    const lensP2: CodeLensProvider = {
      provideCodeLenses: () => null,
    };
    registry.registerCodeLensProvider("typescript", lensP1);
    registry.registerCodeLensProvider("typescript", lensP2);
    expect(registry.getCodeLensProviders("typescript")).toHaveLength(2);

    const lenses = await registry.provideCodeLenses(model);
    expect(lenses).toHaveLength(1);
    expect(lenses[0].command?.title).toBe("2 references");

    const hintsP1: InlayHintsProvider = {
      provideInlayHints: async () => {
        await Promise.resolve();
        return {
          hints: [
            {
              label: ": number",
              position: new Position(1, 15),
              kind: InlayHintKind.Type,
            },
          ],
        };
      },
    };
    const hintsP2: InlayHintsProvider = {
      provideInlayHints: () => undefined,
    };
    registry.registerInlayHintsProvider("typescript", hintsP1);
    registry.registerInlayHintsProvider("typescript", hintsP2);
    expect(registry.getInlayHintsProviders("typescript")).toHaveLength(2);

    const hints = await registry.provideInlayHints(model, range);
    expect(hints).toHaveLength(1);
    expect(hints[0].label).toBe(": number");

    // Pre-cancelled & mid-cancelled
    const cts = new CancellationTokenSource();
    cts.cancel();
    expect(await registry.provideCodeLenses(model, cts.token)).toEqual([]);
    expect(await registry.provideInlayHints(model, range, cts.token)).toEqual(
      [],
    );

    const cts2 = new CancellationTokenSource();
    const reg2 = new LanguageRegistry();
    reg2.registerCodeLensProvider("typescript", {
      provideCodeLenses: async () => {
        cts2.cancel();
        await Promise.resolve();
        return { lenses: [{ range }] };
      },
    });
    expect(await reg2.provideCodeLenses(model, cts2.token)).toEqual([]);

    const cts3 = new CancellationTokenSource();
    const reg3 = new LanguageRegistry();
    reg3.registerInlayHintsProvider("typescript", {
      provideInlayHints: async () => {
        cts3.cancel();
        await Promise.resolve();
        return { hints: [{ label: "x", position: new Position(1, 1) }] };
      },
    });
    expect(await reg3.provideInlayHints(model, range, cts3.token)).toEqual([]);

    cts.dispose();
    cts2.dispose();
    cts3.dispose();
    model.dispose();
  });

  it("fans out Definition, Declaration, TypeDefinition, and Implementation providers", async () => {
    const registry = new LanguageRegistry();
    const model = createModel("const x: Foo = new Bar();", "typescript");
    const pos = new Position(1, 10);
    const targetUri = Uri.parse("file:///workspace/types.ts");
    const r = new Range(1, 1, 1, 10);

    const defP1: DefinitionProvider = {
      provideDefinition: () => ({ uri: targetUri, range: r }),
    };
    const defP2: DefinitionProvider = {
      provideDefinition: () => [
        { uri: targetUri, range: r, targetSelectionRange: r },
      ],
    };
    const defP3: DefinitionProvider = {
      provideDefinition: () => null,
    };
    registry.registerDefinitionProvider("typescript", defP1);
    registry.registerDefinitionProvider("typescript", defP2);
    registry.registerDefinitionProvider("typescript", defP3);
    expect(registry.getDefinitionProviders("typescript")).toHaveLength(3);

    const defs = await registry.provideDefinition(model, pos);
    expect(defs).toHaveLength(2);

    const declP: DeclarationProvider = {
      provideDeclaration: () => ({ uri: targetUri, range: r }),
    };
    registry.registerDeclarationProvider("typescript", declP);
    expect(registry.getDeclarationProviders("typescript")).toHaveLength(1);
    expect(await registry.provideDeclaration(model, pos)).toHaveLength(1);

    const typeDefP: TypeDefinitionProvider = {
      provideTypeDefinition: () => [{ uri: targetUri, range: r }],
    };
    registry.registerTypeDefinitionProvider("typescript", typeDefP);
    expect(registry.getTypeDefinitionProviders("typescript")).toHaveLength(1);
    expect(await registry.provideTypeDefinition(model, pos)).toHaveLength(1);

    const implP: ImplementationProvider = {
      provideImplementation: () => [{ uri: targetUri, range: r }],
    };
    registry.registerImplementationProvider("typescript", implP);
    expect(registry.getImplementationProviders("typescript")).toHaveLength(1);
    expect(await registry.provideImplementation(model, pos)).toHaveLength(1);

    // Cancellation
    const cts = new CancellationTokenSource();
    cts.cancel();
    expect(await registry.provideDefinition(model, pos, cts.token)).toEqual([]);

    const cts2 = new CancellationTokenSource();
    const reg2 = new LanguageRegistry();
    reg2.registerDefinitionProvider("typescript", {
      provideDefinition: async () => {
        cts2.cancel();
        await Promise.resolve();
        return { uri: targetUri, range: r };
      },
    });
    expect(await reg2.provideDefinition(model, pos, cts2.token)).toEqual([]);

    cts.dispose();
    cts2.dispose();
    model.dispose();
  });

  it("fans out Reference, DocumentHighlight, DocumentSymbol, and FoldingRange providers", async () => {
    const registry = new LanguageRegistry();
    const model = createModel("const x = 1;\nconsole.log(x);", "typescript");
    const pos = new Position(1, 7);

    const refP1: ReferenceProvider = {
      provideReferences: () => [
        { uri: model.uri, range: new Range(1, 7, 1, 8) },
        { uri: model.uri, range: new Range(2, 13, 2, 14) },
      ],
    };
    const refP2: ReferenceProvider = {
      provideReferences: () => null,
    };
    registry.registerReferenceProvider("typescript", refP1);
    registry.registerReferenceProvider("typescript", refP2);
    expect(registry.getReferenceProviders("typescript")).toHaveLength(2);
    expect(
      await registry.provideReferences(model, pos, {
        includeDeclaration: true,
      }),
    ).toHaveLength(2);

    const hlP1: DocumentHighlightProvider = {
      provideDocumentHighlights: () => [
        {
          range: new Range(1, 7, 1, 8),
          kind: DocumentHighlightKind.Write,
        },
        {
          range: new Range(2, 13, 2, 14),
          kind: DocumentHighlightKind.Read,
        },
      ],
    };
    const hlP2: DocumentHighlightProvider = {
      provideDocumentHighlights: () => null,
    };
    registry.registerDocumentHighlightProvider("typescript", hlP1);
    registry.registerDocumentHighlightProvider("typescript", hlP2);
    expect(registry.getDocumentHighlightProviders("typescript")).toHaveLength(
      2,
    );
    expect(await registry.provideDocumentHighlights(model, pos)).toHaveLength(
      2,
    );

    const symP1: DocumentSymbolProvider = {
      displayName: "TS Outline",
      provideDocumentSymbols: () => [
        {
          name: "x",
          detail: "number",
          kind: SymbolKind.Constant,
          range: new Range(1, 1, 1, 13),
          selectionRange: new Range(1, 7, 1, 8),
        },
      ],
    };
    const symP2: DocumentSymbolProvider = {
      provideDocumentSymbols: () => null,
    };
    registry.registerDocumentSymbolProvider("typescript", symP1);
    registry.registerDocumentSymbolProvider("typescript", symP2);
    expect(registry.getDocumentSymbolProviders("typescript")).toHaveLength(2);
    expect(await registry.provideDocumentSymbols(model)).toHaveLength(1);

    const foldP1: FoldingRangeProvider = {
      provideFoldingRanges: () => [{ start: 1, end: 2 }],
    };
    const foldP2: FoldingRangeProvider = {
      provideFoldingRanges: () => null,
    };
    registry.registerFoldingRangeProvider("typescript", foldP1);
    registry.registerFoldingRangeProvider("typescript", foldP2);
    expect(registry.getFoldingRangeProviders("typescript")).toHaveLength(2);
    expect(await registry.provideFoldingRanges(model)).toEqual([
      { start: 1, end: 2 },
    ]);

    // Pre-cancelled and mid-cancelled
    const cts = new CancellationTokenSource();
    cts.cancel();
    expect(
      await registry.provideReferences(
        model,
        pos,
        { includeDeclaration: false },
        cts.token,
      ),
    ).toEqual([]);
    expect(
      await registry.provideDocumentHighlights(model, pos, cts.token),
    ).toEqual([]);
    expect(await registry.provideDocumentSymbols(model, cts.token)).toEqual([]);
    expect(await registry.provideFoldingRanges(model, {}, cts.token)).toEqual(
      [],
    );

    const ctsMid = new CancellationTokenSource();
    const regMid = new LanguageRegistry();
    regMid.registerReferenceProvider("typescript", {
      provideReferences: async () => {
        ctsMid.cancel();
        await Promise.resolve();
        return [{ uri: model.uri, range: new Range(1, 1, 1, 2) }];
      },
    });
    expect(
      await regMid.provideReferences(
        model,
        pos,
        { includeDeclaration: true },
        ctsMid.token,
      ),
    ).toEqual([]);

    const ctsMid2 = new CancellationTokenSource();
    regMid.registerDocumentHighlightProvider("typescript", {
      provideDocumentHighlights: async () => {
        ctsMid2.cancel();
        await Promise.resolve();
        return [{ range: new Range(1, 1, 1, 2) }];
      },
    });
    expect(
      await regMid.provideDocumentHighlights(model, pos, ctsMid2.token),
    ).toEqual([]);

    const ctsMid3 = new CancellationTokenSource();
    regMid.registerDocumentSymbolProvider("typescript", {
      provideDocumentSymbols: async () => {
        ctsMid3.cancel();
        await Promise.resolve();
        return [
          {
            name: "a",
            detail: "",
            kind: SymbolKind.Variable,
            range: new Range(1, 1, 1, 2),
            selectionRange: new Range(1, 1, 1, 2),
          },
        ];
      },
    });
    expect(await regMid.provideDocumentSymbols(model, ctsMid3.token)).toEqual(
      [],
    );

    const ctsMid4 = new CancellationTokenSource();
    regMid.registerFoldingRangeProvider("typescript", {
      provideFoldingRanges: async () => {
        ctsMid4.cancel();
        await Promise.resolve();
        return [{ start: 1, end: 2 }];
      },
    });
    expect(await regMid.provideFoldingRanges(model, {}, ctsMid4.token)).toEqual(
      [],
    );

    cts.dispose();
    ctsMid.dispose();
    ctsMid2.dispose();
    ctsMid3.dispose();
    ctsMid4.dispose();
    model.dispose();
  });

  it("queries RenameProvider (resolveRenameLocation & provideRenameEdits)", async () => {
    const registry = new LanguageRegistry();
    const model = createModel("const oldName = 1;", "typescript");
    const pos = new Position(1, 8);

    // Provider without resolveRenameLocation & returning null edits
    const p1: RenameProvider = {
      provideRenameEdits: () => null,
    };
    const p2: RenameProvider = {
      resolveRenameLocation: () => null,
      provideRenameEdits: () => null,
    };
    const p3: RenameProvider = {
      resolveRenameLocation: () => ({
        range: new Range(1, 7, 1, 14),
        text: "oldName",
      }),
      provideRenameEdits: (_m, _p, newName) => ({
        edits: [
          {
            resource: model.uri,
            textEdit: { range: new Range(1, 7, 1, 14), text: newName },
          },
        ],
      }),
    };

    registry.registerRenameProvider("typescript", p1);
    registry.registerRenameProvider("typescript", p2);
    expect(await registry.resolveRenameLocation(model, pos)).toBeNull();
    expect(await registry.provideRenameEdits(model, pos, "newName")).toBeNull();

    registry.registerRenameProvider("typescript", p3);
    expect(registry.getRenameProviders("typescript")).toHaveLength(3);

    const loc = await registry.resolveRenameLocation(model, pos);
    expect(loc).toEqual({
      range: new Range(1, 7, 1, 14),
      text: "oldName",
    });

    const edit = await registry.provideRenameEdits(model, pos, "newName");
    expect(edit?.edits[0].textEdit.text).toBe("newName");

    // Pre-cancelled & mid-cancelled
    const cts = new CancellationTokenSource();
    cts.cancel();
    expect(
      await registry.resolveRenameLocation(model, pos, cts.token),
    ).toBeNull();
    expect(
      await registry.provideRenameEdits(model, pos, "newName", cts.token),
    ).toBeNull();

    const cts2 = new CancellationTokenSource();
    const reg2 = new LanguageRegistry();
    reg2.registerRenameProvider("typescript", {
      resolveRenameLocation: async () => {
        cts2.cancel();
        await Promise.resolve();
        return { range: new Range(1, 1, 1, 2), text: "x" };
      },
      provideRenameEdits: async () => {
        cts2.cancel();
        await Promise.resolve();
        return { edits: [] };
      },
    });
    expect(await reg2.resolveRenameLocation(model, pos, cts2.token)).toBeNull();

    const cts3 = new CancellationTokenSource();
    const reg3 = new LanguageRegistry();
    reg3.registerRenameProvider("typescript", {
      provideRenameEdits: async () => {
        cts3.cancel();
        await Promise.resolve();
        return { edits: [] };
      },
    });
    expect(
      await reg3.provideRenameEdits(model, pos, "x", cts3.token),
    ).toBeNull();

    cts.dispose();
    cts2.dispose();
    cts3.dispose();
    model.dispose();
  });

  it("queries Document, Range, and OnType formatting providers", async () => {
    const registry = new LanguageRegistry();
    const model = createModel("const x=1;", "typescript");
    const range = new Range(1, 1, 1, 11);
    const pos = new Position(1, 11);
    const opts: FormattingOptions = { tabSize: 2, insertSpaces: true };

    const docNull: DocumentFormattingEditProvider = {
      provideDocumentFormattingEdits: () => null,
    };
    const docFmt: DocumentFormattingEditProvider = {
      provideDocumentFormattingEdits: () => [{ range, text: "const x = 1;" }],
    };
    registry.registerDocumentFormattingEditProvider("typescript", docNull);
    expect(await registry.provideDocumentFormattingEdits(model, opts)).toEqual(
      [],
    );
    registry.registerDocumentFormattingEditProvider("typescript", docFmt);
    expect(
      registry.getDocumentFormattingEditProviders("typescript"),
    ).toHaveLength(2);
    expect(await registry.provideDocumentFormattingEdits(model, opts)).toEqual([
      { range, text: "const x = 1;" },
    ]);

    const rangeNull: DocumentRangeFormattingEditProvider = {
      provideDocumentRangeFormattingEdits: () => null,
    };
    const rangeFmt: DocumentRangeFormattingEditProvider = {
      provideDocumentRangeFormattingEdits: () => [
        { range, text: "const x = 1;" },
      ],
    };
    registry.registerDocumentRangeFormattingEditProvider(
      "typescript",
      rangeNull,
    );
    expect(
      await registry.provideDocumentRangeFormattingEdits(model, range, opts),
    ).toEqual([]);
    registry.registerDocumentRangeFormattingEditProvider(
      "typescript",
      rangeFmt,
    );
    expect(
      registry.getDocumentRangeFormattingEditProviders("typescript"),
    ).toHaveLength(2);
    expect(
      await registry.provideDocumentRangeFormattingEdits(model, range, opts),
    ).toEqual([{ range, text: "const x = 1;" }]);

    const onTypeSkip: OnTypeFormattingEditProvider = {
      autoFormatTriggerCharacters: ["}"],
      provideOnTypeFormattingEdits: () => [{ range, text: "wrong" }],
    };
    const onTypeNull: OnTypeFormattingEditProvider = {
      autoFormatTriggerCharacters: [";"],
      provideOnTypeFormattingEdits: () => null,
    };
    const onTypeMatch: OnTypeFormattingEditProvider = {
      autoFormatTriggerCharacters: [";"],
      provideOnTypeFormattingEdits: () => [{ range, text: "const x = 1;" }],
    };
    registry.registerOnTypeFormattingEditProvider("typescript", onTypeSkip);
    registry.registerOnTypeFormattingEditProvider("typescript", onTypeNull);
    expect(
      await registry.provideOnTypeFormattingEdits(model, pos, ";", opts),
    ).toEqual([]);
    registry.registerOnTypeFormattingEditProvider("typescript", onTypeMatch);
    expect(
      registry.getOnTypeFormattingEditProviders("typescript"),
    ).toHaveLength(3);
    expect(
      await registry.provideOnTypeFormattingEdits(model, pos, ";", opts),
    ).toEqual([{ range, text: "const x = 1;" }]);

    // Pre-cancelled & mid-cancelled
    const cts = new CancellationTokenSource();
    cts.cancel();
    expect(
      await registry.provideDocumentFormattingEdits(model, opts, cts.token),
    ).toEqual([]);
    expect(
      await registry.provideDocumentRangeFormattingEdits(
        model,
        range,
        opts,
        cts.token,
      ),
    ).toEqual([]);
    expect(
      await registry.provideOnTypeFormattingEdits(
        model,
        pos,
        ";",
        opts,
        cts.token,
      ),
    ).toEqual([]);

    const cts1 = new CancellationTokenSource();
    const regMid = new LanguageRegistry();
    regMid.registerDocumentFormattingEditProvider("typescript", {
      provideDocumentFormattingEdits: async () => {
        cts1.cancel();
        await Promise.resolve();
        return [{ range, text: "x" }];
      },
    });
    expect(
      await regMid.provideDocumentFormattingEdits(model, opts, cts1.token),
    ).toEqual([]);

    const cts2 = new CancellationTokenSource();
    regMid.registerDocumentRangeFormattingEditProvider("typescript", {
      provideDocumentRangeFormattingEdits: async () => {
        cts2.cancel();
        await Promise.resolve();
        return [{ range, text: "x" }];
      },
    });
    expect(
      await regMid.provideDocumentRangeFormattingEdits(
        model,
        range,
        opts,
        cts2.token,
      ),
    ).toEqual([]);

    const cts3 = new CancellationTokenSource();
    regMid.registerOnTypeFormattingEditProvider("typescript", {
      autoFormatTriggerCharacters: [";"],
      provideOnTypeFormattingEdits: async () => {
        cts3.cancel();
        await Promise.resolve();
        return [{ range, text: "x" }];
      },
    });
    expect(
      await regMid.provideOnTypeFormattingEdits(
        model,
        pos,
        ";",
        opts,
        cts3.token,
      ),
    ).toEqual([]);

    cts.dispose();
    cts1.dispose();
    cts2.dispose();
    cts3.dispose();
    model.dispose();
  });

  it("queries Document/Range SemanticTokens, Color, and Link providers", async () => {
    const registry = new LanguageRegistry();
    const model = createModel("color: #ff0080; // https://example.com", "css");
    const range = new Range(1, 1, 1, 39);
    const legend = { tokenTypes: ["property"], tokenModifiers: ["readonly"] };

    const semNull: DocumentSemanticTokensProvider = {
      getLegend: () => legend,
      provideDocumentSemanticTokens: () => null,
    };
    const semMatch: DocumentSemanticTokensProvider = {
      getLegend: () => legend,
      provideDocumentSemanticTokens: () => ({
        resultId: "v1",
        data: new Uint32Array([0, 0, 5, 0, 1]),
      }),
    };
    registry.registerDocumentSemanticTokensProvider("css", semNull);
    expect(await registry.provideDocumentSemanticTokens(model)).toBeNull();
    registry.registerDocumentSemanticTokensProvider("css", semMatch);
    expect(registry.getDocumentSemanticTokensProviders("css")).toHaveLength(2);
    const semRes = await registry.provideDocumentSemanticTokens(model);
    expect(semRes?.resultId).toBe("v1");

    const rangeSemNull: DocumentRangeSemanticTokensProvider = {
      getLegend: () => legend,
      provideDocumentRangeSemanticTokens: () => null,
    };
    const rangeSemMatch: DocumentRangeSemanticTokensProvider = {
      getLegend: () => legend,
      provideDocumentRangeSemanticTokens: () => ({
        data: new Uint32Array([0, 0, 5, 0, 0]),
      }),
    };
    registry.registerDocumentRangeSemanticTokensProvider("css", rangeSemNull);
    expect(
      await registry.provideDocumentRangeSemanticTokens(model, range),
    ).toBeNull();
    registry.registerDocumentRangeSemanticTokensProvider("css", rangeSemMatch);
    expect(
      registry.getDocumentRangeSemanticTokensProviders("css"),
    ).toHaveLength(2);
    const rangeSemRes = await registry.provideDocumentRangeSemanticTokens(
      model,
      range,
    );
    expect(rangeSemRes?.data).toEqual(new Uint32Array([0, 0, 5, 0, 0]));

    const colorInfo: ColorInformation = {
      range: new Range(1, 8, 1, 15),
      color: { red: 1, green: 0, blue: 0.5, alpha: 1 },
    };
    const colorP1: DocumentColorProvider = {
      provideDocumentColors: () => [colorInfo],
      provideColorPresentations: () => [{ label: "rgb(255, 0, 128)" }],
    };
    const colorP2: DocumentColorProvider = {
      provideDocumentColors: () => null,
      provideColorPresentations: () => null,
    };
    registry.registerColorProvider("css", colorP1);
    registry.registerColorProvider("css", colorP2);
    expect(registry.getColorProviders("css")).toHaveLength(2);
    expect(await registry.provideDocumentColors(model)).toEqual([colorInfo]);
    expect(await registry.provideColorPresentations(model, colorInfo)).toEqual([
      { label: "rgb(255, 0, 128)" },
    ]);

    const linkP1: LinkProvider = {
      provideLinks: () => ({
        links: [
          {
            range: new Range(1, 20, 1, 39),
            url: "https://example.com",
            tooltip: "Open link",
          },
        ],
      }),
    };
    const linkP2: LinkProvider = {
      provideLinks: () => null,
    };
    registry.registerLinkProvider("css", linkP1);
    registry.registerLinkProvider("css", linkP2);
    expect(registry.getLinkProviders("css")).toHaveLength(2);
    const links = await registry.provideLinks(model);
    expect(links).toHaveLength(1);
    expect(links[0].url).toBe("https://example.com");

    // Pre-cancelled & mid-cancelled
    const cts = new CancellationTokenSource();
    cts.cancel();
    expect(
      await registry.provideDocumentSemanticTokens(model, null, cts.token),
    ).toBeNull();
    expect(
      await registry.provideDocumentRangeSemanticTokens(
        model,
        range,
        cts.token,
      ),
    ).toBeNull();
    expect(await registry.provideDocumentColors(model, cts.token)).toEqual([]);
    expect(
      await registry.provideColorPresentations(model, colorInfo, cts.token),
    ).toEqual([]);
    expect(await registry.provideLinks(model, cts.token)).toEqual([]);

    const regMid = new LanguageRegistry();
    const ctsA = new CancellationTokenSource();
    regMid.registerDocumentSemanticTokensProvider("css", {
      getLegend: () => legend,
      provideDocumentSemanticTokens: async () => {
        ctsA.cancel();
        await Promise.resolve();
        return { data: new Uint32Array(0) };
      },
    });
    expect(
      await regMid.provideDocumentSemanticTokens(model, null, ctsA.token),
    ).toBeNull();

    const ctsB = new CancellationTokenSource();
    regMid.registerDocumentRangeSemanticTokensProvider("css", {
      getLegend: () => legend,
      provideDocumentRangeSemanticTokens: async () => {
        ctsB.cancel();
        await Promise.resolve();
        return { data: new Uint32Array(0) };
      },
    });
    expect(
      await regMid.provideDocumentRangeSemanticTokens(model, range, ctsB.token),
    ).toBeNull();

    const ctsC = new CancellationTokenSource();
    const ctsD = new CancellationTokenSource();
    regMid.registerColorProvider("css", {
      provideDocumentColors: async () => {
        ctsC.cancel();
        await Promise.resolve();
        return [colorInfo];
      },
      provideColorPresentations: async () => {
        ctsD.cancel();
        await Promise.resolve();
        return [{ label: "#ff0080" }];
      },
    });
    expect(await regMid.provideDocumentColors(model, ctsC.token)).toEqual([]);
    expect(
      await regMid.provideColorPresentations(model, colorInfo, ctsD.token),
    ).toEqual([]);

    const ctsE = new CancellationTokenSource();
    regMid.registerLinkProvider("css", {
      provideLinks: async () => {
        ctsE.cancel();
        await Promise.resolve();
        return { links: [{ range }] };
      },
    });
    expect(await regMid.provideLinks(model, ctsE.token)).toEqual([]);

    cts.dispose();
    ctsA.dispose();
    ctsB.dispose();
    ctsC.dispose();
    ctsD.dispose();
    ctsE.dispose();
    model.dispose();
  });

  it("clears all provider stores on registry.dispose()", () => {
    const registry = new LanguageRegistry();
    registry.registerHoverProvider("*", { provideHover: () => null });
    registry.registerCompletionItemProvider("*", {
      provideCompletionItems: () => null,
    });
    expect(registry.getHoverProviders("typescript")).toHaveLength(1);
    expect(registry.getCompletionItemProviders("typescript")).toHaveLength(1);

    registry.dispose();
    expect(registry.getHoverProviders("typescript")).toHaveLength(0);
    expect(registry.getCompletionItemProviders("typescript")).toHaveLength(0);
  });
});

describe("parseSnippet", () => {
  it("parses plain text and appends an implicit $0 tabstop at the end", () => {
    const parsed = parseSnippet("hello world", { lineNumber: 2, column: 5 });
    expect(parsed.text).toBe("hello world");
    expect(parsed.tabstops).toHaveLength(1);
    expect(parsed.tabstops[0].index).toBe(0);
    expect(parsed.tabstops[0].defaultText).toBe("");
    expect(parsed.tabstops[0].ranges).toEqual([new Range(2, 16, 2, 16)]);
  });

  it("orders tabstops 1..N with explicit $0 always last", () => {
    const parsed = parseSnippet("$0let ${2:val} = ${1};", {
      lineNumber: 1,
      column: 1,
    });
    expect(parsed.text).toBe("let val = ;");
    expect(parsed.tabstops.map((t) => t.index)).toEqual([1, 2, 0]);
    expect(parsed.tabstops[0].ranges).toEqual([new Range(1, 11, 1, 11)]);
    expect(parsed.tabstops[1].defaultText).toBe("val");
    expect(parsed.tabstops[1].ranges).toEqual([new Range(1, 5, 1, 8)]);
    expect(parsed.tabstops[2].ranges).toEqual([new Range(1, 1, 1, 1)]);
  });

  it("supports choices ${1|a,b,c|}, escaped delimiters, and empty choice", () => {
    const parsed = parseSnippet(
      "mode = '${1|fast,a\\,b,c\\|d,e\\\\f,g\\xh|}'; empty='${2||}';",
      { lineNumber: 1, column: 1 },
    );
    expect(parsed.text).toBe("mode = 'fast'; empty='';");
    expect(parsed.tabstops[0].index).toBe(1);
    expect(parsed.tabstops[0].defaultText).toBe("fast");
    expect(parsed.tabstops[0].choices).toEqual([
      "fast",
      "a,b",
      "c|d",
      "e\\f",
      "g\\xh",
    ]);
    expect(parsed.tabstops[0].ranges).toEqual([new Range(1, 9, 1, 13)]);
    expect(parsed.tabstops[1].index).toBe(2);
    expect(parsed.tabstops[1].defaultText).toBe("");
    expect(parsed.tabstops[1].choices).toEqual([""]);
  });

  it("resolves variables, fallbacks, nested tabstops in fallbacks, and unknown variables", () => {
    const parsed = parseSnippet(
      "// $TM_FILENAME:${TM_LINE_NUMBER}\nconst a = '${TM_SELECTED_TEXT:fallback}';\nconst b = '${UNKNOWN_VAR:${1:defaultVal}}';\nconst c = '$MISSING';",
      { lineNumber: 1, column: 1 },
      {
        TM_FILENAME: "index.ts",
        TM_LINE_NUMBER: "12",
        TM_SELECTED_TEXT: "",
      },
    );
    expect(parsed.text).toBe(
      "// index.ts:12\nconst a = 'fallback';\nconst b = 'defaultVal';\nconst c = '';",
    );
    expect(parsed.tabstops[0].index).toBe(1);
    expect(parsed.tabstops[0].defaultText).toBe("defaultVal");
    expect(parsed.tabstops[0].ranges).toEqual([new Range(3, 12, 3, 22)]);

    // When variable has non-empty value, fallback is not used.
    const withSel = parseSnippet(
      "wrap(${TM_SELECTED_TEXT:fallback}, ${1:$TM_FILENAME})",
      { lineNumber: 1, column: 1 },
      { TM_SELECTED_TEXT: "item", TM_FILENAME: "app.ts" },
    );
    expect(withSel.text).toBe("wrap(item, app.ts)");
    expect(withSel.tabstops[0].defaultText).toBe("app.ts");

    // Empty variable without fallback expands to empty string.
    const emptyVar = parseSnippet(
      "[${TM_SELECTED_TEXT}]",
      { lineNumber: 1, column: 1 },
      { TM_SELECTED_TEXT: "" },
    );
    expect(emptyVar.text).toBe("[]");

    // Variable with nested fallback inside placeholder default preview.
    const nestedPreview = parseSnippet("$1 = ${1:${UNKNOWN:inner}}", {
      lineNumber: 1,
      column: 1,
    });
    expect(nestedPreview.text).toBe("inner = inner");
    expect(nestedPreview.tabstops[0].ranges).toHaveLength(2);
  });

  it("handles escaped characters and malformed dollar expressions safely", () => {
    const escaped = parseSnippet("cost: \\$100 \\} \\\\ \\n ${1:a\\}b}", {
      lineNumber: 1,
      column: 1,
    });
    expect(escaped.text).toBe("cost: $100 } \\ \\n a}b");
    expect(escaped.tabstops[0].index).toBe(1);
    expect(escaped.tabstops[0].defaultText).toBe("a}b");

    const malformedCases = [
      "$ ",
      "${}",
      "${1",
      "${1:abc",
      "${1|a,b",
      "${1!}",
      "${VAR",
      "${VAR:abc",
      "${VAR!}",
      "$",
    ];
    for (const sample of malformedCases) {
      const parsed = parseSnippet(sample, { lineNumber: 1, column: 1 });
      expect(parsed.text).toBe(sample);
      expect(parsed.tabstops).toHaveLength(1);
      expect(parsed.tabstops[0].index).toBe(0);
    }
  });

  it("computes multiline offsets across LF and CRLF and handles mirrored + nested tabstops", () => {
    const lf = parseSnippet(
      "for (let ${1:i} = 0; $1 < ${2:n}; $1++) {\n  $0\n}",
      { lineNumber: 3, column: 5 },
    );
    expect(lf.text).toBe("for (let i = 0; i < n; i++) {\n  \n}");
    expect(lf.tabstops[0].index).toBe(1);
    expect(lf.tabstops[0].defaultText).toBe("i");
    expect(lf.tabstops[0].ranges).toEqual([
      new Range(3, 14, 3, 15),
      new Range(3, 21, 3, 22),
      new Range(3, 28, 3, 29),
    ]);
    expect(lf.tabstops[1].index).toBe(2);
    expect(lf.tabstops[1].ranges).toEqual([new Range(3, 25, 3, 26)]);
    expect(lf.tabstops[2].index).toBe(0);
    expect(lf.tabstops[2].ranges).toEqual([new Range(4, 3, 4, 3)]);

    // CRLF + bare CR line endings
    const crlf = parseSnippet("a\r\n$1\rb$0", { lineNumber: 1, column: 3 });
    expect(crlf.tabstops[0].ranges).toEqual([new Range(2, 1, 2, 1)]);
    expect(crlf.tabstops[1].ranges).toEqual([new Range(3, 2, 3, 2)]);

    // Nested placeholder inside tabstop + reverse-order mirror
    const nested = parseSnippet("$1 | ${1:hello ${2:world}}", {
      lineNumber: 1,
      column: 1,
    });
    expect(nested.text).toBe("hello world | hello world");
    expect(nested.tabstops[0].index).toBe(1);
    expect(nested.tabstops[0].ranges).toEqual([
      new Range(1, 1, 1, 12),
      new Range(1, 15, 1, 26),
    ]);
    expect(nested.tabstops[1].index).toBe(2);
    expect(nested.tabstops[1].ranges).toEqual([new Range(1, 21, 1, 26)]);
  });
});

describe("SnippetController", () => {
  it("returns inactive defaults before a snippet is inserted", () => {
    const controller = new SnippetController();
    expect(controller.isActive()).toBe(false);
    expect(controller.getActiveTabstop()).toBeNull();
    expect(controller.nextTabstop()).toBeNull();
    expect(controller.prevTabstop()).toBeNull();
    expect(() => controller.cancel()).not.toThrow();
    controller.dispose();
  });

  it("inserts snippets without numbered tabstops and ends immediately at $0", () => {
    const model = createModel("const x = ;");
    const controller = new SnippetController();

    const selections = controller.insertSnippet(
      model,
      new Selection(1, 11, 1, 11),
      "42$0",
    );
    expect(model.getValue()).toBe("const x = 42;");
    expect(selections).toEqual([new Selection(1, 13, 1, 13)]);
    expect(controller.isActive()).toBe(false);
    expect(controller.getActiveTabstop()).toBeNull();

    model.dispose();
  });

  it("navigates nextTabstop, prevTabstop, mirrored selections, and terminates upon reaching $0", () => {
    const model = createModel("");
    const controller = new SnippetController();

    const initial = controller.insertSnippet(
      model,
      new Selection(1, 1, 1, 1),
      "function ${1:name}(${2|a,b|}) { return $1; }$0",
    );

    expect(model.getValue()).toBe("function name(a) { return name; }");
    expect(controller.isActive()).toBe(true);
    expect(initial).toEqual([
      new Selection(1, 10, 1, 14),
      new Selection(1, 27, 1, 31),
    ]);

    const active1 = controller.getActiveTabstop();
    expect(active1?.index).toBe(1);
    expect(active1?.defaultText).toBe("name");
    expect(active1?.ranges).toHaveLength(2);

    // prevTabstop at index 0 clamps to first tabstop.
    expect(controller.prevTabstop()).toEqual(initial);

    // Edit at tabstop 1 shifts tabstop 2 and $0 via tracked decorations!
    model.applyEdits([
      { range: new Range(1, 10, 1, 14), text: "compute" },
      { range: new Range(1, 27, 1, 31), text: "compute" },
    ]);
    expect(model.getValue()).toBe("function compute(a) { return compute; }");

    const step2 = controller.nextTabstop();
    expect(controller.isActive()).toBe(true);
    expect(step2).toEqual([new Selection(1, 18, 1, 19)]);
    const active2 = controller.getActiveTabstop();
    expect(active2?.index).toBe(2);
    expect(active2?.choices).toEqual(["a", "b"]);

    // Go back to tabstop 1 and forward again.
    const backTo1 = controller.prevTabstop();
    expect(backTo1).toEqual([
      new Selection(1, 10, 1, 17),
      new Selection(1, 30, 1, 37),
    ]);
    expect(controller.nextTabstop()).toEqual([new Selection(1, 18, 1, 19)]);

    // Next reaches $0 -> returns final selection and ends session.
    const finalSel = controller.nextTabstop();
    expect(finalSel).toEqual([new Selection(1, 40, 1, 40)]);
    expect(controller.isActive()).toBe(false);
    expect(controller.getActiveTabstop()).toBeNull();
    expect(controller.nextTabstop()).toBeNull();

    model.dispose();
  });

  it("indents multiline snippets, injects built-in TM_* variables, and cancels on model dispose", () => {
    const model = createModel(
      "    selected",
      "typescript",
      "file:///src/demo.ts",
    );
    const controller = new SnippetController();

    const initial = controller.insertSnippet(
      model,
      new Selection(1, 5, 1, 13),
      "if (${1:cond}) {\n  // $TM_FILENAME:$TM_LINE_NUMBER\n  $TM_SELECTED_TEXT\n}",
    );

    expect(model.getValue()).toBe(
      "    if (cond) {\n      // demo.ts:1\n      selected\n    }",
    );
    expect(initial).toEqual([new Selection(1, 9, 1, 13)]);
    expect(controller.isActive()).toBe(true);

    // Disposing the model cancels the snippet session automatically.
    model.dispose();
    expect(controller.isActive()).toBe(false);
  });

  it("handles empty URI path and caller variable overrides, plus cancel/dispose", () => {
    const model = new TextModel(
      "line1",
      "plaintext",
      new Uri("untitled", "", ""),
    );
    const controller = new SnippetController();

    controller.insertSnippet(
      model,
      new Selection(1, 6, 1, 6),
      " $TM_FILENAME $CUSTOM ${1:x}",
      { CUSTOM: "val" },
    );
    expect(model.getValue()).toBe("line1  val x");
    expect(controller.isActive()).toBe(true);

    // Re-inserting cancels previous session cleanly.
    controller.insertSnippet(model, new Selection(1, 1, 1, 1), "${1:a} ${2:b}");
    expect(controller.isActive()).toBe(true);

    controller.dispose();
    expect(controller.isActive()).toBe(false);
    model.dispose();
  });

  it("extracts filename when URI path has no slash", () => {
    const model = new TextModel(
      "",
      "plaintext",
      new Uri("untitled", "", "notes.txt"),
    );
    const controller = new SnippetController();
    controller.insertSnippet(model, new Selection(1, 1, 1, 1), "$TM_FILENAME");
    expect(model.getValue()).toBe("notes.txt");
    model.dispose();
  });

  it("tracks empty-tabstop typing, multiline edits, interior/overlapping edits, and cancels on model flush", () => {
    const model = createModel("");
    const controller = new SnippetController();

    controller.insertSnippet(
      model,
      new Selection(1, 1, 1, 1),
      "a($1) b(${2:hello})\nc(${3:world})$0",
    );

    // Pure insertion at empty tabstop $1 with CRLF expands $1 and shifts $2/$3/$0.
    model.applyEdits([{ range: new Range(1, 3, 1, 3), text: "x\r\ny" }]);
    expect(controller.getActiveTabstop()?.ranges).toEqual([
      new Range(1, 3, 2, 2),
    ]);

    // Insert inside $2 (now on line 2: "y) b(hello)") -> columns 6..11.
    model.applyEdits([{ range: new Range(2, 7, 2, 9), text: "i" }]);
    // Overlapping edit across start of $3 on line 3 ("c(world)") -> delete "c(wo"
    model.applyEdits([{ range: new Range(3, 1, 3, 5), text: "z" }]);
    // Overlapping edit across end of $3 -> delete "ld)"
    model.applyEdits([{ range: new Range(3, 3, 3, 6), text: "" }]);

    // Bare CR edit on line 1 shifts subsequent lines as well.
    model.applyEdits([{ range: new Range(1, 1, 1, 1), text: "p\rq" }]);

    // Next tabstop moves to $2 and $3 (shifted down by 1 additional line).
    const sel2 = controller.nextTabstop();
    expect(sel2?.[0].startLineNumber).toBe(3);
    const sel3 = controller.nextTabstop();
    expect(sel3?.[0].startLineNumber).toBe(4);

    // Flush (setValue) cancels the active session.
    model.setValue("reset");
    expect(controller.isActive()).toBe(false);
    model.dispose();
  });
});

describe("default languages facade", () => {
  it("lazily delegates registration, config, tokenization, activation, and all 22 provider APIs", () => {
    const regA = getDefaultLanguageRegistry();
    const regB = getDefaultLanguageRegistry();
    expect(regA).toBe(regB);

    languages.register({
      id: "facade-test-lang",
      extensions: [".ftl"],
      aliases: ["FacadeTest"],
    });
    expect(
      languages.getLanguages().some((l) => l.id === "facade-test-lang"),
    ).toBe(true);
    expect(languages.getEncodedLanguageId("facade-test-lang")).toBeGreaterThan(
      0,
    );
    expect(languages.resolveLanguageByExtension("sample.ftl")).toBe(
      "facade-test-lang",
    );

    const activated = vi.fn();
    const onLangDisp = languages.onLanguage("facade-test-lang", activated);
    languages.triggerLanguageActivation("facade-test-lang");
    expect(activated).toHaveBeenCalledTimes(1);
    onLangDisp.dispose();

    const cfgDisp = languages.setLanguageConfiguration("facade-test-lang", {
      comments: { lineComment: "#" },
    });
    expect(
      languages.getLanguageConfiguration("facade-test-lang").comments
        ?.lineComment,
    ).toBe("#");
    cfgDisp.dispose();

    const monarchDisp = languages.setMonarchTokensProvider("facade-test-lang", {
      tokenizer: { root: [[/\w+/, "identifier"]] },
    });
    expect(languages.getTokensProvider("facade-test-lang")).not.toBeNull();
    monarchDisp.dispose();

    const dummyState: ITokenizationState = {
      clone: () => dummyState,
      equals: (other) => other === dummyState,
    };
    const tokDisp = languages.setTokensProvider("facade-test-lang", {
      getInitialState: () => dummyState,
      tokenize: () => ({ tokens: [], endState: dummyState }),
    });
    expect(languages.getTokensProvider("facade-test-lang")).not.toBeNull();
    tokDisp.dispose();

    const legend = { tokenTypes: ["variable"], tokenModifiers: [] };
    const disposables = [
      languages.registerCompletionItemProvider("facade-test-lang", {
        provideCompletionItems: () => null,
      }),
      languages.registerHoverProvider("facade-test-lang", {
        provideHover: () => null,
      }),
      languages.registerSignatureHelpProvider("facade-test-lang", {
        provideSignatureHelp: () => null,
      }),
      languages.registerCodeActionProvider("facade-test-lang", {
        provideCodeActions: () => null,
      }),
      languages.registerCodeLensProvider("facade-test-lang", {
        provideCodeLenses: () => null,
      }),
      languages.registerInlayHintsProvider("facade-test-lang", {
        provideInlayHints: () => null,
      }),
      languages.registerDefinitionProvider("facade-test-lang", {
        provideDefinition: () => null,
      }),
      languages.registerDeclarationProvider("facade-test-lang", {
        provideDeclaration: () => null,
      }),
      languages.registerTypeDefinitionProvider("facade-test-lang", {
        provideTypeDefinition: () => null,
      }),
      languages.registerImplementationProvider("facade-test-lang", {
        provideImplementation: () => null,
      }),
      languages.registerReferenceProvider("facade-test-lang", {
        provideReferences: () => null,
      }),
      languages.registerDocumentHighlightProvider("facade-test-lang", {
        provideDocumentHighlights: () => null,
      }),
      languages.registerDocumentSymbolProvider("facade-test-lang", {
        provideDocumentSymbols: () => null,
      }),
      languages.registerRenameProvider("facade-test-lang", {
        provideRenameEdits: () => null,
      }),
      languages.registerFoldingRangeProvider("facade-test-lang", {
        provideFoldingRanges: () => null,
      }),
      languages.registerDocumentFormattingEditProvider("facade-test-lang", {
        provideDocumentFormattingEdits: () => null,
      }),
      languages.registerDocumentRangeFormattingEditProvider(
        "facade-test-lang",
        {
          provideDocumentRangeFormattingEdits: () => null,
        },
      ),
      languages.registerOnTypeFormattingEditProvider("facade-test-lang", {
        autoFormatTriggerCharacters: [";"],
        provideOnTypeFormattingEdits: () => null,
      }),
      languages.registerDocumentSemanticTokensProvider("facade-test-lang", {
        getLegend: () => legend,
        provideDocumentSemanticTokens: () => null,
      }),
      languages.registerDocumentRangeSemanticTokensProvider(
        "facade-test-lang",
        {
          getLegend: () => legend,
          provideDocumentRangeSemanticTokens: () => null,
        },
      ),
      languages.registerColorProvider("facade-test-lang", {
        provideDocumentColors: () => null,
        provideColorPresentations: () => null,
      }),
      languages.registerLinkProvider("facade-test-lang", {
        provideLinks: () => null,
      }),
    ];

    expect(regA.getCompletionItemProviders("facade-test-lang")).toHaveLength(1);
    expect(regA.getLinkProviders("facade-test-lang")).toHaveLength(1);

    for (const d of disposables) {
      d.dispose();
    }

    expect(regA.getCompletionItemProviders("facade-test-lang")).toHaveLength(0);
    expect(regA.getLinkProviders("facade-test-lang")).toHaveLength(0);
  });
});
