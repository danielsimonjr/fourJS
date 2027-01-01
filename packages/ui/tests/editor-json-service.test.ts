import { describe, expect, it } from "vitest";
import {
  CancellationTokenSource,
  CompletionItemKind,
  CompletionTriggerKind,
  LanguageRegistry,
  MarkerService,
  MarkerSeverity,
  ModelRegistry,
  Position,
  SnippetController,
  SuggestController,
  SymbolKind,
  Uri,
  analyzeJsonText,
  formatJsonText,
  registerJsonLanguageFeatures,
  type JsonSchemaNode,
} from "../src/editor/index.js";

const sceneSchema: JsonSchemaNode = {
  type: "object",
  description: "Scene configuration root",
  required: ["name", "version"],
  properties: {
    name: { type: "string", description: "Display name of the scene" },
    version: { type: "number", description: "Schema revision number" },
    shading: {
      type: "string",
      description: "Viewport shading mode",
      enum: ["solid", "realistic", "wireframe"],
      default: "realistic",
    },
    fog: {
      type: "object",
      description: "Distance fog settings",
      properties: {
        enabled: { type: "boolean", description: "Enable distance fog" },
        density: { type: "number", description: "Exponential fog density" },
      },
    },
    tags: {
      type: "array",
      description: "Search tags",
      items: { type: "string" },
    },
  },
};

