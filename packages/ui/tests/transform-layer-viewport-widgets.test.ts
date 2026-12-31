import { describe, expect, it } from "vitest";
import type { SceneKeyEvent } from "@fourjs/input";
import { Node } from "@fourjs/scene";
import {
  LayerMatrixWidget,
  TransformInspectorWidget,
  ViewportHudWidget,
  getViewportPresetOrientation,
  type LayerMatrixChangeEvent,
  type TransformInspectorChangeEvent,
  type UIWidget,
  type ViewportHudChangeEvent,
} from "../src/index.js";

function makeKeyEvent(
  target: UIWidget,
  key: string,
  shift = false,
): SceneKeyEvent {
  return {
    type: "keydown",
    key,
    code: key,
    repeat: false,
    modifiers: { alt: false, ctrl: false, meta: false, shift },
    target,
    currentTarget: target,
    phase: "target",
    propagationStopped: false,
    defaultPrevented: false,
    stopPropagation() {},
    preventDefault() {},
  };
}

describe("TransformInspectorWidget", () => {
  it("synchronizes position, Euler/Quaternion rotation, scale, snapping, uniform scale lock, and Node binding", () => {
    const events: TransformInspectorChangeEvent[] = [];
    const widget = new TransformInspectorWidget({
      width: 280,
      height: 160,
      rotationUnit: "degrees",
      positionSnap: 0.5,
      scaleSnap: 0.25,
      onChange: (e) => events.push(e),
    });

    // Position snapping
    widget.setPosition(1.3, -2.6, 0.2);
    expect(widget.inspectedPosition).toEqual([1.5, -2.5, 0]);
    expect(events.at(-1)?.channel).toBe("position");

    // Euler degrees <-> Quaternion round-trip (90 deg around Y)
    widget.setRotationEuler(0, 90, 0);
    const q = widget.inspectedQuaternion;
    expect(q[0]).toBeCloseTo(0, 5);
    expect(q[1]).toBeCloseTo(Math.SQRT1_2, 5);
    expect(q[2]).toBeCloseTo(0, 5);
    expect(q[3]).toBeCloseTo(Math.SQRT1_2, 5);

    // Setting quaternion updates Euler degrees back accurately
    widget.setRotationQuaternion(0, 0, Math.SQRT1_2, Math.SQRT1_2);
    expect(widget.inspectedRotationEuler[2]).toBeCloseTo(90, 4);

    // Switching to radians converts reported Euler values
    widget.setRotationUnit("radians");
    expect(widget.rotationUnit).toBe("radians");
    expect(widget.inspectedRotationEuler[2]).toBeCloseTo(Math.PI / 2, 4);
    widget.setRotationUnit("degrees");
    widget.setRotationMode("quaternion");
    expect(widget.rotationMode).toBe("quaternion");
    widget.setSpace("world");
    expect(widget.space).toBe("world");

    // Uniform scale lock scales all axes proportionally
    widget.setScale(2, 4, 6);
    widget.setUniformScale(true);
    expect(widget.uniformScale).toBe(true);
    widget.setAxis("scale", "x", 4);
    expect(widget.inspectedScale).toEqual([4, 8, 12]);

    // Nudge and reset
    widget.setUniformScale(false);
    widget.nudgeAxis("position", "x", 2);
    expect(widget.inspectedPosition[0]).toBeCloseTo(2.5, 5);
    widget.resetChannel("position");
    expect(widget.inspectedPosition).toEqual([0, 0, 0]);
    widget.resetChannel("rotation");
    expect(widget.inspectedQuaternion).toEqual([0, 0, 0, 1]);
    widget.resetChannel("scale");
    expect(widget.inspectedScale).toEqual([1, 1, 1]);

    // Apply to and sync from @fourjs/scene Node
    const node = new Node({ name: "Cube" });
    widget.setPosition(3, 4, 5);
    widget.setRotationEuler(0, 90, 0);
    widget.setScale(2, 2, 2);
    widget.applyToNode(node);
    expect(node.transform.position.x).toBe(3);
    expect(node.transform.scale.y).toBe(2);

    const other = new TransformInspectorWidget();
    other.syncFromNode(node);
    expect(other.inspectedPosition).toEqual([3, 4, 5]);
    expect(other.inspectedScale).toEqual([2, 2, 2]);
    expect(other.inspectedQuaternion[1]).toBeCloseTo(Math.SQRT1_2, 5);

    // Snapshot round-trip & resetAll
    const snap = widget.getSnapshot();
    other.resetAll();
    expect(other.inspectedPosition).toEqual([0, 0, 0]);
    other.loadSnapshot(snap);
    expect(other.inspectedPosition).toEqual([3, 4, 5]);

    // Rejects non-finite input cleanly
    expect(() => widget.setPosition(Number.NaN, 0, 0)).toThrow(RangeError);
  });

  it("handles keyboard focus nudging, rotation snap, subscription, and zero-scale uniform fallback", () => {
    const widget = new TransformInspectorWidget({
      rotationUnit: "degrees",
      rotationSnap: 15,
    });
    const received: string[] = [];
    const unsub = widget.subscribe((e) => received.push(e.channel));

    widget.setAxis("rotation", "y", 22);
    expect(widget.inspectedRotationEuler[1]).toBeCloseTo(15, 4);
    widget.setAxis("position", "z", 3);
    expect(widget.inspectedPosition[2]).toBe(3);

    // Zero baseline with uniform scale sets all axes equally
    widget.setScale(0, 0, 0);
    widget.setUniformScale(true);
    widget.setAxis("scale", "y", 2.5);
    expect(widget.inspectedScale).toEqual([2.5, 2.5, 2.5]);

    // Keyboard stepping
    widget.setFocusedField("position", "x");
    widget.emit("keydown", makeKeyEvent(widget, "ArrowUp", true));
    expect(widget.inspectedPosition[0]).toBeGreaterThan(0);

    widget.emit("keydown", makeKeyEvent(widget, "ArrowDown", false));
    widget.emit("keydown", makeKeyEvent(widget, "r", false));
    expect(widget.inspectedPosition).toEqual([0, 0, 0]);

    // Layout runs cleanly
    widget.layout();
    expect(widget.measuredWidth).toBeGreaterThan(0);
    expect(widget.measuredHeight).toBeGreaterThan(0);

    // Constructor initial TRS options, gimbal lock (+/-90 deg Y), rotation/scale nudging, no-op setters
    const preset = new TransformInspectorWidget({
      position: [1, 2, 3],
      rotationEuler: [0, 90, 0],
      scale: [2, 2, 2],
      rotationUnit: "degrees",
    });
    expect(preset.inspectedPosition).toEqual([1, 2, 3]);
    expect(preset.inspectedScale).toEqual([2, 2, 2]);
    preset.setRotationQuaternion(0, Math.SQRT1_2, 0, Math.SQRT1_2);
    expect(preset.inspectedRotationEuler[1]).toBeCloseTo(90, 4);
    preset.nudgeAxis("rotation", "y", 1);
    preset.nudgeAxis("scale", "z", 1);
    preset.setAxis("scale", "x", 3);
    preset.setRotationUnit("degrees");
    preset.setRotationMode("euler");
    preset.setSpace("local");
    preset.setUniformScale(false);
    preset.interactive = false;
    preset.emit("keydown", makeKeyEvent(preset, "ArrowUp", false));

    unsub();
    expect(received.length).toBeGreaterThan(0);
  });
});

