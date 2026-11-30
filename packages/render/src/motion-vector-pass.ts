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

function velocityGraph() {
  const b = new NodeMaterialBuilder();
  const local = b.vec4(b.attribute("position"), 1);
  const projected = (name: string) => b.uniform(name, "mat4").multiply(local);
  const ndc = (clip: ReturnType<typeof projected>) =>
    clip.swizzle("xy").divide(clip.swizzle("w").max(0.00001));
  const current = projected("current"),
    previous = projected("previous");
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

interface History {
  scene: Scene;
  width: number;
  height: number;
  poses: WeakMap<Node, Matrix4>;
}

/** Captures current minus previous projected positions of rigid opaque surfaces in signed UV units. */
export class MotionVectorPass {
  #history = new WeakMap<object, History>();
  readonly #materials: NodeMaterial[] = [];
  readonly #graph = velocityGraph();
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
    const poses = new WeakMap<Node, Matrix4>();
    const capture = new Scene();
    let allocated = 0;

    const add = (node: Renderable<Material | readonly Material[]>) => {
      const current = vp.clone().multiply(node.transform.worldMatrix);
      const previous = prior?.get(node) ?? current;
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
        const velocity = (this.#materials[allocated] ??= new NodeMaterial(
          this.#graph,
        ));
        allocated++;
        velocity.side = m.side;
        velocity.depthFunc = m.depthFunc;
        velocity.setUniform("current", Array.from(current.elements));
        velocity.setUniform("previous", Array.from(previous.elements));
        slots[i] = velocity;
      }
      if (!slots.length) return;
      const proxy = new Mesh(node.geometry, grouped ? slots : slots[0], {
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
      poses.set(node, current);
    };
    const visit = (node: Node) => {
      if (!node.visible || !node.enabled) return;
      const type = node.constructor;
      if (
        node instanceof Renderable &&
        (type === Renderable || type === Mesh) &&
        node.layers & camera.layers &&
        node.geometry.mode === "triangles" &&
        !(
          node instanceof Mesh &&
          (node.skeleton || node.morphTargetWeights?.some(Boolean))
        )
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

  /** Release the pass's velocity materials and per-view history. */
  dispose(): void {
    this.#disposed = true;
    for (const material of this.#materials) material.dispose();
    this.#materials.length = 0;
    this.reset();
  }
}
