import type { MaterialUniformGroup, NodeMaterial } from "@fourjs/materials";
import type { Renderer } from "./renderer.js";
import type { ShaderDrawContext } from "./shader-draw-hooks.js";
import { shaderFrame } from "./shader-frame.js";

/** Select when the renderer samples the source uniform values. */
export type ShaderUniformFrequency = "manual" | "object" | "render" | "frame";

interface Snapshot {
  epoch?: number;
  version?: number;
  values?: MaterialUniformGroup;
}

interface Buffers {
  shared: Snapshot;
  objects: WeakMap<object, WeakMap<NodeMaterial, Snapshot>>;
}

/** Schedules named uniform values across material draws, render calls and animation frames. */
export class ShaderUniformGroup {
  readonly #buffers = new WeakMap<Renderer, Buffers>();
  #version = 0;

  constructor(
    readonly values: MaterialUniformGroup,
    readonly frequency: ShaderUniformFrequency = "manual",
    readonly shared = frequency === "render" || frequency === "frame",
  ) {}

  /** Sample the latest values on the next use, including within the current frame. */
  invalidate(): void {
    this.#version++;
  }

  /** Install as an object draw hook on every participating material. */
  readonly update = (context: ShaderDrawContext): void => {
    const material = context.item.material;
    if (this.frequency === "object") {
      this.values.copyTo(material);
      return;
    }
    const epoch =
      this.frequency === "frame"
        ? (shaderFrame(context.renderer) ?? context.frameId)
        : this.frequency === "render"
          ? context.frameId
          : 0;
    const buffer = this.#buffer(context);
    if (
      !buffer.values ||
      buffer.epoch !== epoch ||
      buffer.version !== this.#version
    ) {
      buffer.values = this.values.clone();
      buffer.epoch = epoch;
      buffer.version = this.#version;
    }
    buffer.values.copyTo(material);
  };

  #buffer(context: ShaderDrawContext): Snapshot {
    let buffers = this.#buffers.get(context.renderer);
    if (!buffers) {
      buffers = { shared: {}, objects: new WeakMap() };
      this.#buffers.set(context.renderer, buffers);
    }
    if (this.shared) return buffers.shared;
    const object = context.object ?? context.item.worldMatrix;
    let materials = buffers.objects.get(object);
    if (!materials) {
      materials = new WeakMap<NodeMaterial, Snapshot>();
      buffers.objects.set(object, materials);
    }
    const material = context.item.material;
    let buffer = materials.get(material);
    if (!buffer) {
      buffer = {};
      materials.set(material, buffer);
    }
    return buffer;
  }
}
