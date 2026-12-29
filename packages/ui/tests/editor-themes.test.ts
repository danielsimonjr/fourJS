import { FourError } from "@fourjs/core";
import { afterEach, describe, expect, it } from "vitest";

import {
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
  type ResolvedTheme,
} from "../src/editor/themes.js";
import { EDITOR_BASE_CSS } from "../src/editor/view-renderer.js";

const REQUIRED_COLOR_IDS: readonly string[] = [
  "editor.background",
  "editor.foreground",
  "editor.lineHighlightBackground",
  "editor.selectionBackground",
  "editor.inactiveSelectionBackground",
  "editor.findMatchBackground",
  "editor.findMatchHighlightBackground",
  "editorCursor.foreground",
  "editorWhitespace.foreground",
  "editorIndentGuide.background",
  "editorIndentGuide.activeBackground",
  "editorLineNumber.foreground",
  "editorLineNumber.activeForeground",
  "editorGutter.background",
  "editorRuler.foreground",
  "editorError.foreground",
  "editorWarning.foreground",
  "editorInfo.foreground",
  "editorHint.foreground",
  "editorWidget.background",
  "editorWidget.border",
  "editorSuggestWidget.background",
  "editorSuggestWidget.selectedBackground",
  "editorHoverWidget.background",
  "editorBracketMatch.background",
  "editorBracketMatch.border",
  "editorBracketHighlight.foreground1",
  "editorBracketHighlight.foreground2",
  "editorBracketHighlight.foreground3",
  "editorBracketHighlight.foreground4",
  "editorBracketHighlight.foreground5",
  "editorBracketHighlight.foreground6",
  "diffEditor.insertedTextBackground",
  "diffEditor.removedTextBackground",
  "diffEditor.insertedLineBackground",
  "diffEditor.removedLineBackground",
  "minimap.background",
  "minimapSlider.background",
  "scrollbarSlider.background",
  "focusBorder",
];

const REQUIRED_TOKEN_SCOPES: readonly string[] = [
  "",
  "comment",
  "string",
  "string.escape",
  "number",
  "regexp",
  "keyword",
  "keyword.control",
  "operator",
  "delimiter",
  "type",
  "type.identifier",
  "class",
  "interface",
  "enum",
  "function",
  "method",
  "variable",
  "parameter",
  "property",
  "constant",
  "tag",
  "attribute.name",
  "attribute.value",
  "annotation",
  "meta",
  "invalid",
];

function extractBaseCssVariables(): string[] {
  const matches = EDITOR_BASE_CSS.match(/--four-editor-[a-z0-9-]+(?=:)/g) ?? [];
  return Array.from(new Set(matches));
}

describe("normalizeHexColor", () => {
  it("prepends # to bare 3, 4, 6, and 8-digit hex strings", () => {
    expect(normalizeHexColor("569CD6")).toBe("#569CD6");
    expect(normalizeHexColor("569CD680")).toBe("#569CD680");
    expect(normalizeHexColor("abc")).toBe("#abc");
    expect(normalizeHexColor("abcd")).toBe("#abcd");
    expect(normalizeHexColor("  1E1E1E  ")).toBe("#1E1E1E");
  });

  it("passes through #-prefixed hex and CSS color functions unchanged", () => {
    expect(normalizeHexColor("#569CD6")).toBe("#569CD6");
    expect(normalizeHexColor("#1e1e1ecc")).toBe("#1e1e1ecc");
    expect(normalizeHexColor("rgba(38, 79, 120, 0.75)")).toBe(
      "rgba(38, 79, 120, 0.75)",
    );
    expect(normalizeHexColor("  rgb(10, 20, 30)  ")).toBe("rgb(10, 20, 30)");
    expect(normalizeHexColor("transparent")).toBe("transparent");
    expect(normalizeHexColor("")).toBe("");
  });
});

