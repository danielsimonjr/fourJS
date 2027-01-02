import { describe, expect, it, vi } from "vitest";
import { SceneKeyEvent, dispatchKeyEvent } from "@fourjs/input";
import {
  BreadcrumbBar,
  Button,
  MenuBar,
  StatusBar,
  type MenuBarActionEvent,
} from "../src/index.js";

function press(
  widget: MenuBar | BreadcrumbBar,
  key: string,
  repeat = false,
  ctrl = false,
): SceneKeyEvent {
  const event = new SceneKeyEvent({
    type: "keydown",
    key,
    code: key,
    target: widget,
    repeat,
    modifiers: { ctrl, alt: false, meta: false, shift: false },
  });
  dispatchKeyEvent(event, [widget]);
  return event;
}

describe("MenuBar", () => {
  it("keeps the highlighted item actionable when availability changes", () => {
    const bar = new MenuBar({
      menus: [
        {
          id: "file",
          label: "File",
          items: [
            { id: "new", label: "New" },
            { id: "save", label: "Save" },
          ],
        },
      ],
    });

    bar.openMenu("file");
    bar.setItemDisabled("file", "new", true);
    expect(bar.activeItem?.id).toBe("save");
    bar.setItemDisabled("file", "save", true);
    expect(bar.activeItemIndex).toBe(-1);
    bar.setItemDisabled("file", "new", false);
    expect(bar.activeItem?.id).toBe("new");
  });

  it("reports an action item snapshot that stays unchanged after later edits", () => {
    const onAction = vi.fn<(event: MenuBarActionEvent) => void>();
    const bar = new MenuBar({
      menus: [
        { id: "file", label: "File", items: [{ id: "save", label: "Save" }] },
      ],
      onAction,
    });

    expect(bar.triggerItem("file", "save")).toBe(true);
    bar.setItemDisabled("file", "save", true);
    expect(onAction.mock.calls[0][0].item.disabled).toBe(false);
  });

  it("manages top-level menus, dropdown traversal, disabled/separator skipping, and action invocation", () => {
    const actions: MenuBarActionEvent[] = [];
    const bar = new MenuBar({
      menus: [
        {
          id: "file",
          label: "File",
          items: [
            { id: "new", label: "New Scene", shortcut: "Ctrl+N" },
            { id: "sep", label: "", separator: true },
            { id: "disabled", label: "Export Locked", disabled: true },
            { id: "save", label: "Save", shortcut: "Ctrl+S" },
          ],
        },
        {
          id: "edit",
          label: "Edit",
          items: [
            { id: "undo", label: "Undo" },
            { id: "redo", label: "Redo" },
          ],
        },
        {
          id: "disabled-menu",
          label: "Locked",
          disabled: true,
          items: [{ id: "x", label: "X" }],
        },
      ],
      onAction: (e) => actions.push(e),
    });

    expect(bar.accessibility?.role).toBe("menubar");
    expect(bar.menus.length).toBe(3);
    expect(bar.openMenuId).toBeNull();
    expect(bar.focusedMenuIndex).toBe(0);
    expect(bar.activeItemIndex).toBe(-1);

    // Open File menu via Enter
    press(bar, "Enter");
    expect(bar.openMenuId).toBe("file");
    expect(bar.activeItemIndex).toBe(0);
    expect(bar.activeItem?.id).toBe("new");

    // ArrowDown skips separator and disabled item -> lands on "save"
    press(bar, "ArrowDown");
    expect(bar.activeItem?.id).toBe("save");

    // ArrowUp wraps/steps back to "new"
    press(bar, "ArrowUp");
    expect(bar.activeItem?.id).toBe("new");

    // End jumps to last enabled item, Home jumps to first
    press(bar, "End");
    expect(bar.activeItem?.id).toBe("save");
    press(bar, "Home");
    expect(bar.activeItem?.id).toBe("new");

    // ArrowRight moves to next enabled menu (Edit) and keeps dropdown open
    press(bar, "ArrowRight");
    expect(bar.openMenuId).toBe("edit");
    expect(bar.activeItem?.id).toBe("undo");

    // ArrowRight skips disabled menu and wraps to File
    press(bar, "ArrowRight");
    expect(bar.openMenuId).toBe("file");

    // ArrowLeft moves backward to Edit
    press(bar, "ArrowLeft");
    expect(bar.openMenuId).toBe("edit");

    // Trigger item via Space
    const onEmit = vi.fn();
    bar.on("uiactivate", onEmit);
    press(bar, " ");
    expect(actions.length).toBe(1);
    expect(actions[0]?.menuId).toBe("edit");
    expect(actions[0]?.itemId).toBe("undo");
    expect(onEmit).toHaveBeenCalledTimes(1);
    expect(bar.openMenuId).toBeNull();

    // Closed-bar ArrowRight/ArrowLeft moves focused menu without opening
    press(bar, "ArrowRight");
    expect(bar.openMenuId).toBeNull();
    expect(bar.focusedMenuIndex).toBe(0);
    press(bar, "ArrowDown");
    expect(bar.openMenuId).toBe("file");
    press(bar, "Escape");
    expect(bar.openMenuId).toBeNull();

    // Programmatic API: openMenu, triggerItem, setItemDisabled, setMenus
    expect(bar.openMenu("disabled-menu")).toBe(false);
    expect(bar.openMenu("missing")).toBe(false);
    expect(bar.openMenu("file")).toBe(true);
    expect(bar.triggerItem("file", "disabled")).toBe(false);
    expect(bar.triggerItem("file", "sep")).toBe(false);
    expect(bar.triggerItem("file", "missing")).toBe(false);
    expect(bar.triggerItem("missing", "save")).toBe(false);
    expect(bar.setItemDisabled("file", "disabled", false)).toBe(true);
    expect(bar.setItemDisabled("file", "missing", true)).toBe(false);
    expect(bar.setItemDisabled("missing", "save", true)).toBe(false);
    expect(bar.triggerItem("file", "disabled")).toBe(true);
    expect(actions.at(-1)?.itemId).toBe("disabled");

    // Empty / all-disabled edge cases
    bar.setMenus([]);
    expect(bar.menus.length).toBe(0);
    expect(bar.focusedMenuIndex).toBe(-1);
    expect(bar.activeItem).toBeNull();
    press(bar, "ArrowRight");
    press(bar, "Enter");
    bar.setMenus([
      {
        id: "empty",
        label: "Empty",
        items: [{ id: "s", label: "", separator: true }],
      },
    ]);
    expect(bar.openMenu("empty")).toBe(true);
    expect(bar.activeItemIndex).toBe(-1);
    press(bar, "ArrowDown");
    press(bar, "Enter");
    press(bar, "KeyA");
    bar.closeMenu();
    expect(bar.openMenuId).toBeNull();
  });
});

