import { describe, expect, it, vi } from "vitest";

import {
  EditorTabGroupModel,
  EditorWorkbenchLayout,
} from "../src/editor/workspace/editor-tabs.js";
import { Uri } from "../src/editor/model/uri-events.js";

const uri = (name: string) => Uri.parse(`file:///w/${name}`);
const names = (group: EditorTabGroupModel) => group.tabs.map((t) => t.title);
const viewState = { marker: 1 } as never;

function group(...files: string[]): EditorTabGroupModel {
  const model = new EditorTabGroupModel();
  for (const file of files) model.openTab({ uri: uri(file) });
  return model;
}

describe("EditorTabGroupModel edge cases", () => {
  it("falls back to the whole URI for a path that ends with a slash", () => {
    const model = new EditorTabGroupModel();
    const folder = Uri.parse("file:///w/dir/");
    expect(model.openTab({ uri: folder }).title).toBe(folder.toString());
  });

  it("updates the fields of an open tab that is opened again", () => {
    const model = group("a", "b");
    const again = model.openTab({
      uri: uri("a"),
      title: "A",
      languageId: "ts",
      dirty: true,
      viewState,
      pinned: true,
      activate: false,
    });
    expect(again).toMatchObject({
      title: "A",
      languageId: "ts",
      dirty: true,
      pinned: true,
      preview: false,
      viewState,
    });
    expect(model.activeTab?.title).toBe("b");
  });

  it("promotes a preview tab and keeps a replaced preview inactive", () => {
    const model = group("a");
    model.openTab({ uri: uri("p"), preview: true });
    model.openTab({ uri: uri("p"), preview: false });
    expect(model.getTab(uri("p"))?.preview).toBe(false);
    model.openTab({ uri: uri("q"), preview: true });
    model.activateTab(uri("a"));
    model.openTab({ uri: uri("r"), preview: true, activate: false });
    expect(names(model)).toEqual(["a", "p", "r"]);
    expect(model.activeTab?.title).toBe("a");
    model.activateTab(uri("r"));
    model.openTab({ uri: uri("s"), preview: true, activate: false });
    expect(model.activeTab?.title).toBe("s");
  });

  it("returns a miss for every operation on an unknown URI or empty group", () => {
    const model = new EditorTabGroupModel();
    const missing = uri("none");
    expect(model.activeTab).toBeNull();
    expect(model.getTab(missing.toString())).toBeNull();
    expect(model.activateTab(missing)).toBe(false);
    expect(model.activateIndex(0)).toBe(false);
    expect(model.activateNext()).toBeNull();
    expect(model.activatePrevious()).toBeNull();
    expect(model.activateMru()).toBeNull();
    expect(model.pinTab(missing)).toBe(false);
    expect(model.unpinTab(missing)).toBe(false);
    expect(model.setDirty(missing, true)).toBe(false);
    expect(model.setTitle(missing, "x")).toBe(false);
    expect(model.saveViewState(missing, viewState)).toBe(false);
    expect(model.getViewState(missing)).toBeNull();
    expect(model.moveTab(missing, 0)).toBe(false);
    expect(model.closeTab(missing)).toBe(false);
    expect(model.closeTabsToRight(missing)).toBe(0);
    expect(model.closeSavedTabs()).toBe(0);
    expect(model.reopenClosedTab()).toBeNull();
  });

  it("wraps previous activation and steps backwards through history", () => {
    const model = group("a", "b", "c");
    model.activateIndex(0);
    expect(model.activatePrevious()?.title).toBe("c");
    expect(model.activatePrevious()?.title).toBe("b");
    expect(model.activateMru(-1)?.title).toBe("a");
  });

  it("does not move a tab to a target that is not a number", () => {
    const model = group("a", "b");
    const changed = vi.fn();
    model.onDidChange(changed);
    expect(model.moveTab(uri("a"), Number.NaN)).toBe(false);
    expect(model.moveTab(uri("a"), 0)).toBe(true);
    expect(model.unpinTab(uri("a"))).toBe(false);
    expect(changed).not.toHaveBeenCalled();
    expect(names(model)).toEqual(["a", "b"]);
  });

  it("clears the dirty flag without changing the preview state", () => {
    const model = new EditorTabGroupModel();
    model.openTab({ uri: uri("p"), preview: true });
    expect(model.setDirty(uri("p"), false)).toBe(true);
    expect(model.getTab(uri("p"))?.preview).toBe(true);
  });

  it("keeps only the newest thirty-two closed tabs", () => {
    const model = new EditorTabGroupModel();
    for (let i = 0; i < 34; i += 1) model.openTab({ uri: uri(`f${i}`) });
    expect(model.closeAllTabs()).toBe(34);
    let reopened = 0;
    while (model.reopenClosedTab()) reopened += 1;
    expect(reopened).toBe(32);
    expect(model.getTab(uri("f0"))).toBeNull();
    expect(model.getTab(uri("f33"))).not.toBeNull();
  });

  it("keeps the active tab when a bulk close does not include it", () => {
    const model = group("a", "b", "c");
    model.activateTab(uri("a"));
    expect(model.closeTabsToRight(uri("a"))).toBe(2);
    expect(model.activeTab?.title).toBe("a");
    expect(model.closeAllTabs({ includePinned: true })).toBe(1);
    expect(model.activeTab).toBeNull();
  });
});

describe("EditorWorkbenchLayout edge cases", () => {
  it("splits an empty group without a tab", () => {
    const layout = new EditorWorkbenchLayout();
    expect(layout.splitActiveGroup().tabs).toEqual([]);
  });

  it("refuses unknown groups, the same group and unknown tabs", () => {
    const layout = new EditorWorkbenchLayout();
    const first = layout.activeGroup;
    first.openTab({ uri: uri("a") });
    expect(layout.removeGroup(first.id)).toBe(false);
    const second = layout.createGroup();
    expect(layout.removeGroup("nope")).toBe(false);
    expect(layout.focusGroup("nope")).toBe(false);
    expect(layout.moveTabToGroup(uri("a"), "nope", second.id)).toBe(false);
    expect(layout.moveTabToGroup(uri("a"), first.id, "nope")).toBe(false);
    expect(layout.moveTabToGroup(uri("a"), first.id, first.id)).toBe(false);
    expect(layout.moveTabToGroup(uri("x"), first.id, second.id)).toBe(false);
    expect(layout.findTabByUri(uri("x"))).toBeNull();
    expect(layout.activeGroup).toBe(second);
  });

  it("keeps the active group when another group is removed", () => {
    const layout = new EditorWorkbenchLayout();
    const first = layout.activeGroup;
    const second = layout.createGroup();
    expect(layout.removeGroup(first.id)).toBe(true);
    expect(layout.activeGroup).toBe(second);
  });

  it("reports failure when a listener removes the destination during a move", () => {
    const layout = new EditorWorkbenchLayout();
    const first = layout.activeGroup;
    first.openTab({ uri: uri("a") });
    const second = layout.createGroup();
    first.onDidChange((event) => {
      if (event.reason === "close") layout.removeGroup(second.id);
    });
    expect(layout.moveTabToGroup(uri("a"), first.id, second.id)).toBe(false);
    expect(layout.groups).toEqual([first]);
  });
});
