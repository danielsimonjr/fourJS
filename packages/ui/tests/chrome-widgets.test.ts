import { describe, expect, it, vi } from "vitest";
import type { SceneKeyEvent } from "@fourjs/input";
import {
  BreadcrumbBar,
  MenuBar,
  StatusBar,
  type MenuBarActionEvent,
} from "../src/index.js";

function keyEvent(key: string): SceneKeyEvent {
  const evt = {
    type: "keydown",
    key,
    code: key,
    repeat: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    target: null,
    currentTarget: null,
    phase: "target",
    propagationStopped: false,
    defaultPrevented: false,
    stopPropagation() {
      evt.propagationStopped = true;
    },
    preventDefault() {
      evt.defaultPrevented = true;
    },
  };
  return evt as unknown as SceneKeyEvent;
}

describe("MenuBar", () => {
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
    bar.emit("keydown", keyEvent("Enter"));
    expect(bar.openMenuId).toBe("file");
    expect(bar.activeItemIndex).toBe(0);
    expect(bar.activeItem?.id).toBe("new");

    // ArrowDown skips separator and disabled item -> lands on "save"
    bar.emit("keydown", keyEvent("ArrowDown"));
    expect(bar.activeItem?.id).toBe("save");

    // ArrowUp wraps/steps back to "new"
    bar.emit("keydown", keyEvent("ArrowUp"));
    expect(bar.activeItem?.id).toBe("new");

    // End jumps to last enabled item, Home jumps to first
    bar.emit("keydown", keyEvent("End"));
    expect(bar.activeItem?.id).toBe("save");
    bar.emit("keydown", keyEvent("Home"));
    expect(bar.activeItem?.id).toBe("new");

    // ArrowRight moves to next enabled menu (Edit) and keeps dropdown open
    bar.emit("keydown", keyEvent("ArrowRight"));
    expect(bar.openMenuId).toBe("edit");
    expect(bar.activeItem?.id).toBe("undo");

    // ArrowRight skips disabled menu and wraps to File
    bar.emit("keydown", keyEvent("ArrowRight"));
    expect(bar.openMenuId).toBe("file");

    // ArrowLeft moves backward to Edit
    bar.emit("keydown", keyEvent("ArrowLeft"));
    expect(bar.openMenuId).toBe("edit");

    // Trigger item via Space
    const onEmit = vi.fn();
    bar.on("uiactivate", onEmit);
    bar.emit("keydown", keyEvent(" "));
    expect(actions.length).toBe(1);
    expect(actions[0]?.menuId).toBe("edit");
    expect(actions[0]?.itemId).toBe("undo");
    expect(onEmit).toHaveBeenCalledTimes(1);
    expect(bar.openMenuId).toBeNull();

    // Closed-bar ArrowRight/ArrowLeft moves focused menu without opening
    bar.emit("keydown", keyEvent("ArrowRight"));
    expect(bar.openMenuId).toBeNull();
    expect(bar.focusedMenuIndex).toBe(0);
    bar.emit("keydown", keyEvent("ArrowDown"));
    expect(bar.openMenuId).toBe("file");
    bar.emit("keydown", keyEvent("Escape"));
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
    bar.emit("keydown", keyEvent("ArrowRight"));
    bar.emit("keydown", keyEvent("Enter"));
    bar.setMenus([
      {
        id: "empty",
        label: "Empty",
        items: [{ id: "s", label: "", separator: true }],
      },
    ]);
    expect(bar.openMenu("empty")).toBe(true);
    expect(bar.activeItemIndex).toBe(-1);
    bar.emit("keydown", keyEvent("ArrowDown"));
    bar.emit("keydown", keyEvent("Enter"));
    bar.emit("keydown", keyEvent("KeyA"));
    bar.closeMenu();
    expect(bar.openMenuId).toBeNull();
  });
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
    crumbs.emit("keydown", keyEvent("ArrowLeft"));
    expect(crumbs.activeIndex).toBe(2);
    crumbs.emit("keydown", keyEvent("Home"));
    expect(crumbs.activeIndex).toBe(0);
    crumbs.emit("keydown", keyEvent("End"));
    expect(crumbs.activeIndex).toBe(3);
    crumbs.emit("keydown", keyEvent("ArrowRight"));
    expect(crumbs.activeIndex).toBe(3); // clamped at end
    crumbs.emit("keydown", keyEvent("ArrowLeft"));
    crumbs.emit("keydown", keyEvent("Enter"));
    expect(selected).toEqual(["rig"]);

    // Space activates active segment too
    const onEmit = vi.fn();
    crumbs.on("uiactivate", onEmit);
    crumbs.emit("keydown", keyEvent(" "));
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
    crumbs.emit("keydown", keyEvent("ArrowLeft"));
    crumbs.emit("keydown", keyEvent("Enter"));
    crumbs.emit("keydown", keyEvent("KeyX"));
  });
});
