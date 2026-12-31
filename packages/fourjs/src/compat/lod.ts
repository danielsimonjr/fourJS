import { resolveWorldTransform } from "@fourjs/scene";
import { Object3D } from "./object3d.js";
import { Vector3 } from "./math.js";
import type { Camera } from "./cameras.js";
import type { Intersection, Raycaster } from "./raycaster.js";

/** A direct child with an inclusive distance threshold and fractional approach hysteresis. */
export interface LODLevel {
  object: Object3D;
  distance: number;
  hysteresis: number;
}

function level(
  object: Object3D,
  distance: number,
  hysteresis: number,
): LODLevel {
  if (
    !Number.isFinite(distance) ||
    !Number.isFinite(hysteresis) ||
    hysteresis < 0 ||
    hysteresis > 1
  )
    throw new RangeError(
      "LOD needs finite distances and hysteresis in [0, 1].",
    );
  return { object, distance: Math.abs(distance), hysteresis };
}

/** Restore a level table over already attached children with a single stable sort. */
export function restoreLevels(lod: LOD, levels: LODLevel[]) {
  const seen = new Set<Object3D>();
  for (const { object, distance, hysteresis } of levels) {
    if (object.parent !== lod || seen.has(object))
      throw new RangeError(
        "LOD levels must refer to distinct direct children.",
      );
    seen.add(object);
    lod.levels.push(level(object, distance, hysteresis));
  }
  lod.levels.sort((a, b) => a.distance - b.distance);
}

/**
 * Switch representations by camera distance. Use an ordinary native transform:
 * compatibility LOD toggles one shared set of visibility flags for every eye
 * and shadow pass. Native LOD independently selects per view and always uses
 * the nearest level for shared shadows, which can be hidden here.
 */
export class LOD extends Object3D {
  readonly isLOD = true;
  override type = "LOD";
  autoUpdate = true;
  readonly levels: LODLevel[] = [];

  /** Attach a child as a level, or change its threshold without changing child order. */
  addLevel(object: Object3D, distance = 0, hysteresis = 0): this {
    const entry = level(object, distance, hysteresis);
    if (object.parent !== this) this.add(object);
    if (object.parent !== this) return this;
    const previous = this.levels.findIndex((l) => l.object === object);
    if (previous >= 0) this.levels.splice(previous, 1);
    const next = this.levels.findIndex((l) => l.distance > entry.distance);
    if (next < 0) this.levels.push(entry);
    else this.levels.splice(next, 0, entry);
    return this;
  }

  /** Detach the first level with the given threshold. */
  removeLevel(distance: number): boolean {
    const entry = this.levels.find((l) => l.distance === distance);
    if (!entry) return false;
    this.remove(entry.object);
    return true;
  }

  override remove(...children: Object3D[]): this {
    const removed = new Set(children);
    let count = 0;
    for (const entry of this.levels) {
      if (!removed.has(entry.object)) this.levels[count++] = entry;
    }
    this.levels.length = count;
    return super.remove(...children);
  }

  /** Sorted index of the visible representation, defaulting to zero. */
  getCurrentLevel(): number {
    return Math.max(
      0,
      this.levels.findIndex(({ object }) => object.visible),
    );
  }

  /** Query the active visibility thresholds without changing the selected level. */
  getObjectForDistance(distance: number): Object3D | null {
    let selected = this.levels[0]?.object ?? null;
    for (let i = 1; i < this.levels.length; i++) {
      const { object, distance: threshold, hysteresis } = this.levels[i];
      if (distance < threshold - (object.visible ? threshold * hysteresis : 0))
        break;
      selected = object;
    }
    return selected;
  }

  /** Refresh visibility from a camera's world position and zoom, even when frozen. */
  update(camera: Camera): void {
    const eye = resolveWorldTransform(camera.native).elements;
    const origin = resolveWorldTransform(this.native).elements;
    const zoom =
      "zoom" in camera && typeof camera.zoom === "number" ? camera.zoom : 1;
    const distance = Math.hypot(
      eye[12] - origin[12],
      eye[13] - origin[13],
      eye[14] - origin[14],
    );
    const active = this.getObjectForDistance(
      distance / (zoom > 0 && Number.isFinite(zoom) ? zoom : 1),
    );
    for (const { object } of this.levels) object.visible = object === active;
  }

  /** Pick just the representation at the ray origin's distance, including nested geometry. */
  override raycast(raycaster: Raycaster, intersections: Intersection[]): false {
    const distance = raycaster.ray.origin.distanceTo(
      this.getWorldPosition(new Vector3()),
    );
    const object = this.getObjectForDistance(distance);
    if (object) raycaster.intersectObject(object, true, intersections);
    return false;
  }

  override copy(source: LOD, recursive = true): this {
    if (source === this) return this;
    super.copy(source, false);
    this.autoUpdate = source.autoUpdate;
    if (recursive) {
      this.clear();
      const copies = new Map<Object3D, Object3D>();
      for (const child of source.children) {
        const copy = child.clone();
        copies.set(child, copy);
        this.add(copy);
      }
      for (const { object, distance, hysteresis } of source.levels) {
        this.levels.push({ object: copies.get(object)!, distance, hysteresis });
      }
    }
    return this;
  }

  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    if (!this.autoUpdate) data.object.autoUpdate = false;
    data.object.levels = this.levels.map(
      ({ object, distance, hysteresis }) => ({
        object: object.uuid,
        distance,
        hysteresis,
      }),
    );
    return data;
  }
}
