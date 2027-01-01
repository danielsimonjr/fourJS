import { describe, expect, it } from "vitest";
import {
  CancellationTokenSource,
  LanguageRegistry,
  MarkerService,
  MarkerSeverity,
  Position,
  SymbolKind,
  TextModel,
  analyzeShaderText,
  formatShaderText,
  registerShaderLanguageFeatures,
} from "../src/editor/index.js";

const WGSL_SAMPLE = `struct Uniforms {
  mvp: mat4x4f,
  tint: vec4f,
}

@group(0) @binding(0)
var<uniform> u: Uniforms;

const GAIN: f32 = 1.0;
override EXPOSURE: f32 = 1.0;
alias Color4 = vec4f;

/*
 * Fragment shader entry
 */
@fragment
fn fs_main(@location(0) uv: vec2f) -> @location(0) Color4 {
  let c = mix(vec3f(0.0), u.tint.rgb, uv.x) * GAIN * EXPOSURE;
  return vec4f(c, 1.0);
}
`;

const GLSL_SAMPLE = `#version 300 es
precision highp float;

#define PI 3.14159265

struct Surface {
  vec3 albedo;
  float roughness;
};

uniform mat4 uModelView;
in vec3 aPosition;
out vec4 vColor;

vec3 shade(Surface s, vec3 n) {
  return s.albedo * max(dot(n, vec3(0.0, 1.0, 0.0)), 0.0);
}

void main() {
  Surface s = Surface(vec3(1.0), 0.5);
  vColor = vec4(shade(s, normalize(aPosition)), 1.0);
}
`;

