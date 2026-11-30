import { BufferAttribute, BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterial,
  NodeMaterialBuilder,
  type Material,
} from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import {
  createFullscreenViewport,
  resolveWorldTransforms,
  Scene,
  type Camera,
  type Node,
} from "@fourjs/scene";
import { Mesh } from "./mesh.js";
import { Renderable } from "./renderable.js";
import type { Renderer } from "./renderer.js";
import type { RenderTarget } from "./render-target.js";

function velocityGraph(deformed: boolean) {
  const b = new NodeMaterialBuilder();
  const local = b.vec4(b.attribute("position"), 1);
  const projected = (name: string, position: typeof local) =>
    b.uniform(name, "mat4").multiply(position);
  const ndc = (clip: ReturnType<typeof projected>) =>
    clip.swizzle("xy").divide(clip.swizzle("w").max(0.00001));
  const current = projected("current", local),
    previous = projected(
      "previous",
      deformed
        ? b.vec4(b.customAttribute("previousPosition", "vec3"), 1)
        : local,
    );
  b.output.color = b.vec4(
    ndc(current)
      .subtract(ndc(previous))
      .multiply(0.5)
      .multiply(b.constant(0.00001).step(previous.swizzle("w"))),
    0,
    1,
  );
  return b.graph();
}

interface Pose {
  matrix: Matrix4;
  source: BufferGeometry;
  positions?: Float32Array;
}

interface History {
  scene: Scene;
  width: number;
  height: number;
  poses: WeakMap<Node, Pose>;
}

/** Captures current minus previous projected positions of opaque surfaces, including morph and skeletal poses, in signed UV units. */
export class MotionVectorPass {
  #history = new WeakMap<object, History>();
  readonly #materials: NodeMaterial[] = [];
  readonly #deformedMaterials: NodeMaterial[] = [];
  readonly #posedGeometry: BufferGeometry[] = [];
  readonly #graph = velocityGraph(false);
  readonly #deformedGraph = velocityGraph(true);
  #disposed = false;

  /** Start a new exposure history, optionally for only one view key (a camera by default). */
  reset(view?: object): void {
    if (view) this.#history.delete(view);
    else this.#history = new WeakMap();
  }

