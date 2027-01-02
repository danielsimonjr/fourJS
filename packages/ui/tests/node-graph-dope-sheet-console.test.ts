import { describe, expect, it, vi } from "vitest";
import {
  SceneKeyEvent,
  buildPropagationPath,
  dispatchKeyEvent,
  type KeyModifiers,
} from "@fourjs/input";
import type { Node } from "@fourjs/scene";

import {
  KeyframeDopeSheet,
  LogConsoleWidget,
  NodeGraphWidget,
  type LogLevel,
} from "../src/index.js";

function pressKey(
  target: Node,
  key: string,
  modifiers?: Partial<KeyModifiers>,
): void {
  const event = new SceneKeyEvent({
    type: "keydown",
    key,
    code: key,
    modifiers,
    target,
  });
  dispatchKeyEvent(event, buildPropagationPath(target));
}

describe("NodeGraphWidget", () => {
  it("creates nodes, validates typed DAG connections, rejects cycles, and computes topological order", () => {
    const changes = vi.fn();
    const graph = new NodeGraphWidget({
      snapToGrid: 10,
      onChange: changes,
    });
    graph.layout();
    expect(graph.measuredWidth).toBe(480);
    expect(graph.measuredHeight).toBe(320);

    const a = graph.addNode({
      id: "a",
      title: "Texture",
      kind: "sampler",
      x: 14,
      y: 26,
      data: { gain: 0.5 },
      outputs: [
        { id: "rgb", label: "RGB", direction: "output", dataType: "vec3" },
      ],
    });
    const b = graph.addNode({
      id: "b",
      title: "Multiply",
      kind: "math",
      x: 200,
      y: 40,
      inputs: [
        { id: "in1", label: "A", direction: "input", dataType: "vec3" },
        { id: "in2", label: "B", direction: "input", dataType: "float" },
        {
          id: "mix",
          label: "Mix",
          direction: "input",
          dataType: "any",
          multiple: true,
        },
      ],
      outputs: [
        { id: "out", label: "Out", direction: "output", dataType: "vec3" },
      ],
    });
    const c = graph.addNode({
      id: "c",
      title: "Output",
      kind: "surface",
      x: 400,
      y: 40,
      inputs: [
        { id: "base", label: "Base", direction: "input", dataType: "vec3" },
      ],
      outputs: [
        { id: "loop", label: "Loop", direction: "output", dataType: "vec3" },
      ],
    });
    expect(b.kind).toBe("math");
    expect(c.kind).toBe("surface");

    // Snap-to-grid applied on add & moveNode edge cases
    expect(a.x).toBe(10);
    expect(a.y).toBe(30);
    expect(graph.moveNode("a", 10, 30)).toBe(false);
    expect(graph.moveNode("a", 24, 36)).toBe(true);
    expect(a.x).toBe(20);
    expect(a.y).toBe(40);
    expect(graph.moveNode("missing", 0, 0)).toBe(false);
    expect(graph.getNode("a")).toBe(a);
    expect(graph.getNode("missing")).toBeUndefined();

    // Type mismatch, self-loop, wrong directions, missing ports/nodes rejected
    expect(graph.connect("a", "rgb", "b", "in2")).toBeNull();
    expect(graph.connect("b", "out", "b", "in1")).toBeNull();
    expect(graph.connect("missing", "rgb", "b", "in1")).toBeNull();
    expect(graph.connect("a", "missing", "b", "in1")).toBeNull();
    expect(graph.connect("b", "in1", "a", "rgb")).toBeNull();

    // Valid connections & duplicate rejection
    const e1 = graph.connect("a", "rgb", "b", "in1");
    expect(e1).not.toBeNull();
    expect(graph.connect("a", "rgb", "b", "in1")).toBeNull();

    const e2 = graph.connect("b", "out", "c", "base");
    expect(e2).not.toBeNull();

    // Cycle rejected (indirect cycle c -> a -> b -> c) when allowCycles is false
    expect(graph.connect("c", "loop", "b", "mix")).toBeNull();

    // Multiple-input port accepts multiple incoming edges
    const a2 = graph.addNode({
      title: "Scalar",
      kind: "const",
      x: 0,
      y: 120,
      outputs: [
        { id: "val", label: "Val", direction: "output", dataType: "float" },
      ],
    });
    expect(graph.connect("a", "rgb", "b", "mix")).not.toBeNull();
    expect(graph.connect(a2.id, "val", "b", "mix")).not.toBeNull();
    expect(graph.edges.filter((e) => e.toPortId === "mix")).toHaveLength(2);

    // Single-input port replaces existing incoming edge
    const a3 = graph.addNode({
      id: "a3",
      title: "Color",
      kind: "const",
      x: 0,
      y: 200,
      outputs: [
        { id: "rgb", label: "RGB", direction: "output", dataType: "vec3" },
      ],
    });
    const replaced = graph.connect(a3.id, "rgb", "b", "in1");
    expect(replaced).not.toBeNull();
    expect(
      graph.edges.filter((e) => e.toNodeId === "b" && e.toPortId === "in1"),
    ).toHaveLength(1);
    expect(
      graph.edges.find((e) => e.toNodeId === "b" && e.toPortId === "in1")
        ?.fromNodeId,
    ).toBe("a3");

    // Topological order places dependencies before dependents
    const order = graph.topologicalOrder();
    expect(order).not.toBeNull();
    expect(order!.indexOf("a3")).toBeLessThan(order!.indexOf("b"));
    expect(order!.indexOf("b")).toBeLessThan(order!.indexOf("c"));

    // Disconnect single edge & port (incoming and outgoing)
    expect(graph.disconnect("nonexistent")).toBe(false);
    expect(graph.disconnect(e2!.id)).toBe(true);
    expect(graph.disconnectPort("b", "mix")).toBe(2);
    expect(graph.disconnectPort("b", "mix")).toBe(0);
    expect(graph.disconnectPort("a3", "rgb")).toBe(1);

    expect(changes).toHaveBeenCalled();
  });

  it("supports selection, marquee, groups, viewport pan/zoom/frame, keyboard, undo/redo, history cap, and snapshots", () => {
    const empty = new NodeGraphWidget({ maxHistory: 2 });
    expect(empty.undo()).toBe(false);
    expect(empty.redo()).toBe(false);
    expect(empty.moveSelection(5, 5)).toBe(0);
    expect(empty.deleteSelection()).toBe(0);
    empty.clearSelection();
    empty.frameAll(400, 300);
    empty.frameSelection(400, 300);
    empty.selectNode("missing");
    const nAuto = empty.addNode({ title: "N", kind: "k", x: 3, y: 7 });
    empty.moveNode(nAuto.id, 10, 20);
    empty.moveNode(nAuto.id, 30, 40);
    expect(empty.undo()).toBe(true);
    expect(empty.undo()).toBe(true);
    expect(empty.undo()).toBe(false); // capped at maxHistory=2
    empty.selectNode(nAuto.id);
    pressKey(empty, "ArrowRight");
    expect(empty.getNode(nAuto.id)?.x).toBe(13); // default baseStep=10 when snapToGrid=0
    pressKey(empty, "=");
    expect(empty.viewport.zoom).toBeGreaterThan(1);

    const graph = new NodeGraphWidget({
      allowCycles: true,
      snapToGrid: 5,
      nodes: [
        {
          id: "n1",
          title: "One",
          kind: "op",
          x: 0,
          y: 0,
          outputs: [
            { id: "o", label: "O", direction: "output", dataType: "any" },
          ],
          inputs: [
            { id: "i", label: "I", direction: "input", dataType: "any" },
          ],
        },
        {
          id: "n2",
          title: "Two",
          kind: "op",
          x: 220,
          y: 120,
          outputs: [
            { id: "o", label: "O", direction: "output", dataType: "any" },
          ],
          inputs: [
            { id: "i", label: "I", direction: "input", dataType: "any" },
          ],
        },
      ],
      edges: [
        {
          id: "e1",
          fromNodeId: "n1",
          fromPortId: "o",
          toNodeId: "n2",
          toPortId: "i",
        },
      ],
      groups: [
        { id: "g1", title: "Core", x: -10, y: -10, width: 420, height: 240 },
      ],
    });

    // Cycle allowed when allowCycles=true -> topologicalOrder returns null
    expect(graph.connect("n2", "o", "n1", "i")).not.toBeNull();
    expect(graph.topologicalOrder()).toBeNull();

    // Collapse node (including no-op same state and missing)
    expect(graph.setNodeCollapsed("n1", true)).toBe(true);
    expect(graph.setNodeCollapsed("n1", true)).toBe(true);
    expect(graph.getNode("n1")?.collapsed).toBe(true);
    expect(graph.setNodeCollapsed("missing", true)).toBe(false);

    // Selection & marquee
    graph.selectNode("n1");
    expect(graph.selectedNodeIds).toEqual(["n1"]);
    graph.selectNode("n2", true);
    expect(graph.selectedNodeIds).toEqual(["n1", "n2"]);
    graph.selectNode("n1", true); // toggles off
    expect(graph.selectedNodeIds).toEqual(["n2"]);
    graph.clearSelection();
    expect(graph.selectedNodeIds).toEqual([]);

    const picked = graph.selectNodesInRect(-10, -10, 200, 120);
    expect(picked).toEqual(["n1"]);
    const added = graph.selectNodesInRect(200, 100, 220, 140, true);
    expect(added).toEqual(["n1", "n2"]);

    // Move selection & undo/redo
    graph.moveSelection(15, 20);
    expect(graph.getNode("n1")?.x).toBe(15);
    expect(graph.getNode("n2")?.y).toBe(140);
    expect(graph.canUndo).toBe(true);
    expect(graph.undo()).toBe(true);
    expect(graph.getNode("n1")?.x).toBe(0);
    expect(graph.canRedo).toBe(true);
    expect(graph.redo()).toBe(true);
    expect(graph.getNode("n1")?.x).toBe(15);

    // Viewport pan, zoom, coordinate round-trip, framing
    graph.pan(30, -10);
    graph.setZoom(2, 100, 50);
    const gPt = graph.screenToGraph(100, 50);
    const sPt = graph.graphToScreen(gPt.x, gPt.y);
    expect(sPt.x).toBeCloseTo(100, 6);
    expect(sPt.y).toBeCloseTo(50, 6);
    graph.frameAll(800, 600, 20);
    expect(graph.viewport.zoom).toBeGreaterThan(0);
    graph.selectNode("n1");
    graph.frameSelection(800, 600, 20);
    expect(graph.viewport.zoom).toBeGreaterThan(0);

    // Keyboard nudging, zoom, undo, redo (Ctrl+Y and Ctrl+Shift+Z), delete, escape
    pressKey(graph, "ArrowRight");
    expect(graph.getNode("n1")?.x).toBe(20);
    pressKey(graph, "ArrowDown", { shift: true });
    expect(graph.getNode("n1")?.y).toBe(45);
    pressKey(graph, "ArrowLeft");
    pressKey(graph, "ArrowUp");
    pressKey(graph, "+");
    pressKey(graph, "-");
    pressKey(graph, "0");
    expect(graph.viewport.zoom).toBe(1);
    pressKey(graph, "z", { ctrl: true });
    pressKey(graph, "z", { ctrl: true, shift: true });
    pressKey(graph, "z", { meta: true });
    pressKey(graph, "y", { ctrl: true });
    pressKey(graph, "Escape");
    expect(graph.selectedNodeIds).toEqual([]);

    // Groups
    const g2 = graph.addGroup({
      title: "Extra",
      x: 10,
      y: 10,
      width: 100,
      height: 100,
    });
    expect(graph.groups).toHaveLength(2);
    expect(graph.removeGroup(g2.id)).toBe(true);
    expect(graph.removeGroup("missing")).toBe(false);

    // Snapshot round-trip
    const snap = graph.toSnapshot();
    graph.selectNode("n2");
    pressKey(graph, "Backspace");
    expect(graph.nodes).toHaveLength(1);
    graph.loadSnapshot(snap);
    expect(graph.nodes).toHaveLength(2);
    expect(graph.edges).toHaveLength(2);

    // Remove node cleans up edges
    expect(graph.removeNode("n1")).toBe(true);
    expect(graph.edges).toHaveLength(0);
    expect(graph.removeNode("missing")).toBe(false);
  });
});

