import { describe, expect, it } from "vitest";
import {
  CancellationTokenSource,
  LanguageRegistry,
  MarkerService,
  MarkerSeverity,
  ModelRegistry,
  analyzeCssText,
  analyzeJsTsText,
  analyzeJsonText,
  formatCssText,
  formatJsonText,
  registerHtmlLanguageFeatures,
  registerJsTsLanguageFeatures,
} from "../src/editor/index.js";

/** Renames the binding at `needle` to `zz`; undefined when refused. */
async function rename(
  source: string,
  needle = "a",
  language = "javascript",
): Promise<string | undefined> {
  const registry = new LanguageRegistry();
  const modelRegistry = new ModelRegistry();
  const registration = registerJsTsLanguageFeatures(registry, {
    modelRegistry,
    markerService: new MarkerService(),
  });
  const model = modelRegistry.createModel(source, language);
  const offset = new RegExp(`\\b${needle}\\b`).exec(source)!.index;
  const result = await registry.provideRenameEdits(
    model,
    model.getPositionAt(offset + 1),
    "zz",
    new CancellationTokenSource().token,
  );
  if (result) model.applyEdits(result.edits.map(({ textEdit }) => textEdit));
  const text = result ? model.getValue() : undefined;
  registration.dispose();
  return text;
}

/**
 * Limit in milliseconds of processor time for one scan of a large input. A
 * linear scan of these inputs needs less than 3 s, also with coverage and on a
 * busy machine. A quadratic scan needs more than 10 s. The time on the clock
 * also counts the work of other processes.
 */
const SCAN_LIMIT = 6_000;
const scan = { timeout: 120_000 };

/** Milliseconds of processor time that `run` uses. */
async function cost(run: () => unknown): Promise<number> {
  const start = process.cpuUsage();
  await run();
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1000;
}

describe("CSS nested rules", () => {
  it.each([
    ".a { color: red; &:hover { color: blue } }",
    ".a { a:hover { color: blue } }",
    "@starting-style { .c { .a:hover { color: blue } } }",
    "@media screen{.a{&:focus-visible{outline:0}}}",
    ".a { .b { color: red } }",
    ".a { .b {} color: red; }",
    ".a { @media (width: 1px) { color: red; } }",
  ])("accepts %s and leaves its text unchanged", (source) => {
    const analysis = analyzeCssText(source);
    expect(
      analysis.markers.filter(
        (marker) => marker.severity === MarkerSeverity.Error,
      ),
    ).toEqual([]);
    expect(formatCssText(source)).toBe(source);
  });

  it("reads the declaration that follows a nested rule", () => {
    const analysis = analyzeCssText(
      ".a { &:hover { color: #000 } background: #fff; }",
    );
    expect(analysis.colors).toHaveLength(2);
    expect(analysis.symbols[0].detail).toBe("1 declarations");
  });

  it("accepts vendor-prefixed keyframes", () => {
    const source = "@-webkit-keyframes x { from { top: 0 } to { top: 1px } }";
    expect(analyzeCssText(source).valid).toBe(true);
    expect(formatCssText(source)).toContain("from {");
  });

  it("formats long interior whitespace in linear time", scan, async () => {
    const text = "a{b:c}" + " ".repeat(200_000) + "d{e:f}";
    expect(await cost(() => formatCssText(text))).toBeLessThan(SCAN_LIMIT);
  });
});

describe("JavaScript rename classification", () => {
  it.each([
    "const a=1; f(false || { a });",
    "const a=1; f(x && { a });",
    "const a=1; const o = { ...{ a } };",
    "const a=1; f(!{ a }.a);",
    "const a=1; f(0 + { a }.a);",
    "const a=1; f(typeof { a });",
  ])("keeps the key of the object in %s", async (source) => {
    const result = await rename(source);
    expect(result).toContain("a: zz");
  });

  it("keeps the export shape of a default object export", async () => {
    expect(await rename("const a = 1; export default { a };")).toBe(
      "const zz = 1; export default { a: zz };",
    );
  });

  it.each([
    "let a = 0; switch (1) { case 1: { f(); a = 2; break; } }",
    "let a = 0; switch (1) { default: { a = 2 } }",
    "let a = 0; switch (1) { case x ? 1 : 2: { a = 2 } }",
    "let a = 0; x: { f(); a = 2 }",
    "let a = 0; if (a) { g(); } x: { a = 2 }",
  ])("renames the assignment in the block of %s", async (source) => {
    const result = await rename(source);
    expect(result).toBe(source.replace(/\ba\b/g, "zz"));
  });

  it.each([
    "let a = 0; function f(): void { a = 2 }",
    "let a = 0; class C { m(): void { a = 2 } }",
    "let a = 0; function f(): string | void { a = 2 }",
  ])("never adds a key in a body after a void type: %s", async (source) => {
    const result = await rename(source, "a", "typescript");
    expect([undefined, source.replace(/\ba\b/g, "zz")]).toContain(result);
  });

  it("treats the braces after a ternary colon as an object", async () => {
    expect(await rename("const a = 1; f(b ? c : { a });")).toBe(
      "const zz = 1; f(b ? c : { a: zz });",
    );
  });

  it("refuses a rename when the braces are ambiguous", async () => {
    const source = "const a = 1; f(b > { a }.a);";
    expect(await rename(source, "a", "typescript")).toBeUndefined();
  });

  it("renames in a body after a generic return type", async () => {
    const source = "let a = 0; function f(): Box<T> { a }";
    expect(await rename(source, "a", "typescript")).toBe(
      source.replace(/\ba\b/g, "zz"),
    );
  });
});