it("leaves key events from child controls and disabled chrome widgets alone", () => {
  const onAction = vi.fn();
  const menu = new MenuBar({
    menus: [
      { id: "file", label: "File", items: [{ id: "save", label: "Save" }] },
    ],
    onAction,
  });
  menu.openMenu("file");
  const menuChild = new Button();
  dispatchKeyEvent(
    new SceneKeyEvent({
      type: "keydown",
      target: menuChild,
      key: "Enter",
      code: "Enter",
    }),
    [menu, menuChild],
  );
  expect(onAction).not.toHaveBeenCalled();
  expect(menu.openMenuId).toBe("file");

  const crumbs = new BreadcrumbBar({
    segments: [
      { id: "root", label: "Root" },
      { id: "leaf", label: "Leaf" },
    ],
  });
  const pathChild = new Button();
  dispatchKeyEvent(
    new SceneKeyEvent({
      type: "keydown",
      target: pathChild,
      key: "ArrowLeft",
      code: "ArrowLeft",
    }),
    [crumbs, pathChild],
  );
  expect(crumbs.activeIndex).toBe(1);

  crumbs.disabled = true;
  const disabledKey = press(crumbs, "ArrowLeft");
  expect(disabledKey.defaultPrevented).toBe(false);
  expect(crumbs.activeIndex).toBe(1);
});