describe("KeyframeDopeSheet", () => {
  it("manages tracks, mute/solo/lock, groups, keyframes, selection, batch shift/scale, copy/paste, and undo/redo", () => {
    const onChange = vi.fn();
    const sheet = new KeyframeDopeSheet({
      duration: 5,
      fps: 20,
      snapToFrame: true,
      maxHistory: 20,
      tracks: [
        {
          id: "seed",
          name: "Seed",
          keyframes: [
            { time: 2.0, value: 2 },
            { time: 0.5, value: 1 },
          ],
        },
      ],
      onChange,
    });
    sheet.layout();
    expect(sheet.measuredWidth).toBe(520);
    expect(sheet.measuredHeight).toBe(240);
    expect(sheet.duration).toBe(5);
    expect(sheet.fps).toBe(20);
    expect(sheet.snapToFrame).toBe(true);
    expect(sheet.getTrack("seed")?.keyframes[0]?.time).toBe(0.5);
    expect(sheet.removeTrack("seed")).toBe(true);

    // Empty / invalid guards
    expect(sheet.shiftSelected(0.1)).toBe(0);
    expect(sheet.scaleSelected(0, 2)).toBe(0);
    expect(sheet.deleteSelected()).toBe(0);
    expect(sheet.copySelected()).toBe(0);
    expect(sheet.pasteAt(1)).toBe(0);
    sheet.clearSelection();
    expect(sheet.setTrackMuted("missing", true)).toBe(false);
    expect(sheet.setTrackSolo("missing", true)).toBe(false);
    expect(sheet.setTrackLocked("missing", true)).toBe(false);
    expect(sheet.isTrackActive("missing")).toBe(false);
    expect(sheet.moveKeyframe("missing", "k", 1)).toBe(false);
    expect(sheet.setKeyframeValue("missing", "k", 1)).toBe(false);
    expect(sheet.setKeyframeEasing("missing", "k", "step")).toBe(false);
    sheet.selectKeyframe("missing", "k");

    const tPos = sheet.addTrack({
      id: "posX",
      name: "Position X",
      group: "Transform",
    });
    const tRot = sheet.addTrack({
      id: "rotY",
      name: "Rotation Y",
      group: "Transform",
    });
    const tOp = sheet.addTrack({ name: "Opacity" });
    expect(tRot.group).toBe("Transform");
    expect(sheet.getTrack("posX")).toBe(tPos);
    expect(sheet.getTrack("missing")).toBeUndefined();

    // Group collapse filters visible tracks
    expect(sheet.visibleTracks()).toHaveLength(3);
    sheet.toggleGroupCollapsed("Transform");
    expect(sheet.isGroupCollapsed("Transform")).toBe(true);
    expect(sheet.visibleTracks().map((t) => t.id)).toEqual([tOp.id]);
    sheet.toggleGroupCollapsed("Transform");
    expect(sheet.visibleTracks()).toHaveLength(3);

    // Mute & solo semantics
    expect(sheet.isTrackActive("posX")).toBe(true);
    sheet.setTrackMuted("posX", true);
    expect(sheet.isTrackActive("posX")).toBe(false);
    sheet.setTrackMuted("posX", false);
    sheet.setTrackSolo("rotY", true);
    expect(sheet.isTrackActive("rotY")).toBe(true);
    expect(sheet.isTrackActive("posX")).toBe(false);
    sheet.setTrackSolo("rotY", false);

    // Add keyframes with frame snapping (fps=20 -> 0.05s grid) and unsnapped mode
    const k1 = sheet.addKeyframe("posX", {
      id: "k1",
      time: 0.52,
      value: 1,
      easing: "linear",
    });
    const k2 = sheet.addKeyframe("posX", {
      id: "k2",
      time: 1.0,
      value: 5,
      easing: "ease-out",
    });
    const k3 = sheet.addKeyframe("rotY", {
      id: "k3",
      time: 1.5,
      value: 3.14,
      easing: "cubic",
    });
    expect(k1?.time).toBeCloseTo(0.5, 6);
    expect(k2?.value).toBe(5);
    expect(k3?.easing).toBe("cubic");

    sheet.snapToFrame = false;
    expect(sheet.snapTime(0.123)).toBeCloseTo(0.123, 6);
    sheet.snapToFrame = true;

    // Lock prevents edits
    sheet.setTrackLocked(tOp.id, true);
    expect(sheet.addKeyframe(tOp.id, { time: 0.5, value: 0.5 })).toBeNull();
    expect(sheet.removeKeyframe(tOp.id, "k1")).toBe(false);
    sheet.setTrackLocked(tOp.id, false);
    const kOp = sheet.addKeyframe(tOp.id, { time: 0.8, value: 0.5 });
    expect(kOp).not.toBeNull();

    // Edit value, easing, move + missing keyframe guards
    expect(sheet.setKeyframeValue("posX", "k1", 2)).toBe(true);
    expect(sheet.setKeyframeValue("posX", "missing", 2)).toBe(false);
    expect(sheet.setKeyframeEasing("posX", "k1", "step")).toBe(true);
    expect(sheet.setKeyframeEasing("posX", "missing", "step")).toBe(false);
    expect(sheet.moveKeyframe("posX", "k1", 0.26)).toBe(true);
    expect(sheet.moveKeyframe("posX", "missing", 0.26)).toBe(false);
    expect(sheet.getTrack("posX")?.keyframes[0]?.time).toBeCloseTo(0.25, 6);

    // Selection & range marquee with track filter + additive
    sheet.selectKeyframe("posX", "k1");
    expect(sheet.selectedKeyframes).toHaveLength(1);
    sheet.selectKeyframe("posX", "k2", true);
    expect(sheet.selectedKeyframes).toHaveLength(2);
    sheet.selectKeyframe("posX", "k1", true); // toggle off
    expect(sheet.selectedKeyframes).toHaveLength(1);
    sheet.clearSelection();

    const filteredRange = sheet.selectInTimeRange(0.2, 1.6, ["posX"]);
    expect(filteredRange).toHaveLength(2);
    const addedRange = sheet.selectInTimeRange(1.4, 1.6, ["rotY"], true);
    expect(addedRange).toHaveLength(3);

    // Batch shift & scale (including locked track skipped and invalid factor)
    sheet.setTrackLocked(tOp.id, true);
    expect(sheet.scaleSelected(0.75, 0)).toBe(0);
    sheet.shiftSelected(0.5);
    expect(sheet.getTrack("posX")?.keyframes[0]?.time).toBeCloseTo(0.75, 6);
    sheet.scaleSelected(0.75, 2);
    expect(sheet.getTrack("posX")?.keyframes[1]?.time).toBeCloseTo(2.25, 6);

    // Copy & paste preserving relative offsets (locked track skipped)
    expect(sheet.copySelected()).toBe(3);
    const pasted = sheet.pasteAt(3.0);
    expect(pasted).toBe(3);
    expect(sheet.getTrack("posX")?.keyframes).toHaveLength(4);
    sheet.setTrackLocked(tOp.id, false);

    // Undo / redo & history limit
    expect(sheet.canUndo).toBe(true);
    expect(sheet.undo()).toBe(true);
    expect(sheet.getTrack("posX")?.keyframes).toHaveLength(2);
    expect(sheet.redo()).toBe(true);
    expect(sheet.getTrack("posX")?.keyframes).toHaveLength(4);

    // Loop range & playhead & keyboard
    sheet.setLoopRange(0.5, 4.0);
    expect(sheet.loopStart).toBe(0.5);
    expect(sheet.loopEnd).toBe(4.0);
    sheet.setCurrentTime(1.0);
    sheet.setCurrentTime(1.0); // no-op
    pressKey(sheet, "ArrowRight");
    expect(sheet.currentTime).toBeCloseTo(1.05, 6);
    pressKey(sheet, "ArrowLeft", { shift: true });
    expect(sheet.currentTime).toBeCloseTo(0.55, 6);
    pressKey(sheet, "Home");
    expect(sheet.currentTime).toBeCloseTo(0.5, 6);
    pressKey(sheet, "End");
    expect(sheet.currentTime).toBeCloseTo(4.0, 6);
    pressKey(sheet, "z", { ctrl: true });
    pressKey(sheet, "z", { ctrl: true, shift: true });
    pressKey(sheet, "z", { meta: true });
    pressKey(sheet, "y", { ctrl: true });
    pressKey(sheet, "Escape");
    expect(sheet.selectedKeyframes).toEqual([]);

    // Snapshot & delete selected & remove track (including clearing selection on removed track)
    const snap = sheet.toSnapshot();
    sheet.selectKeyframe("posX", "k1");
    pressKey(sheet, "Delete");
    expect(sheet.getTrack("posX")?.keyframes.some((k) => k.id === "k1")).toBe(
      false,
    );
    sheet.loadSnapshot(snap);
    expect(sheet.getTrack("posX")?.keyframes.some((k) => k.id === "k1")).toBe(
      true,
    );

    sheet.selectKeyframe(tOp.id, kOp!.id);
    expect(sheet.removeTrack(tOp.id)).toBe(true);
    expect(sheet.selectedKeyframes).toEqual([]);
    expect(sheet.removeKeyframe("posX", "k1")).toBe(true);
    expect(sheet.removeKeyframe("posX", "missing")).toBe(false);
    expect(sheet.removeTrack("missing")).toBe(false);

    // Exhaust undo stack
    const small = new KeyframeDopeSheet({ maxHistory: 1 });
    expect(small.undo()).toBe(false);
    expect(small.redo()).toBe(false);
    small.addTrack({ id: "t1", name: "T1" });
    small.addTrack({ id: "t2", name: "T2" });
    expect(small.undo()).toBe(true);
    expect(small.undo()).toBe(false);
    expect(onChange).toHaveBeenCalled();
  });
});

