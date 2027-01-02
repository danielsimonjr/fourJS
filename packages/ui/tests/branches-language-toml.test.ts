import { describe, expect, it } from "vitest";
import {
  CancellationTokenSource,
  LanguageRegistry,
  MarkerService,
  Position,
  TextModel,
  Uri,
  analyzeTomlText,
  formatTomlText,
  registerTomlLanguageFeatures,
} from "../src/editor/index.js";

const token = new CancellationTokenSource().token;

const messages = (text: string) =>
  analyzeTomlText(text).diagnostics.map(
    (d) => `${d.startLineNumber}: ${d.message}`,
  );

describe("TOML diagnostics", () => {
  it.each([
    ["an escaped quote in a basic string", 'a = "x\\"y"', []],
    ["a trailing backslash", 'a = "x\\', ["1: Unclosed string literal."]],
    [
      "six closing quotes",
      'a = """x""""""',
      ["1: Too many quotes at the end of a multiline string."],
    ],
    ["two quotes inside a multiline string", 'a = """x""y"""', []],
    [
      "an unclosed multiline string",
      "a = '''x\ny",
      ["1: Unclosed string literal."],
    ],
    ["every key escape", '"\\t\\x41\\u0042\\U00000043" = 1', []],
    ["a literal quoted key", "'a.b' = 1", []],
    [
      "an unknown key escape",
      '"\\q" = 1',
      ["1: Expected a valid TOML key before '='."],
    ],
    [
      "a short key escape",
      '"\\u12" = 1',
      ["1: Expected a valid TOML key before '='."],
    ],
    [
      "a non-hex key escape",
      '"\\xZZ" = 1',
      ["1: Expected a valid TOML key before '='."],
    ],
    [
      "a surrogate key escape",
      '"\\uD800" = 1',
      ["1: Expected a valid TOML key before '='."],
    ],
    [
      "a key escape above Unicode",
      '"\\U00110000" = 1',
      ["1: Expected a valid TOML key before '='."],
    ],
    [
      "a multiline key",
      '"""k""" = 1',
      ["1: Expected a valid TOML key before '='."],
    ],
    ["a non-bare key", "a+b = 1", ["1: Expected a valid TOML key before '='."]],
    ["an empty key", "= 1", ["1: Expected a valid TOML key before '='."]],
    [
      "a key path that ends with a dot",
      "a. = 1",
      ["1: Expected a valid TOML key before '='."],
    ],
    [
      "a key path without a dot",
      "a b c = 1",
      ["1: Expected a valid TOML key before '='."],
    ],
    [
      "a dotted key under a value",
      "a = 1\na.b = 2",
      ['2: Duplicate key "a.b".'],
    ],
    ["a table under a value", "a = 1\n[a.b]", ['2: Duplicate table "[a.b]".']],
    [
      "an array table under a table",
      "[a]\n[[a]]",
      ['2: Duplicate table "[a]".'],
    ],
    [
      "a table over an array table",
      "[[a]]\n[a]",
      ['2: Duplicate table "[a]".'],
    ],
    ["a sub-table of an array table", "[[a]]\n[a.b]\n[[a]]\n[a.b]", []],
    ["a super table declared late", "[a.b]\n[a]", []],
    [
      "a split array closer",
      "[[a] ]",
      ['1: Unclosed table header (missing "]]").'],
    ],
    [
      "a single array closer",
      "[[a]",
      ['1: Unclosed table header (missing "]]").'],
    ],
    ["an unclosed header", "[a", ['1: Unclosed table header (missing "]").']],
    ["an empty header", "[]", ["1: Empty table header is not allowed."]],
    ["a bare word", "word", ["1: Expected '=' in TOML key-value assignment."]],
    ["a missing value", "a =", ["1: Expected a TOML value after '='."]],
    ["punctuation as a value", "a = ]", null],
    ["two strings as a value", 'a = "x" "y"', ["1: Invalid TOML value."]],
  ])("reports %s", (_name, source, expected) => {
    const result = messages(source);
    if (expected === null) expect(result).toContain("1: Invalid TOML value.");
    else expect(result).toEqual(expected);
  });
});

describe("TOML formatting", () => {
  it("normalizes headers with comments and keeps literal lines", () => {
    expect(formatTomlText('[[ a ]]# c\r\nk=\nv="""x  \n y  """  \n???  ')).toBe(
      '[[a]] # c\r\nk =\nv = """x  \n y  """\n???',
    );
  });
});

describe("TOML providers", () => {
  function setup(text: string) {
    const registry = new LanguageRegistry();
    const markers = new MarkerService();
    const handle = registerTomlLanguageFeatures(registry, {
      markerService: markers,
    });
    const model = new TextModel(text, "toml", Uri.parse("inmemory://a.toml"));
    return { registry, markers, handle, model };
  }

  it("hovers array tables and keys and ignores other positions", async () => {
    const { registry, model } = setup("[[srv]]\nport = 1\n\n");
    const hover = async (line: number, column: number) =>
      (await registry.provideHover(model, new Position(line, column), token))[0]
        ?.contents[0]?.value ?? null;
    expect(await hover(1, 3)).toBe("TOML table `[[srv]]`");
    expect(await hover(2, 2)).toBe("TOML key `srv.port` = `1`");
    expect(await hover(3, 1)).toBeNull();
    expect(await hover(2, 8)).toBeNull();
    expect(
      await registry.provideDocumentHighlights(
        model,
        new Position(3, 1),
        token,
      ),
    ).toEqual([]);
  });

  it("completes booleans at an empty value and each key once", async () => {
    const { registry, model } = setup("a = \n[t]\na = 1\nb = x");
    const complete = async (line: number, column: number) =>
      (
        await registry.provideCompletionItems(
          model,
          new Position(line, column),
          { triggerKind: 0 },
          token,
        )
      ).suggestions;
    const empty = await complete(1, 5);
    expect(empty.map((s) => s.label)).toEqual(["true", "false"]);
    expect(empty[0].range).toMatchObject({ startColumn: 5, endColumn: 5 });
    expect(await complete(4, 6)).toEqual([]);
    expect((await complete(2, 1)).map((s) => s.label)).toEqual(["a", "b"]);
  });

  it("clears markers at release and ignores calls after disposal", () => {
    const { handle, markers, model } = setup("a =");
    const count = () => markers.getModelMarkers({ resource: model.uri }).length;
    const first = handle.attachModel(model);
    const second = handle.attachModel(model);
    first.dispose();
    first.dispose();
    expect(count()).toBe(1);
    model.dispose();
    expect(count()).toBe(0);
    second.dispose();
    handle.attachModel(model).dispose();
    handle.dispose();
    handle.dispose();
    expect(count()).toBe(0);
  });
});
