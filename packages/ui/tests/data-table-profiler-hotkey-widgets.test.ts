import { describe, expect, it } from "vitest";
import { SceneKeyEvent } from "@fourjs/input";
import {
  DataTableWidget,
  FlameGraphWidget,
  HotkeyCheatsheetWidget,
  normalizeHotkeyChord,
  type DataTableChangeEvent,
  type FlameGraphChangeEvent,
  type FlameGraphSample,
  type HotkeyCheatsheetChangeEvent,
  type UIWidget,
} from "../src/index.js";

function makeKey(target: UIWidget, key: string): SceneKeyEvent {
  return new SceneKeyEvent({
    type: "keydown",
    key,
    code: key,
    repeat: false,
    modifiers: { alt: false, ctrl: false, meta: false, shift: false },
    target,
  });
}

const valueColumn = [{ id: "value", label: "Value", width: 70 }];

function numberTable(activate?: (value: number) => void) {
  return new DataTableWidget({
    columns: valueColumn,
    getRowId: (value: number) => String(value),
    getCellValue: (value) => value,
    onActivateRow: activate,
  });
}

it("activates the focused row by identity after sorting and filtering", () => {
  const activated: number[] = [];
  const table = numberTable((value) => activated.push(value));
  table.setRows([1, 2, 3]);
  table.emit("keydown", makeKey(table, "End"));
  table.setSort("value", "desc");
  table.emit("keydown", makeKey(table, "Enter"));
  expect(activated).toEqual([3]);
  expect(table.selectedRowIds).toEqual(["3"]);
  table.setFilter("1");
  table.emit("keydown", makeKey(table, "Enter"));
  expect(activated).toEqual([3]);
  table.setFilter("");
  table.emit("keydown", makeKey(table, "Enter"));
  expect(activated).toEqual([3, 3]);
});

it("activates rows with falsy scalar values", () => {
  const activated: number[] = [];
  const table = numberTable((value) => activated.push(value));
  table.setRows([0, 1]);
  table.emit("keydown", makeKey(table, "Enter"));
  expect(activated).toEqual([0]);
});

it("sorts mixed cell types consistently, including NaN", () => {
  const table = new DataTableWidget({
    columns: valueColumn,
    getRowId: (value: number | string | boolean) => String(value),
    getCellValue: (value) => value,
  });
  table.setSort("value");
  for (const rows of [
    [2, 10, "11", NaN, true, false],
    ["11", true, NaN, 10, false, 2],
  ]) {
    table.setRows(rows);
    expect(table.getProcessedRows()).toEqual([2, 10, NaN, "11", false, true]);
  }
});

it("validates row heights for table virtualization and flame graph layout", () => {
  const options = {
    columns: valueColumn,
    getRowId: String,
    getCellValue: (value: number) => value,
  };
  for (const rowHeight of [NaN, Infinity]) {
    expect
      .soft(() => new DataTableWidget({ ...options, rowHeight }))
      .toThrow(RangeError);
    expect.soft(() => new FlameGraphWidget({ rowHeight })).toThrow(RangeError);
  }
});

function span(
  id: string,
  startMs: number,
  durationMs: number,
  children?: FlameGraphSample[],
): FlameGraphSample {
  return { id, name: id, category: "work", startMs, durationMs, children };
}

it("uses clipped interval unions for flame graph self, category, and matched time", () => {
  const graph = new FlameGraphWidget();
  graph.setRootSamples([
    span("parent", 1, 10, [span("first", 0, 7), span("second", 3, 6)]),
  ]);
  expect(
    graph.getVisibleFrames().find((frame) => frame.id === "parent")?.selfMs,
  ).toBe(2);
  graph.setRootSamples([
    span("parent", 0, 10, [span("first", 0, 6), span("second", 2, 6)]),
    span("worker", 0, 10),
  ]);
  graph.setSearchQuery("work");
  expect(graph.getCategoryBreakdown().get("work")).toBe(10);
  expect(graph.getMatchedPercent()).toBe(100);
});

