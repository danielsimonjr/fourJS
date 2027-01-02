import { describe, expect, it, vi } from "vitest";

import { LanguageRegistry } from "../src/editor/language/language-registry.js";
import type { DocumentSymbol } from "../src/editor/language/provider-types.js";
import { TextModel } from "../src/editor/index.js";
import { EditorOutlineModel } from "../src/editor/workspace/editor-outline.js";

function symbol(
  name: string,
  line: number,
  kind = 1,
  children?: DocumentSymbol[],
  detail?: string,
): DocumentSymbol {
  const range = {
    startLineNumber: line,
    startColumn: 3,
    endLineNumber: line + (children ? 10 : 0),
    endColumn: 8,
  };
  return {
    name,
    kind,
    detail,
    range,
    selectionRange: range,
    children,
  } as DocumentSymbol;
}

const names = (model: EditorOutlineModel) =>
  model.getVisibleNodes().map((item) => item.symbol.name);

describe("EditorOutlineModel edge cases", () => {
  it("orders equal names and equal kinds by position", () => {
    const model = new EditorOutlineModel();
    model.setSymbols([symbol("b", 3), symbol("a", 2, 2), symbol("b", 1)]);
    model.setSortMode("name");
    expect(
      model.getVisibleNodes().map((i) => i.symbol.range.startLineNumber),
    ).toEqual([2, 1, 3]);
    model.setSortMode("kind");
    expect(
      model.getVisibleNodes().map((i) => i.symbol.range.startLineNumber),
    ).toEqual([1, 3, 2]);
  });

  it("does not report a change that changes nothing", () => {
    const model = new EditorOutlineModel();
    model.setSymbols([symbol("a", 1, 1, [symbol("c", 2)])]);
    const changed = vi.fn();
    model.onDidChange(changed);
    model.setSortMode("position");
    model.setFilter("  ");
    model.collapse("missing");
    model.expand("missing");
    model.expandAll();
    expect(model.selectNode("missing")).toBeNull();
    expect(changed).not.toHaveBeenCalled();
    model.collapseAll();
    model.collapseAll();
    model.collapse(model.getVisibleNodes()[0].id);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("treats an empty kind list as no filter", () => {
    const model = new EditorOutlineModel();
    model.setSymbols([symbol("a", 1, 1), symbol("b", 2, 2)]);
    model.setKindFilter([2]);
    expect(names(model)).toEqual(["b"]);
    model.setKindFilter([]);
    expect(model.kindFilter).toBeNull();
    expect(names(model)).toEqual(["a", "b"]);
  });

  it("matches letters in order across name and detail", () => {
    const model = new EditorOutlineModel();
    model.setSymbols([symbol("render", 1, 1, undefined, "frame")]);
    model.setFilter("rdfm");
    expect(names(model)).toEqual(["render"]);
    model.setFilter("zz");
    expect(names(model)).toEqual([]);
  });

  it("follows the cursor only inside symbol ranges", () => {
    const model = new EditorOutlineModel();
    model.setSymbols([symbol("a", 5, 1, [symbol("c", 7)])]);
    expect(model.getActiveItem()).toBeNull();
    model.setActivePosition({ lineNumber: 5, column: 2 });
    expect(model.getBreadcrumbPath()).toEqual([]);
    model.setActivePosition({ lineNumber: 15, column: 9 });
    expect(model.getActiveItem()).toBeNull();
    model.setActivePosition({ lineNumber: 6, column: 1 });
    expect(model.getActiveItem()).toMatchObject({
      depth: 0,
      hasChildren: true,
    });
    model.setActivePosition(null);
    expect(model.getBreadcrumbPath()).toEqual([]);
  });

  it("keeps the id of each ambiguous sibling that did not move", () => {
    const model = new EditorOutlineModel();
    model.setSymbols([symbol("x", 1), symbol("x", 2), symbol("y", 3)]);
    const before = model.getVisibleNodes().map((i) => i.id);
    model.selectNode(before[2]);
    model.setSymbols([symbol("x", 1), symbol("x", 4)]);
    const after = model.getVisibleNodes().map((i) => i.id);
    expect(after[0]).toBe(before[0]);
    expect(before).not.toContain(after[1]);
    expect(model.getSelectedNodeId()).toBeNull();
  });

  it("gives new ids to a symbol object that is listed twice", () => {
    const model = new EditorOutlineModel();
    const shared = symbol("s", 1);
    model.setSymbols([shared, shared]);
    const before = model.getVisibleNodes().map((i) => i.id);
    model.setSymbols([shared, shared]);
    const after = model.getVisibleNodes().map((i) => i.id);
    expect(new Set([...before, ...after]).size).toBe(4);
  });

  it("ignores symbols and refreshes after disposal", async () => {
    const model = new EditorOutlineModel();
    model.setSymbols([symbol("a", 1)]);
    model.dispose();
    model.dispose();
    model.setSymbols([]);
    const text = new TextModel("x");
    expect(await model.refresh(text, new LanguageRegistry())).toHaveLength(1);
    text.dispose();
  });

  it("accepts a provider without a result and reports a provider failure", async () => {
    const registry = new LanguageRegistry();
    const text = new TextModel("x", "demo");
    const model = new EditorOutlineModel();
    const first = registry.registerDocumentSymbolProvider("demo", {
      provideDocumentSymbols: () => null,
    });
    expect(await model.refresh(text, registry)).toEqual([]);
    first.dispose();
    registry.registerDocumentSymbolProvider("demo", {
      provideDocumentSymbols: () => {
        throw new Error("provider failed");
      },
    });
    await expect(model.refresh(text, registry)).rejects.toThrow(
      "provider failed",
    );
    text.dispose();
  });
});