describe("LogConsoleWidget", () => {
  it("logs entries with duplicate collapsing, ring-buffer capping, filtering, command history, and text export", () => {
    const onChange = vi.fn();
    const consoleWidget = new LogConsoleWidget({
      maxEntries: 4,
      collapseDuplicates: true,
      onChange,
      onCommand: (cmd) => {
        if (cmd === "fail") throw new Error("boom");
        if (cmd === "fail-raw") {
          const nonError = "raw-error" as unknown as Error;
          throw nonError;
        }
        if (cmd === "silent") return;
        return `ok:${cmd}`;
      },
    });
    consoleWidget.layout();
    expect(consoleWidget.measuredWidth).toBe(480);
    expect(consoleWidget.measuredHeight).toBe(200);

    // Empty history & empty keyboard navigation
    expect(consoleWidget.previousCommand()).toBe("");
    expect(consoleWidget.nextCommand()).toBe("");
    pressKey(consoleWidget, "ArrowDown");
    expect(consoleWidget.selectedEntryId).toBeNull();

    // Log levels & duplicate collapsing
    const e1 = consoleWidget.info("Scene loaded", "editor", 1.0);
    const e1Dup = consoleWidget.info("Scene loaded", "editor", 1.2);
    expect(e1Dup.id).toBe(e1.id);
    expect(e1Dup.count).toBe(2);
    expect(e1Dup.timestamp).toBe(1.2);
    expect(consoleWidget.formatText()).toContain("(x2)");

    // Select oldest entry so eviction clears selection
    consoleWidget.selectEntry(e1.id);
    consoleWidget.trace("t", "render", 1.3);
    consoleWidget.debug("d", "render", 1.4);
    consoleWidget.warn("Shader fallback", "render", 1.5, "WebGL2");
    consoleWidget.error("Missing texture", "assets", 1.6);
    expect(consoleWidget.selectedEntryId).toBeNull();

    // Ring buffer evicted oldest entry (maxEntries=4)
    expect(consoleWidget.entries).toHaveLength(4);
    const counts = consoleWidget.countsByLevel();
    const levels: LogLevel[] = ["trace", "debug", "info", "warn", "error"];
    expect(levels.reduce((s, l) => s + counts[l], 0)).toBe(4);

    // Filtering by level, channel, plain text, details, regex
    consoleWidget.setFilter({ levels: ["warn", "error"] });
    expect(consoleWidget.filter.levels).toEqual(["warn", "error"]);
    expect(consoleWidget.filteredEntries()).toHaveLength(2);
    expect(consoleWidget.formatText(true)).toContain("WebGL2");
    consoleWidget.setFilter({ channel: "render" });
    expect(
      consoleWidget.filteredEntries().every((e) => e.channel === "render"),
    ).toBe(true);
    consoleWidget.setFilter({ query: "webgl2", caseSensitive: false });
    expect(consoleWidget.filteredEntries()).toHaveLength(1);
    consoleWidget.setFilter({ query: "Shader", caseSensitive: true });
    expect(consoleWidget.filteredEntries()).toHaveLength(1);
    consoleWidget.setFilter({
      query: "^Missing.*$",
      useRegex: true,
      caseSensitive: true,
    });
    expect(consoleWidget.filteredEntries()).toHaveLength(1);
    // Invalid regex falls back gracefully without throwing
    consoleWidget.setFilter({ query: "[unclosed", useRegex: true });
    expect(consoleWidget.filteredEntries()).toHaveLength(0);
    consoleWidget.setFilter({});
    expect(consoleWidget.filteredEntries()).toHaveLength(4);

    // Pin to bottom & keyboard entry navigation (from null selection and from active selection)
    consoleWidget.setPinnedToBottom(false);
    expect(consoleWidget.pinnedToBottom).toBe(false);
    pressKey(consoleWidget, "ArrowUp");
    expect(consoleWidget.selectedEntryId).toBe(
      consoleWidget.filteredEntries().at(-1)?.id,
    );
    consoleWidget.selectEntry(null);
    pressKey(consoleWidget, "ArrowDown");
    expect(consoleWidget.selectedEntryId).toBe(
      consoleWidget.filteredEntries()[0]?.id,
    );
    pressKey(consoleWidget, "Home");
    expect(consoleWidget.selectedEntryId).toBe(
      consoleWidget.filteredEntries()[0]?.id,
    );
    pressKey(consoleWidget, "ArrowDown");
    expect(consoleWidget.selectedEntryId).toBe(
      consoleWidget.filteredEntries()[1]?.id,
    );
    pressKey(consoleWidget, "ArrowUp");
    expect(consoleWidget.selectedEntryId).toBe(
      consoleWidget.filteredEntries()[0]?.id,
    );
    pressKey(consoleWidget, "End");
    expect(consoleWidget.selectedEntryId).toBe(
      consoleWidget.filteredEntries().at(-1)?.id,
    );
    pressKey(consoleWidget, "Escape");
    expect(consoleWidget.selectedEntryId).toBeNull();

    // Command submission & history navigation
    expect(consoleWidget.submitCommand("   ")).toBe(false);
    expect(consoleWidget.submitCommand("ping")).toBe(true);
    expect(consoleWidget.submitCommand("silent")).toBe(true);
    expect(consoleWidget.submitCommand("fail")).toBe(true);
    expect(consoleWidget.submitCommand("fail-raw")).toBe(true);
    expect(consoleWidget.commandHistory).toEqual([
      "ping",
      "silent",
      "fail",
      "fail-raw",
    ]);
    expect(consoleWidget.previousCommand()).toBe("fail-raw");
    expect(consoleWidget.previousCommand()).toBe("fail");
    expect(consoleWidget.previousCommand()).toBe("silent");
    expect(consoleWidget.previousCommand()).toBe("ping");
    expect(consoleWidget.previousCommand()).toBe("ping");
    expect(consoleWidget.nextCommand()).toBe("silent");
    expect(consoleWidget.nextCommand()).toBe("fail");
    expect(consoleWidget.nextCommand()).toBe("fail-raw");
    expect(consoleWidget.nextCommand()).toBe("");

    // Format export & clear & non-collapsing mode
    const dump = consoleWidget.formatText();
    expect(dump).toContain("raw-error");
    consoleWidget.clear();
    expect(consoleWidget.entries).toHaveLength(0);

    const noCollapse = new LogConsoleWidget({ collapseDuplicates: false });
    noCollapse.info("dup");
    noCollapse.info("dup");
    expect(noCollapse.entries).toHaveLength(2);
    expect(onChange).toHaveBeenCalled();
  });
});

