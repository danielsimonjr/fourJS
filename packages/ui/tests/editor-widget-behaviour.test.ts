import { describe, expect, it } from "vitest";
import {
  ActionRegistry,
  CancellationTokenSource,
  CommandRegistry,
  ContextKeyService,
  ContextMenuController,
  KeybindingService,
  LanguageRegistry,
  MarkerService,
  ModelRegistry,
  analyzeCssText,
  analyzeHtmlText,
  analyzeJsonText,
  formatCssText,
  registerCssLanguageFeatures,
  registerHtmlLanguageFeatures,
  registerJsTsLanguageFeatures,
} from "../src/editor/index.js";

describe("editor context menu", () => {
  function menu() {
    const keybindings = new KeybindingService();
    const actions = new ActionRegistry(
      new CommandRegistry(),
      keybindings,
      new ContextKeyService(),
    );
    const ran: string[] = [];
    const add = (
      id: string,
      contextMenuGroupId?: string,
      contextMenuOrder?: number,
      label = id,
    ) =>
      actions.addAction({
        id,
        label,
        contextMenuGroupId,
        contextMenuOrder,
        run: () => void ran.push(id),
      });
    return {
      actions,
      controller: new ContextMenuController(actions, keybindings),
      add,
      ran,
    };
  }

  it("orders groups and items and marks the group boundaries", () => {
    const { controller, add } = menu();
    add("z", "9_paste");
    add("b", "1_edit", 2);
    add("c", "1_edit", 1);
    add("same2", "1_edit", undefined, "Same");
    add("same1", "1_edit", undefined, "Same");
    add("y", "1_edit", undefined, "Alpha");
    add("go", "navigation");
    add("hidden");
    const state = controller.open(-5, 7);
    expect(state.items.map((item) => item.id)).toEqual([
      "go",
      "y",
      "same1",
      "same2",
      "c",
      "b",
      "z",
    ]);
    expect(
      state.items.filter((item) => item.separatorBefore).map((item) => item.id),
    ).toEqual(["y", "z"]);
    expect([state.x, state.y]).toEqual([0, 7]);
    controller.dispose();
  });

  it("moves the selection with wrap-around and runs the chosen action", async () => {
    const { controller, add, ran } = menu();
    const changes: number[] = [];
    controller.onDidChangeState((state) => changes.push(state.selectedIndex));
    for (const move of [
      () => controller.selectNext(),
      () => controller.selectPrev(),
      () => controller.selectFirst(),
      () => controller.selectLast(),
      () => controller.selectIndex(0),
      () => controller.close(),
    ])
      move();
    expect(changes).toEqual([]);
    expect(await controller.acceptSelected()).toBe(false);
    expect(controller.open(1, 1).visible).toBe(false);
    add("one", "1_a", 1);
    add("two", "1_a", 2);
    controller.open(1, 1);
    controller.selectFirst();
    controller.selectPrev();
    controller.selectLast();
    controller.selectNext();
    controller.selectLast();
    controller.selectFirst();
    for (const index of [0, -1, 2, 0.5]) controller.selectIndex(index);
    controller.selectIndex(1);
    expect(changes).toEqual([0, 1, 0, 1, 0, 1]);
    expect(await controller.acceptIndex(9)).toBe(false);
    expect(await controller.acceptSelected()).toBe(true);
    expect(ran).toEqual(["two"]);
    expect(controller.getState().visible).toBe(false);
  });

  it("ignores every call after disposal and reports a removed action", async () => {
    const { controller, add } = menu();
    const action = add("gone", "1_a");
    controller.open(0, 0);
    action.dispose();
    expect(await controller.acceptSelected()).toBe(false);
    controller.dispose();
    controller.dispose();
    controller.close();
    controller.selectNext();
    controller.selectPrev();
    controller.selectFirst();
    controller.selectLast();
    controller.selectIndex(0);
    expect(controller.open(0, 0).visible).toBe(false);
    expect(await controller.acceptIndex(0)).toBe(false);
  });
});

function setup(
  register: typeof registerHtmlLanguageFeatures,
  language: string,
) {
  const registry = new LanguageRegistry();
  const modelRegistry = new ModelRegistry();
  const registration = register({
    registry,
    modelRegistry,
    markerService: new MarkerService(),
  });
  const { token } = new CancellationTokenSource();
  /** The model and position of the `|` in `marked`. */
  const at = (marked: string) => {
    const offset = marked.indexOf("|");
    const model = modelRegistry.createModel(marked.replace("|", ""), language);
    return [model, model.getPositionAt(offset), token] as const;
  };
  return { registry, at, registration, token };
}