describe("StatusBar", () => {
  it("manages aligned status slots, updates text/tone/visibility, and activates clickable items", () => {
    const clicked: string[] = [];
    const bar = new StatusBar({
      items: [
        { id: "mode", text: "Translate", align: "left", clickable: true },
        { id: "fps", text: "60 FPS", align: "right", tone: "info" },
        { id: "msg", text: "Ready", align: "center", tooltip: "Scene status" },
      ],
      onActivate: (id) => clicked.push(id),
    });

    expect(bar.accessibility?.role).toBe("status");
    expect(bar.items.length).toBe(3);
    expect(bar.itemsByAlignment("left").map((i) => i.id)).toEqual(["mode"]);
    expect(bar.itemsByAlignment("center").map((i) => i.id)).toEqual(["msg"]);
    expect(bar.itemsByAlignment("right").map((i) => i.id)).toEqual(["fps"]);

    // Add and update item
    bar.setItem({
      id: "warn",
      text: "2 warnings",
      align: "right",
      tone: "warning",
    });
    expect(bar.getItem("warn")?.tone).toBe("warning");
    expect(
      bar.updateItem("warn", {
        text: "0 warnings",
        tone: "neutral",
        visible: false,
      }),
    ).toBe(true);
    expect(bar.getItem("warn")?.visible).toBe(false);
    expect(bar.itemsByAlignment("right").map((i) => i.id)).toEqual(["fps"]);
    expect(bar.updateItem("missing", { text: "nope" })).toBe(false);

    // Replace existing item via setItem
    bar.setItem({ id: "fps", text: "120 FPS", align: "right", tone: "error" });
    expect(bar.getItem("fps")?.text).toBe("120 FPS");
    expect(bar.getItem("fps")?.tone).toBe("error");

    // Activation
    const onEmit = vi.fn();
    bar.on("uiactivate", onEmit);
    expect(bar.activateItem("mode")).toBe(true);
    expect(bar.activateItem("fps")).toBe(false); // not clickable
    expect(bar.activateItem("missing")).toBe(false);
    expect(clicked).toEqual(["mode"]);
    expect(onEmit).toHaveBeenCalledTimes(1);

    // Remove & clear
    expect(bar.removeItem("warn")).toBe(true);
    expect(bar.removeItem("warn")).toBe(false);
    bar.clear();
    expect(bar.items.length).toBe(0);
  });
});