const graphNode = {
  title: "Node",
  kind: "operator",
  x: 0,
  y: 0,
  inputs: [{ id: "in", label: "Input", direction: "input", dataType: "float" }],
  outputs: [
    { id: "out", label: "Output", direction: "output", dataType: "float" },
  ],
} as const;

function graphEdge(id: string, fromNodeId: string, toNodeId: string) {
  return { id, fromNodeId, fromPortId: "out", toNodeId, toPortId: "in" };
}

it.each([
  ["cycle", [graphEdge("ab", "a", "b"), graphEdge("ba", "b", "a")]],
  ["missing node", [graphEdge("missing", "unknown", "b")]],
  ["missing port", [{ ...graphEdge("ab", "a", "b"), toPortId: "unknown" }]],
  [
    "incompatible port types",
    [{ ...graphEdge("ab", "a", "b"), toPortId: "texture" }],
  ],
  [
    "single-input cardinality",
    [graphEdge("ab", "a", "b"), graphEdge("cb", "c", "b")],
  ],
  [
    "duplicate edge IDs",
    [graphEdge("ab", "a", "b"), graphEdge("ab", "a", "c")],
  ],
] as const)(
  "rejects a seed or snapshot with %s without mutating the existing graph",
  (_, edges) => {
    const nodes = [
      { ...graphNode, id: "a" },
      {
        ...graphNode,
        id: "b",
        inputs: [
          ...graphNode.inputs,
          {
            id: "texture",
            label: "Texture",
            direction: "input",
            dataType: "texture",
          } as const,
        ],
      },
      { ...graphNode, id: "c" },
    ];
    expect(() => new NodeGraphWidget({ nodes, edges })).toThrow();
    const graph = new NodeGraphWidget({ nodes });
    const before = graph.toSnapshot();
    graph.selectNode("a");
    expect(() => graph.loadSnapshot({ ...before, edges })).toThrow();
    expect(graph.toSnapshot()).toEqual(before);
    expect(graph.selectedNodeIds).toEqual(["a"]);
    expect(graph.canUndo).toBe(false);
  },
);