describe("LayerMatrixWidget", () => {
  it("manages 32-bit named single masks, symmetric N x N collision matrices, and keyboard grid navigation", () => {
    const events: LayerMatrixChangeEvent[] = [];
    const widget = new LayerMatrixWidget({
      layers: [
        { index: 0, name: "Default" },
        { index: 1, name: "Player" },
        { index: 2, name: "Environment" },
        { index: 3, name: "Trigger", locked: true },
      ],
      initialMask: 0b0101,
      onChange: (e) => events.push(e),
    });

    expect(widget.isLayerEnabled(0)).toBe(true);
    expect(widget.isLayerEnabled(1)).toBe(false);
    expect(widget.getEnabledLayerNames()).toEqual(["Default", "Environment"]);

    widget.toggleLayer(1);
    expect(widget.isLayerEnabled(1)).toBe(true);
    // Locked layer cannot be toggled
    widget.toggleLayer(3);
    expect(widget.isLayerEnabled(3)).toBe(false);

    widget.invertMask();
    expect(widget.isLayerEnabled(0)).toBe(false);
    expect(widget.isLayerEnabled(3)).toBe(false);
    widget.enableAll();
    expect(widget.isLayerEnabled(0)).toBe(true);
    widget.disableAll();
    expect(widget.mask).toBe(0);

    // Symmetric collision matrix
    expect(widget.canCollide(1, 2)).toBe(true);
    widget.setCollision(1, 2, false);
    expect(widget.canCollide(1, 2)).toBe(false);
    expect(widget.canCollide(2, 1)).toBe(false);
    expect((widget.getCollisionMask(1) & (1 << 2)) === 0).toBe(true);
    expect((widget.getCollisionMask(2) & (1 << 1)) === 0).toBe(true);

    widget.toggleCollision(1, 2);
    expect(widget.canCollide(1, 2)).toBe(true);
    expect(widget.canCollide(2, 1)).toBe(true);

    widget.setCollisionMask(0, 0b0011);
    expect(widget.canCollide(0, 2)).toBe(false);
    expect(widget.canCollide(2, 0)).toBe(false);

    // Keyboard grid navigation & Space toggle
    widget.setFocusedCell(1, 2);
    widget.emit("keydown", makeKeyEvent(widget, " "));
    expect(widget.canCollide(1, 2)).toBe(false);

    widget.emit("keydown", makeKeyEvent(widget, "ArrowDown"));
    widget.emit("keydown", makeKeyEvent(widget, "ArrowLeft"));
    expect(widget.focusedCell).toEqual({ row: 2, col: 1 });

    // Snapshot & resetMatrix
    const snap = widget.getSnapshot();
    widget.resetMatrix(false);
    expect(widget.canCollide(0, 0)).toBe(false);
    widget.loadSnapshot(snap);
    expect(widget.canCollide(0, 1)).toBe(true);

    // Bounds validation
    expect(() => widget.isLayerEnabled(-1)).toThrow(RangeError);
    expect(() => widget.isLayerEnabled(32)).toThrow(RangeError);

    // Extra coverage: layerDefinitions getter, subscribe/unsubscribe, ArrowUp/ArrowRight/Enter,
    // no-op enableAll/disableAll/setCollision, setCollisionMask turning bit back on
    expect(widget.layerDefinitions.length).toBe(4);
    const seen: string[] = [];
    const unsub = widget.subscribe((e) => seen.push(e.kind));
    widget.enableAll();
    widget.enableAll();
    widget.disableAll();
    widget.disableAll();
    widget.setCollision(0, 1, true);
    widget.setCollision(0, 1, true);
    widget.setCollisionMask(0, 0b1111);
    expect(widget.canCollide(2, 0)).toBe(true);
    for (const key of ["ArrowUp", "ArrowRight", "Enter"]) {
      widget.emit("keydown", makeKeyEvent(widget, key));
    }
    unsub();
    expect(seen.length).toBeGreaterThan(0);

    widget.layout();
    expect(widget.measuredWidth).toBeGreaterThan(0);
    expect(events.length).toBeGreaterThan(3);
  });
});

