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
import { BatchedMesh } from "./batched-mesh.js";
import { Mesh } from "./mesh.js";
import { Renderable } from "./renderable.js";
import type { Renderer } from "./renderer.js";
import type { RenderTarget } from "./render-target.js";

function velocityGraph(deformed: boolean, batched = false) {
  const b = new NodeMaterialBuilder();
  const local = b.vec4(b.attribute("position"), 1);
  const projected = (name: string, position: typeof local) =>
    b.uniform(name, "mat4").multiply(position);
  const ndc = (clip: ReturnType<typeof projected>) =>
    clip.swizzle("xy").divide(clip.swizzle("w").max(0.00001));
  const current = projected("current", local),
    previous = projected(
      "previous",
      batched
        ? b.customAttribute("previousBatchPosition", "vec4")
        : deformed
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

interface InstanceSpan {
  shape: number;
  offset: number;
}

interface Pose {
  instances?: Map<number, InstanceSpan>;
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
  readonly #batchMaterials: NodeMaterial[] = [];
  readonly #batchGeometry: BufferGeometry[] = [];
  readonly #batchGraph = velocityGraph(false, true);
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
      deformedMeshes = 0,
      batchCount = 0;

    const add = (node: Renderable<Material | readonly Material[]>) => {
      const current = vp.clone().multiply(node.transform.worldMatrix);
      const mesh: Mesh | undefined =
        node instanceof Mesh ? (node as Mesh) : undefined;
      const batch =
        node instanceof BatchedMesh
          ? (node as BatchedMesh<Material>)
          : undefined;
      const source = mesh?.bindGeometry ?? node.geometry;
      const last = prior?.get(node);
      const previous =
        (batch && last?.instances) ||
        (last?.source === source &&
          (!last.positions ||
            last.positions.length === source.positions.length))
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
          m.visible === false ||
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
        const velocity = batch
          ? (this.#batchMaterials[batchCount] ??= new NodeMaterial(
              this.#batchGraph,
            ))
          : deformed
            ? (this.#deformedMaterials[deformedMaterials++] ??=
                new NodeMaterial(this.#deformedGraph))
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
      let instances: Map<number, InstanceSpan> | undefined;
      let geometry: BufferGeometry;
      if (batch) {
        const spans = new Map<number, InstanceSpan>();
        instances = spans;
        const previousPositions = previous?.positions;
        const historyPositions = new Float32Array(4 * source.vertexCount);
        const sorted = batch.visitCameraGeometry(
          camera,
          (id, shape, offset, count) => {
            spans.set(id, { shape, offset });
            const before = previous?.instances?.get(id);
            if (!before || before.shape !== shape || !previousPositions) return;
            for (let i = 0; i < count; i++) {
              const src = 3 * (before.offset + i),
                dst = 4 * (offset + i);
              historyPositions[dst] = previousPositions[src];
              historyPositions[dst + 1] = previousPositions[src + 1];
              historyPositions[dst + 2] = previousPositions[src + 2];
              historyPositions[dst + 3] = 1;
            }
          },
        );
        geometry = this.#poseBuffer(
          batchCount++,
          sorted,
          source.positions,
          historyPositions,
          true,
        );
      } else
        geometry = deformed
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
        depthMode: node.depthMode,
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
        instances,
        positions:
          batch || posed !== source ? posed.positions.slice() : undefined,
      });
    };
    const visit = (node: Node) => {
      if (!node.visible || !node.enabled) return;
      const type = node.constructor;
      if (
        node instanceof Renderable &&
        (type === Renderable || type === Mesh || type === BatchedMesh) &&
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
    batch = false,
  ): BufferGeometry {
    const buffers = batch ? this.#batchGeometry : this.#posedGeometry;
    const name = batch ? "previousBatchPosition" : "previousPosition";
    let buffer = buffers[slot];
    if (
      !buffer ||
      buffer.positions.length !== positions.length ||
      (!batch && buffer.indices !== source.indices)
    ) {
      buffer?.dispose();
      buffer = new BufferGeometry({
        positions: new Float32Array(positions.length),
        indices: source.indices,
      });
      buffer.setAttribute(
        name,
        new BufferAttribute(new Float32Array(previous.length), batch ? 4 : 3),
      );
      buffers[slot] = buffer;
    }
    if (buffer.indices !== source.indices) buffer.indices = source.indices;
    const old = buffer.getAttribute(name)!;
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
    for (const material of this.#batchMaterials) material.dispose();
    for (const buffer of this.#batchGeometry) buffer.dispose();
    this.#batchMaterials.length = this.#batchGeometry.length = 0;
    for (const buffer of this.#posedGeometry) buffer.dispose();
    this.#deformedMaterials.length = this.#posedGeometry.length = 0;
    this.#materials.length = 0;
    this.reset();
  }
}