describe("BUILTIN_THEMES", () => {
  const builtinNames: readonly BuiltinTheme[] = [
    "vs",
    "vs-dark",
    "hc-black",
    "hc-light",
  ];

  it("defines all four built-in Monaco themes with required colors and token rules", () => {
    const service = new ThemeService();

    for (const name of builtinNames) {
      const data = BUILTIN_THEMES[name];
      expect(data.base).toBe(name);

      for (const colorId of REQUIRED_COLOR_IDS) {
        expect(data.colors[colorId]).toBeDefined();
        expect(data.colors[colorId].length).toBeGreaterThan(0);
      }

      const ruleTokens = new Set(data.rules.map((r) => r.token));
      for (const scope of REQUIRED_TOKEN_SCOPES) {
        expect(ruleTokens.has(scope)).toBe(true);
        const resolved = service.resolveTokenStyle(scope, name);
        expect(resolved.foreground).not.toBeNull();
        expect(resolved.foreground?.startsWith("#")).toBe(true);
      }
    }

    service.dispose();
  });

  it("computes accurate dark and high-contrast polarity flags", () => {
    const service = new ThemeService();

    const vs = service.getTheme("vs");
    expect(vs.isDark).toBe(false);
    expect(vs.isHighContrast).toBe(false);
    expect(vs.colors["editor.background"]).toBe("#FFFFFF");

    const vsDark = service.getTheme("vs-dark");
    expect(vsDark.isDark).toBe(true);
    expect(vsDark.isHighContrast).toBe(false);
    expect(vsDark.colors["editor.background"]).toBe("#1E1E1E");

    const hcBlack = service.getTheme("hc-black");
    expect(hcBlack.isDark).toBe(true);
    expect(hcBlack.isHighContrast).toBe(true);
    expect(hcBlack.colors["editor.background"]).toBe("#000000");

    const hcLight = service.getTheme("hc-light");
    expect(hcLight.isDark).toBe(false);
    expect(hcLight.isHighContrast).toBe(true);
    expect(hcLight.colors["editor.background"]).toBe("#FFFFFF");

    service.dispose();
  });
});