it("rejects duplicate flame graph IDs and keeps the loaded view", () => {
  const graph = new FlameGraphWidget();
  graph.setRootSamples([span("existing", 0, 2)]);
  graph.selectFrame("existing");
  const snapshot = graph.getSnapshot();
  expect(() =>
    graph.setRootSamples([span("x", 0, 1), span("x", 1, 1)]),
  ).toThrow(/duplicate/i);
  expect(graph.getSnapshot()).toEqual(snapshot);
  expect(graph.getVisibleFrames().map(({ id }) => id)).toEqual(["existing"]);
});

it("validates finite intervals and cycles before replacing the loaded flame graph", () => {
  const graph = new FlameGraphWidget();
  graph.setRootSamples([span("existing", 0, 2)]);
  graph.zoomTo("existing");
  const original = graph.getSnapshot();
  const visible = graph.getVisibleFrames();
  expect
    .soft(() =>
      graph.setRootSamples([span("bad", NaN, 1), span("valid", 0, 1)]),
    )
    .toThrow(RangeError);
  expect.soft(graph.getSnapshot()).toEqual(original);
  const children: FlameGraphSample[] = [];
  const cyclic = span("cycle", 0, 1, children);
  children.push(cyclic);
  expect.soft(() => graph.setRootSamples([cyclic])).toThrow(/cycle/i);
  expect(graph.getVisibleFrames()).toHaveLength(visible.length);
  expect(graph.getVisibleFrames()[0]).toEqual(visible[0]);
});

it("loads deeply nested flame graph traces without recursion", () => {
  let trace = span("leaf", 0, 1);
  for (let depth = 1; depth <= 50_000; depth++)
    trace = span(String(depth), 0, 1, [trace]);
  const graph = new FlameGraphWidget();
  graph.setRootSamples([trace]);
  expect(graph.maxDepth).toBe(50_000);
  graph.zoomTo("leaf");
  expect(graph.getVisibleFrames()).toHaveLength(1);
});

function shortcuts(ids: string[]) {
  return new HotkeyCheatsheetWidget({
    bindings: ids.map((id, index) => ({
      id,
      label: id,
      category: "Editing",
      keys: index === 0 ? "Ctrl+A" : "Ctrl+B",
    })),
  });
}

it("round-trips overrides whose IDs match object prototype properties", () => {
  const sheet = shortcuts(["__proto__"]);
  expect(sheet.rebind("__proto__", "Ctrl+F")).toBe(true);
  const json = JSON.stringify(sheet.exportOverrides());
  expect(json).toBe('{"__proto__":"Ctrl+F"}');
  sheet.resetAllBindings();
  sheet.importOverrides(JSON.parse(json));
  expect(sheet.getBinding("__proto__")?.keys).toBe("Ctrl+F");
});

it("validates the whole override batch before committing or notifying", () => {
  const sheet = shortcuts(["a", "b"]);
  const events: string[] = [];
  sheet.subscribe((event) => events.push(event.reason));
  expect(() =>
    sheet.importOverrides(JSON.parse('{"a":"Ctrl+F","b":42}')),
  ).toThrow(TypeError);
  expect(sheet.exportOverrides()).toEqual({});
  expect(events).toEqual([]);
  sheet.importOverrides({ a: "shift + s", b: "alt+b" });
  expect(sheet.exportOverrides()).toEqual({ a: "Shift+S", b: "Alt+B" });
  expect(events).toEqual(["rebind"]);
});

it("accepts only a single non-modifier key when rebinding or importing", () => {
  const sheet = shortcuts(["a", "b"]);
  expect(sheet.rebind("a", "Ctrl+A+B")).toBe(false);
  expect(sheet.rebind("a", "Ctrl+Shift")).toBe(false);
  expect(sheet.getBinding("a")?.keys).toBe("Ctrl+A");
  expect(() =>
    sheet.importOverrides({ a: "Ctrl+F", b: "Shift+F1+F2" }),
  ).toThrow(RangeError);
  expect(sheet.exportOverrides()).toEqual({});
  expect(sheet.rebind("a", "Ctrl++")).toBe(true);
});