describe("BreadcrumbBar", () => {
  it("supports path segments, maxVisible collapsing, keyboard navigation, and selection", () => {
    const selected: string[] = [];
    const crumbs = new BreadcrumbBar({
      segments: [
        { id: "root", label: "Scene" },
        { id: "env", label: "Environment" },
        { id: "rig", label: "HeroRig" },
        { id: "mesh", label: "Helmet" },
      ],
      maxVisible: 3,
      onSelect: (seg) => selected.push(seg.id),
    });

    expect(crumbs.accessibility?.role).toBe("navigation");
    expect(crumbs.segments.length).toBe(4);
    expect(crumbs.activeIndex).toBe(3);

    // Visible segments collapse middle entries when exceeding maxVisible
    const vis = crumbs.visibleSegments();
    expect(vis.map((v) => v.kind)).toEqual(["segment", "ellipsis", "segment"]);
    expect(vis[0]?.kind === "segment" && vis[0].segment.id).toBe("root");
    expect(vis[1]?.kind === "ellipsis" && vis[1].hiddenCount).toBe(2);
    expect(vis[2]?.kind === "segment" && vis[2].segment.id).toBe("mesh");

    // Keyboard navigation
    press(crumbs, "ArrowLeft");
    expect(crumbs.activeIndex).toBe(0);
    press(crumbs, "Home");
    expect(crumbs.activeIndex).toBe(0);
    press(crumbs, "End");
    expect(crumbs.activeIndex).toBe(3);
    press(crumbs, "ArrowRight");
    expect(crumbs.activeIndex).toBe(3); // clamped at end
    press(crumbs, "ArrowLeft");
    press(crumbs, "Enter");
    expect(selected).toEqual(["root"]);

    // Space activates active segment too
    const onEmit = vi.fn();
    crumbs.on("uiactivate", onEmit);
    press(crumbs, " ");
    expect(onEmit).toHaveBeenCalledTimes(1);

    // Programmatic select, push, pop, truncateTo, setMaxVisible
    expect(crumbs.select("env")).toBe(true);
    expect(crumbs.select("missing")).toBe(false);
    crumbs.push({ id: "sub", label: "Visor" });
    expect(crumbs.segments.at(-1)?.id).toBe("sub");
    expect(crumbs.pop()?.id).toBe("sub");
    expect(crumbs.truncateTo("env")).toBe(true);
    expect(crumbs.segments.map((s) => s.id)).toEqual(["root", "env"]);
    expect(crumbs.truncateTo("missing")).toBe(false);
    crumbs.setMaxVisible(0);
    expect(crumbs.visibleSegments().length).toBe(2);

    // Empty edge cases
    crumbs.setSegments([]);
    expect(crumbs.activeIndex).toBe(-1);
    expect(crumbs.pop()).toBeUndefined();
    press(crumbs, "ArrowLeft");
    press(crumbs, "Enter");
    press(crumbs, "KeyX");
  });
});