it("uses actual port direction for both interactive and seeded connections", () => {
  const nodes = [
    { ...graphNode, id: "a", outputs: graphNode.inputs },
    { ...graphNode, id: "b" },
  ];
  const graph = new NodeGraphWidget({ nodes });
  expect(graph.connect("a", "in", "b", "in")).toBeNull();
  expect(
    () =>
      new NodeGraphWidget({
        nodes,
        edges: [{ ...graphEdge("ab", "a", "b"), fromPortId: "in" }],
      }),
  ).toThrow();
});

it("allows valid self-connections when cycles are enabled", () => {
  const graph = new NodeGraphWidget({
    allowCycles: true,
    nodes: [{ ...graphNode, id: "a" }],
  });
  expect(graph.connect("a", "out", "a", "in")).not.toBeNull();
  expect(graph.topologicalOrder()).toBeNull();
});

it("allocates unique node, group, and edge IDs around existing IDs", () => {
  const group = { title: "Group", x: 0, y: 0, width: 100, height: 100 };
  const graph = new NodeGraphWidget({
    nodes: [
      graphNode,
      { ...graphNode, id: "node-1" },
      { ...graphNode, id: "end" },
    ],
    groups: [group, { ...group, id: "group-1" }],
    edges: [graphEdge("edge-1", "node-1", "end")],
  });
  expect(graph.addNode(graphNode).id).not.toBe("node-1");
  expect(graph.addGroup(group).id).not.toBe("group-1");
  expect(new Set(graph.nodes.map(({ id }) => id)).size).toBe(
    graph.nodes.length,
  );
  expect(new Set(graph.groups.map(({ id }) => id)).size).toBe(
    graph.groups.length,
  );
  expect(graph.connect(graph.nodes[0].id, "out", "node-1", "in")?.id).not.toBe(
    "edge-1",
  );
  expect(() => graph.addNode({ ...graphNode, id: "node-1" })).toThrow();
  expect(() => graph.addGroup({ ...group, id: "group-1" })).toThrow();
});

