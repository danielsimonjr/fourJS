import { BufferAttribute, type BufferGeometry } from "@fourjs/geometry";
import type { Node } from "@fourjs/scene";
import type { Renderer } from "./renderer.js";
import type { ShaderDrawContext } from "./shader-draw-hooks.js";
import { setDerivedShaderAttribute } from "./shader-attribute-references.js";

interface Pose {
  geometry: BufferGeometry;
  frame: number;
  previous: BufferAttribute;
  completed: Float32Array;
}

/** Draw-time vertex history for velocity derived from a CPU-deformed surface. */
export class ShaderSkinHistory {
  readonly #history = new WeakMap<Renderer, WeakMap<Node, Pose>>();
  readonly #attributes = new WeakMap<Node, BufferAttribute>();
  readonly #read = (node?: Node) => node && this.#attributes.get(node);

  constructor(readonly name: string) {}

  prepare({ renderer, object, item, frameId }: ShaderDrawContext): void {
    if (!object) return;
    let objects = this.#history.get(renderer);
    if (!objects) this.#history.set(renderer, (objects = new WeakMap()));
    let pose = objects.get(object);
    const geometry = item.geometry,
      positions = geometry.positions;
    if (
      !pose ||
      pose.geometry !== geometry ||
      pose.completed.length !== positions.length
    ) {
      pose = {
        geometry,
        frame: frameId,
        previous: new BufferAttribute(positions.slice(), 3),
        completed: positions.slice(),
      };
      objects.set(object, pose);
    } else if (pose.frame !== frameId) {
      pose.frame = frameId;
      pose.previous.array.set(pose.completed);
      pose.previous.markDirty();
    }
    this.#attributes.set(object, pose.previous);
    setDerivedShaderAttribute(item.material, this.name, this.#read);
  }
  commit({ renderer, object, item }: ShaderDrawContext): void {
    if (object)
      this.#history
        .get(renderer)
        ?.get(object)
        ?.completed.set(item.geometry.positions);
  }
}
