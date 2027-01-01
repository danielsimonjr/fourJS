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