it("isolates nested graph data in both snapshot directions", () => {
  const graph = new NodeGraphWidget({
    nodes: [{ ...graphNode, id: "a", data: { controls: [{ gain: 1 }] } }],
  });
  const payload = (node: (typeof graph.nodes)[number]) =>
    node.data as { controls: { gain: number }[] };
  const snapshot = graph.toSnapshot();
  payload(graph.nodes[0]).controls[0].gain = 2;
  expect(payload(snapshot.nodes[0]).controls[0].gain).toBe(1);
  graph.loadSnapshot(snapshot);
  payload(snapshot.nodes[0]).controls[0].gain = 3;
  expect(payload(graph.nodes[0]).controls[0].gain).toBe(1);
});

function seededSheet() {
  return new KeyframeDopeSheet({
    tracks: [
      {
        id: "track-1",
        name: "Transform",
        group: "Group",
        keyframes: [{ id: "kf-1", time: 1, value: 1 }],
      },
    ],
  });
}

it("preserves unique dope sheet identities on add, paste, and snapshot load", () => {
  const sheet = seededSheet();
  expect(sheet.addTrack({ name: "New track" }).id).not.toBe("track-1");
  expect(sheet.addKeyframe("track-1", { time: 2, value: 2 })?.id).not.toBe(
    "kf-1",
  );
  expect(
    sheet.addKeyframe("track-1", { id: "kf-1", time: 3, value: 3 }),
  ).toBeNull();
  expect(() =>
    sheet.addTrack({ id: "track-1", name: "Duplicate track" }),
  ).toThrow();

  const snapshot = sheet.toSnapshot();
  const restored = new KeyframeDopeSheet();
  restored.loadSnapshot(snapshot);
  restored.selectKeyframe("track-1", "kf-1");
  restored.copySelected();
  expect(restored.pasteAt(4)).toBe(1);
  const keys = restored.getTrack("track-1")?.keyframes ?? [];
  expect(new Set(keys.map(({ id }) => id)).size).toBe(keys.length);
  expect(() =>
    restored.loadSnapshot({
      ...snapshot,
      tracks: [snapshot.tracks[0], snapshot.tracks[0]],
    }),
  ).toThrow();
  expect(() =>
    restored.loadSnapshot({
      ...snapshot,
      tracks: [{ ...snapshot.tracks[0], keyframes: [keys[0], keys[0]] }],
    }),
  ).toThrow();
});

