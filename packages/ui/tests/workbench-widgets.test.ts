import { describe, expect, it, vi } from "vitest";
import { SceneKeyEvent } from "@fourjs/input";
import {
  AssetGrid,
  BreadcrumbBar,
  ColorPicker,
  ContextMenu,
  DockTabs,
  MenuBar,
  Panel,
  PropertyGrid,
  StatusBar,
  ToastHost,
  Toolbar,
  type WorkbenchContextMenuItem,
  type PropertyDescriptor,
  type UIWidget,
} from "../src/index.js";

interface KeyModifiers {
  alt?: boolean;
  ctrl?: boolean;
  shift?: boolean;
}

function keyEvent(target: UIWidget, key: string, extra: KeyModifiers = {}) {
  return new SceneKeyEvent({
    type: "keydown",
    target,
    key,
    code: key === " " ? "Space" : key,
    modifiers: {
      alt: extra.alt ?? false,
      ctrl: extra.ctrl ?? false,
      meta: false,
      shift: extra.shift ?? false,
    },
  });
}

function dispatchKey(widget: UIWidget, key: string, extra?: KeyModifiers) {
  const event = keyEvent(widget, key, extra);
  widget.emit("keydown", event);
  return event;
}

describe("workbench widget interaction", () => {
  it("stops publishing when a color value listener disposes the picker", () => {
    const onColorChange = vi.fn();
    const picker = new ColorPicker({ onColorChange });
    const onValueChange = vi.fn(() => picker.dispose());
    picker.on("uivaluechange", onValueChange);
    picker.setHex("#000000");
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(picker.disposed).toBe(true);
    expect(onColorChange).not.toHaveBeenCalled();
  });

  it.each<[string, () => { widget: UIWidget; activate: () => boolean }]>([
    [
      "Toolbar",
      () => {
        const widget = new Toolbar({
          items: [{ id: "tool", label: "Tool" }],
          onActivate: () => widget.dispose(),
        });
        return { widget, activate: () => widget.activate("tool") };
      },
    ],
    [
      "ToastHost",
      () => {
        const widget = new ToastHost({ onAction: () => widget.dispose() });
        const id = widget.push({ message: "Saved", actionLabel: "Undo" });
        return { widget, activate: () => widget.triggerAction(id) };
      },
    ],
    [
      "AssetGrid",
      () => {
        const widget = new AssetGrid({
          items: [{ id: "box", name: "Box", category: "model" }],
          onActivate: () => widget.dispose(),
        });
        return { widget, activate: () => widget.activateFocused() };
      },
    ],
    [
      "ContextMenu",
      () => {
        const widget = new ContextMenu({
          items: [{ id: "copy", label: "Copy", type: "action" }],
          onSelect: () => widget.dispose(),
        });
        widget.openAt(0, 0);
        return { widget, activate: () => widget.activate("copy") };
      },
    ],
    [
      "MenuBar",
      () => {
        const widget = new MenuBar({
          menus: [
            {
              id: "file",
              label: "File",
              items: [{ id: "save", label: "Save" }],
            },
          ],
          onAction: () => widget.dispose(),
        });
        return { widget, activate: () => widget.triggerItem("file", "save") };
      },
    ],
    [
      "StatusBar",
      () => {
        const widget = new StatusBar({
          items: [{ id: "help", text: "Help", clickable: true }],
          onActivate: () => widget.dispose(),
        });
        return { widget, activate: () => widget.activateItem("help") };
      },
    ],
    [
      "BreadcrumbBar",
      () => {
        const widget = new BreadcrumbBar({
          segments: [{ id: "scene", label: "Scene" }],
          onSelect: () => widget.dispose(),
        });
        return { widget, activate: () => widget.select("scene") };
      },
    ],
  ])(
    "does not emit uiactivate when the %s callback disposes the widget",
    (_name, create) => {
      const { widget, activate } = create();
      const events: string[] = [];
      widget.on("uiactivate", () => {
        events.push("uiactivate");
      });
      expect(activate()).toBe(true);
      expect(widget.disposed).toBe(true);
      expect(events).toEqual([]);
    },
  );

  it("reports the active index of each nested close at the time it changed", () => {
    const changes: number[][] = [];
    const tabs = new DockTabs({
      tabs: ["a", "b", "c"].map((id) => ({ id, label: id, closable: true })),
      onChange: (id) => {
        if (id === "b") tabs.closeTab(id);
      },
    });
    tabs.on("uivaluechange", ({ previous, current }) =>
      changes.push([previous, current]),
    );
    tabs.closeTab("a");
    expect(tabs.activeId).toBe("c");
    expect(changes).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });

  it.each(["select", "closeTab"] as const)(
    "stops publishing when a dock tab %s callback disposes the widget",
    (method) => {
      const onValueChange = vi.fn();
      const tabs = new DockTabs({
        tabs: [
          { id: "a", label: "A", closable: true },
          { id: "b", label: "B" },
        ],
        onChange: () => tabs.dispose(),
      });
      tabs.on("uivaluechange", onValueChange);
      tabs[method](method === "select" ? "b" : "a");
      expect(tabs.disposed).toBe(true);
      expect(onValueChange).not.toHaveBeenCalled();
    },
  );

  it("stops publishing when a property change callback disposes the widget", () => {
    const onValueChange = vi.fn();
    const grid = new PropertyGrid({
      properties: [
        { key: "x", label: "X", group: "G", type: "number", value: 1 },
      ],
      onChange: () => grid.dispose(),
    });
    grid.on("uivaluechange", onValueChange);
    grid.setValue("x", 2);
    expect(grid.disposed).toBe(true);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("moves retained keyboard focus to an open menu and clears it on close", () => {
    const root = new Panel();
    const tabs = new DockTabs();
    const menu = new ContextMenu({
      items: [{ id: "copy", label: "Copy", type: "action" }],
    });
    root.add(tabs, menu);
    tabs.focus();
    expect(tabs.focused).toBe(true);

    menu.openAt(4, 8);
    expect(menu.focused).toBe(true);
    expect(tabs.focused).toBe(false);
    menu.close();
    expect(menu.focused).toBe(false);
  });

  it("announces the first tab added to an empty dock", () => {
    const onChange = vi.fn();
    const tabs = new DockTabs({ onChange });
    const onValueChange = vi.fn();
    tabs.on("uivaluechange", onValueChange);

    tabs.addTab({ id: "scene", label: "Scene" });
    tabs.addTab({ id: "assets", label: "Assets" });

    expect(onChange).toHaveBeenCalledExactlyOnceWith("scene");
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith({
      widget: tabs,
      previous: -1,
      current: 0,
    });
    tabs.dispose();
  });

  it("keeps a closed context menu hidden and refuses activation", () => {
    const onSelect = vi.fn();
    const menu = new ContextMenu({
      items: [
        { id: "run", label: "Run", type: "action" },
        {
          id: "more",
          label: "More",
          type: "submenu",
          children: [{ id: "child", label: "Child", type: "action" }],
        },
      ],
      onSelect,
    });

    expect(menu.visible).toBe(false);
    expect(menu.activate("run")).toBe(false);
    expect(menu.openSubmenu("more")).toBe(false);
    menu.openAt(0, 0);
    expect(menu.visible).toBe(true);
    expect(menu.openSubmenu("more")).toBe(true);
    expect(menu.close()).toBe(true);
    expect(menu.visible).toBe(false);
    expect(menu.activate("run")).toBe(false);
    expect(onSelect).not.toHaveBeenCalled();
    menu.dispose();
  });

  it("ignores keyboard actions on disabled widgets", () => {
    const tabs = new DockTabs({
      disabled: true,
      tabs: [{ id: "scene", label: "Scene", closable: true }],
    });
    const onSelect = vi.fn();
    const menu = new ContextMenu({
      disabled: true,
      items: [{ id: "run", label: "Run", type: "action" }],
      onSelect,
    });
    menu.openAt(0, 0);
    const grid = new PropertyGrid({
      disabled: true,
      properties: [
        { key: "n", label: "N", group: "G", type: "number", value: 1 },
      ],
    });

    expect(dispatchKey(tabs, "Delete").defaultPrevented).toBe(false);
    expect(dispatchKey(menu, "Enter").defaultPrevented).toBe(false);
    expect(dispatchKey(grid, "ArrowRight").defaultPrevented).toBe(false);
    expect(tabs.activeId).toBe("scene");
    expect(onSelect).not.toHaveBeenCalled();
    expect(grid.getValue("n")).toBe(1);
    for (const widget of [tabs, menu, grid]) widget.dispose();
  });

  it("consumes handled keys without consuming unrelated keys", () => {
    const tabs = new DockTabs({ tabs: [{ id: "scene", label: "Scene" }] });
    const menu = new ContextMenu({
      items: [{ id: "run", label: "Run", type: "action" }],
    });
    menu.openAt(0, 0);
    const grid = new PropertyGrid({
      properties: [
        { key: "n", label: "N", group: "G", type: "number", value: 1 },
      ],
    });

    expect(dispatchKey(tabs, "Home").defaultPrevented).toBe(true);
    expect(dispatchKey(menu, "ArrowDown").defaultPrevented).toBe(true);
    expect(dispatchKey(grid, "ArrowRight").defaultPrevented).toBe(true);
    for (const widget of [tabs, menu, grid]) {
      expect(dispatchKey(widget, "Tab").defaultPrevented).toBe(false);
      widget.dispose();
    }
  });

  it.each([{ min: Infinity }, { max: -Infinity }])(
    "rejects bounds that force an infinite property value",
    (bounds) => {
      expect(
        () =>
          new PropertyGrid({
            properties: [
              {
                key: "n",
                label: "N",
                group: "G",
                type: "number",
                value: 1,
                ...bounds,
              },
            ],
          }),
      ).toThrow(RangeError);
    },
  );
});

describe("DockTabs", () => {
  it("manages tabs, selection, pinning, dirty state, closing, and reordering", () => {
    const tabs = new DockTabs({
      tabs: [
        { id: "scene", label: "Scene", pinned: true },
        { id: "material", label: "Material", closable: true },
        { id: "script", label: "Script", closable: true, dirty: true },
      ],
      activeId: "material",
    });

    expect(tabs.activeId).toBe("material");
    expect(tabs.activeTab?.label).toBe("Material");
    expect(tabs.tabs.map((t) => t.id)).toEqual(["scene", "material", "script"]);

    const changes: unknown[] = [];
    tabs.on("uivaluechange", (e) => changes.push(e));

    // Selecting active or unknown tab is a no-op
    expect(tabs.select("material")).toBe(false);
    expect(tabs.select("missing")).toBe(false);
    expect(tabs.select("script")).toBe(true);
    expect(tabs.activeId).toBe("script");
    expect(changes).toHaveLength(1);

    // Dirty flag updates
    expect(tabs.setDirty("script", false)).toBe(true);
    expect(tabs.setDirty("script", false)).toBe(false);
    expect(tabs.setDirty("missing", true)).toBe(false);
    expect(tabs.activeTab?.dirty).toBe(false);

    // Add duplicate throws; add pinned inserts at pinned boundary
    expect(() => tabs.addTab({ id: "scene", label: "Dup" })).toThrow();
    tabs.addTab({ id: "pinned2", label: "Outliner", pinned: true });
    expect(tabs.tabs.map((t) => t.id)).toEqual([
      "scene",
      "pinned2",
      "material",
      "script",
    ]);

    // Closing pinned tab returns false; closing unknown returns false
    expect(tabs.closeTab("scene")).toBe(false);
    expect(tabs.closeTab("missing")).toBe(false);

    // Reordering respects pinned partition
    expect(tabs.moveTab("scene", 3)).toBe(true);
    expect(tabs.tabs.map((t) => t.id)).toEqual([
      "pinned2",
      "scene",
      "material",
      "script",
    ]);
    expect(tabs.moveTab("script", 0)).toBe(true);
    expect(tabs.tabs.map((t) => t.id)).toEqual([
      "pinned2",
      "scene",
      "script",
      "material",
    ]);
    expect(tabs.moveTab("script", 2)).toBe(false);
    expect(tabs.moveTab("missing", 0)).toBe(false);

    // Close active closable tab falls back to neighbor
    expect(tabs.closeTab("script")).toBe(true);
    expect(tabs.activeId).toBe("material");
    // Close non-active closable tab keeps active tab
    tabs.addTab({ id: "shader", label: "Shader", closable: true });
    expect(tabs.closeTab("shader")).toBe(true);
    expect(tabs.activeId).toBe("material");
    // Close last closable tab switches to pinned neighbor
    expect(tabs.closeTab("material")).toBe(true);
    expect(tabs.activeId).toBe("scene");

    // Empty tabs construction and adding first tab selects it
    const empty = new DockTabs();
    expect(empty.activeId).toBeNull();
    expect(empty.activeTab).toBeNull();
    empty.addTab({ id: "only", label: "Only", closable: true });
    expect(empty.activeId).toBe("only");
    expect(empty.closeTab("only")).toBe(true);
    expect(empty.activeId).toBeNull();
    tabs.dispose();
    empty.dispose();
  });

  it("supports keyboard navigation, Alt+Arrow reordering, and Delete closing", () => {
    const tabs = new DockTabs({
      tabs: [
        { id: "a", label: "A", closable: true },
        { id: "b", label: "B", closable: true },
        { id: "c", label: "C", closable: false },
      ],
    });
    expect(tabs.activeId).toBe("a");

    dispatchKey(tabs, "ArrowRight");
    expect(tabs.activeId).toBe("b");
    dispatchKey(tabs, "End");
    expect(tabs.activeId).toBe("c");
    dispatchKey(tabs, "Home");
    expect(tabs.activeId).toBe("a");
    dispatchKey(tabs, "ArrowLeft");
    expect(tabs.activeId).toBe("c");

    // Alt+ArrowLeft moves active tab left
    dispatchKey(tabs, "ArrowLeft", { alt: true });
    expect(tabs.tabs.map((t) => t.id)).toEqual(["a", "c", "b"]);
    dispatchKey(tabs, "ArrowRight", { alt: true });
    expect(tabs.tabs.map((t) => t.id)).toEqual(["a", "b", "c"]);

    // Delete ignores non-closable tab and closes closable tab
    dispatchKey(tabs, "Delete");
    expect(tabs.tabs).toHaveLength(3);
    tabs.select("b");
    dispatchKey(tabs, "Delete");
    expect(tabs.tabs.map((t) => t.id)).toEqual(["a", "c"]);

    // Disabled or empty tabs ignore keys
    tabs.enabled = false;
    dispatchKey(tabs, "ArrowRight");
    expect(tabs.activeId).toBe("c");
    const empty = new DockTabs();
    dispatchKey(empty, "ArrowRight");
    expect(empty.activeId).toBeNull();
    tabs.dispose();
    empty.dispose();
  });
});

describe("DockTabs state", () => {
  it("returns snapshots and renames through setLabel", () => {
    const tabs = new DockTabs({ tabs: [{ id: "a", label: "A" }] });
    const added = tabs.addTab({ id: "b", label: "B", closable: true });
    for (const tab of [added, tabs.activeTab, ...tabs.tabs]) {
      Object.assign(tab as object, { label: "changed", pinned: true });
    }
    expect(tabs.tabs.map((t) => [t.label, t.pinned])).toEqual([
      ["A", false],
      ["B", false],
    ]);

    expect(tabs.setLabel("a", "Renamed")).toBe(true);
    expect(tabs.setLabel("a", "Renamed")).toBe(false);
    expect(tabs.setLabel("missing", "X")).toBe(false);
    expect(tabs.activeTab?.label).toBe("Renamed");

    expect(tabs.moveTab("b", Number.NaN)).toBe(false);
    expect(tabs.tabs.map((t) => t.id)).toEqual(["a", "b"]);
    tabs.dispose();
  });
});

describe("keys that bubble from a child control", () => {
  it("do not change the widget", () => {
    const tabs = new DockTabs({
      tabs: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ],
    });
    const menu = new ContextMenu({
      items: [
        { id: "a", label: "A", type: "action" },
        { id: "b", label: "B", type: "action" },
      ],
    });
    menu.openAt(0, 0);
    const grid = new PropertyGrid({
      properties: [
        { key: "n", label: "N", group: "G", type: "number", value: 1 },
      ],
    });
    for (const widget of [tabs, menu, grid]) {
      const child = new DockTabs();
      widget.emit("keydown", keyEvent(child, "ArrowRight"));
      widget.emit("keydown", keyEvent(child, "ArrowDown"));
      child.dispose();
    }
    expect(tabs.activeId).toBe("a");
    expect(menu.highlightedId).toBe("a");
    expect(grid.getValue("n")).toBe(1);
    for (const widget of [tabs, menu, grid]) widget.dispose();
  });
});

describe("ContextMenu", () => {
  const sampleItems = (): WorkbenchContextMenuItem[] => [
    { id: "cut", label: "Cut", type: "action", shortcut: "Ctrl+X" },
    { id: "sep1", label: "", type: "separator" },
    { id: "disabled", label: "Disabled", type: "action", disabled: true },
    { id: "grid", label: "Show Grid", type: "checkbox", checked: false },
    { id: "lit", label: "Lit", type: "radio", group: "shading", checked: true },
    {
      id: "wire",
      label: "Wireframe",
      type: "radio",
      group: "shading",
      checked: false,
    },
    {
      id: "add",
      label: "Add Mesh",
      type: "submenu",
      children: [
        { id: "box", label: "Box", type: "action" },
        { id: "sphere", label: "Sphere", type: "action" },
      ],
    },
  ];

  it("opens with bounds clamping, toggles checkbox/radio, navigates submenus, and closes", () => {
    const onSelect = vi.fn();
    const menu = new ContextMenu({
      items: sampleItems(),
      width: 180,
      height: 160,
      onSelect,
    });

    expect(menu.open).toBe(false);
    expect(menu.highlightedId).toBeNull();

    // Open clamped to viewport bounds
    menu.openAt(950, 750, { width: 1000, height: 800 });
    expect(menu.open).toBe(true);
    expect(menu.anchorX).toBe(820);
    expect(menu.anchorY).toBe(640);
    expect(menu.highlightedId).toBe("cut");

    // Open without bounds uses raw coords
    menu.openAt(40, 50);
    expect(menu.anchorX).toBe(40);
    expect(menu.anchorY).toBe(50);

    // Activate checkbox toggles checked and stays open
    expect(menu.activate("grid")).toBe(true);
    expect(menu.findItem("grid")?.checked).toBe(true);
    expect(menu.findItem("sphere")?.label).toBe("Sphere");
    expect(menu.findItem("nope")).toBeNull();
    expect(menu.open).toBe(true);

    // Activate radio switches exclusive checked within group
    expect(menu.activate("wire")).toBe(true);
    expect(menu.findItem("wire")?.checked).toBe(true);
    expect(menu.findItem("lit")?.checked).toBe(false);

    // Disabled/separator/unknown activations return false
    expect(menu.activate("disabled")).toBe(false);
    expect(menu.activate("sep1")).toBe(false);
    expect(menu.activate("missing")).toBe(false);

    // Open submenu via activate or openSubmenu, then activate child action closes menu
    expect(menu.activate("add")).toBe(true);
    expect(menu.submenuDepth).toBe(1);
    expect(menu.visibleItems.map((i) => i.id)).toEqual(["box", "sphere"]);
    expect(menu.closeSubmenu()).toBe(true);
    expect(menu.submenuDepth).toBe(0);
    expect(menu.closeSubmenu()).toBe(false);

    expect(menu.openSubmenu("add")).toBe(true);
    expect(menu.openSubmenu("cut")).toBe(false);
    expect(menu.activate("sphere")).toBe(true);
    expect(menu.open).toBe(false);
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ id: "sphere" }),
    );
    expect(menu.close()).toBe(false);
    menu.dispose();
  });

  it("handles full keyboard navigation including submenus and Escape", () => {
    const activated: string[] = [];
    const menu = new ContextMenu({
      items: sampleItems(),
      onSelect: (e) => activated.push(e.id),
    });
    const uiActivate = vi.fn();
    menu.on("uiactivate", uiActivate);

    // Keys ignored when closed
    dispatchKey(menu, "ArrowDown");
    expect(menu.highlightedId).toBeNull();

    menu.openAt(10, 10);
    expect(menu.highlightedId).toBe("cut");

    // ArrowDown skips separator and disabled item
    dispatchKey(menu, "ArrowDown");
    expect(menu.highlightedId).toBe("grid");
    dispatchKey(menu, "End");
    expect(menu.highlightedId).toBe("add");
    dispatchKey(menu, "Home");
    expect(menu.highlightedId).toBe("cut");
    dispatchKey(menu, "ArrowUp");
    expect(menu.highlightedId).toBe("add");

    // ArrowRight opens submenu; ArrowLeft closes submenu; Escape closes menu
    dispatchKey(menu, "ArrowRight");
    expect(menu.submenuDepth).toBe(1);
    expect(menu.highlightedId).toBe("box");
    dispatchKey(menu, "ArrowDown");
    expect(menu.highlightedId).toBe("sphere");
    dispatchKey(menu, "ArrowLeft");
    expect(menu.submenuDepth).toBe(0);
    dispatchKey(menu, "ArrowRight");
    dispatchKey(menu, "Enter");
    expect(activated).toEqual(["box"]);
    expect(uiActivate).toHaveBeenCalledTimes(1);
    expect(uiActivate).toHaveBeenCalledWith(
      expect.objectContaining({ source: "keyboard" }),
    );
    expect(menu.open).toBe(false);

    // Escape closes submenu first, then closes root menu
    menu.openAt(0, 0);
    menu.openSubmenu("add");
    dispatchKey(menu, "Escape");
    expect(menu.submenuDepth).toBe(0);
    expect(menu.open).toBe(true);
    dispatchKey(menu, "Escape");
    expect(menu.open).toBe(false);

    // Menu with only separators handles open cleanly
    const sepOnly = new ContextMenu({
      items: [{ id: "s", label: "", type: "separator" }],
    });
    sepOnly.openAt(0, 0);
    expect(sepOnly.highlightedId).toBeNull();
    dispatchKey(sepOnly, "ArrowDown");
    dispatchKey(sepOnly, "Enter");
    sepOnly.dispose();
    menu.dispose();
  });
});

