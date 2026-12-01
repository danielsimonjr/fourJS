import { Matrix3, Matrix4 } from "@fourjs/math";
import { copyCameraProjection } from "@fourjs/scene";
import type {
  NodeMaterial,
  ShaderExpression,
  ShaderGraphBuilder,
} from "@fourjs/materials";
import type { ShaderDrawContext } from "./shader-draw-hooks.js";

const members = {
  projection: "mat4",
  inverseProjection: "mat4",
  view: "mat4",
  world: "mat4",
  normal: "mat3",
  position: "vec3",
  near: "float",
  far: "float",
  index: "float",
  viewport: "vec4",
} as const;

/** Per-view camera values available in a surface shader's vertex and fragment stages. */
export type ShaderCameraMember = keyof typeof members;

/** Bind live camera state to shader expressions. Attach update as the material's per-viewport draw hook. */
export class ShaderCameraBindings {
  readonly #builder: ShaderGraphBuilder;
  readonly #names = new Map<string, ShaderCameraMember>();
  readonly #bindings = new WeakMap<
    NodeMaterial,
    Map<ShaderCameraMember, Float32Array>
  >();
  readonly #projection = new Matrix4();
  readonly #identity = new Matrix3();

  constructor(builder: ShaderGraphBuilder) {
    if (builder.domain !== "surface")
      throw new RangeError(
        "Camera draw bindings require a surface shader graph.",
      );
    this.#builder = builder;
  }

  /** Read one member for the active camera, independent of which material or view renders first. */
  read(member: ShaderCameraMember): ShaderExpression {
    const name = "fourCamera_" + member;
    this.#names.set(name, member);
    return this.#builder.uniform(name, members[member]);
  }

  /** Assign this callback to the material slot of setShaderDrawHooks. */
  readonly update = ({
    view,
    viewport,
    viewIndex,
    depthRange,
    item,
  }: ShaderDrawContext): void => {
    const { material } = item;
    let bindings = this.#bindings.get(material);
    if (!bindings) {
      bindings = new Map();
      for (const { name } of material.reflection.uniforms) {
        const member = this.#names.get(name);
        if (member === undefined) continue;
        const data = new Float32Array(material.getUniform(name).length);
        material.bindUniformStorage(name, data);
        bindings.set(member, data);
      }
      this.#bindings.set(material, bindings);
    }
    const camera = view.camera;
    if (bindings.has("projection") || bindings.has("inverseProjection")) {
      copyCameraProjection(camera, this.#projection, depthRange);
      bindings.get("projection")?.set(this.#projection.elements);
      const inverse = bindings.get("inverseProjection");
      if (inverse) inverse.set(this.#projection.invert().elements);
    }
    const world = camera.transform.worldMatrix.elements;
    bindings.get("world")?.set(world);
    bindings.get("view")?.set(camera.viewMatrix.elements);
    bindings
      .get("normal")
      ?.set((camera.normalMatrix ?? this.#identity).elements);
    const position = bindings.get("position");
    if (position) {
      position[0] = world[12];
      position[1] = world[13];
      position[2] = world[14];
    }
    const near = bindings.get("near"),
      far = bindings.get("far"),
      index = bindings.get("index"),
      rect = bindings.get("viewport");
    if (near) near[0] = camera.near;
    if (far) far[0] = camera.far;
    if (index) index[0] = view.cameraIndex ?? viewIndex;
    if (rect) {
      rect[0] = viewport.x;
      rect[1] = viewport.y;
      rect[2] = viewport.width;
      rect[3] = viewport.height;
    }
  };
}
