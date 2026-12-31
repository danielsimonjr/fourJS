import {
  createGcodeLoader,
  DEFAULT_MAXIMUM_BYTES,
  type GcodeAsset,
  type AssetManager,
  type AssetLoadOptions,
} from "@fourjs/assets";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { BufferGeometry } from "../../geometry.js";
import { Group } from "../../object3d.js";
import { LineBasicMaterial } from "../../primitive-materials.js";
import { LineSegments } from "../../primitives.js";
import { ModelLoader } from "./geometry-loader.js";

function release(model: Group) {
  for (const child of model.children) {
    const line = child as LineSegments;
    line.dispose();
    line.geometry.dispose();
    line.material.dispose();
  }
}

function toolpath(data: GcodeAsset, split: boolean) {
  const { layers } = data;
  // As with OBJ groups, bound scene object overhead separately from decoded bytes.
  const count = split ? Math.max(1, layers.z.length) : 1;
  if (count > 5000) throw new RangeError("G-code exceeds 5000 display layers.");
  const model = new Group();
  model.rotation.x = -Math.PI / 2;
  const owned = new Set<{ dispose(): void }>();
  try {
    for (let i = 0; i < count; i++) {
      for (const extruding of [true, false]) {
        const starts = extruding ? layers.extrusionStart : layers.travelStart;
        const { positions } = extruding ? data.extrusion : data.travel;
        const start = (starts[i] ?? 0) * 3;
        const end =
          split && i + 1 < count ? starts[i + 1] * 3 : positions.length;
        if (end === start) continue;
        const geometry = new BufferGeometry(
          new NativeGeometry({
            positions: positions.subarray(start, end),
            mode: "lines",
          }),
        );
        owned.add(geometry);
        const material = new LineBasicMaterial({
          name: extruding ? "extruded" : "path",
          color: extruding ? 0x00ff00 : 0xff0000,
        });
        owned.add(material);
        const line = new LineSegments(geometry, material);
        owned.add(line);
        line.name = "layer" + String(i);
        line.userData = {
          extruding,
          ...(split && layers.z.length && { layer: i, z: layers.z[i] }),
        };
        model.add(line);
      }
    }
    return model;
  } catch (error) {
    for (const asset of owned) asset.dispose();
    throw error;
  }
}

/** Display linear G-code as separate travel and deposition line segments.
 * Converts native Z-up millimetres to Y-up by rotating the containing group.
 */
export class GCodeLoader extends ModelLoader<Group> {
  /** Keep each deposition layer independent. Each nonempty stream owns a draw. */
  splitLayer = false;
  parse(text: string): Group {
    if (
      text.length > DEFAULT_MAXIMUM_BYTES ||
      (text.length > DEFAULT_MAXIMUM_BYTES / 3 &&
        new TextEncoder().encode(text).length > DEFAULT_MAXIMUM_BYTES)
    )
      throw new RangeError("G-code exceeds input limit.");
    return toolpath(createGcodeLoader().parse(text), this.splitLayer);
  }

  protected override async fetchAndParse(
    url: string,
    assets: AssetManager<AbortSignal>,
    options: AssetLoadOptions,
  ) {
    const split = this.splitLayer;
    return toolpath(
      await assets.load(url, createGcodeLoader(), options),
      split,
    );
  }

  protected discard(model: Group) {
    release(model);
  }
}