describe("chrome widget state", () => {
  const items = [
    { id: "a", label: "A" },
    { id: "sep", label: "", separator: true },
    { id: "b", label: "B" },
    { id: "sep", label: "", separator: true },
  ];

  it("returns snapshots from every getter and callback", () => {
    const actions: MenuBarActionEvent[] = [];
    const bar = new MenuBar({
      menus: [{ id: "m", label: "M", items }],
      onAction: (event) => actions.push(event),
    });
    bar.openMenu("m");
    Object.assign(bar.menus[0].items[0], { disabled: true });
    Object.assign(bar.activeItem as object, { disabled: true });
    expect(bar.triggerItem("m", "a")).toBe(true);
    Object.assign(actions[0].item, { disabled: true });
    expect(bar.triggerItem("m", "a")).toBe(true);

    const status = new StatusBar({ items: [{ id: "s", text: "ok" }] });
    for (const copy of [
      status.items[0],
      status.getItem("s"),
      status.itemsByAlignment("left")[0],
      status.setItem({ id: "s", text: "ok" }),
    ]) {
      Object.assign(copy as object, { text: "changed" });
    }
    expect(status.getItem("s")?.text).toBe("ok");

    const crumbs = new BreadcrumbBar({ segments: [{ id: "r", label: "R" }] });
    Object.assign(crumbs.segments[0], { label: "changed" });
    const [entry] = crumbs.visibleSegments();
    if (entry.kind === "segment") Object.assign(entry.segment, { label: "x" });
    expect(crumbs.segments[0].label).toBe("R");
  });

  it("rejects duplicate menu and item ids and keeps the menus", () => {
    const bar = new MenuBar({ menus: [{ id: "m", label: "M", items }] });
    const menu = { id: "x", label: "X", items: [] };
    expect(() => bar.setMenus([menu, menu])).toThrow(/duplicate id "x"/);
    expect(() =>
      bar.setMenus([{ ...menu, items: [items[0], items[0]] }]),
    ).toThrow(/duplicate id "a"/);
    expect(bar.menus.map((m) => m.id)).toEqual(["m"]);
  });

  it("moves the highlight off an item that becomes disabled", () => {
    const bar = new MenuBar({ menus: [{ id: "m", label: "M", items }] });
    bar.openMenu("m");
    bar.setItemDisabled("m", "b", true);
    expect(bar.activeItem?.id).toBe("a");
    bar.setItemDisabled("m", "b", false);
    bar.setItemDisabled("m", "a", true);
    expect(bar.activeItem?.id).toBe("b");
    bar.setItemDisabled("m", "b", true);
    expect(bar.activeItem).toBeNull();
    bar.setItemDisabled("m", "a", false);
    expect(bar.activeItem?.id).toBe("a");
    expect(bar.setItemDisabled("m", "sep", true)).toBe(false);
  });

  it("bounds maxVisible and selects the focused duplicate", () => {
    const selected: number[] = [];
    const crumbs = new BreadcrumbBar({
      segments: ["r", "x", "y", "x", "leaf"].map((id) => ({ id, label: id })),
      maxVisible: 1,
      onSelect: (_segment, index) => selected.push(index),
    });
    expect(crumbs.visibleSegments().map((e) => e.kind)).toEqual(["segment"]);
    crumbs.setMaxVisible(2);
    expect(crumbs.visibleSegments().map((e) => e.kind)).toEqual([
      "ellipsis",
      "segment",
    ]);
    crumbs.setMaxVisible(0);
    expect(crumbs.visibleSegments()).toHaveLength(5);
    press(crumbs, "ArrowLeft");
    press(crumbs, "Enter");
    expect(selected).toEqual([3]);
    expect(() => crumbs.setMaxVisible(Number.NaN)).toThrow(RangeError);
  });

  it("can replace menus and breadcrumbs with their current contents", () => {
    const bar = new MenuBar({ menus: [{ id: "m", label: "M", items }] });
    bar.setMenus(bar.menus);
    expect(bar.menus.map((menu) => menu.id)).toEqual(["m"]);

    const crumbs = new BreadcrumbBar({ segments: [{ id: "r", label: "R" }] });
    crumbs.setSegments(crumbs.segments);
    expect(crumbs.segments).toEqual([{ id: "r", label: "R" }]);
  });

  it("runs an item only after a fresh activation press", () => {
    const onAction = vi.fn();
    const bar = new MenuBar({
      menus: [{ id: "m", label: "M", items: [{ id: "a", label: "A" }] }],
      onAction,
    });

    press(bar, "Enter");
    expect(press(bar, "Enter", true).defaultPrevented).toBe(false);
    expect(press(bar, "Enter", false, true).defaultPrevented).toBe(false);
    expect(bar.openMenuId).toBe("m");
    expect(onAction).not.toHaveBeenCalled();
    press(bar, "Enter");
    press(bar, "Enter", true);
    expect(bar.openMenuId).toBeNull();
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it.each(["disabled", "inactive", "disposed"] as const)(
    "refuses programmatic activation while %s",
    (state) => {
      const onAction = vi.fn();
      const onActivate = vi.fn();
      const onSelect = vi.fn();
      const bar = new MenuBar({
        menus: [{ id: "m", label: "M", items: [{ id: "a", label: "A" }] }],
        onAction,
      });
      const status = new StatusBar({
        items: [{ id: "s", text: "Status", clickable: true }],
        onActivate,
      });
      const crumbs = new BreadcrumbBar({
        segments: [{ id: "r", label: "Root" }],
        onSelect,
      });
      for (const widget of [bar, status, crumbs]) {
        if (state === "disabled") widget.disabled = true;
        else if (state === "inactive") widget.enabled = false;
        else widget.dispose();
      }

      expect(bar.openMenu("m")).toBe(false);
      expect(bar.triggerItem("m", "a")).toBe(false);
      expect(status.activateItem("s")).toBe(false);
      expect(crumbs.select("r")).toBe(false);
      expect(onAction).not.toHaveBeenCalled();
      expect(onActivate).not.toHaveBeenCalled();
      expect(onSelect).not.toHaveBeenCalled();
    },
  );
});