it("round-trips arbitrary string track and keyframe IDs without selection collisions", () => {
  const sheet = new KeyframeDopeSheet({
    tracks: [
      {
        id: "a\0b",
        name: "First",
        keyframes: [{ id: "c", time: 1, value: 1 }],
      },
      {
        id: "a",
        name: "Second",
        keyframes: [{ id: "b\0c", time: 1, value: 1 }],
      },
    ],
  });
  sheet.selectKeyframe("a\0b", "c");
  sheet.selectKeyframe("a", "b\0c", true);
  expect(sheet.selectedKeyframes).toEqual([
    { trackId: "a\0b", keyframeId: "c" },
    { trackId: "a", keyframeId: "b\0c" },
  ]);
  expect(sheet.deleteSelected()).toBe(2);
});

it("honors explicitly requested tracks in a collapsed group", () => {
  const sheet = seededSheet();
  sheet.toggleGroupCollapsed("Group");
  expect(sheet.selectInTimeRange(0, 2)).toEqual([]);
  expect(sheet.selectInTimeRange(0, 2, ["track-1"])).toEqual([
    { trackId: "track-1", keyframeId: "kf-1" },
  ]);
});

it.each([NaN, Infinity, -Infinity])(
  "rejects non-finite time input %s without editing history or data",
  (invalid) => {
    const sheet = seededSheet();
    const original = sheet.toSnapshot();
    sheet.selectKeyframe("track-1", "kf-1");
    sheet.copySelected();
    expect(sheet.moveKeyframe("track-1", "kf-1", invalid)).toBe(false);
    expect(
      sheet.addKeyframe("track-1", { time: invalid, value: 0 }),
    ).toBeNull();
    expect(sheet.shiftSelected(invalid)).toBe(0);
    expect(sheet.scaleSelected(0, invalid)).toBe(0);
    expect(sheet.pasteAt(invalid)).toBe(0);
    sheet.setCurrentTime(invalid);
    sheet.setLoopRange(invalid, 2);
    expect(sheet.toSnapshot()).toEqual(original);
    expect(sheet.canUndo).toBe(false);
    expect(() => new KeyframeDopeSheet({ fps: invalid })).toThrow();
    expect(() =>
      sheet.loadSnapshot({ ...original, currentTime: invalid }),
    ).toThrow();
  },
);