describe("DataTableWidget", () => {
  interface AssetRow {
    readonly id: string;
    readonly name: string;
    readonly triangles: number;
    readonly kind: string;
  }

  it("sorts, filters, virtualizes, resizes columns, manages selection, and handles keyboard navigation", () => {
    const events: DataTableChangeEvent[] = [];
    const activated: string[] = [];
    const table = new DataTableWidget<AssetRow>({
      rowHeight: 24,
      columns: [
        { id: "name", label: "Name", width: 140, minWidth: 80, sortable: true },
        {
          id: "triangles",
          label: "Triangles",
          width: 100,
          align: "right",
          sortable: true,
        },
        { id: "kind", label: "Kind", width: 90, sortable: false },
      ],
      getRowId: (r) => r.id,
      getCellValue: (r, colId) =>
        colId === "name"
          ? r.name
          : colId === "triangles"
            ? r.triangles
            : r.kind,
      onChange: (e) => events.push(e),
      onActivateRow: (row) => activated.push(row.id),
    });

    table.setRows([
      { id: "b", name: "Crate", triangles: 120, kind: "mesh" },
      { id: "a", name: "Avatar", triangles: 4800, kind: "skinned" },
      { id: "c", name: "Terrain", triangles: 12000, kind: "mesh" },
      { id: "d", name: "Lamp", triangles: 300, kind: "light" },
    ]);
    expect(table.totalRowCount).toBe(4);
    expect(table.filteredRowCount).toBe(4);

    // Numeric ascending then descending sort + non-sortable column ignored
    table.toggleSort("triangles");
    expect(table.getProcessedRows().map((r) => r.id)).toEqual([
      "b",
      "d",
      "a",
      "c",
    ]);
    table.toggleSort("triangles");
    expect(table.getProcessedRows().map((r) => r.id)).toEqual([
      "c",
      "a",
      "d",
      "b",
    ]);
    table.toggleSort("triangles"); // clears sort
    expect(table.sortState).toBeNull();
    table.toggleSort("kind"); // sortable=false -> ignored
    expect(table.sortState).toBeNull();

    // String sort
    table.setSort("name", "asc");
    expect(table.getProcessedRows().map((r) => r.name)).toEqual([
      "Avatar",
      "Crate",
      "Lamp",
      "Terrain",
    ]);
    table.setSort("name", "desc");
    expect(table.getProcessedRows()[0].name).toBe("Terrain");

    // Filtering
    table.setFilter("mesh");
    expect(table.filteredRowCount).toBe(2);
    expect(table.filter).toBe("mesh");
    table.setFilter("");

    // Virtualization window
    const slice = table.getVisibleRows(24, 48);
    expect(slice.startIndex).toBe(1);
    expect(slice.rows.length).toBeGreaterThanOrEqual(2);
    expect(slice.totalHeight).toBe(4 * 24);

    // Column resizing clamped to minWidth
    table.resizeColumn("name", 40);
    expect(table.columns.find((c) => c.id === "name")?.width).toBe(80);
    table.resizeColumn("name", 200);
    expect(table.columns.find((c) => c.id === "name")?.width).toBe(200);
    table.resizeColumn("missing", 100);

    // Selection: single, additive, range, all, clear
    table.selectRow("c");
    expect(table.selectedRowIds).toEqual(["c"]);
    table.selectRow("a", true);
    expect(table.selectedRowIds).toEqual(["c", "a"]);
    table.selectRow("a", true); // toggle off in additive mode
    expect(table.selectedRowIds).toEqual(["c"]);
    table.selectRange("c", "b");
    expect(table.selectedRowIds).toEqual(["c", "d", "b"]);
    table.selectRange("c", "missing");
    table.clearSelection();
    table.clearSelection();
    expect(table.selectedRowIds).toEqual([]);
    table.selectAll();
    expect(table.selectedRowIds.length).toBe(4);
    table.selectRow("missing");

    // Keyboard navigation & activation
    table.clearSelection();
    for (const key of [
      "ArrowDown",
      "ArrowDown",
      "ArrowUp",
      "End",
      "Home",
      "Enter",
    ]) {
      table.emit("keydown", makeKey(table, key));
    }
    expect(activated).toEqual(["c"]);

    // Stale selection pruned on setRows + empty table visible slice
    table.setRows([{ id: "z", name: "Solo", triangles: 1, kind: "mesh" }]);
    expect(table.selectedRowIds).toEqual([]);
    table.setRows([]);
    expect(table.getVisibleRows(0, 100).rows).toEqual([]);

    // Subscription & layout
    const seen: string[] = [];
    const unsub = table.subscribe((e) => seen.push(e.reason));
    table.setSort(null);
    unsub();
    expect(seen).toEqual(["sort"]);
    table.layout();
    expect(table.measuredWidth).toBeGreaterThan(0);
    expect(events.length).toBeGreaterThan(5);
  });
});

