import { describe, expect, it, vi } from "vitest";
import { SceneKeyEvent, dispatchKeyEvent } from "@fourjs/input";
import {
  AssetGrid,
  Button,
  ToastHost,
  Toolbar,
  type AssetGridActivateEvent,
  type ToastItem,
  type ToolbarActivateEvent,
} from "../src/index.js";

function press(
  widget: Toolbar | AssetGrid,
  key: string,
  mods: { shift?: boolean; ctrl?: boolean } = {},
): SceneKeyEvent {
  const event = new SceneKeyEvent({
    type: "keydown",
    key,
    code: key,
    modifiers: mods,
    target: widget,
  });
  dispatchKeyEvent(event, [widget]);
  return event;
}

describe("studio widget updates", () => {
  it("refuses toast actions while the host is disabled, inactive, or disposed", () => {
    const onAction = vi.fn();
    const host = new ToastHost({ onAction });
    const id = host.push({ message: "Saved", actionLabel: "Undo" });
    expect(host.triggerAction(id, "keyboard")).toBe(true);

    host.disabled = true;
    expect(host.triggerAction(id, "keyboard")).toBe(false);
    host.disabled = false;
    host.enabled = false;
    expect(host.triggerAction(id, "keyboard")).toBe(false);
    host.enabled = true;
    host.dispose();
    expect(host.triggerAction(id, "keyboard")).toBe(false);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("keeps the focused column when ArrowUp reaches the first asset row", () => {
    const onActivate = vi.fn();
    const grid = new AssetGrid({
      items: Array.from({ length: 6 }, (_, index) => ({
        id: String(index),
        name: String(index),
        category: "model",
      })),
      columns: 3,
      onActivate,
    });
    press(grid, "End");
    press(grid, "ArrowUp");
    press(grid, "ArrowUp");
    press(grid, "Enter");
    expect(onActivate).toHaveBeenCalledWith(
      expect.objectContaining({ index: 2 }),
    );
  });

  it("updates toolbar skins when pressed state or keyboard focus changes", () => {
    const toolbar = new Toolbar({
      items: [
        { id: "a", label: "A", toggle: true },
        { id: "b", label: "B" },
      ],
    });
    const redraw = vi.fn();
    toolbar.skin = { onContentChange: redraw };
    redraw.mockClear();

    toolbar.setPressed("a", true);
    expect(redraw).toHaveBeenCalledTimes(1);
    press(toolbar, "End");
    expect(toolbar.focusedItemId).toBe("b");
    expect(redraw).toHaveBeenCalledTimes(2);
  });

  it("keeps one initial pressed item per group", () => {
    const toolbar = new Toolbar({
      items: [
        { id: "a", label: "A", group: "tools", pressed: true },
        { id: "b", label: "B", group: "tools", pressed: true },
      ],
    });
    expect(toolbar.getGroupValue("tools")).toBe("a");
    expect(toolbar.isPressed("b")).toBe(false);
  });

  it("updates toast skins when toasts enter and leave the queue", () => {
    const host = new ToastHost();
    const redraw = vi.fn();
    host.skin = { onContentChange: redraw };
    redraw.mockClear();

    const id = host.push({ message: "Saved", duration: 0 });
    expect(redraw).toHaveBeenCalledTimes(1);
    expect(host.dismiss(id)).toBe(true);
    expect(redraw).toHaveBeenCalledTimes(2);
  });

  it("commits expirations before a dismissal callback clears the queue", () => {
    const onDismiss = vi.fn(({ reason }: { reason: string }) => {
      if (reason === "timeout") host.clear();
    });
    const host = new ToastHost({ onDismiss });
    host.push({ id: "short", message: "Short", duration: 1 });
    host.push({ id: "stay", message: "Persistent", duration: 0 });

    host.advance(1);

    expect(host.toasts).toEqual([]);
    expect(onDismiss.mock.calls.map(([event]) => event)).toEqual([
      { id: "short", reason: "timeout" },
      { id: "stay", reason: "clear" },
    ]);
  });

  it("skips existing explicit toast IDs and rejects duplicates", () => {
    const host = new ToastHost();
    host.push({ id: "toast-1", message: "Explicit" });
    const generated = host.push({ message: "Generated" });

    expect(generated).not.toBe("toast-1");
    expect(host.dismiss(generated)).toBe(true);
    expect(host.toasts.map((toast) => toast.message)).toEqual(["Explicit"]);
    expect(() => host.push({ id: "toast-1", message: "Duplicate" })).toThrow(
      RangeError,
    );
  });

  it("updates the asset skin on scroll and keeps keyboard focus in view", () => {
    const onActivate = vi.fn();
    const grid = new AssetGrid({
      items: Array.from({ length: 20 }, (_, index) => ({
        id: String(index),
        name: String(index),
        category: "model",
      })),
      columns: 2,
      rowHeight: 20,
      viewportHeight: 20,
      onActivate,
    });
    const redraw = vi.fn();
    grid.skin = { onContentChange: redraw };
    redraw.mockClear();

    grid.setScrollTop(20);
    expect.soft(redraw).toHaveBeenCalledTimes(1);
    press(grid, "End");
    expect(grid.visibleRange().items.map((item) => item.id)).toContain("19");
    expect(redraw).toHaveBeenCalledTimes(2);
    press(grid, "Enter");
    expect(onActivate).toHaveBeenCalledWith(
      expect.objectContaining({ index: 19 }),
    );
    press(grid, "Home");
    expect(grid.visibleRange().items[0]?.id).toBe("0");
  });
});

describe("Toolbar", () => {
  it("restores keyboard focus when a tool becomes available again", () => {
    const toolbar = new Toolbar({ items: [{ id: "move", label: "Move" }] });
    toolbar.setItemDisabled("move", true);
    expect(toolbar.focusedItemId).toBeNull();
    toolbar.setItemDisabled("move", false);
    expect(toolbar.focusedItemId).toBe("move");
  });

  it("supports action buttons, stateful toggles, exclusive tool groups, separators, and roving keyboard nav", () => {
    const activated: ToolbarActivateEvent[] = [];
    const toolbar = new Toolbar({
      orientation: "horizontal",
      onActivate: (e) => activated.push(e),
      items: [
        {
          id: "select",
          label: "Select",
          group: "gizmo",
          pressed: true,
          shortcut: "Q",
        },
        { id: "move", label: "Move", group: "gizmo", shortcut: "W" },
        { id: "rotate", label: "Rotate", group: "gizmo", shortcut: "E" },
        { id: "sep1", label: "", separator: true },
        { id: "snap", label: "Snap", toggle: true, pressed: false },
        { id: "locked", label: "Locked", disabled: true },
        { id: "play", label: "Play" },
      ],
    });

    expect(toolbar.orientation).toBe("horizontal");
    expect(toolbar.items.length).toBe(7);
    expect(toolbar.focusedItemId).toBe("select");
    expect(toolbar.getGroupValue("gizmo")).toBe("select");
    expect(toolbar.isPressed("select")).toBe(true);
    expect(toolbar.isPressed("move")).toBe(false);

    // ArrowRight moves focus across interactive items, skipping separators and disabled items.
    press(toolbar, "ArrowRight");
    expect(toolbar.focusedItemId).toBe("move");
    press(toolbar, "Enter");
    expect(toolbar.getGroupValue("gizmo")).toBe("move");
    expect(toolbar.isPressed("select")).toBe(false);
    expect(toolbar.isPressed("move")).toBe(true);
    expect(activated.at(-1)?.itemId).toBe("move");

    // End jumps to last enabled item ("play"); ArrowLeft skips disabled "locked" to "snap".
    press(toolbar, "End");
    expect(toolbar.focusedItemId).toBe("play");
    press(toolbar, "ArrowLeft");
    expect(toolbar.focusedItemId).toBe("snap");
    press(toolbar, " ");
    expect(toolbar.isPressed("snap")).toBe(true);
    press(toolbar, " ");
    expect(toolbar.isPressed("snap")).toBe(false);

    // Home returns to first enabled item; ArrowLeft wraps to last.
    press(toolbar, "Home");
    expect(toolbar.focusedItemId).toBe("select");
    press(toolbar, "ArrowLeft");
    expect(toolbar.focusedItemId).toBe("play");

    // Disabled / separator / unknown activation is ignored.
    expect(toolbar.activate("locked")).toBe(false);
    expect(toolbar.activate("sep1")).toBe(false);
    expect(toolbar.activate("missing")).toBe(false);

    // Disabling the focused item moves focus to the first enabled interactive item.
    expect(toolbar.setItemDisabled("play", true)).toBe(true);
    expect(toolbar.focusedItemId).toBe("select");
    expect(toolbar.setItemDisabled("missing", true)).toBe(false);
    expect(toolbar.setPressed("snap", true)).toBe(true);
    expect(toolbar.setPressed("missing", true)).toBe(false);
    expect(toolbar.getGroupValue("missing")).toBeNull();

    // Vertical orientation uses ArrowDown/ArrowUp and ignores ArrowLeft/ArrowRight.
    const vbar = new Toolbar({
      orientation: "vertical",
      items: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ],
    });
    press(vbar, "ArrowRight");
    expect(vbar.focusedItemId).toBe("a");
    press(vbar, "ArrowDown");
    expect(vbar.focusedItemId).toBe("b");
    press(vbar, "ArrowUp");
    expect(vbar.focusedItemId).toBe("a");
    vbar.setItems([]);
    expect(vbar.focusedItemId).toBeNull();
    press(vbar, "ArrowDown");
    expect(vbar.focusedItemId).toBeNull();

    toolbar.disabled = true;
    press(toolbar, "ArrowRight");
    expect(toolbar.activate("select")).toBe(false);
  });
});

describe("ToastHost", () => {
  it("queues timed toasts deterministically, supports pause, FIFO cap, actions, and dismissal", () => {
    const dismissed: string[] = [];
    const actions: string[] = [];
    const host = new ToastHost({
      maxVisible: 2,
      defaultDuration: 3,
      onDismiss: (e) => dismissed.push(e.id),
      onAction: (e) => actions.push(e.id),
    });

    const t1 = host.push({
      id: "t1",
      message: "Scene saved",
      tone: "success",
      actionLabel: "Undo",
    });
    const t2 = host.push({
      id: "t2",
      message: "Low memory",
      tone: "warning",
      duration: 5,
    });
    expect(host.toasts.map((t: ToastItem) => t.id)).toEqual([t1, t2]);

    // Exceeding maxVisible evicts oldest toast (FIFO).
    const t3 = host.push({
      id: "t3",
      message: "Export failed",
      tone: "error",
      duration: 0,
    });
    expect(host.toasts.map((t) => t.id)).toEqual([t2, t3]);
    expect(dismissed).toContain("t1");

    // Paused host freezes timers on advance().
    host.setPaused(true);
    expect(host.paused).toBe(true);
    host.advance(10);
    expect(host.toasts.length).toBe(2);

    // Unpaused advance expires t2 (duration 5) but keeps persistent t3 (duration 0).
    host.setPaused(false);
    host.advance(2);
    expect(host.toasts[0]?.remaining).toBeCloseTo(3, 5);
    host.advance(3.1);
    expect(host.toasts.map((t) => t.id)).toEqual([t3]);
    expect(dismissed).toContain("t2");

    // Action trigger and manual dismiss / clear.
    const t4 = host.push({ message: "Build complete", actionLabel: "Open" });
    expect(host.triggerAction(t4)).toBe(true);
    expect(host.triggerAction(t3)).toBe(false);
    expect(host.triggerAction("missing")).toBe(false);
    expect(actions).toEqual([t4]);

    expect(host.dismiss("missing")).toBe(false);
    expect(host.dismiss(t3)).toBe(true);
    expect(host.clear()).toBe(1);
    expect(host.toasts.length).toBe(0);
    host.advance(-1);
  });
});

describe("AssetGrid", () => {
  it("keeps focus on the same asset after filtering and drops selection only on removal", () => {
    const items = [
      { id: "a", name: "Audio", category: "audio" },
      { id: "b", name: "Model B", category: "model" },
      { id: "c", name: "Model C", category: "model" },
    ];
    const grid = new AssetGrid({ items });
    grid.select("c");
    press(grid, "ArrowRight");
    grid.setCategory("model");
    expect(grid.filteredItems[grid.focusedIndex]?.id).toBe("b");
    grid.setCategory("audio");
    expect(grid.selectedIds).toEqual([]);
    grid.setCategory(null);
    expect(grid.selectedIds).toEqual(["c"]);
    grid.setItems(items.slice(0, 2));
    grid.setItems(items);
    expect(grid.selectedIds).toEqual([]);
  });

  it("filters, virtualizes rows, supports 2D keyboard navigation, multi-select, and activation", () => {
    const activated: AssetGridActivateEvent[] = [];
    const items = [
      {
        id: "m1",
        name: "Robot.glb",
        category: "model",
        tags: ["character", "rigged"],
      },
      { id: "m2", name: "Car.glb", category: "model", tags: ["vehicle"] },
      {
        id: "t1",
        name: "Brick_Albedo.png",
        category: "texture",
        tags: ["pbr"],
      },
      {
        id: "t2",
        name: "Brick_Normal.png",
        category: "texture",
        tags: ["pbr"],
      },
      { id: "s1", name: "CameraRig.ts", category: "script", tags: ["camera"] },
      { id: "mat1", name: "Chrome.mat", category: "material", tags: ["metal"] },
    ];
    const grid = new AssetGrid({
      items,
      columns: 3,
      rowHeight: 80,
      viewportHeight: 100,
      multiSelect: true,
      onActivate: (e) => activated.push(e),
    });

    expect(grid.filteredItems.length).toBe(6);
    expect(grid.focusedIndex).toBe(0);

    const firstWindow = grid.visibleRange();
    expect(firstWindow.startRow).toBe(0);
    expect(firstWindow.endRow).toBeGreaterThanOrEqual(1);
    grid.setScrollTop(80);
    expect(grid.visibleRange().startRow).toBe(1);

    press(grid, "ArrowRight");
    expect(grid.focusedIndex).toBe(1);
    press(grid, "ArrowDown");
    expect(grid.focusedIndex).toBe(4);
    press(grid, "ArrowLeft");
    expect(grid.focusedIndex).toBe(3);
    press(grid, "ArrowUp");
    expect(grid.focusedIndex).toBe(0);
    press(grid, "End");
    expect(grid.focusedIndex).toBe(5);
    press(grid, "Home");
    expect(grid.focusedIndex).toBe(0);

    // Unhandled key is ignored.
    press(grid, "Escape");
    expect(grid.focusedIndex).toBe(0);

    // Multi-select with Shift+ArrowRight & toggleSelect & Enter activation.
    grid.select("m1");
    press(grid, "ArrowRight", { shift: true });
    expect(grid.selectedIds).toEqual(["m1", "m2"]);
    grid.toggleSelect("t1");
    expect(grid.selectedIds).toEqual(["m1", "m2", "t1"]);
    grid.toggleSelect("m2");
    expect(grid.selectedIds).toEqual(["m1", "t1"]);
    press(grid, "Enter");
    expect(activated.at(-1)?.item.id).toBe("m2");

    // Category and query filtering (matches name and tags).
    grid.setCategory("texture");
    expect(grid.filteredItems.map((i) => i.id)).toEqual(["t1", "t2"]);
    grid.setQuery("normal");
    expect(grid.filteredItems.map((i) => i.id)).toEqual(["t2"]);
    grid.setCategory(null);
    grid.setQuery("rigged");
    expect(grid.filteredItems.map((i) => i.id)).toEqual(["m1"]);

    // Single-select mode & empty grid guards.
    const single = new AssetGrid({ items, columns: 2, multiSelect: false });
    single.select("m1");
    single.toggleSelect("m2");
    expect(single.selectedIds).toEqual(["m2"]);
    single.clearSelection();
    expect(single.selectedIds).toEqual([]);
    single.setColumns(4);
    expect(single.columns).toBe(4);
    single.setItems([]);
    expect(single.visibleRange().items.length).toBe(0);
    press(single, "ArrowDown");
    expect(single.focusedIndex).toBe(-1);
    expect(single.activateFocused()).toBe(false);
    grid.disabled = true;
    press(grid, "ArrowRight");
  });
});

it("leaves navigation keys from child widgets to the child", () => {
  const toolbar = new Toolbar({
    items: [
      { id: "move", label: "Move" },
      { id: "rotate", label: "Rotate" },
    ],
  });
  const grid = new AssetGrid({
    items: [
      { id: "a", name: "Audio", category: "audio" },
      { id: "b", name: "Model", category: "model" },
    ],
  });
  for (const widget of [toolbar, grid]) {
    const child = new Button();
    const event = new SceneKeyEvent({
      type: "keydown",
      key: "ArrowRight",
      code: "ArrowRight",
      target: child,
    });
    dispatchKeyEvent(event, [widget, child]);
    expect(event.defaultPrevented).toBe(false);
  }
  expect(toolbar.focusedItemId).toBe("move");
  expect(grid.focusedIndex).toBe(0);
});
