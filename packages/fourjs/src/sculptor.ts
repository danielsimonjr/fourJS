import { EventEmitter } from "@fourjs/core";
import {
  BufferGeometry,
  mergeVertices,
  sculptGeometry,
  selectSculptSurface,
  subdivideSculptGeometry,
  decimateSculptGeometry,
  type SculptDeformation,
} from "@fourjs/geometry";
import { createPickRay } from "@fourjs/input";
import { Matrix4, Ray, Vector3 } from "@fourjs/math";
import type { Mesh } from "@fourjs/render";
import { resolveWorldTransform, type Camera } from "@fourjs/scene";
import {
  localSculptRay,
  pickSculptFace,
  sculptHitNormal,
  sculptFrameNormals,
} from "./sculpt-pick.js";

const settings = {
  clay: [50, 0.5, false],
  brush: [50, 0.5, false],
  inflate: [50, 0.3, false],
  smooth: [50, 0.75, false],
  flatten: [50, 0.75, true],
  pinch: [50, 0.75, false],
  crease: [25, 0.75, true],
  drag: [150, 0.5, false],
  scale: [50, 0.5, false],
} as const;
/** Interactive sculpting tools with independent radius, strength and sign settings. */
export type SculptTool = keyof typeof settings;
/** Browser surface supplying pointer capture and CSS-pixel bounds. */
export interface SculptSurface extends EventTarget {
  getBoundingClientRect(): {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  setPointerCapture?(id: number): void;
  releasePointerCapture?(id: number): void;
}
type PointerSample = Event & {
  clientX: number;
  clientY: number;
  pointerId: number;
  button: number;
  isPrimary?: boolean;
};
function range(value: number, min: number, max: number) {
  if (!Number.isFinite(value) || value < min || value > max)
    throw new RangeError(`Expected a value in [${min}, ${max}].`);
  return value;
}

/** Interactive native sculpt session. It installs independent welded triangle geometry on the mesh; the caller owns the original and final geometries. */
export class Sculptor extends EventEmitter<{
  start: void;
  change: void;
  end: void;
}> {
  /** Enables connected pointer input. */
  enabled = true;
  #settings = new Map<
    SculptTool,
    { size: number; strength: number; negative: boolean }
  >();
  #tool: SculptTool = "clay";
  #detail = 0.75;
  #active = false;
  #pointer: number | null = null;
  #surface?: SculptSurface;
  #x = 0;
  #y = 0;
  #worldRadius = 0;
  #radius = 0;
  #hit: ReturnType<typeof pickSculptFace> = null;
  #direction = new Vector3();
  #working: BufferGeometry;
  /** Initializes a position-welded sculpt surface and its normals. */
  constructor(
    readonly mesh: Mesh,
    readonly camera: Camera,
  ) {
    super();
    const source = mesh.bindGeometry;
    if (
      source.disposed ||
      source.mode !== "triangles" ||
      !source.drawCount ||
      mesh.skeleton ||
      Array.isArray(mesh.material)
    )
      throw new TypeError(
        "Sculpting requires a static triangle mesh with one material.",
      );
    const positions = new BufferGeometry({
      positions: source.positions.slice(),
      indices: source.indices?.slice(),
    });
    try {
      const geometry = mergeVertices(positions, 0);
      try {
        const indices = geometry.indices!,
          p = geometry.positions;
        const a = new Vector3(),
          b = new Vector3(),
          c = new Vector3();
        for (let i = 0; i < indices.length; i += 3) {
          a.fromArray(p, 3 * indices[i]);
          b.fromArray(p, 3 * indices[i + 1]).sub(a);
          c.fromArray(p, 3 * indices[i + 2]).sub(a);
          const area = b.cross(c).lengthSq();
          if (!Number.isFinite(area) || area === 0)
            throw new RangeError("Expected nondegenerate sculpt triangles.");
        }
        geometry.computeVertexNormals();
        mesh.geometry = geometry;
        this.#working = geometry;
      } catch (error) {
        geometry.dispose();
        throw error;
      }
    } finally {
      positions.dispose();
    }
    for (const key of Object.keys(settings) as SculptTool[]) {
      const [size, strength, negative] = settings[key];
      this.#settings.set(key, { size, strength, negative });
    }
  }
  /** Selected tool; switching restores that tool's authored settings. */
  get tool() {
    return this.#tool;
  }
  set tool(value: SculptTool) {
    if (!this.#settings.has(value))
      throw new RangeError("Unknown sculpt tool.");
    this.#tool = value;
  }
  /** Brush radius in CSS pixels. */
  get size() {
    return this.#settings.get(this.tool)!.size;
  }
  set size(value: number) {
    this.#settings.get(this.tool)!.size = range(value, 5, 500);
  }
  /** Brush strength from zero to one. */
  get strength() {
    return this.#settings.get(this.tool)!.strength;
  }
  set strength(value: number) {
    this.#settings.get(this.tool)!.strength = range(value, 0, 1);
  }
  /** Reverses the active tool's displacement. */
  get negative() {
    return this.#settings.get(this.tool)!.negative;
  }
  set negative(value: boolean) {
    if (typeof value !== "boolean")
      throw new TypeError("Expected a boolean sculpt sign.");
    this.#settings.get(this.tool)!.negative = value;
  }
  /** Local topology detail. Zero keeps the existing connectivity. */
  get detail() {
    return this.#detail;
  }
  set detail(value: number) {
    this.#detail = range(value, 0, 1);
  }
  /** Whether a stroke has started. */
  get isSculpting() {
    return this.#active;
  }
  /** Local-space cursor position and normal; null after a miss. */
  get hit() {
    return this.#hit
      ? { point: this.#hit.point.clone(), normal: this.#hit.normal.clone() }
      : null;
  }
  /** Current picked brush radius in world units. */
  get worldRadius() {
    return this.#worldRadius;
  }
  /** Returns an independent snapshot of the current sculpted geometry. */
  getGeometry(): BufferGeometry {
    this.#assertWorking();
    return this.#working.clone();
  }
  /** Starts a stroke and emits start once. */
  beginStroke() {
    if (!this.#active) {
      this.#active = true;
      this.emit("start", undefined);
    }
  }
  /** Finishes the stroke, releases capture and publishes exact bounds. */
  endStroke() {
    if (!this.#active) return;
    const id = this.#pointer;
    this.#pointer = null;
    this.#active = false;
    if (id !== null) this.#capture(id, false);
    this.mesh.bindGeometry.computeBounds();
    this.emit("end", undefined);
  }
  /** Picks the nearest face in world space, ignoring render material sidedness. */
  pickFromRay(ray: Ray, worldRadius: number): boolean {
    this.#assertWorking();
    const local = localSculptRay(this.mesh, ray);
    const r = worldRadius / local.scale;
    if (
      !(r > 0) ||
      !Number.isFinite(worldRadius * worldRadius) ||
      r > 3.4028234663852886e38 ||
      r * r === 0
    )
      throw new RangeError("Expected a finite positive sculpt radius.");
    this.#hit = pickSculptFace(this.mesh.bindGeometry, local.ray);
    this.#direction.copy(local.ray.direction);
    this.#radius = this.#hit ? r : 0;
    this.#worldRadius = this.#hit ? worldRadius : 0;
    return !!this.#hit;
  }
  /** Applies one world-ray stamp and leaves the stroke open for further stamps. Drag and scale consume pointer movement. */
  strokeFromRay(ray: Ray, worldRadius: number): boolean {
    if (this.#pointer !== null) return false;
    this.#checkRayTool();
    if (!this.pickFromRay(ray, worldRadius)) return false;
    this.beginStroke();
    if (!this.#active) return false;
    this.#checkRayTool();
    if (this.#stamp()) this.emit("change", undefined);
    return true;
  }
  #checkRayTool() {
    if (this.tool === "drag" || this.tool === "scale")
      throw new Error("Drag and scale require pointer movement.");
  }
  #assertWorking() {
    if (this.mesh.bindGeometry !== this.#working || this.#working.disposed)
      throw new Error("Sculpt geometry was replaced or disposed.");
  }
  #stamp(offset = new Vector3(), scaleDelta = 0) {
    this.#assertWorking();
    const { point, normal } = this.#hit!,
      radius = this.#radius,
      tool = this.tool;
    let g = this.mesh.bindGeometry,
      changed = false;
    if (this.detail && tool !== "smooth") {
      const length = radius * Math.sqrt((1.1 - this.detail) * 0.2);
      const split = subdivideSculptGeometry(g, point, radius, length);
      try {
        const next = decimateSculptGeometry(
          split,
          point,
          radius,
          length / 2.05,
        );
        if (
          split.vertexCount !== g.vertexCount ||
          next.vertexCount !== g.vertexCount
        ) {
          next.computeVertexNormals();
          this.mesh.geometry = this.#working = next;
          g.dispose();
          g = next;
          changed = true;
        } else next.dispose();
      } finally {
        split.dispose();
      }
    }
    const strength = this.strength * (this.negative ? -1 : 1);
    let stroke: SculptDeformation;
    if (tool === "clay" || tool === "flatten") {
      const frame = selectSculptSurface(g, point, radius, this.#direction);
      if (!frame.center) return changed;
      const normals = sculptFrameNormals(g),
        normal = new Vector3(),
        corner = new Vector3();
      for (const index of frame.indices)
        normal.add(corner.fromArray(normals, 3 * index));
      if (!normal.lengthSq()) return changed;
      normal.normalize();
      const plane = new Vector3(frame.center.x, frame.center.y, frame.center.z);
      if (tool === "clay")
        plane.addScaled(normal, radius * 0.1 * (this.negative ? -1 : 1));
      stroke = { tool: "flatten", planePoint: plane, normal, strength };
    } else if (tool === "drag") stroke = { tool, offset };
    else if (tool === "scale") stroke = { tool, strength: scaleDelta };
    else if (tool === "brush" || tool === "crease")
      stroke = { tool, normal, strength };
    else
      stroke = { tool, strength: tool === "smooth" ? this.strength : strength };
    return sculptGeometry(g, point, radius, stroke) > 0 || changed;
  }
  #pointerRay(x: number, y: number) {
    if (!this.#surface)
      throw new Error(
        "Connect a sculpt surface before picking pointer coordinates.",
      );
    const rect = this.#surface.getBoundingClientRect(),
      ray = new Ray();
    createPickRay(
      this.camera,
      ((x - rect.left) * 2) / rect.width - 1,
      1 - ((y - rect.top) * 2) / rect.height,
      ray.origin,
      ray.direction,
      this.camera.projectionDepthRange,
    );
    return ray;
  }
  #pointerRadius() {
    const world = resolveWorldTransform(this.mesh);
    const center = this.#hit!.point.clone().applyMatrix4(world);
    const viewWorld = this.camera.getViewWorldMatrix(new Matrix4());
    const point = center
      .clone()
      .applyMatrix4(viewWorld.clone().invert())
      .applyProjection(this.camera.projectionMatrix);
    point.x += (2 * this.size) / this.#surface!.getBoundingClientRect().width;
    this.#worldRadius = center.distanceTo(
      point
        .applyProjection(this.camera.inverseProjectionMatrix)
        .applyMatrix4(viewWorld),
    );
    this.#radius =
      this.#worldRadius / new Vector3().setFromMatrixColumn(world, 0).length();
  }
  /** Picks through CSS-pixel coordinates on the connected surface and updates the brush radius at hit depth. */
  pickFromPointer(x: number, y: number): boolean {
    const found = this.pickFromRay(this.#pointerRay(x, y), 1);
    if (found) this.#pointerRadius();
    return found;
  }
  #capture(id: number, capture: boolean) {
    try {
      if (capture) this.#surface?.setPointerCapture?.(id);
      else this.#surface?.releasePointerCapture?.(id);
    } catch {
      /* Detached elements may no longer own the pointer. */
    }
  }
  #down = (event: Event) => {
    const e = event as PointerSample;
    if (
      !this.enabled ||
      e.button !== 0 ||
      e.isPrimary === false ||
      this.#active ||
      !this.pickFromPointer(e.clientX, e.clientY)
    )
      return;
    this.#pointer = e.pointerId;
    this.#x = e.clientX;
    this.#y = e.clientY;
    this.#capture(e.pointerId, true);
    this.beginStroke();
  };
  #up = (event: Event) => {
    if ((event as PointerSample).pointerId === this.#pointer) this.endStroke();
  };
  #move = (event: Event) => {
    const e = event as PointerSample;
    if (!this.enabled || e.pointerId !== this.#pointer) return;
    if (!this.#hit && (this.tool === "drag" || this.tool === "scale")) {
      this.pickFromPointer(e.clientX, e.clientY);
      this.#x = e.clientX;
      this.#y = e.clientY;
      return;
    }
    const dx = e.clientX - this.#x,
      dy = e.clientY - this.#y,
      dist = Math.hypot(dx, dy),
      spacing = 0.15 * this.size;
    let changed = false;
    if (this.tool === "scale") {
      if (dx) changed = this.#stamp(undefined, dx);
    } else {
      const drag = this.tool === "drag";
      if (!drag && dist <= spacing) {
        this.pickFromPointer(e.clientX, e.clientY);
        return;
      }
      const count = drag
        ? Math.max(1, Math.floor(dist / spacing))
        : Math.floor(dist / spacing);
      for (let i = 1; dist && i <= count; i++) {
        const x = this.#x + (dx * i) / count,
          y = this.#y + (dy * i) / count;
        if (drag) {
          const ray = localSculptRay(this.mesh, this.#pointerRay(x, y)).ray,
            point = this.#hit!.point;
          const projected = ray.at(
            point.clone().sub(ray.origin).dot(ray.direction),
            new Vector3(),
          );
          const offset = projected.clone().sub(point);
          point.copy(projected);
          const hit = this.#hit!;
          if (hit.face + 2 < this.mesh.bindGeometry.drawCount)
            hit.normal.copy(
              sculptHitNormal(this.mesh.bindGeometry, hit.face, point),
            );
          this.#pointerRadius();
          changed = this.#stamp(offset) || changed;
        } else {
          if (!this.pickFromPointer(x, y)) break;
          changed = this.#stamp() || changed;
        }
      }
    }
    this.#x = e.clientX;
    this.#y = e.clientY;
    if (changed) this.emit("change", undefined);
  };
  #listeners = [
    ["pointerdown", this.#down],
    ["pointermove", this.#move],
    ["pointerup", this.#up],
    ["pointercancel", this.#up],
    ["lostpointercapture", this.#up],
  ] as const;
  /** Connects the session to one browser element. */
  connect(surface: SculptSurface) {
    this.disconnect();
    this.#surface = surface;
    for (const [name, handler] of this.#listeners)
      surface.addEventListener(name, handler);
  }
  /** Removes input listeners, clears the cursor and finishes any active stroke. */
  disconnect() {
    this.endStroke();
    for (const [name, handler] of this.#listeners)
      this.#surface?.removeEventListener(name, handler);
    this.#surface = undefined;
    this.#hit = null;
    this.#radius = this.#worldRadius = 0;
  }
  /** Disconnects input while leaving the final geometry available on the mesh. */
  dispose() {
    this.disconnect();
  }
}