describe("FlameGraphWidget", () => {
  it("flattens nested profiler spans, computes self/total time, zooms, searches, and summarizes categories", () => {
    const events: FlameGraphChangeEvent[] = [];
    const graph = new FlameGraphWidget({
      onChange: (e) => events.push(e),
    });

    graph.setRootSamples([
      {
        id: "frame",
        name: "Frame",
        category: "frame",
        startMs: 0,
        durationMs: 16,
        children: [
          {
            id: "phys",
            name: "PhysicsStep",
            category: "physics",
            startMs: 0,
            durationMs: 4,
          },
          {
            id: "render",
            name: "RenderPass",
            category: "render",
            startMs: 4,
            durationMs: 10,
            children: [
              {
                id: "shadow",
                name: "ShadowMap",
                category: "render",
                startMs: 4,
                durationMs: 3,
              },
              {
                id: "pbr",
                name: "PBRDraw",
                category: "render",
                startMs: 7,
                durationMs: 5,
              },
            ],
          },
        ],
      },
    ]);

    expect(graph.totalDurationMs).toBe(16);
    expect(graph.maxDepth).toBe(2);
    const frames = graph.getVisibleFrames();
    expect(frames.length).toBe(5);
    const frameNode = frames.find((f) => f.id === "frame")!;
    expect(frameNode.selfMs).toBeCloseTo(2, 5); // 16 - (4 + 10)
    const renderNode = frames.find((f) => f.id === "render")!;
    expect(renderNode.selfMs).toBeCloseTo(2, 5); // 10 - (3 + 5)
    expect(renderNode.percentOfTotal).toBeCloseTo(62.5, 4);

    // Category self-time breakdown
    const breakdown = graph.getCategoryBreakdown();
    expect(breakdown.get("render")).toBeCloseTo(10, 5); // 2 + 3 + 5
    expect(breakdown.get("physics")).toBeCloseTo(4, 5);
    expect(breakdown.get("frame")).toBeCloseTo(2, 5);

    // Search highlighting
    graph.setSearchQuery("shadow");
    expect(graph.searchQuery).toBe("shadow");
    const searched = graph.getVisibleFrames();
    expect(searched.filter((f) => f.matched).map((f) => f.id)).toEqual([
      "shadow",
    ]);
    expect(graph.getMatchedPercent()).toBeCloseTo((3 / 16) * 100, 4);

    // Zoom to subtree normalizes visible coordinates to [0, 1]
    graph.zoomTo("render");
    expect(graph.zoomedFrameId).toBe("render");
    const zoomed = graph.getVisibleFrames();
    const zoomedRender = zoomed.find((f) => f.id === "render")!;
    expect(zoomedRender.x0).toBeCloseTo(0, 5);
    expect(zoomedRender.x1).toBeCloseTo(1, 5);
    const zoomedShadow = zoomed.find((f) => f.id === "shadow")!;
    expect(zoomedShadow.x0).toBeCloseTo(0, 5);
    expect(zoomedShadow.x1).toBeCloseTo(0.3, 5);

    // Select, resetZoom, unknown IDs, empty graph
    graph.selectFrame("pbr");
    expect(graph.selectedFrameId).toBe("pbr");
    graph.selectFrame("missing");
    graph.zoomTo("missing");
    graph.resetZoom();
    expect(graph.zoomedFrameId).toBeNull();
    graph.resetZoom();

    const snap = graph.getSnapshot();
    expect(snap.selectedFrameId).toBe("pbr");
    const seen: string[] = [];
    const unsub = graph.subscribe((e) => seen.push(e.reason));
    graph.setSearchQuery("");
    unsub();
    expect(seen).toEqual(["search"]);

    graph.setRootSamples([]);
    expect(graph.totalDurationMs).toBe(0);
    expect(graph.getMatchedPercent()).toBe(0);
    expect(graph.selectedFrameId).toBeNull();

    graph.layout();
    expect(graph.measuredWidth).toBeGreaterThan(0);
    expect(events.length).toBeGreaterThan(4);
  });
});