describe("ViewportHudWidget", () => {
  it("manages camera view presets, shading/gizmo modes, overlay toggles, deterministic telemetry, and keyboard shortcuts", () => {
    const events: ViewportHudChangeEvent[] = [];
    const hud = new ViewportHudWidget({
      width: 640,
      height: 360,
      telemetryWindow: 4,
      onChange: (e) => events.push(e),
    });

    expect(hud.cameraPreset).toBe("perspective");
    expect(hud.shadingMode).toBe("shaded");
    expect(hud.gizmoMode).toBe("translate");
    expect(hud.gizmoSpace).toBe("world");
    expect(hud.showGrid).toBe(true);

    hud.setCameraPreset("top");
    const topOrient = getViewportPresetOrientation("top");
    expect(topOrient.orthographic).toBe(true);
    expect(topOrient.positionDir).toEqual([0, 1, 0]);
    expect(getViewportPresetOrientation("iso").orthographic).toBe(false);
    expect(getViewportPresetOrientation("front").positionDir).toEqual([
      0, 0, 1,
    ]);
    expect(getViewportPresetOrientation("back").positionDir).toEqual([
      0, 0, -1,
    ]);
    expect(getViewportPresetOrientation("left").positionDir).toEqual([
      -1, 0, 0,
    ]);
    expect(getViewportPresetOrientation("right").positionDir).toEqual([
      1, 0, 0,
    ]);
    expect(getViewportPresetOrientation("bottom").positionDir).toEqual([
      0, -1, 0,
    ]);

    hud.setShadingMode("wireframe");
    hud.setGizmoMode("rotate");
    hud.setGizmoSpace("local");
    hud.setOverlayFlags({
      showGrid: false,
      showAxes: false,
      snapEnabled: true,
    });
    hud.setSnapSettings(0.25, 15);
    expect(hud.showGrid).toBe(false);
    expect(hud.snapEnabled).toBe(true);
    expect(hud.snapGridSize).toBe(0.25);
    expect(hud.snapAngleDegrees).toBe(15);

    // Deterministic rolling frame telemetry
    hud.recordFrame(16, {
      drawCalls: 42,
      triangles: 12000,
      textures: 8,
      geometries: 15,
      backend: "webgpu",
    });
    hud.recordFrame(24, { drawCalls: 48, triangles: 14000 });
    const stats = hud.telemetry;
    expect(stats.frameTimeMs).toBeCloseTo(20, 5);
    expect(stats.fps).toBeCloseTo(50, 5);
    expect(stats.drawCalls).toBe(48);
    expect(stats.backend).toBe("webgpu");

    // Keyboard shortcuts: w/e/r/q gizmo, g grid, x space, 1/3/7 presets
    for (const key of ["w", "e", "r", "q", "g", "x", "1", "3", "7"]) {
      hud.emit("keydown", makeKeyEvent(hud, key));
    }
    expect(hud.cameraPreset).toBe("top");
    expect(hud.gizmoMode).toBe("select");
    expect(hud.gizmoSpace).toBe("world");
    expect(hud.showGrid).toBe(true);

    // Overlay hit regions reflect layout bounds
    hud.layout();
    const regions = hud.getOverlayRegions();
    expect(regions.length).toBeGreaterThanOrEqual(3);
    expect(regions.some((r) => r.id === "camera-cube")).toBe(true);
    expect(regions.some((r) => r.id === "gizmo-bar")).toBe(true);
    expect(regions.some((r) => r.id === "stats-panel")).toBe(true);

    // Snapshot round-trip
    const snap = hud.getSnapshot();
    hud.setShadingMode("clay");
    hud.loadSnapshot(snap);
    expect(hud.shadingMode).toBe("wireframe");

    // Extra coverage: subscribe, empty telemetry, window eviction, showAxes/showStats getters & toggle, invalid snap
    const hud2 = new ViewportHudWidget({ telemetryWindow: 2 });
    expect(hud2.telemetry.fps).toBe(0);
    expect(hud2.showAxes).toBe(true);
    expect(hud2.showStats).toBe(true);
    const seen: string[] = [];
    const unsub = hud2.subscribe((e) => seen.push(e.reason));
    hud2.recordFrame(10);
    hud2.recordFrame(20);
    hud2.recordFrame(30);
    expect(hud2.telemetry.frameTimeMs).toBeCloseTo(25, 5);
    hud2.setOverlayFlags({ showStats: false });
    expect(hud2.getOverlayRegions().some((r) => r.id === "stats-panel")).toBe(
      false,
    );
    hud2.setCameraPreset("perspective");
    hud2.setShadingMode("shaded");
    hud2.setGizmoMode("translate");
    hud2.setGizmoSpace("world");
    expect(() => hud2.setSnapSettings(0, 15)).toThrow(RangeError);
    unsub();
    expect(seen.length).toBeGreaterThan(0);

    expect(events.length).toBeGreaterThan(5);
  });
});