  /** Write an RGBA16F velocity image into a caller-owned depth-equipped target. */
  render(
    renderer: Pick<Renderer, "render">,
    scene: Scene,
    camera: Camera,
    target: RenderTarget,
    viewKey: object = camera,
  ): void {
    if (
      this.#disposed ||
      target.disposed ||
      target.format !== "rgba16float" ||
      !target.depth
    )
      throw new Error(
        "Motion vectors require a live pass and a depth-equipped RGBA16F target.",
      );
    resolveWorldTransforms(scene);
    camera.updateViewMatrix();
    const vp = new Matrix4()
      .copy(camera.projectionMatrix)
      .multiply(camera.viewMatrix);
    const history = this.#history.get(viewKey);
    const prior =
      history?.scene === scene &&
      history.width === target.width &&
      history.height === target.height
        ? history.poses
        : undefined;
    const poses = new WeakMap<Node, Pose>();
    const capture = new Scene();
    let allocated = 0,
      deformedMaterials = 0,
      deformedMeshes = 0;

    const add = (node: Renderable<Material | readonly Material[]>) => {
      const current = vp.clone().multiply(node.transform.worldMatrix);
      const mesh: Mesh | undefined =
        node instanceof Mesh ? (node as Mesh) : undefined;
      const source = mesh?.bindGeometry ?? node.geometry;
      const last = prior?.get(node);
      const previous =
        last?.source === source &&
        (!last.positions || last.positions.length === source.positions.length)
          ? last
          : undefined;
      let posed: BufferGeometry | undefined;
      let deformed = false;
      const slots: NodeMaterial[] = [];
      const grouped = Array.isArray(node.material);
      const original: readonly Material[] = grouped
        ? (node.material as readonly Material[])
        : [node.material as Material];
      for (let i = 0; i < original.length; i++) {
        const m = original[i];
        if (
          !m ||
          m.disposed ||
          m.transparent ||
          !m.depthTest ||
          !m.depthWrite ||
          !m.colorWrite ||
          ("alphaCutoff" in m && m.alphaCutoff != null) ||
          m instanceof NodeMaterial
        )
          continue;
        if (!posed) {
          posed = mesh?.updateCpuGeometry(undefined, undefined, true) ?? source;
          deformed = posed !== source || Boolean(previous?.positions);
        }
        const velocity = deformed
          ? (this.#deformedMaterials[deformedMaterials++] ??= new NodeMaterial(
              this.#deformedGraph,
            ))
          : (this.#materials[allocated++] ??= new NodeMaterial(this.#graph));
        velocity.side = m.side;
        velocity.depthFunc = m.depthFunc;
        velocity.setUniform("current", Array.from(current.elements));
        velocity.setUniform(
          "previous",
          Array.from((previous?.matrix ?? current).elements),
        );
        slots[i] = velocity;
      }
      if (!posed) return;
      const geometry = deformed
        ? this.#poseBuffer(
            deformedMeshes++,
            source,
            posed.positions,
            previous
              ? (previous.positions ?? source.positions)
              : posed.positions,
          )
        : source;
      const proxy = new Mesh(geometry, grouped ? slots : slots[0], {
        renderLayer: node.renderLayer,
        renderOrder: node.renderOrder,
        scissor: node.scissor,
        frustumCulled: node.frustumCulled,
        castShadow: false,
        receiveShadow: false,
      });
      proxy.layers = node.layers;
      proxy.transform.matrixAutoUpdate = false;
      proxy.transform.setLocalMatrix(node.transform.worldMatrix);
      capture.add(proxy);
      poses.set(node, {
        matrix: current,
        source,
        positions: posed !== source ? posed.positions.slice() : undefined,
      });
    };
    const visit = (node: Node) => {
      if (!node.visible || !node.enabled) return;
      const type = node.constructor;
      if (
        node instanceof Renderable &&
        (type === Renderable || type === Mesh) &&
        node.layers & camera.layers &&
        (node instanceof Mesh ? (node as Mesh).bindGeometry : node.geometry)
          .mode === "triangles"
      )
        add(node as Renderable<Material | readonly Material[]>);
      for (const child of node.children) visit(child);
    };
    visit(scene);
    resolveWorldTransforms(capture);
    renderer.render(
      capture,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 0] }],
      undefined,
      target,
    );
    this.#history.set(viewKey, {
      scene,
      width: target.width,
      height: target.height,
      poses,
    });
  }

  #poseBuffer(
    slot: number,
    source: BufferGeometry,
    positions: Float32Array,
    previous: Float32Array,
  ): BufferGeometry {
    let buffer = this.#posedGeometry[slot];
    if (
      !buffer ||
      buffer.positions.length !== positions.length ||
      buffer.indices !== source.indices
    ) {
      buffer?.dispose();
      buffer = new BufferGeometry({
        positions: new Float32Array(positions.length),
        indices: source.indices,
      });
      buffer.setAttribute(
        "previousPosition",
        new BufferAttribute(new Float32Array(positions.length), 3),
      );
      this.#posedGeometry[slot] = buffer;
    }
    const old = buffer.getAttribute("previousPosition")!;
    old.array.set(previous);
    old.markDirty();
    buffer.positions.set(positions);
    buffer.markDirty();
    buffer.clearGroups();
    for (const g of source.groups)
      buffer.addGroup(g.start, g.count, g.materialIndex);
    buffer.setDrawRange(source.drawRange.start, source.drawRange.count);
    return buffer;
  }

  /** Release the pass's velocity materials, pose buffers and per-view history. */
  dispose(): void {
    this.#disposed = true;
    for (const material of this.#materials) material.dispose();
    for (const material of this.#deformedMaterials) material.dispose();
    for (const buffer of this.#posedGeometry) buffer.dispose();
    this.#deformedMaterials.length = this.#posedGeometry.length = 0;
    this.#materials.length = 0;
    this.reset();
  }
}