describe("JavaScript lexing", () => {
  it("reads a slash after a non-null assertion as division", async () => {
    const source = "const x = 2; const r = a! / x / 3;";
    expect(await rename(source, "x", "typescript")).toBe(
      "const zz = 2; const r = a! / zz / 3;",
    );
    expect(
      analyzeJsTsText("const r = f(a! / (2 + x)) / 3;").diagnostics,
    ).toEqual([]);
  });

  it("keeps a regular expression after a prefix negation", () => {
    for (const source of [
      "if (x) !/[(]/.test(y);",
      "function f() { return !/[(]/.test(y); }",
      "a\n!/[(]/.test(y);",
    ])
      expect(analyzeJsTsText(source).diagnostics).toEqual([]);
  });

  it("accepts a CRLF line continuation in a string", () => {
    expect(analyzeJsTsText('const a = "x\\\r\ny";\r\n').diagnostics).toEqual(
      [],
    );
  });

  it.each([
    "const a = 1; const el = <div a={a}>a</div>;",
    "const a = 1; const el = <input value={a} />;",
    "const a = 1; const el = <>{a}</>;",
    "const a = 1; export default <div a={a}/>;",
  ])("refuses a rename in a file with JSX: %s", async (source) => {
    expect(await rename(source)).toBeUndefined();
  });

  it("still renames in TypeScript with generics and comparisons", async () => {
    const source = "const a = 1; const f = <T>(x: T) => a < x && a > 0;";
    expect(await rename(source, "a", "typescript")).toBe(
      source.replace(/\ba\b/g, "zz"),
    );
  });

  it(
    "analyzes repeated unterminated regex openers in linear time",
    scan,
    async () => {
      const text = "=/[".repeat(80_000);
      expect(await cost(() => analyzeJsTsText(text))).toBeLessThan(SCAN_LIMIT);
    },
  );
});

describe("HTML close-tag completion", () => {
  async function expected(source: string): Promise<string | undefined> {
    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const registration = registerHtmlLanguageFeatures({
      registry,
      modelRegistry,
      markerService: new MarkerService(),
    });
    const model = modelRegistry.createModel(source, "html");
    const list = await registry.provideCompletionItems(
      model,
      model.getPositionAt(source.length),
      undefined as never,
      new CancellationTokenSource().token,
    );
    registration.dispose();
    return list?.suggestions[0]?.label as string | undefined;
  }

  it.each([
    '<section><x-a k="1" />\n</',
    "<section><!-- <b> -->\n</",
    '<section><i t="a>b"></i>\n</',
    '<section><i t="a>b" </se',
    "<section><a <a </",
    "<section><script>'<b>'</script>\n</",
    "<div></div><section>\n</",
  ])("suggests section for %s", async (source) => {
    expect(await expected(source)).toBe("section");
  });

  it("offers no closing tag before the first complete tag", async () => {
    expect(await expected("<a <a </")).toBeUndefined();
  });

  it("scans repeated unterminated tags in linear time", scan, async () => {
    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const registration = registerHtmlLanguageFeatures({
      registry,
      modelRegistry,
      markerService: new MarkerService(),
    });
    // The last ">" makes the scan read all the tags before it.
    const source = "<a ".repeat(64_000) + "></";
    // The model is not part of the scan, so its creation is not in the time.
    const model = modelRegistry.createModel(source, "html");
    const end = model.getPositionAt(source.length);
    const used = await cost(() =>
      registry.provideCompletionItems(
        model,
        end,
        undefined as never,
        new CancellationTokenSource().token,
      ),
    );
    registration.dispose();
    expect(used).toBeLessThan(SCAN_LIMIT);
  });
});

describe("JSON formatting", () => {
  it.each(["\n", "\r\n", ""])("keeps the final newline %j", (end) => {
    const source = '{"a":1}' + end;
    const formatted = formatJsonText(source)!;
    expect(formatted.endsWith("}" + end)).toBe(true);
    expect(analyzeJsonText(formatted).valid).toBe(true);
  });
});