describe("@fourjs/ui/editor shader language service (WGSL & GLSL)", () => {
  it("analyzes valid WGSL shaders with symbols, folds, and zero diagnostics", () => {
    const analysis = analyzeShaderText(WGSL_SAMPLE, "wgsl");
    expect(analysis.diagnostics).toEqual([]);

    const names = analysis.symbols.map((s) => [s.name, s.kind]);
    expect(names).toEqual(
      expect.arrayContaining([
        ["Uniforms", SymbolKind.Struct],
        ["u", SymbolKind.Variable],
        ["GAIN", SymbolKind.Constant],
        ["EXPOSURE", SymbolKind.Constant],
        ["Color4", SymbolKind.TypeParameter],
        ["fs_main", SymbolKind.Function],
      ]),
    );
    expect(analysis.foldingRanges.length).toBeGreaterThanOrEqual(3);
  });

  it("reports WGSL diagnostics for unclosed comments, mismatched delimiters, unknown attributes, and deep nesting", () => {
    const broken = `@bogus_attr\nfn main() {\n  let x = (1.0 + 2.0];\n  /* unclosed`;
    const result = analyzeShaderText(broken, "wgsl");
    expect(result.diagnostics.length).toBeGreaterThanOrEqual(3);
    expect(
      result.diagnostics.some(
        (d) =>
          d.severity === MarkerSeverity.Warning &&
          d.message.includes("@bogus_attr"),
      ),
    ).toBe(true);
    expect(
      result.diagnostics.some((d) => d.message.includes("Mismatched")),
    ).toBe(true);
    expect(
      result.diagnostics.some((d) =>
        d.message.includes("Unclosed block comment"),
      ),
    ).toBe(true);

    const deep = "{".repeat(70) + "}".repeat(70);
    const deepResult = analyzeShaderText(deep, "wgsl");
    expect(
      deepResult.diagnostics.some((d) => d.message.includes("Nesting depth")),
    ).toBe(true);
  });

  it("analyzes valid and broken GLSL shaders", () => {
    const valid = analyzeShaderText(GLSL_SAMPLE, "glsl");
    expect(valid.diagnostics).toEqual([]);
    const names = valid.symbols.map((s) => [s.name, s.kind]);
    expect(names).toEqual(
      expect.arrayContaining([
        ["PI", SymbolKind.Constant],
        ["Surface", SymbolKind.Struct],
        ["uModelView", SymbolKind.Variable],
        ["aPosition", SymbolKind.Variable],
        ["vColor", SymbolKind.Variable],
        ["shade", SymbolKind.Function],
        ["main", SymbolKind.Function],
      ]),
    );
    expect(valid.foldingRanges.length).toBeGreaterThanOrEqual(3);

    const badGlsl = `#version bogus\nvoid main() {\n  vec3 x = vec3(1.0;\n}`;
    const badResult = analyzeShaderText(badGlsl, "glsl");
    expect(
      badResult.diagnostics.some((d) => d.message.includes("#version")),
    ).toBe(true);
    expect(
      badResult.diagnostics.some((d) => d.message.includes("Mismatched")),
    ).toBe(true);
  });

  it("formats WGSL and GLSL deterministically while keeping preprocessor directives flush-left", () => {
    const messyGlsl = `  #version 300 es\nvoid main() {\n#define ONE 1.0\n  if (true) {\ngl_Position = vec4(ONE);\n}\n}`;
    const formattedGlsl = formatShaderText(messyGlsl, {
      tabSize: 2,
      insertSpaces: true,
    });
    expect(formattedGlsl).toBe(
      [
        "#version 300 es",
        "void main() {",
        "#define ONE 1.0",
        "  if (true) {",
        "    gl_Position = vec4(ONE);",
        "  }",
        "}",
      ].join("\n"),
    );

    const messyWgsl = `fn f() -> f32 {\n// keep comment\n\nreturn 1.0;\n}`;
    const formattedWgsl = formatShaderText(messyWgsl, {
      tabSize: 4,
      insertSpaces: true,
    });
    expect(formattedWgsl).toBe(
      [
        "fn f() -> f32 {",
        "    // keep comment",
        "",
        "    return 1.0;",
        "}",
      ].join("\n"),
    );

    const tabFormatted = formatShaderText("fn a() {\nreturn;\n}", {
      tabSize: 2,
      insertSpaces: false,
    });
    expect(tabFormatted).toBe("fn a() {\n\treturn;\n}");

    // Braces inside block comments do not change the indentation.
    expect(formatShaderText("/* {\n{ */ fn a() {\nreturn; /* } */\n}")).toBe(
      "/* {\n{ */ fn a() {\n  return; /* } */\n}",
    );
  });

  it("ignores braces and declarations inside comments", () => {
    const wgsl = analyzeShaderText(
      `/*
fn fake() {}
*/
fn real() {
  /* } */
  let x = 1; // }
}
`,
      "wgsl",
    );
    expect(wgsl.diagnostics).toEqual([]);
    expect(wgsl.symbols.map((s) => s.name)).toEqual(["real"]);
    expect(wgsl.symbols[0].range).toMatchObject({
      startLineNumber: 4,
      endLineNumber: 7,
    });

    const glsl = analyzeShaderText(
      `/*
struct Fake { float a; };
#define FAKE 1
#version 999
*/
struct Real { /* } */
  float a;
};
`,
      "glsl",
    );
    expect(glsl.diagnostics).toEqual([]);
    expect(glsl.symbols.map((s) => s.name)).toEqual(["Real"]);
    expect(glsl.symbols[0].range.endLineNumber).toBe(8);
  });

  it("nests block comments in WGSL only", () => {
    const text = "/* a /* b\n*/ } @nope */\nfn f() {}";
    const wgsl = analyzeShaderText(text, "wgsl");
    expect(wgsl.diagnostics).toEqual([]);
    expect(wgsl.foldingRanges).toMatchObject([{ start: 1, end: 2 }]);
    expect(analyzeShaderText(text, "glsl").diagnostics).toMatchObject([
      { message: "Mismatched delimiter '}'." },
    ]);
    expect(analyzeShaderText("/* /* */", "wgsl").diagnostics).toMatchObject([
      { message: "Unclosed block comment '/*'." },
    ]);

    const nested = "fn f() {\n/* { /* { */ { */\nlet x = 1;\n}";
    expect(formatShaderText(nested, undefined, "wgsl")).toBe(
      "fn f() {\n  /* { /* { */ { */\n  let x = 1;\n}",
    );
  });

  it("accepts only published GLSL versions and profiles", () => {
    const valid = (arg: string) =>
      analyzeShaderText(`#version ${arg}`, "glsl").diagnostics.length === 0;
    for (const arg of ["100", "120", "300 es", "320 es", "330", "330 core"])
      expect(valid(arg), arg).toBe(true);
    expect(valid("460 compatibility // comment")).toBe(true);
    for (const arg of ["", "123", "999", "300", "100 es", "330 es", "120 core"])
      expect(valid(arg), arg).toBe(false);
  });

  it("formats directive-like text inside a block comment as comment text", () => {
    expect(formatShaderText("void f() {\n/*\n#define A {\n*/\nx = 1;\n}")).toBe(
      "void f() {\n  /*\n  #define A {\n  */\n  x = 1;\n}",
    );
  });

  it("registers live WGSL and GLSL completion, hover, symbol, folding, formatting, and marker features", async () => {
    const registry = new LanguageRegistry();
    const markers = new MarkerService();
    const token = new CancellationTokenSource().token;
    const handle = registerShaderLanguageFeatures(registry, {
      markerService: markers,
    });

    const wgslModel = new TextModel(WGSL_SAMPLE, "wgsl");
    const glslModel = new TextModel(GLSL_SAMPLE, "glsl");

    const wgslAttach = handle.attachModel(wgslModel);
    expect(markers.getModelMarkers({ resource: wgslModel.uri })).toEqual([]);
    wgslModel.setValue("fn broken() {\n  let x = (1.0;\n");
    expect(
      markers.getModelMarkers({ resource: wgslModel.uri }).length,
    ).toBeGreaterThan(0);
    wgslModel.setValue(WGSL_SAMPLE);
    expect(markers.getModelMarkers({ resource: wgslModel.uri })).toEqual([]);

    // Completions: WGSL attribute + keyword/type/local symbol.
    const wgslCompletions = await registry.provideCompletionItems(
      wgslModel,
      new Position(16, 4),
      { triggerKind: 0 },
      token,
    );
    expect(
      wgslCompletions.suggestions.some((s) => s.label === "fragment"),
    ).toBe(true);

    const wgslExprCompletions = await registry.provideCompletionItems(
      wgslModel,
      new Position(18, 12),
      { triggerKind: 0 },
      token,
    );
    expect(wgslExprCompletions.suggestions.some((s) => s.label === "mix")).toBe(
      true,
    );
    expect(
      wgslExprCompletions.suggestions.some((s) => s.label === "Uniforms"),
    ).toBe(true);

    // Hover: WGSL built-in and local symbol.
    const mixHover = await registry.provideHover(
      wgslModel,
      new Position(18, 12),
      token,
    );
    expect(mixHover[0]?.contents[0]?.value).toContain("mix");

    const localHover = await registry.provideHover(
      wgslModel,
      new Position(7, 17),
      token,
    );
    expect(localHover[0]?.contents[0]?.value).toContain("Uniforms");

    const attrHover = await registry.provideHover(
      wgslModel,
      new Position(16, 4),
      token,
    );
    expect(attrHover[0]?.contents[0]?.value).toContain("@fragment");

    const missHover = await registry.provideHover(
      wgslModel,
      new Position(1, 1),
      token,
    );
    expect(missHover).toEqual([]);

    // Non-shader language clears markers safely.
    const plainModel = new TextModel("hello", "plaintext");
    const plainAttach = handle.attachModel(plainModel);
    expect(markers.getModelMarkers({ resource: plainModel.uri })).toEqual([]);
    plainAttach.dispose();
    plainModel.dispose();

    // GLSL hover, completions, symbols, folds, formatting.
    const glslHover = await registry.provideHover(
      glslModel,
      new Position(16, 28),
      token,
    );
    expect(glslHover[0]?.contents[0]?.value).toContain("dot");

    const glslSymbols = await registry.provideDocumentSymbols(glslModel, token);
    expect(glslSymbols.some((s) => s.name === "shade")).toBe(true);

    const glslFolds = await registry.provideFoldingRanges(glslModel, {}, token);
    expect(glslFolds.length).toBeGreaterThanOrEqual(3);

    const edits = await registry.provideDocumentFormattingEdits(
      glslModel,
      { tabSize: 2, insertSpaces: true },
      token,
    );
    expect(edits.length).toBe(1);

    wgslAttach.dispose();
    handle.dispose();
    wgslModel.dispose();
    glslModel.dispose();
  });
});