describe("HotkeyCheatsheetWidget", () => {
  it("normalizes chords, rebinds editable shortcuts, detects conflicts, filters, and round-trips overrides", () => {
    expect(normalizeHotkeyChord("shift + ctrl + s")).toBe("Ctrl+Shift+S");
    expect(normalizeHotkeyChord("meta+alt+enter")).toBe("Alt+Meta+Enter");

    const events: HotkeyCheatsheetChangeEvent[] = [];
    const sheet = new HotkeyCheatsheetWidget({
      bindings: [
        {
          id: "file.save",
          category: "File",
          label: "Save Scene",
          keys: "ctrl+s",
        },
        {
          id: "edit.undo",
          category: "Edit",
          label: "Undo",
          keys: "ctrl+z",
        },
        {
          id: "view.wireframe",
          category: "Viewport",
          label: "Toggle Wireframe",
          keys: "shift+z",
          when: "viewportFocus",
        },
        {
          id: "sys.help",
          category: "Help",
          label: "Show Help",
          keys: "F1",
          editable: false,
        },
      ],
      onChange: (e) => events.push(e),
    });

    expect(sheet.detectConflicts()).toEqual([]);
    expect(sheet.categories).toEqual(["Edit", "File", "Help", "Viewport"]);

    // Rebinding to an existing chord in overlapping context creates a conflict
    expect(sheet.rebind("edit.undo", "S + CTRL")).toBe(true);
    expect(sheet.getBinding("edit.undo")?.keys).toBe("Ctrl+S");
    const conflicts = sheet.detectConflicts();
    expect(conflicts.length).toBe(1);
    expect(conflicts[0].keys).toBe("Ctrl+S");
    expect(conflicts[0].bindingIds).toEqual(["file.save", "edit.undo"]);

    // Non-editable or unknown binding cannot be rebound
    expect(sheet.rebind("sys.help", "F2")).toBe(false);
    expect(sheet.rebind("missing", "F2")).toBe(false);

    // Filter by query and category
    sheet.setFilter("wireframe");
    expect(sheet.filter).toBe("wireframe");
    expect(sheet.getFilteredBindings().map((b) => b.id)).toEqual([
      "view.wireframe",
    ]);
    sheet.setFilter("");
    sheet.setCategory("File");
    expect(sheet.activeCategory).toBe("File");
    expect(sheet.getFilteredBindings().map((b) => b.id)).toEqual(["file.save"]);
    sheet.setCategory(null);

    // Export / import custom overrides & reset
    const overrides = sheet.exportOverrides();
    expect(overrides).toEqual({ "edit.undo": "Ctrl+S" });
    sheet.resetBinding("edit.undo");
    expect(sheet.getBinding("edit.undo")?.keys).toBe("Ctrl+Z");
    expect(sheet.detectConflicts()).toEqual([]);
    sheet.importOverrides(overrides);
    expect(sheet.getBinding("edit.undo")?.keys).toBe("Ctrl+S");
    sheet.resetAllBindings();
    expect(sheet.exportOverrides()).toEqual({});

    const seen: string[] = [];
    const unsub = sheet.subscribe((e) => seen.push(e.reason));
    sheet.rebind("view.wireframe", "Alt+W");
    // Scoped conflict with global binding (same chord as global file.save)
    sheet.rebind("view.wireframe", "Ctrl+S");
    expect(
      sheet.detectConflicts().some((c) => c.when === "viewportFocus"),
    ).toBe(true);
    expect(sheet.getBinding("missing")).toBeNull();
    expect(sheet.resetBinding("sys.help")).toBe(false);
    sheet.resetAllBindings();
    sheet.resetAllBindings();
    unsub();
    expect(seen).toContain("rebind");

    sheet.layout();
    expect(sheet.measuredWidth).toBeGreaterThan(0);
    expect(events.length).toBeGreaterThan(4);
  });
});