describe("PropertyGrid", () => {
  const sampleDescriptors = (): PropertyDescriptor[] => [
    {
      key: "transform.x",
      label: "Position X",
      group: "Transform",
      type: "number",
      value: 0,
      min: -10,
      max: 10,
      step: 0.5,
    },
    {
      key: "material.name",
      label: "Name",
      group: "Material",
      type: "string",
      value: "Hero",
    },
    {
      key: "material.wireframe",
      label: "Wireframe",
      group: "Material",
      type: "boolean",
      value: false,
    },
    {
      key: "material.side",
      label: "Side",
      group: "Material",
      type: "select",
      value: "front",
      options: ["front", "back", "double"],
    },
    {
      key: "material.color",
      label: "Albedo",
      group: "Material",
      type: "color",
      value: "#ffffff",
    },
    {
      key: "meta.uuid",
      label: "UUID",
      group: "Meta",
      type: "readonly",
      value: "abc-123",
    },
  ];

  it("validates typed values, tracks modified state, filters, groups, and resets", () => {
    const changes: unknown[] = [];
    const numericEvents: unknown[] = [];
    const grid = new PropertyGrid({
      properties: sampleDescriptors(),
      onChange: (e) => changes.push(e),
    });
    grid.on("uivaluechange", (e) => numericEvents.push(e));

    expect(grid.groups).toEqual(["Transform", "Material", "Meta"]);
    expect(grid.visibleProperties).toHaveLength(6);

    // Number clamping and NaN rejection
    expect(grid.setValue("transform.x", 25)).toBe(true);
    expect(grid.getValue("transform.x")).toBe(10);
    expect(grid.isModified("transform.x")).toBe(true);
    expect(grid.setValue("transform.x", Number.NaN)).toBe(false);
    expect(grid.setValue("transform.x", 10)).toBe(false);
    expect(numericEvents).toHaveLength(1);

    // String, boolean, select, color, readonly (plus wrong-type rejections)
    expect(grid.setValue("material.name", "Rock")).toBe(true);
    expect(grid.setValue("material.name", 123)).toBe(false);
    expect(grid.setValue("material.wireframe", true)).toBe(true);
    expect(grid.setValue("material.wireframe", "yes")).toBe(false);
    expect(grid.setValue("material.side", "double")).toBe(true);
    expect(grid.setValue("material.side", "invalid")).toBe(false);
    expect(grid.setValue("material.color", "#336699")).toBe(true);
    expect(grid.setValue("meta.uuid", "hack")).toBe(false);
    expect(grid.setValue("missing", 1)).toBe(false);
    expect(grid.getValue("missing")).toBeUndefined();
    expect(grid.isModified("missing")).toBe(false);
    expect(changes).toHaveLength(5);

    // Collapsing groups hides their properties
    expect(grid.isGroupCollapsed("Material")).toBe(false);
    grid.toggleGroup("Material");
    expect(grid.isGroupCollapsed("Material")).toBe(true);
    expect(grid.visibleProperties.map((p) => p.key)).toEqual([
      "transform.x",
      "meta.uuid",
    ]);
    grid.toggleGroup("Material");
    expect(grid.isGroupCollapsed("Material")).toBe(false);

    // Search filter matches label, key, and group case-insensitively
    grid.setFilter("albedo");
    expect(grid.filter).toBe("albedo");
    expect(grid.visibleProperties.map((p) => p.key)).toEqual([
      "material.color",
    ]);
    grid.setFilter("");
    expect(grid.visibleProperties).toHaveLength(6);

    // Reset individual property and resetAll
    expect(grid.resetProperty("transform.x")).toBe(true);
    expect(grid.resetProperty("transform.x")).toBe(false);
    expect(grid.resetProperty("missing")).toBe(false);
    expect(grid.isModified("transform.x")).toBe(false);
    expect(grid.resetAll()).toBe(4);
    expect(grid.resetAll()).toBe(0);
    grid.dispose();
  });

  it("validates and normalizes initial descriptors", () => {
    const row = (extra: Partial<PropertyDescriptor>): PropertyDescriptor => ({
      key: "k",
      label: "K",
      group: "G",
      type: "number",
      value: 1,
      ...extra,
    });
    const invalid: [string, Partial<PropertyDescriptor>][] = [
      ["a string number", { value: "1" }],
      ["NaN", { value: Number.NaN }],
      ["inverted bounds", { min: 2, max: 1 }],
      ["a NaN bound", { min: Number.NaN }],
      ["a zero step", { step: 0 }],
      ["an infinite step", { step: Infinity }],
      ["a string boolean", { type: "boolean", value: "true" }],
      ["a numeric color", { type: "color", value: 0xffffff }],
      ["an unlisted option", { type: "select", value: "c", options: ["a"] }],
      ["a select without options", { type: "select", value: "a" }],
    ];
    for (const [name, extra] of invalid) {
      expect(
        () => new PropertyGrid({ properties: [row(extra)] }),
        name,
      ).toThrow(RangeError);
    }
    expect(() => new PropertyGrid({ properties: [row({}), row({})] })).toThrow(
      /duplicate property key "k"/,
    );

    const grid = new PropertyGrid({
      properties: [row({ value: 9, min: 0, max: 5 })],
    });
    expect(grid.getValue("k")).toBe(5);
    expect(grid.isModified("k")).toBe(false);
    grid.setValue("k", 2);
    expect(grid.resetProperty("k")).toBe(true);
    expect(grid.getValue("k")).toBe(5);
    grid.dispose();
  });

  it("isolates its rows from the input and from visibleProperties", () => {
    const options = ["front", "back"];
    const grid = new PropertyGrid({
      properties: [
        {
          key: "side",
          label: "Side",
          group: "G",
          type: "select",
          value: "front",
          options,
        },
      ],
    });
    options.push("other");
    expect(grid.setValue("side", "other")).toBe(false);

    const [snapshot] = grid.visibleProperties;
    Object.assign(snapshot, { value: "back" });
    expect(Object.isFrozen(snapshot.options)).toBe(true);
    expect(grid.getValue("side")).toBe("front");
    expect(grid.isModified("side")).toBe(false);
    grid.dispose();
  });

  it("keeps the selection on a visible row", () => {
    const grid = new PropertyGrid({ properties: sampleDescriptors() });
    expect(grid.selectedKey).toBe("transform.x");

    grid.setFilter("wireframe");
    expect(grid.selectedKey).toBe("material.wireframe");
    dispatchKey(grid, "Enter");
    expect(grid.getValue("material.wireframe")).toBe(true);

    grid.setFilter("no such row");
    expect(grid.selectedKey).toBeNull();
    dispatchKey(grid, "Enter");

    grid.setFilter("");
    expect(grid.selectedKey).toBe("transform.x");
    grid.toggleGroup("Transform");
    expect(grid.selectedKey).toBe("material.name");
    grid.toggleGroup("Transform");
    expect(grid.selectedKey).toBe("material.name");
    grid.dispose();
  });

  it("supports keyboard row traversal and inline value stepping", () => {
    const grid = new PropertyGrid({ properties: sampleDescriptors() });
    expect(grid.selectedKey).toBe("transform.x");

    // ArrowRight/ArrowLeft step numeric rows
    dispatchKey(grid, "ArrowRight");
    expect(grid.getValue("transform.x")).toBe(0.5);
    dispatchKey(grid, "ArrowLeft");
    expect(grid.getValue("transform.x")).toBe(0);

    // ArrowDown/End/Home/ArrowUp navigate rows
    dispatchKey(grid, "ArrowDown");
    dispatchKey(grid, "ArrowDown");
    expect(grid.selectedKey).toBe("material.wireframe");
    dispatchKey(grid, " ");
    expect(grid.getValue("material.wireframe")).toBe(true);

    dispatchKey(grid, "ArrowDown");
    expect(grid.selectedKey).toBe("material.side");
    dispatchKey(grid, "Enter");
    expect(grid.getValue("material.side")).toBe("back");
    dispatchKey(grid, "ArrowLeft");
    expect(grid.getValue("material.side")).toBe("front");

    dispatchKey(grid, "End");
    expect(grid.selectedKey).toBe("meta.uuid");
    dispatchKey(grid, "Home");
    expect(grid.selectedKey).toBe("transform.x");
    dispatchKey(grid, "ArrowUp");
    expect(grid.selectedKey).toBe("meta.uuid");

    // Disabled or empty grid ignores keys
    grid.enabled = false;
    dispatchKey(grid, "ArrowDown");
    expect(grid.selectedKey).toBe("meta.uuid");
    const empty = new PropertyGrid();
    expect(empty.selectedKey).toBeNull();
    dispatchKey(empty, "ArrowDown");
    expect(empty.selectedKey).toBeNull();
    grid.dispose();
    empty.dispose();
  });
});
