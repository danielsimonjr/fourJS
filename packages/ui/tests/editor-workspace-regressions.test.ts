import { SceneKeyEvent } from "@fourjs/input";
import { describe, expect, it, vi } from "vitest";
import {
  AccordionSection,
  AssetGrid,
  Button,
  CommandPalette,
  ContextMenu,
  DockTabs,
  Panel,
  PropertyGrid,
  TimelineWidget,
  ToastHost,
  Toolbar,
  focusedWidget,
  type UIWidget,
} from "../src/index.js";

function key(
  target: UIWidget,
  key: string,
  { ctrl = false, repeat = false }: { ctrl?: boolean; repeat?: boolean } = {},
): SceneKeyEvent {
  const event = new SceneKeyEvent({
    type: "keydown",
    target,
    key,
    code: key === " " ? "Space" : key,
    repeat,
    modifiers: { ctrl },
  });
  target.emit("keydown", event);
  return event;
}

const menuItems = [{ id: "a", label: "A", type: "action" as const }];

describe("Editor workspace widgets", () => {
  it("measures controls inside an accordion body", () => {
    const root = new Panel({ width: 300, height: 300 });
    const control = new Button({ width: 80, height: 20 });
    const section = new AccordionSection({
      title: "T",
      width: 200,
      height: 60,
    });
    section.add(control);
    root.add(section);
    root.layout();
    expect(control.measuredWidth).toBe(80);
    expect(control.parent?.transform.position.y).toBe(-28);
  });

  it("marks the layout root dirty when an accordion body control changes", () => {
    const root = new Panel({ width: 300, height: 300 });
    const control = new Button({ width: 80, height: 20 });
    const section = new AccordionSection({ title: "T" });
    section.add(control);
    root.add(section);
    root.layout();
    const before = root.subtreeUiVersion;
    control.disabled = true;
    expect(root.subtreeUiVersion).not.toBe(before);
  });

  it("releases focus from an accordion body control on collapse", () => {
    const control = new Button();
    const section = new AccordionSection({ title: "T" });
    section.add(control);
    control.focus();
    section.collapse();
    expect(control.focused).toBe(false);
  });

  it("restores the previous focus when Escape closes a context menu", () => {
    const root = new Panel();
    const invoker = new Button();
    const menu = new ContextMenu({ items: menuItems });
    root.add(invoker, menu);
    invoker.focus();
    menu.openAt(0, 0);
    key(menu, "Escape");
    expect(focusedWidget(root)).toBe(invoker);
  });

  it("clamps the asset grid scroll after filtering", () => {
    const items = Array.from({ length: 100 }, (_, i) => ({
      id: `i${i}`,
      name: i < 8 ? `keep${i}` : `other${i}`,
      category: "c",
    }));
    const grid = new AssetGrid({ items });
    grid.setScrollTop(2000);
    grid.setQuery("keep");
    expect(grid.visibleRange().items.map((item) => item.id)).toEqual(
      items.slice(0, 8).map((item) => item.id),
    );
    grid.setQuery("");
    grid.setScrollTop(500);
    grid.setColumns(100);
    expect(grid.visibleRange().startRow).toBe(0);
  });

  it("keeps a toast snapshot unchanged when adding a toast", () => {
    const host = new ToastHost();
    const snap = host.toasts;
    host.push({ message: "m" });
    expect(snap.length).toBe(0);
  });

  it("keeps a toolbar snapshot unchanged when toggling an item", () => {
    const bar = new Toolbar({
      items: [{ id: "a", label: "A", toggle: true }],
    });
    const snap = bar.items;
    bar.activate("a");
    expect(snap[0].pressed).toBe(false);
  });

  it("isolates menu items from changes to the visible snapshot", () => {
    const menu = new ContextMenu({ items: menuItems });
    const view = menu.visibleItems;
    view[0].checked = true;
    (view as unknown[]).length = 0;
    expect(menu.visibleItems).toEqual([
      { ...menuItems[0], children: undefined },
    ]);
  });

  it("leaves repeated and modified activation keys unhandled in a toolbar", () => {
    const onActivate = vi.fn();
    const bar = new Toolbar({
      items: [{ id: "a", label: "A", toggle: true }],
      onActivate,
    });
    expect(key(bar, "Enter", { repeat: true }).defaultPrevented).toBe(false);
    expect(key(bar, "Enter", { ctrl: true }).defaultPrevented).toBe(false);
    expect(onActivate).not.toHaveBeenCalled();
  });

  it("leaves repeated and modified activation keys unhandled in an accordion", () => {
    const s = new AccordionSection({ title: "T" });
    expect(key(s, " ", { repeat: true }).defaultPrevented).toBe(false);
    expect(key(s, "Enter", { ctrl: true }).defaultPrevented).toBe(false);
    expect(s.expanded).toBe(true);
  });

  it("ignores keyboard input while workspace widgets are disabled", () => {
    const t = new TimelineWidget();
    t.enabled = false;
    key(t, " ");
    const s = new AccordionSection({ title: "T" });
    s.enabled = false;
    key(s, "Enter");
    const run = vi.fn();
    const p = new CommandPalette({ commands: [{ id: "a", label: "A", run }] });
    p.enabled = false;
    key(p, "Enter");
    expect([t.playing, s.expanded, run.mock.calls.length]).toEqual([
      false,
      true,
      0,
    ]);
  });

  it("rejects programmatic activation after disposal", () => {
    const fired = vi.fn();
    const bar = new Toolbar({
      items: [{ id: "a", label: "A" }],
      onActivate: fired,
    });
    bar.dispose();
    const menu = new ContextMenu({ items: menuItems, onSelect: fired });
    menu.openAt(0, 0);
    menu.dispose();
    const grid = new AssetGrid({
      items: [{ id: "a", name: "a", category: "c" }],
      onActivate: fired,
    });
    grid.dispose();
    expect([
      bar.activate("a"),
      menu.activate("a"),
      grid.activateFocused(),
    ]).toEqual([false, false, false]);
  });

  it("does not open a disabled context menu or take focus from its invoker", () => {
    const root = new Panel();
    const invoker = new Button();
    const menu = new ContextMenu({ items: menuItems, disabled: true });
    root.add(invoker, menu);
    invoker.focus();
    menu.openAt(0, 0);
    expect(menu.open).toBe(false);
    expect(focusedWidget(root)).toBe(invoker);
  });

  it("steps decimal properties in either direction without leaving a modified value", () => {
    const g = new PropertyGrid({
      properties: [
        {
          key: "x",
          label: "X",
          group: "g",
          type: "number",
          value: 0,
          step: 0.1,
        },
      ],
    });
    for (let i = 0; i < 3; i++) key(g, "ArrowRight");
    for (let i = 0; i < 3; i++) key(g, "ArrowLeft");
    expect([g.getValue("x"), g.isModified("x")]).toEqual([0, false]);
  });

  it("ranks contiguous command matches above gapped matches", () => {
    const p = new CommandPalette({
      commands: [
        { id: "gap", label: "open fil-e" },
        { id: "sub", label: "Recently open file" },
      ],
    });
    p.setQuery("open file");
    expect(p.filteredCommands[0].id).toBe("sub");
  });

  it("clamps context menu placement using its measured size", () => {
    const menu = new ContextMenu({
      items: menuItems,
      minWidth: 200,
      minHeight: 100,
    });
    menu.layout();
    menu.openAt(790, 590, { width: 800, height: 600 });
    expect([menu.anchorX, menu.anchorY]).toEqual([600, 500]);
  });

  it("releases command palette focus on hide", () => {
    const p = new CommandPalette();
    p.focus();
    p.hide();
    expect(p.focused).toBe(false);
  });

  it("rejects duplicate toolbar item IDs", () => {
    expect(
      () =>
        new Toolbar({
          items: [
            { id: "a", label: "A" },
            { id: "a", label: "B" },
          ],
        }),
    ).toThrow(RangeError);
  });

  it("keeps a command palette open when its command reopens it", () => {
    const p: CommandPalette = new CommandPalette({
      commands: [
        {
          id: "a",
          label: "A",
          run: () => {
            p.hide();
            p.show();
          },
        },
      ],
    });
    p.executeActive();
    expect(p.open).toBe(true);
  });

  it("reports the active tab index when its metadata changes during close", () => {
    const tabs: DockTabs = new DockTabs({
      tabs: [
        { id: "a", label: "A", closable: true },
        { id: "b", label: "B" },
      ],
      onChange: (id) => {
        if (id) tabs.setDirty(id, true);
      },
    });
    const seen: number[] = [];
    tabs.on("uivaluechange", (e) => seen.push(e.current));
    tabs.closeTab("a");
    expect(seen).toEqual([0]);
  });

  it("publishes nested tab selections in selection order", () => {
    const tabs: DockTabs = new DockTabs({
      tabs: ["a", "b", "c"].map((id) => ({ id, label: id })),
      onChange: (id) => {
        if (id === "b") tabs.select("c");
      },
    });
    const seen: number[] = [];
    tabs.on("uivaluechange", ({ current }) => seen.push(current));
    tabs.select("b");
    expect(seen).toEqual([1, 2]);
  });

  it("publishes a tab that closes in a selection listener after the selection", () => {
    const seen: (string | null)[] = [];
    const tabs: DockTabs = new DockTabs({
      tabs: ["a", "b", "c"].map((id) => ({ id, label: id, closable: true })),
      onChange: (id) => {
        seen.push(id);
        if (id === "b") tabs.closeTab("b");
      },
    });
    const moves: [number, number][] = [];
    tabs.on("uivaluechange", ({ previous, current }) =>
      moves.push([previous, current]),
    );
    tabs.select("b");
    expect(tabs.activeId).toBe("c");
    expect(seen).toEqual(["b", "c"]);
    expect(moves).toEqual([
      [0, 1],
      [1, 1],
    ]);
  });

  it("publishes nested property edits in edit order", () => {
    const grid: PropertyGrid = new PropertyGrid({
      properties: [
        { key: "x", label: "X", group: "g", type: "number", value: 0 },
      ],
      onChange: ({ current }) => {
        if (current === 20) grid.setValue("x", 10);
      },
    });
    const seen: number[] = [];
    grid.on("uivaluechange", ({ current }) => seen.push(current));
    grid.setValue("x", 20);
    expect(seen).toEqual([20, 10]);
  });

  it("keeps a context menu open when an action reopens it", () => {
    const menu: ContextMenu = new ContextMenu({
      items: menuItems,
      onSelect: () => menu.openAt(5, 5),
    });
    menu.openAt(0, 0);
    menu.activate("a");
    expect(menu.open).toBe(true);
  });

  it("ranks command prefixes above longer gapped matches", () => {
    const p = new CommandPalette({
      commands: [
        { id: "gap", label: "abcdefghijklm-n" },
        { id: "prefix", label: "abcdefghijklmn" + " tool" },
      ],
    });
    p.setQuery("abcdefghijklmn");
    expect(p.filteredCommands[0].id).toBe("prefix");
  });

  it("rejects non-finite toast timing and asset grid dimensions", () => {
    expect(() => new ToastHost({ maxVisible: NaN })).toThrow(RangeError);
    expect(() => new ToastHost({ defaultDuration: NaN })).toThrow(RangeError);
    const toasts = new ToastHost();
    expect(() => toasts.push({ message: "Toast", duration: NaN })).toThrow(
      RangeError,
    );
    for (const key of ["columns", "rowHeight", "viewportHeight"] as const) {
      expect(() => new AssetGrid({ [key]: NaN })).toThrow(RangeError);
    }
    const grid = new AssetGrid({
      items: [{ id: "a", name: "A", category: "c" }],
    });
    expect(() => grid.setScrollTop(NaN)).toThrow(RangeError);
    expect(() => grid.setColumns(NaN)).toThrow(RangeError);
    expect(grid.visibleRange().items.map((item) => item.id)).toEqual(["a"]);
  });
});