it.each([
  ["shift", (sheet: KeyframeDopeSheet) => sheet.shiftSelected(1)],
  ["scale", (sheet: KeyframeDopeSheet) => sheet.scaleSelected(0, 2)],
  ["delete", (sheet: KeyframeDopeSheet) => sheet.deleteSelected()],
  ["paste", (sheet: KeyframeDopeSheet) => sheet.pasteAt(2)],
] as const)("preserves redo when %s has no editable targets", (_, edit) => {
  const sheet = seededSheet();
  sheet.addKeyframe("track-1", { time: 2, value: 2 });
  expect(sheet.undo()).toBe(true);
  sheet.selectKeyframe("track-1", "kf-1");
  sheet.copySelected();
  sheet.setTrackLocked("track-1", true);
  expect(edit(sheet)).toBe(0);
  expect(sheet.canRedo).toBe(true);
  expect(sheet.redo()).toBe(true);
});

it(
  "copies a selection larger than the runtime argument limit",
  { timeout: 20_000 },
  () => {
    const count = 200_000;
    // The list must be too long for the arguments of one call, or the test proves nothing.
    expect(() => Math.min(...new Array<number>(count))).toThrow(RangeError);
    const sheet = new KeyframeDopeSheet({
      tracks: [
        {
          id: "dense",
          name: "Dense",
          keyframes: Array.from({ length: count }, (_, time) => ({
            id: String(time),
            time,
            value: time,
          })),
        },
      ],
    });
    sheet.selectInTimeRange(0, count);
    expect(sheet.copySelected()).toBe(count);
  },
);

it.each([NaN, Infinity, 0, -1, 1.5])(
  "rejects invalid log capacity %s",
  (maxEntries) => {
    expect(() => new LogConsoleWidget({ maxEntries })).toThrow(RangeError);
  },
);

describe("keyboard input after disposal", () => {
  it("does not step the time of a disposed dope sheet", () => {
    const sheet = new KeyframeDopeSheet({ duration: 2, fps: 10 });
    pressKey(sheet, "ArrowRight");
    expect(sheet.currentTime).toBeCloseTo(0.1);
    sheet.dispose();
    pressKey(sheet, "ArrowRight");
    expect(sheet.currentTime).toBeCloseTo(0.1);
  });

  it("does not move the nodes of a disposed graph", () => {
    const graph = new NodeGraphWidget({ snapToGrid: 10 });
    graph.addNode({ id: "a", title: "A", kind: "math", x: 20, y: 40 });
    graph.selectNode("a");
    pressKey(graph, "ArrowRight");
    expect(graph.nodes[0].x).toBe(30);
    graph.dispose();
    pressKey(graph, "ArrowRight");
    expect(graph.nodes[0].x).toBe(30);
  });

  it("does not change the selection of a disposed console", () => {
    const log = new LogConsoleWidget();
    const first = log.log({ level: "info", message: "first" });
    log.log({ level: "info", message: "second" });
    pressKey(log, "Home");
    expect(log.selectedEntryId).toBe(first.id);
    log.dispose();
    pressKey(log, "End");
    expect(log.selectedEntryId).toBe(first.id);
  });
});