describe("HTML language providers", () => {
  const { registry, at, token } = setup(registerHtmlLanguageFeatures, "html");
  const labels = async (marked: string) => {
    const [model, position] = at(marked);
    const list = await registry.provideCompletionItems(
      model,
      position,
      undefined as never,
      token,
    );
    return list?.suggestions.map((item) => item.label) ?? [];
  };

  it.each([
    ["<di|v></div>", 2],
    ["<div></di|v>", 2],
    ["<b|r>", 1],
    ["<div> te|xt </div>", 0],
    ["pla|in", 0],
  ])("highlights and renames the tag pair at %s", async (marked, count) => {
    const [model, position] = at(marked);
    const highlights = await registry.provideDocumentHighlights(
      model,
      position,
      token,
    );
    expect(highlights?.length ?? 0).toBe(count);
    const rename = await registry.provideRenameEdits(
      model,
      position,
      "span",
      token,
    );
    expect(rename?.edits.length ?? 0).toBe(count);
    expect(
      await registry.provideRenameEdits(model, position, "1bad", token),
    ).toBeNull();
  });

  it.each([
    ["<di|v></div>", "**<div>**"],
    ["<div></di|v>", "**<div>**"],
    ['<input ty|pe="text">', "Common values"],
    ['<div i|d="a"></div>', "**id**"],
    ["<x-y|z></x-yz>", undefined],
    ["<div data-|q></div>", undefined],
    ["<div> a|b </div>", undefined],
    ["pla|in", undefined],
  ])("describes what is under the cursor in %s", async (marked, text) => {
    const [model, position] = at(marked);
    const hovers = await registry.provideHover(model, position, token);
    const shown = JSON.stringify(hovers ?? []);
    if (text) expect(shown).toContain(text);
    else expect(shown).toBe("[]");
  });

  it("offers tags, attributes and values where each belongs", async () => {
    expect(await labels("<d|")).toContain("div");
    expect(await labels("<div |")).toContain("class");
    expect(await labels('<input type="|')).toContain("checkbox");
    expect(await labels("<input type='te|")).toContain("text");
    expect(await labels('<input data-x="|')).toEqual([]);
    expect(await labels('<div class="|')).toEqual([]);
    expect(await labels("<div cl=|")).toEqual([]);
    expect(await labels("text |")).toEqual([]);
    expect(await labels("</|")).toEqual([]);
    expect(await labels("<script></|")).toEqual(["script"]);
  });

  it.each([
    ["<!DOCTYPE html", false],
    ["<div></div", false],
    ["<!-- open", false],
    ["<ul><li></ul></li>", false],
    ['<a b="c', false],
    ["<a b=c d></a>", true],
    ["<a //>", true],
    ["<a ", false],
  ])("judges the markup %s as valid=%s", (source, valid) => {
    expect(analyzeHtmlText(source).valid).toBe(valid);
  });
});

describe("CSS language edge input", () => {
  it.each([
    ["a{color:#11223344}", true],
    ["a{color:#112233}", true],
    ['a{content:"\\41 \\0 \\110000 z\\\r\n"}', true],
    ["a{background:url( 'x' )}", true],
    ["a{background:url(x\\)y)}", true],
    ["a{background:url(x", false],
    ["a{color}", false],
    ["a{ :red}", false],
    ["a", false],
    ["{color:red}", true],
    ["a{color:red", false],
  ])("judges %j as valid=%s", (source, valid) => {
    expect(analyzeCssText(source).valid).toBe(valid);
    expect(formatCssText(source) === null).toBe(!valid);
  });

  it("limits how deep nested rules are read", () => {
    const source = "a{".repeat(200) + "}".repeat(200);
    expect(
      analyzeCssText(source).markers.some((marker) =>
        marker.message.includes("nesting depth"),
      ),
    ).toBe(true);
  });

  it("offers values of the property at the cursor and none elsewhere", async () => {
    const { registry, at, token } = setup(registerCssLanguageFeatures, "css");
    const labels = async (marked: string) => {
      const [model, position] = at(marked);
      const list = await registry.provideCompletionItems(
        model,
        position,
        undefined as never,
        token,
      );
      return list?.suggestions.map((item) => item.label) ?? [];
    };
    expect(await labels("a{display: |}")).toContain("flex");
    expect(await labels("a{dis|}")).toContain("display");
  });
});

describe("JSON language edge input", () => {
  it.each([
    "/* open",
    '"open',
    '"open\n"',
    "[1,]",
    '{"a" 1}',
    '{"a":}',
    "[",
    "{",
  ])("rejects %j", (source) => {
    expect(analyzeJsonText(source).valid).toBe(false);
  });
});

describe("JavaScript rename in less common braces", () => {
  it.each([
    ["const a = 1; f(x ?? { a });", "a: zz"],
    ["const a = 1; function g() { return { a }; }", "a: zz"],
    ["const a = 1; f(c ? d ? e : f : { a });", "a: zz"],
    ["const a = 1; const o = { k: { a } };", "a: zz"],
    ["let a = 0; switch (q) { case r ?? s: { a = 1 } }", "zz = 1"],
    ["let a = 0; if (q) {} label: { a = 1 }", "zz = 1"],
    ["const a = 1; const o = { m() { return a; } };", "return zz"],
  ])("renames %s", async (source, part) => {
    const { registry, at, token } = setup(
      ({ registry, ...options } = {}) =>
        registerJsTsLanguageFeatures(registry, options),
      "javascript",
    );
    const [model, position] = at(source.replace(/\ba\b/, "a|"));
    const result = await registry.provideRenameEdits(
      model,
      position,
      "zz",
      token,
    );
    model.applyEdits(result!.edits.map(({ textEdit }) => textEdit));
    expect(model.getValue()).toContain(part);
  });
});