describe("data table, flame graph and hotkey edge cases", () => {
  it("clamps the initial column width and rejects non-finite widths", () => {
    const columns = [{ id: "a", label: "A", width: 40, minWidth: 80 }];
    const options = {
      getRowId: (row: string) => row,
      getCellValue: (row: string) => row,
    };
    const table = new DataTableWidget<string>({ ...options, columns });
    expect(table.columns[0].width).toBe(80);
    expect(() => table.resizeColumn("a", Number.NaN)).toThrow(RangeError);
    expect(table.columns[0].width).toBe(80);
    expect(
      () =>
        new DataTableWidget<string>({
          ...options,
          columns: [{ id: "a", label: "A", width: Number.NaN }],
        }),
    ).toThrow(RangeError);

    // A key that bubbles from a child does not move the selection.
    table.setRows(["x", "y"]);
    const child = new FlameGraphWidget();
    table.emit(
      "keydown",
      new SceneKeyEvent({
        type: "keydown",
        key: "ArrowDown",
        code: "ArrowDown",
        modifiers: { alt: false, ctrl: false, meta: false, shift: false },
        target: child,
      }),
    );
    expect(table.selectedRowIds).toEqual([]);
  });

  it("shows only the zoomed frame and its descendants", () => {
    const sample = (
      id: string,
      startMs: number,
      durationMs: number,
      children: FlameGraphSample[] = [],
    ): FlameGraphSample => ({
      id,
      name: id,
      category: "c",
      startMs,
      durationMs,
      children,
    });
    const graph = new FlameGraphWidget();
    graph.setRootSamples([
      sample("root", 0, 10, [
        sample("left", 0, 6, [sample("leaf", 1, 2)]),
        sample("overlap", 2, 6),
      ]),
      sample("worker", 0, 10),
    ]);
    const visible = (): string[] => graph.getVisibleFrames().map((f) => f.id);
    graph.zoomTo("left");
    expect(visible()).toEqual(["left", "leaf"]);
    graph.zoomTo("worker");
    expect(visible()).toEqual(["worker"]);
    graph.resetZoom();
    expect(visible()).toEqual(["root", "left", "leaf", "overlap", "worker"]);
  });

  it("keeps the standard spelling of key names and the plus key", () => {
    for (const [chord, expected] of [
      ["ctrl+arrowup", "Ctrl+ArrowUp"],
      ["PAGEDOWN", "PageDown"],
      ["shift + ArrowLeft", "Shift+ArrowLeft"],
      ["escape", "Escape"],
      ["f12", "F12"],
      ["ctrl++", "Ctrl++"],
      ["Ctrl + +", "Ctrl++"],
      ["+", "+"],
      ["ctrl+", "Ctrl"],
    ]) {
      expect(normalizeHotkeyChord(chord), chord).toBe(expected);
      expect(normalizeHotkeyChord(expected), expected).toBe(expected);
    }
  });

  it("releases change listeners on dispose", () => {
    let calls = 0;
    const graph = new FlameGraphWidget({ onChange: () => calls++ });
    const keys = new HotkeyCheatsheetWidget({
      bindings: [],
      onChange: () => calls++,
    });
    graph.dispose();
    keys.dispose();
    graph.setSearchQuery("a");
    keys.setFilter("a");
    expect(calls).toBe(0);
  });
});

describe("DataTableWidget keyboard review fixes", () => {
  it("selects the first row on the first arrow key without a focus", () => {
    for (const key of ["ArrowDown", "ArrowUp"]) {
      const table = numberTable();
      table.setRows([1, 2, 3]);
      table.emit("keydown", makeKey(table, key));
      expect(table.selectedRowIds).toEqual(["1"]);
    }
  });

  it("takes keys when not interactive, and none when disabled", () => {
    const table = numberTable();
    table.setRows([1, 2, 3]);
    table.interactive = false;
    table.emit("keydown", makeKey(table, "End"));
    expect(table.selectedRowIds).toEqual(["3"]);
    table.disabled = true;
    table.emit("keydown", makeKey(table, "Home"));
    expect(table.selectedRowIds).toEqual(["3"]);
  });

  it("releases its key listener on disposal", () => {
    const table = numberTable();
    table.setRows([1, 2, 3]);
    table.dispose();
    table.emit("keydown", makeKey(table, "End"));
    expect(table.selectedRowIds).toEqual([]);
  });
});
