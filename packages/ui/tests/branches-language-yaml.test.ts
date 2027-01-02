import { describe, expect, it } from "vitest";
import {
  CancellationTokenSource,
  FoldingRangeKind,
  LanguageRegistry,
  MarkerService,
  Position,
  TextModel,
  Uri,
  analyzeYamlText,
  getDefaultMarkerService,
  registerYamlLanguageFeatures,
} from "../src/editor/index.js";

const token = new CancellationTokenSource().token;

const messages = (text: string) =>
  analyzeYamlText(text).diagnostics.map(
    (d) => `${d.startLineNumber}:${d.startColumn} ${d.message}`,
  );

const names = (text: string) =>
  analyzeYamlText(text).symbols.map((s) => s.name);

describe("YAML analysis of unusual input", () => {
  it("decodes the escapes of a double-quoted key", () => {
    expect(
      names('"a\\x41": 1\n\'it\'\'s\': 2\n"b\\t": 3\n"\\U00000043\\e\\_": 4'),
    ).toEqual(["aA", "it's", "b\t", "C\x1b\xa0"]);
    expect(messages('{"\\x41": 1, A: 2}')).toEqual(['1:13 Duplicate key "A".']);
  });

  it.each(["a\\q", "\\U00110000", "\\x4"])(
    "keeps the source text of the invalid key %s",
    (key) => {
      expect(names(`"${key}": 1`)).toEqual([key]);
    },
  );

  it.each(["a: !<tag 1\nb: 2", "a: |x\nb: 2"])(
    "keeps the next key in the outline after the malformed %j",
    (source) => {
      expect(names(source)).toEqual(["a", "b"]);
    },
  );

  it.each([
    ["a verbatim tag", "a: !<tag:x,y> 1"],
    ["a tag before a flow collection", "a: [!t x, !u]"],
    ["an anchor in a flow sequence", "a: [&x 1, *x]"],
    ["an anchor without a key", "- &x 1\n- *x"],
    ["a block marker with a comment", "a: |2- # note\n    text\nb: 2"],
    ["a folded scalar in a sequence", "- >\n  text\n- 2"],
    ["a top-level block scalar", "|\n  text"],
    ["a quoted flow key without a space", '{"a":1, b: [c]}'],
  ])("accepts %s", (_name, source) => {
    expect(messages(source)).toEqual([]);
  });

  it("reports duplicate flow keys and unmatched closers", () => {
    expect(messages("{a: 1, a: 2}")).toEqual(['1:8 Duplicate key "a".']);
    expect(messages("a: 1\n]")).toEqual(['2:1 Unmatched closing "]".']);
    expect(messages("[a}")).toEqual(['1:3 Unmatched closing "}".']);
  });

  it("folds a block scalar to its last content line", () => {
    expect(analyzeYamlText("a: |\n  x\n\nb: 1").foldingRanges).toContainEqual({
      start: 1,
      end: 2,
      kind: FoldingRangeKind.Region,
    });
  });

  it("stops the outline at the nesting limit", () => {
    const result = analyzeYamlText(`${"- ".repeat(70)}a: 1`);
    expect(result.symbols).toHaveLength(1);
  });
});

describe("YAML anchors and aliases", () => {
  function setup(text: string) {
    const registry = new LanguageRegistry();
    const markers = new MarkerService();
    const handle = registerYamlLanguageFeatures(registry, {
      markerService: markers,
    });
    const model = new TextModel(text, "yaml", Uri.parse("inmemory://a.yaml"));
    return { registry, markers, handle, model };
  }

  const SOURCE = "base: &b 1\n- &bare 2\nuse: *b\nmissing: *no\n---\nz: *b\n";

  it("hovers definitions with and without a key, and undefined aliases", async () => {
    const { registry, model } = setup(SOURCE);
    const hover = async (line: number, column: number) =>
      (await registry.provideHover(model, new Position(line, column), token))[0]
        ?.contents[0]?.value ?? null;
    expect(await hover(3, 7)).toBe(
      "YAML alias `b` (defined at line 1 on `base`).",
    );
    expect(await hover(2, 4)).toBe("YAML anchor `bare` (defined at line 2).");
    expect(await hover(4, 11)).toBe("Undefined YAML alias `*no`.");
    expect(await hover(6, 5)).toBe("Undefined YAML alias `*b`.");
  });

  it("completes only anchors that are defined before the cursor", async () => {
    const { registry, model } = setup("a: &one 1\n- &two 2\nc: *\nd: &late 3");
    const result = await registry.provideCompletionItems(
      model,
      new Position(3, 5),
      { triggerKind: 0 },
      token,
    );
    expect(result.suggestions.map((s) => [s.label, s.detail])).toEqual([
      ["*one", 'Anchor from "a" (line 1)'],
      ["*two", "Anchor (line 2)"],
    ]);
  });

  it("refuses a rename that would move an alias to another anchor", async () => {
    const { registry, model } = setup("a: &x 1\nb: &y 2\nc: *x\n");
    expect(
      await registry.provideRenameEdits(model, new Position(1, 5), "y", token),
    ).toBeNull();
    const result = await registry.provideRenameEdits(
      model,
      new Position(1, 5),
      "w",
      token,
    );
    expect(result?.edits).toHaveLength(2);
  });

  it("clears markers once when the handle is disposed twice", () => {
    const { handle, markers, model } = setup('a: "open');
    handle.attachModel(model);
    const count = () => markers.getModelMarkers({ resource: model.uri }).length;
    expect(count()).toBe(1);
    handle.dispose();
    handle.dispose();
    expect(count()).toBe(0);
  });

  it("publishes to the default marker service without options", () => {
    const handle = registerYamlLanguageFeatures();
    const model = new TextModel(
      'a: "open',
      "yaml",
      Uri.parse("inmemory://default.yaml"),
    );
    const count = () =>
      getDefaultMarkerService().getModelMarkers({ resource: model.uri }).length;
    handle.attachModel(model);
    expect(count()).toBe(1);
    handle.dispose();
    expect(count()).toBe(0);
  });
});