describe("@fourjs/ui/editor built-in JSON language service", () => {
  async function acceptSchemaCompletion(
    source: string,
    label: string,
  ): Promise<string> {
    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const registration = registerJsonLanguageFeatures({
      registry,
      modelRegistry,
      markerService: new MarkerService(),
      schema: {
        properties: {
          $schema: { type: "string" },
          $ref: { type: "string" },
          $id: { type: "string" },
          'q"k\\$1}': { type: "string" },
          "max-width": { type: "number" },
          mode: { enum: ["a-b", 'high"q\\\n'] },
        },
      },
    });
    const offset = source.indexOf("|");
    const model = modelRegistry.createModel(source.replace("|", ""), "json");
    const suggest = new SuggestController(
      model,
      registry,
      new SnippetController(),
    );
    const state = await suggest.trigger(model.getPositionAt(offset));
    expect(state.items.map((item) => item.label)).toContain(label);
    while (
      suggest.getState().items[suggest.getState().selectedIndex]?.label !==
      label
    ) {
      suggest.selectNext();
    }
    await suggest.acceptSelected();
    suggest.dispose();
    registration.dispose();
    return model.getValue();
  }

  it.each(["$schema", "$ref", "$id"])(
    "inserts literal snippet characters in the key %s",
    async (key) => {
      expect(await acceptSchemaCompletion("{|}", key)).toBe(
        "{" + JSON.stringify(key) + ": }",
      );
    },
  );

  it.each([
    ['{"max-wi|"}', "max-width", '{"max-width"}'],
    ['{"max-|wiii":1}', "max-width", '{"max-width":1}'],
    ['{"mode":"a-|"}', "a-b", '{"mode":"a-b"}'],
  ])(
    "replaces the entire quoted completion target in %s",
    async (input, label, expected) => {
      expect(await acceptSchemaCompletion(input, label)).toBe(expected);
    },
  );

  it.each([
    ["{|}", 'q"k\\$1}', '{"q\\"k\\\\$1}": }'],
    ['{"|": 1}', 'q"k\\$1}', '{"q\\"k\\\\$1}": 1}'],
    ['{"mode":"|"}', 'high"q\\\n', '{"mode":"high\\"q\\\\\\n"}'],
  ])(
    "JSON-escapes property names and enum values in %s",
    async (input, label, expected) => {
      expect(await acceptSchemaCompletion(input, label)).toBe(expected);
    },
  );

  it("refreshes json markers when a model changes language", () => {
    const registry = new LanguageRegistry();
    const modelRegistry = new ModelRegistry();
    const markerService = new MarkerService();
    const model = modelRegistry.createModel("{", "plaintext");
    const active = modelRegistry.createModel("{", "json");
    const registration = registerJsonLanguageFeatures({
      registry,
      modelRegistry,
      markerService,
    });
    const markers = () =>
      markerService.getModelMarkers({ resource: model.uri, owner: "json" });
    modelRegistry.setModelLanguage(active, "plaintext");
    expect
      .soft(
        markerService.getModelMarkers({ resource: active.uri, owner: "json" }),
      )
      .toHaveLength(0);
    modelRegistry.setModelLanguage(model, "json");
    expect.soft(markers().length).toBeGreaterThan(0);
    modelRegistry.setModelLanguage(model, "plaintext");
    expect(markers()).toHaveLength(0);
    modelRegistry.setModelLanguage(model, "json");
    expect(markers().length).toBeGreaterThan(0);
    registration.dispose();
    expect(markers()).toHaveLength(0);
  });

  it("parses valid JSON into hierarchical DocumentSymbols with zero markers", () => {
    const text = `{
  "name": "Studio",
  "version": 2,
  "active": true,
  "empty": null,
  "fog": {
    "enabled": false,
    "density": 0.05
  },
  "tags": ["pbr", "studio"]
}`;
    const result = analyzeJsonText(text, { schema: sceneSchema });
    expect(result.valid).toBe(true);
    expect(result.markers).toEqual([]);
    expect(result.symbols).toHaveLength(6);
    expect(result.symbols.map((s) => [s.name, s.kind])).toEqual([
      ["name", SymbolKind.String],
      ["version", SymbolKind.Number],
      ["active", SymbolKind.Boolean],
      ["empty", SymbolKind.Null],
      ["fog", SymbolKind.Object],
      ["tags", SymbolKind.Array],
    ]);
    expect(result.symbols[4]?.children?.map((c) => c.name)).toEqual([
      "enabled",
      "density",
    ]);
    expect(result.symbols[5]?.children?.map((c) => c.name)).toEqual(["0", "1"]);
  });

  it("reports exact line/column syntax errors, duplicate key warnings, and schema diagnostics", () => {
    const dup = '{\n  "name": "A",\n  "name": "B",\n  "version": 1\n}';
    const dupRes = analyzeJsonText(dup, { schema: sceneSchema });
    expect(dupRes.valid).toBe(true);
    expect(dupRes.markers).toHaveLength(1);
    expect(dupRes.markers[0]?.severity).toBe(MarkerSeverity.Warning);
    expect(dupRes.markers[0]?.startLineNumber).toBe(3);
    expect(dupRes.markers[0]?.message).toMatch(/Duplicate key/i);

    const trailingComma = '{\n  "name": "A",\n  "version": 1,\n}';
    const tcStrict = analyzeJsonText(trailingComma);
    expect(tcStrict.valid).toBe(false);
    expect(tcStrict.markers[0]?.severity).toBe(MarkerSeverity.Error);
    expect(tcStrict.markers[0]?.message).toMatch(/Trailing comma/i);

    const tcAllowed = analyzeJsonText(trailingComma, {
      allowTrailingCommas: true,
    });
    expect(tcAllowed.valid).toBe(true);
    expect(tcAllowed.markers).toEqual([]);

    const commented =
      '// header\n{\n  /* inline */\n  "name": "A",\n  "version": 1\n}';
    expect(analyzeJsonText(commented).valid).toBe(false);
    expect(analyzeJsonText(commented, { allowComments: true }).valid).toBe(
      true,
    );

    const schemaErr = analyzeJsonText(
      '{\n  "name": 42,\n  "shading": "toon"\n}',
      { schema: sceneSchema },
    );
    expect(schemaErr.valid).toBe(true);
    expect(schemaErr.markers.length).toBeGreaterThanOrEqual(3);
    expect(
      schemaErr.markers.some((m) =>
        /Missing required property "version"/i.test(m.message),
      ),
    ).toBe(true);
    expect(
      schemaErr.markers.some((m) => /Expected type "string"/i.test(m.message)),
    ).toBe(true);
    expect(
      schemaErr.markers.some((m) => /must be one of/i.test(m.message)),
    ).toBe(true);
  });

  it("handles malformed strings, escapes, numbers, trailing tokens, and depth caps safely", () => {
    for (const bad of [
      "",
      '{"a": "unterminated',
      '{"a": "bad\\xescape"}',
      '{"a": "bad\\u123"}',
      '{"a": "ctrl\u0001char"}',
      '{"a": 01}',
      '{"a": 1.}',
      '{"a": 1e+}',
      '{"a" 1}',
      "{123: 1}",
      "[1, 2",
      '{"a": 1} extra',
      '{"a": tru}',
      '{"a": @}',
      "/* unterminated comment",
    ]) {
      const res = analyzeJsonText(bad);
      expect(res.valid).toBe(false);
      expect(res.markers.length).toBeGreaterThan(0);
      expect(res.markers[0]?.severity).toBe(MarkerSeverity.Error);
    }

    const deep = "[".repeat(12) + "1" + "]".repeat(12);
    const limited = analyzeJsonText(deep, { maxDepth: 8 });
    expect(limited.valid).toBe(false);
    expect(limited.markers[0]?.message).toMatch(/depth/i);

    const unicodeOk = analyzeJsonText(
      '{"u": "\\u0041\\n\\t\\"\\\\\\/\\b\\f\\r", "neg": -12.5e+2}',
    );
    expect(unicodeOk.valid).toBe(true);
    expect(unicodeOk.value).toEqual({ u: 'A\n\t"\\/\b\f\r', neg: -1250 });
  });

  it("formats valid JSON with spaces or tabs and refuses invalid JSON", () => {
    expect(
      formatJsonText('{"a":1,"b":[2,3]}', { tabSize: 2, insertSpaces: true }),
    ).toBe('{\n  "a": 1,\n  "b": [\n    2,\n    3\n  ]\n}');
    expect(formatJsonText('{"a":1}', { tabSize: 4, insertSpaces: false })).toBe(
      '{\n\t"a": 1\n}',
    );
    expect(formatJsonText('{"broken": }')).toBeNull();
  });

  it("formats without changing any number, string, key order or duplicate key", () => {
    expect(formatJsonText('{"id":9007199254740993}')).toBe(
      '{\n  "id": 9007199254740993\n}',
    );
    const values = [
      "0.1000000000000000055",
      "1.0",
      "1E3",
      "-0",
      '"\\u0041\\/ {[,:]}"',
      '"a\u2028b"',
      "{}",
      "[]",
    ];
    expect(formatJsonText(`[${values.join(" , ")}]`)).toBe(
      `[\n  ${values.join(",\n  ")}\n]`,
    );
    expect(formatJsonText('{"b":1,"2":2,"1":3,"b":4,"__proto__":5}')).toBe(
      '{\n  "b": 1,\n  "2": 2,\n  "1": 3,\n  "b": 4,\n  "__proto__": 5\n}',
    );
    expect(formatJsonText(' "text" ')).toBe('"text"');
    expect(formatJsonText("[1]", { tabSize: Infinity })).toBe("[\n  1\n]");
  });

  it("registers live markers, formatting, symbols, completions, and hover on LanguageRegistry and cleans up on dispose", async () => {
    const registry = new LanguageRegistry();
    const models = new ModelRegistry();
    const markers = new MarkerService();
    const token = new CancellationTokenSource().token;

    const existing = models.createModel(
      '{"name":"A","version":1}',
      "json",
      Uri.parse("file:///existing.json"),
    );

    const registration = registerJsonLanguageFeatures({
      schema: sceneSchema,
      registry,
      modelRegistry: models,
      markerService: markers,
    });

    expect(markers.getModelMarkers({ resource: existing.uri })).toEqual([]);

    // Edit to introduce a syntax error and verify live marker update
    existing.setValue('{"name": "A", "version": }');
    expect(
      markers.getModelMarkers({ resource: existing.uri }).length,
    ).toBeGreaterThan(0);

    // Create a new JSON model after registration
    const model = models.createModel(
      '{\n  "name": "Demo",\n  "version": 1,\n  "shading": "realistic",\n  "fog": {\n    "enabled": true\n  }\n}',
      "json",
      Uri.parse("file:///scene.json"),
    );
    expect(markers.getModelMarkers({ resource: model.uri })).toEqual([]);

    // Document symbols
    const symbols = await registry.provideDocumentSymbols(model, token);
    expect(symbols.map((s) => s.name)).toEqual([
      "name",
      "version",
      "shading",
      "fog",
    ]);

    // Document formatting
    const compact = models.createModel(
      '{"name":"Compact","version":1}',
      "json",
      Uri.parse("file:///compact.json"),
    );
    const edits = await registry.provideDocumentFormattingEdits(
      compact,
      { tabSize: 2, insertSpaces: true },
      token,
    );
    expect(edits).toHaveLength(1);
    expect(edits[0]?.text).toContain('\n  "name": "Compact"');

    // Hover on root property and nested property
    const shadingHovers = await registry.provideHover(
      model,
      new Position(4, 5),
      token,
    );
    expect(shadingHovers.length).toBeGreaterThan(0);
    const shadingText = shadingHovers
      .flatMap((h) => h.contents.map((c) => c.value))
      .join("\n");
    expect(shadingText).toContain("Viewport shading mode");
    expect(shadingText).toContain("realistic");

    const nestedHovers = await registry.provideHover(
      model,
      new Position(6, 7),
      token,
    );
    expect(
      nestedHovers.flatMap((h) => h.contents.map((c) => c.value)).join("\n"),
    ).toContain("Enable distance fog");

    // Hover on non-property line / invalid model returns empty
    expect(
      await registry.provideHover(model, new Position(1, 1), token),
    ).toEqual([]);
    const brokenHoverModel = models.createModel(
      "{",
      "json",
      Uri.parse("file:///broken-hover.json"),
    );
    expect(
      await registry.provideHover(brokenHoverModel, new Position(1, 1), token),
    ).toEqual([]);
    expect(
      await registry.provideDocumentFormattingEdits(
        brokenHoverModel,
        { tabSize: 2, insertSpaces: true },
        token,
      ),
    ).toEqual([]);
    brokenHoverModel.dispose();

    // Non-JSON models are ignored
    const jsModel = models.createModel(
      "const x = 1;",
      "javascript",
      Uri.parse("file:///app.js"),
    );
    expect(markers.getModelMarkers({ resource: jsModel.uri })).toEqual([]);
    jsModel.dispose();

    // Completions: property suggestions in object, quoted key, enum values, and literals
    const propModel = models.createModel(
      '{\n  "name": "Demo",\n  \n}',
      "json",
      Uri.parse("file:///props.json"),
    );
    const propCompletions = await registry.provideCompletionItems(
      propModel,
      new Position(3, 3),
      { triggerKind: CompletionTriggerKind.Invoke },
      token,
    );
    const labels = propCompletions.suggestions.map((s) => s.label);
    expect(labels).toContain("version");
    expect(labels).toContain("shading");
    expect(labels).toContain("fog");
    expect(labels).not.toContain("name");
    expect(
      propCompletions.suggestions.find((s) => s.label === "shading")?.kind,
    ).toBe(CompletionItemKind.Property);

    const quotedKeyModel = models.createModel(
      '{\n  "name": "Demo",\n  ""\n}',
      "json",
      Uri.parse("file:///quoted.json"),
    );
    const quotedKeyCompletions = await registry.provideCompletionItems(
      quotedKeyModel,
      new Position(3, 4),
      {
        triggerKind: CompletionTriggerKind.TriggerCharacter,
        triggerCharacter: '"',
      },
      token,
    );
    expect(
      quotedKeyCompletions.suggestions.find((s) => s.label === "version")
        ?.insertText,
    ).toBe("version");
    quotedKeyModel.dispose();

    const enumModel = models.createModel(
      '{\n  "shading": ""\n}',
      "json",
      Uri.parse("file:///enum.json"),
    );
    const enumCompletions = await registry.provideCompletionItems(
      enumModel,
      new Position(2, 15),
      {
        triggerKind: CompletionTriggerKind.TriggerCharacter,
        triggerCharacter: '"',
      },
      token,
    );
    expect(enumCompletions.suggestions.map((s) => s.label)).toEqual([
      "solid",
      "realistic",
      "wireframe",
    ]);

    const literalModel = models.createModel(
      '{\n  "fog": {\n    "enabled": \n  }\n}',
      "json",
      Uri.parse("file:///lit.json"),
    );
    const litCompletions = await registry.provideCompletionItems(
      literalModel,
      new Position(3, 16),
      { triggerKind: CompletionTriggerKind.Invoke },
      token,
    );
    expect(litCompletions.suggestions.map((s) => s.label)).toEqual(
      expect.arrayContaining(["true", "false", "null"]),
    );

    // Disposal clears markers and unregisters providers
    registration.dispose();
    expect(markers.getModelMarkers({ resource: existing.uri })).toEqual([]);
    expect(await registry.provideDocumentSymbols(model, token)).toEqual([]);

    for (const m of models.getModels()) m.dispose();
  });

  it("validates integer/union schema types, array items, and array syntax edge cases", () => {
    const schema: JsonSchemaNode = {
      type: "object",
      properties: {
        count: { type: "integer" },
        id: { type: ["string", "integer"] },
        scores: { type: "array", items: { type: "integer" } },
      },
    };
    const ok = analyzeJsonText('{"count": 3, "id": "abc", "scores": [1, 2]}', {
      schema,
    });
    expect(ok.valid).toBe(true);
    expect(ok.markers).toEqual([]);

    const badTypes = analyzeJsonText(
      '{"count": 1.5, "id": false, "scores": [1, 2.5]}',
      { schema },
    );
    expect(badTypes.valid).toBe(true);
    expect(badTypes.markers).toHaveLength(3);

    expect(analyzeJsonText("[1, 2,]").valid).toBe(false);
    expect(
      analyzeJsonText("[1, 2,]", { allowTrailingCommas: true }).valid,
    ).toBe(true);
    expect(analyzeJsonText("[1 2]").valid).toBe(false);
    expect(analyzeJsonText('{"a": 1 "b": 2}').valid).toBe(false);
    expect(analyzeJsonText('{"a": 1').valid).toBe(false);
    expect(analyzeJsonText('{"a": "hi\\n"}').valid).toBe(true);
    expect(analyzeJsonText("[]").value).toEqual([]);
    expect(analyzeJsonText("{}").value).toEqual({});

    // Default singletons registration & immediate disposal
    const defaultReg = registerJsonLanguageFeatures();
    defaultReg.dispose();
  });

  it("preserves __proto__ as an own property without prototype pollution and formats it faithfully", () => {
    const raw = '{"__proto__":{"polluted":true},"safe":1}';
    const res = analyzeJsonText(raw);
    expect(res.valid).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const obj = res.value as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(obj, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(obj)).toBeNull();
    expect(obj["__proto__"]).toEqual({ polluted: true });

    const formatted = formatJsonText(raw, { tabSize: 2, insertSpaces: true });
    expect(formatted).toContain('"__proto__"');
    expect(formatted).toContain('"polluted": true');
    expect(formatted).toContain('"safe": 1');
  });

  it("walks schema.items when providing completions inside arrays and array-of-objects", async () => {
    const arraySchema: JsonSchemaNode = {
      type: "object",
      properties: {
        modes: {
          type: "array",
          items: { type: "string", enum: ["fast", "accurate"] },
        },
        lights: {
          type: "array",
          items: {
            type: "object",
            properties: {
              kind: { type: "string", enum: ["point", "spot"] },
              intensity: { type: "number", description: "Light intensity" },
            },
          },
        },
      },
    };
    const registry = new LanguageRegistry();
    const models = new ModelRegistry();
    const markers = new MarkerService();
    const token = new CancellationTokenSource().token;
    const reg = registerJsonLanguageFeatures({
      schema: arraySchema,
      registry,
      modelRegistry: models,
      markerService: markers,
    });

    const mEnum = models.createModel(
      '{\n  "modes": [""]\n}',
      "json",
      Uri.parse("file:///arr-enum.json"),
    );
    const enumItems = await registry.provideCompletionItems(
      mEnum,
      new Position(2, 14),
      {
        triggerKind: CompletionTriggerKind.TriggerCharacter,
        triggerCharacter: '"',
      },
      token,
    );
    expect(enumItems.suggestions.map((s) => s.label)).toEqual([
      "fast",
      "accurate",
    ]);

    const mObj = models.createModel(
      '{\n  "lights": [\n    {\n      \n    }\n  ]\n}',
      "json",
      Uri.parse("file:///arr-obj.json"),
    );
    const objItems = await registry.provideCompletionItems(
      mObj,
      new Position(4, 7),
      { triggerKind: CompletionTriggerKind.Invoke },
      token,
    );
    expect(objItems.suggestions.map((s) => s.label)).toEqual([
      "kind",
      "intensity",
    ]);

    reg.dispose();
    for (const m of models.getModels()) m.dispose();
  });
});