describe("ThemeService", () => {
  it("pre-seeds lazily with all built-in themes and defaults to vs", () => {
    const service = new ThemeService();

    expect(service.getThemeName()).toBe("vs");
    expect(service.hasTheme("vs")).toBe(true);
    expect(service.hasTheme("vs-dark")).toBe(true);
    expect(service.hasTheme("hc-black")).toBe(true);
    expect(service.hasTheme("hc-light")).toBe(true);
    expect(service.hasTheme("nonexistent")).toBe(false);
    expect(service.getThemeNames()).toEqual([
      "vs",
      "vs-dark",
      "hc-black",
      "hc-light",
    ]);
    expect(service.getTheme().name).toBe("vs");

    service.dispose();
  });

  it("switches active theme, emits onDidChangeTheme, and ignores redundant sets", () => {
    const service = new ThemeService();
    const events: ResolvedTheme[] = [];
    const sub = service.onDidChangeTheme((theme) => {
      events.push(theme);
    });

    service.setTheme("vs");
    expect(events).toHaveLength(0);

    service.setTheme("vs-dark");
    expect(service.getThemeName()).toBe("vs-dark");
    expect(events).toHaveLength(1);
    expect(events[0].name).toBe("vs-dark");
    expect(events[0].isDark).toBe(true);

    service.setTheme("vs-dark");
    expect(events).toHaveLength(1);

    sub.dispose();
    service.setTheme("hc-black");
    expect(service.getThemeName()).toBe("hc-black");
    expect(events).toHaveLength(1);

    service.dispose();
  });

  it("throws FourError INVALID_APPLICATION_STATE for unknown themes and invalid definitions", () => {
    const service = new ThemeService();

    let caughtSet: unknown;
    try {
      service.setTheme("does-not-exist");
    } catch (err) {
      caughtSet = err;
    }
    expect(caughtSet).toBeInstanceOf(FourError);
    expect((caughtSet as FourError).code).toBe("INVALID_APPLICATION_STATE");

    let caughtGet: unknown;
    try {
      service.getTheme("missing-theme");
    } catch (err) {
      caughtGet = err;
    }
    expect(caughtGet).toBeInstanceOf(FourError);
    expect((caughtGet as FourError).code).toBe("INVALID_APPLICATION_STATE");

    let caughtEmptyName: unknown;
    try {
      service.defineTheme("   ", {
        base: "vs-dark",
        inherit: true,
        rules: [],
        colors: {},
      });
    } catch (err) {
      caughtEmptyName = err;
    }
    expect(caughtEmptyName).toBeInstanceOf(FourError);
    expect((caughtEmptyName as FourError).code).toBe(
      "INVALID_APPLICATION_STATE",
    );

    let caughtBadBase: unknown;
    try {
      service.defineTheme("bad-base", {
        base: "solarized" as unknown as BuiltinTheme,
        inherit: true,
        rules: [],
        colors: {},
      });
    } catch (err) {
      caughtBadBase = err;
    }
    expect(caughtBadBase).toBeInstanceOf(FourError);
    expect((caughtBadBase as FourError).code).toBe("INVALID_APPLICATION_STATE");

    service.dispose();
  });

  it("supports custom themes with inherit: true merging base colors and rules", () => {
    const service = new ThemeService();
    const changes: string[] = [];
    service.onDidChangeTheme((theme) => {
      changes.push(theme.name);
    });

    const themeData: IStandaloneThemeData = {
      base: "vs-dark",
      inherit: true,
      colors: {
        "editor.background": "101820",
        "editorCursor.foreground": "#FF5500",
      },
      rules: [
        { token: "comment", foreground: "778899" },
        { token: "keyword.custom", foreground: "FF00AA", fontStyle: "bold" },
      ],
      encodedTokensColors: ["#D4D4D4", "#778899"],
    };

    service.defineTheme("midnight", themeData);
    expect(changes).toHaveLength(0);
    expect(service.hasTheme("midnight")).toBe(true);
    expect(service.getThemeNames()).toContain("midnight");

    const resolved = service.getTheme("midnight");
    expect(resolved.base).toBe("vs-dark");
    expect(resolved.isDark).toBe(true);
    expect(resolved.isHighContrast).toBe(false);
    expect(service.getColor("editor.background", "midnight")).toBe("#101820");
    expect(service.getColor("editorCursor.foreground", "midnight")).toBe(
      "#FF5500",
    );
    expect(service.getColor("editor.foreground", "midnight")).toBe("#D4D4D4");

    // Inherited comment fontStyle ("italic") persists while foreground is overridden.
    expect(service.resolveTokenStyle("comment", "midnight")).toEqual({
      foreground: "#778899",
      background: null,
      fontStyle: "italic",
    });
    expect(service.resolveTokenStyle("keyword.custom.ts", "midnight")).toEqual({
      foreground: "#FF00AA",
      background: null,
      fontStyle: "bold",
    });
    // Inherited base keyword rule still applies.
    expect(service.resolveTokenStyle("keyword.ts", "midnight")).toEqual({
      foreground: "#569CD6",
      background: null,
      fontStyle: null,
    });

    // Redefining the active theme emits onDidChangeTheme and invalidates caches.
    service.setTheme("midnight");
    expect(changes).toEqual(["midnight"]);

    service.defineTheme("midnight", {
      base: "vs-dark",
      inherit: true,
      colors: { "editor.background": "#000011" },
      rules: [{ token: "comment", foreground: "AABBCC", fontStyle: "" }],
    });
    expect(changes).toEqual(["midnight", "midnight"]);
    expect(service.getColor("editor.background")).toBe("#000011");
    expect(service.resolveTokenStyle("comment")).toEqual({
      foreground: "#AABBCC",
      background: null,
      fontStyle: null,
    });

    service.dispose();
  });

  it("supports custom themes with inherit: false without merging base entries", () => {
    const service = new ThemeService();

    service.defineTheme("minimal-hc", {
      base: "hc-light",
      inherit: false,
      colors: {
        "editor.background": "#FAFAFA",
      },
      rules: [
        {
          token: "string",
          foreground: "112233",
          background: "EEEEEE",
          fontStyle: "underline",
        },
      ],
    });

    const theme = service.getTheme("minimal-hc");
    expect(theme.isDark).toBe(false);
    expect(theme.isHighContrast).toBe(true);
    expect(service.getColor("editor.background", "minimal-hc")).toBe("#FAFAFA");
    expect(service.getColor("editor.foreground", "minimal-hc")).toBeNull();
    expect(service.getColor("toString", "minimal-hc")).toBeNull();

    expect(service.resolveTokenStyle("keyword", "minimal-hc")).toEqual({
      foreground: null,
      background: null,
      fontStyle: null,
    });
    expect(service.resolveTokenStyle("string.quoted.ts", "minimal-hc")).toEqual(
      {
        foreground: "#112233",
        background: "#EEEEEE",
        fontStyle: "underline",
      },
    );

    service.dispose();
  });

  it("resolves token scope specificity by longest dot-delimited prefix with caching", () => {
    const service = new ThemeService();

    service.defineTheme("spec-test", {
      base: "vs-dark",
      inherit: false,
      colors: { "editor.background": "#111111" },
      rules: [
        { token: "", foreground: "CCCCCC", background: "111111" },
        { token: "keyword", foreground: "569CD6", fontStyle: "bold" },
        { token: "keyword.control", foreground: "C586C0" },
        {
          token: "keyword.control.flow",
          foreground: "FF0000",
          background: "",
          fontStyle: "",
        },
        {
          token: "keyword.modifier",
          fontStyle: "italic",
        },
        { token: "cleared", foreground: "" },
      ],
    });

    // Longest prefix wins while inheriting unspecified fields from parent prefixes.
    const controlStyle = service.resolveTokenStyle(
      "keyword.control.ts",
      "spec-test",
    );
    expect(controlStyle).toEqual({
      foreground: "#C586C0",
      background: "#111111",
      fontStyle: "bold",
    });

    // Scope overriding only fontStyle preserves parent foreground & background.
    expect(
      service.resolveTokenStyle("keyword.modifier.ts", "spec-test"),
    ).toEqual({
      foreground: "#569CD6",
      background: "#111111",
      fontStyle: "italic",
    });

    // Repeated lookup returns the exact cached instance.
    const cachedStyle = service.resolveTokenStyle(
      "  keyword.control.ts  ",
      "spec-test",
    );
    expect(cachedStyle).toBe(controlStyle);

    // More specific rule overrides foreground and explicitly clears background & fontStyle.
    expect(
      service.resolveTokenStyle("keyword.control.flow.return", "spec-test"),
    ).toEqual({
      foreground: "#FF0000",
      background: null,
      fontStyle: null,
    });

    // Non-dot-boundary prefix must NOT match ("keywordish" does not match "keyword").
    expect(service.resolveTokenStyle("keywordish", "spec-test")).toEqual({
      foreground: "#CCCCCC",
      background: "#111111",
      fontStyle: null,
    });

    // Explicit empty foreground clears inherited default foreground.
    expect(service.resolveTokenStyle("cleared", "spec-test")).toEqual({
      foreground: null,
      background: "#111111",
      fontStyle: null,
    });

    // Empty token string resolves default "" rule only.
    expect(service.resolveTokenStyle("", "spec-test")).toEqual({
      foreground: "#CCCCCC",
      background: "#111111",
      fontStyle: null,
    });

    service.dispose();
  });

  it("cycles bracket highlight colors across depths and handles partial/empty fallbacks", () => {
    const service = new ThemeService();
    service.setTheme("vs-dark");

    const expected = [
      service.getColor("editorBracketHighlight.foreground1"),
      service.getColor("editorBracketHighlight.foreground2"),
      service.getColor("editorBracketHighlight.foreground3"),
      service.getColor("editorBracketHighlight.foreground4"),
      service.getColor("editorBracketHighlight.foreground5"),
      service.getColor("editorBracketHighlight.foreground6"),
    ];

    for (let depth = 0; depth < 12; depth++) {
      expect(service.getBracketColor(depth)).toBe(expected[depth % 6]);
    }
    expect(service.getBracketColor(-1)).toBe(expected[5]);
    expect(service.getBracketColor(2.9)).toBe(expected[2]);

    // Theme with only two bracket colors defined cycles across those two.
    service.defineTheme("two-brackets", {
      base: "vs",
      inherit: false,
      colors: {
        "editorBracketHighlight.foreground1": "#111111",
        "editorBracketHighlight.foreground4": "#444444",
      },
      rules: [],
    });
    expect(service.getBracketColor(0, "two-brackets")).toBe("#111111");
    expect(service.getBracketColor(1, "two-brackets")).toBe("#444444");
    expect(service.getBracketColor(2, "two-brackets")).toBe("#111111");

    // Theme with no bracket colors falls back to editor.foreground.
    service.defineTheme("fg-only", {
      base: "vs-dark",
      inherit: false,
      colors: { "editor.foreground": "#ABCDEF" },
      rules: [],
    });
    expect(service.getBracketColor(0, "fg-only")).toBe("#ABCDEF");

    // Theme with no bracket colors and no foreground falls back to base theme bracket color 1.
    service.defineTheme("empty-colors", {
      base: "hc-black",
      inherit: false,
      colors: {},
      rules: [],
    });
    expect(service.getBracketColor(0, "empty-colors")).toBe(
      BUILTIN_THEMES["hc-black"].colors["editorBracketHighlight.foreground1"],
    );

    service.dispose();
  });

  it("exports --four-editor-* CSS variables aligned with EDITOR_BASE_CSS", () => {
    const service = new ThemeService();
    const baseCssVars = extractBaseCssVariables();
    expect(baseCssVars.length).toBeGreaterThanOrEqual(17);

    for (const themeName of ["vs", "vs-dark", "hc-black", "hc-light"]) {
      const vars = service.toCssVariables(themeName);
      for (const cssVar of baseCssVars) {
        expect(vars[cssVar], `${themeName} missing ${cssVar}`).toBeDefined();
        expect(vars[cssVar].length).toBeGreaterThan(0);
      }

      const theme = service.getTheme(themeName);
      expect(vars["--four-editor-bg"]).toBe(theme.colors["editor.background"]);
      expect(vars["--four-editor-fg"]).toBe(theme.colors["editor.foreground"]);
      expect(vars["--four-editor-cursor"]).toBe(
        theme.colors["editorCursor.foreground"],
      );
      expect(vars["--four-editor-selection"]).toBe(
        theme.colors["editor.selectionBackground"],
      );
      expect(vars["--four-editor-focus-border"]).toBe(
        theme.colors["focusBorder"],
      );
    }

    // Active theme is used when themeName is omitted.
    service.setTheme("vs-dark");
    expect(service.toCssVariables()["--four-editor-bg"]).toBe("#1E1E1E");

    // Fallback chains work for minimal themes without optional keys.
    service.defineTheme("sparse", {
      base: "vs",
      inherit: false,
      colors: {
        "editor.background": "#FAFAFA",
        "editor.foreground": "#101010",
      },
      rules: [],
    });
    const sparseVars = service.toCssVariables("sparse");
    expect(sparseVars["--four-editor-bg"]).toBe("#FAFAFA");
    expect(sparseVars["--four-editor-gutter-bg"]).toBe("#FAFAFA");
    expect(sparseVars["--four-editor-sticky-bg"]).toBe("#FAFAFA");
    expect(sparseVars["--four-editor-minimap-bg"]).toBe("#FAFAFA");
    expect(sparseVars["--four-editor-cursor"]).toBe("#101010");
    expect(sparseVars["--four-editor-gutter-active-fg"]).toBe("#101010");
    expect(sparseVars["--four-editor-ruler"]).toBeUndefined();

    service.dispose();
  });

  it("handles disposal idempotently and stops firing events afterward", () => {
    const service = new ThemeService();
    let count = 0;
    service.onDidChangeTheme(() => {
      count += 1;
    });

    service.resolveTokenStyle("keyword", "vs-dark");
    service.dispose();
    service.dispose();

    service.setTheme("vs-dark");
    service.defineTheme("vs-dark", {
      base: "vs-dark",
      inherit: true,
      colors: { "editor.background": "#222222" },
      rules: [],
    });
    expect(count).toBe(0);

    // Token resolution still safely rebuilds index if queried after dispose.
    expect(service.resolveTokenStyle("keyword", "vs-dark").foreground).toBe(
      "#569CD6",
    );
  });
});

describe("default singleton helpers", () => {
  afterEach(() => {
    setTheme("vs");
  });

  it("lazily creates a shared ThemeService and delegates defineTheme/setTheme/getTheme/onDidChangeTheme", () => {
    const first = getDefaultThemeService();
    const second = getDefaultThemeService();
    expect(first).toBe(second);
    expect(getTheme().name).toBe("vs");

    const seen: string[] = [];
    const sub = onDidChangeTheme((theme) => {
      seen.push(theme.name);
    });

    defineTheme("singleton-custom", {
      base: "vs-dark",
      inherit: true,
      colors: { "editor.background": "#121212" },
      rules: [{ token: "comment", foreground: "55AA55" }],
    });
    setTheme("singleton-custom");

    expect(getTheme().name).toBe("singleton-custom");
    expect(getTheme("singleton-custom").colors["editor.background"]).toBe(
      "#121212",
    );
    expect(seen).toEqual(["singleton-custom"]);

    sub.dispose();
  });
});
