import {
  ShaderGraphBuilder,
  UnlitMaterial,
  type ShaderGraph,
} from "@fourjs/materials";
import {
  createFullscreenViewport,
  type Node,
  type Camera,
  type Scene,
} from "@fourjs/scene";
import {
  COPY_EFFECT,
  type ScreenEffectRenderer,
  type GraphEffect,
} from "./effect-pass.js";
import { Renderable } from "./renderable.js";
import { RenderTarget } from "./render-target.js";
import type { Renderer } from "./renderer.js";

type Stage = "depth" | "mask" | "edge" | "blur" | "overlay";
const stages = new Map<Stage, ShaderGraph>();
function graph(stage: Stage): ShaderGraph {
  const cached = stages.get(stage);
  if (cached) return cached;
  const b = new ShaderGraphBuilder("screen"),
    uv = b.uv();
  if (stage === "depth" || stage === "mask") {
    const z = b.sampler("sourceDepth").swizzle("x"),
      flip = b.uniform("reverse", "float");
    const d = z.mix(b.constant(1).subtract(z), flip);
    if (stage === "depth") {
      const scaled = d.multiply(1024);
      b.output.color = b.vec4(
        scaled.floor().divide(1024),
        scaled.fract(),
        0,
        1,
      );
    } else {
      const packed = b.sampler("occluders"),
        occ = packed.swizzle("x").add(packed.swizzle("y").divide(1024));
      const outside = b.constant(1).step(d),
        hidden = occ.add(1e-7).step(d);
      b.output.color = b.vec4(outside, outside.max(hidden), 0, 1);
    }
  } else if (stage === "edge") {
    const step = b.uniform("texel", "vec2");
    const taps = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].map((dir) => b.sampler("source", uv.add(step.multiply(dir))));
    const dx = taps[0].swizzle("x").subtract(taps[1].swizzle("x")),
      dy = taps[2].swizzle("x").subtract(taps[3].swizzle("x"));
    const d = b.vec2(dx, dy).length().multiply(0.5);
    const hidden = taps.map((t) => t.swizzle("y")).reduce((a, c) => a.min(c));
    b.output.color = b
      .vec4(
        b
          .uniform("visible", "vec3")
          .mix(b.uniform("hidden", "vec3"), b.constant(0.999).step(hidden)),
        1,
      )
      .multiply(d);
  } else if (stage === "blur") {
    const delta = b.uniform("delta", "vec2");
    let sum = b.sampler("source"),
      total = 1;
    for (let i = 1; i <= 4; i++) {
      const w = Math.exp((-i * i) / 8),
        offset = delta.multiply(i);
      sum = sum.add(
        b
          .sampler("source", uv.add(offset))
          .add(b.sampler("source", uv.subtract(offset)))
          .multiply(w),
      );
      total += 2 * w;
    }
    b.output.color = sum.divide(total);
  } else {
    const src = b.sampler("source"),
      edge = b
        .sampler("edges")
        .multiply(b.uniform("strength", "float"))
        .multiply(b.sampler("mask").swizzle("x"));
    b.output.color = b.vec4(
      src.swizzle("xyz").add(edge.swizzle("xyz").multiply(edge.swizzle("w"))),
      src.swizzle("w"),
    );
  }
  const result = b.graph();
  stages.set(stage, result);
  return result;
}

type OutlineRenderer = ScreenEffectRenderer & Pick<Renderer, "render">;
/** Additive screen-space outlines for selected meshes and mesh descendants, including hidden silhouettes. */
export class SelectiveOutlinePass {
  visibleEdgeColor: readonly [number, number, number] = [1, 1, 1];
  hiddenEdgeColor: readonly [number, number, number] = [0.1, 0.04, 0.02];
  edgeThickness = 1;
  edgeStrength = 3;
  downSampleRatio = 2;
  readonly #material = new UnlitMaterial({ side: "double" });
  #buffers?: {
    depth: RenderTarget;
    occluders: RenderTarget;
    mask: RenderTarget;
    edge: RenderTarget;
    small: RenderTarget;
  };
  #disposed = false;
  /** Composite the selected silhouettes over a rendered scene color target. The source and output are caller-owned. */
  render(
    r: OutlineRenderer,
    scene: Scene,
    camera: Camera,
    selected: readonly Node[],
    source: RenderTarget,
    target: RenderTarget | null = null,
  ): void {
    if (
      this.#disposed ||
      source.disposed ||
      target?.disposed ||
      target === source
    )
      throw Error(
        "Outlining requires a live pass and distinct live source and destination.",
      );
    if (
      ![
        this.edgeThickness,
        this.edgeStrength,
        ...this.visibleEdgeColor,
        ...this.hiddenEdgeColor,
      ].every((v) => Number.isFinite(v) && v >= 0) ||
      !Number.isFinite(this.downSampleRatio) ||
      this.downSampleRatio < 1
    )
      throw RangeError(
        "Invalid outline thickness, strength, color or sample ratio.",
      );
    if (!selected.length || this.edgeStrength === 0) {
      r.renderEffect({
        kind: "effect",
        source: source.colorTexture,
        target,
        effect: COPY_EFFECT,
      });
      return;
    }
    const { width, height } = source,
      w = Math.max(1, Math.round(width / this.downSampleRatio)),
      h = Math.max(1, Math.round(height / this.downSampleRatio));
    const surface = (small = false, depth = false) =>
      new RenderTarget({
        width: small ? w : width,
        height: small ? h : height,
        format: "rgba16float",
        depth,
        depthTexture: depth,
      });
    const buffers = (this.#buffers ??= {
      depth: surface(false, true),
      occluders: surface(),
      mask: surface(),
      small: surface(true),
      edge: surface(true),
    });
    if (buffers.depth.width !== width || buffers.depth.height !== height)
      for (const t of [buffers.depth, buffers.occluders, buffers.mask])
        t.resize(width, height);
    if (buffers.small.width !== w || buffers.small.height !== h)
      for (const t of [buffers.small, buffers.edge]) t.resize(w, h);
    const draw = (
      stage: Stage,
      input: RenderTarget,
      output: RenderTarget | null,
      uniforms?: GraphEffect["uniforms"],
      textures?: GraphEffect["textures"],
    ) =>
      r.renderEffect({
        kind: "effect",
        source: input.colorTexture,
        target: output,
        effect: {
          kind: "graph",
          graph: graph(stage),
          sourceDepth: stage === "depth" || stage === "mask",
          textures,
          uniforms,
        },
      });
    const roots = new Set(selected),
      meshes: { node: Renderable; layers: number; selected: boolean }[] = [];
    const visit = (node: Node, inherited: boolean) => {
      const selection = inherited || roots.has(node);
      if (node instanceof Renderable)
        meshes.push({
          node,
          layers: node.layers,
          selected: selection && node.geometry.mode === "triangles",
        });
      for (const child of node.children) visit(child, selection);
    };
    visit(scene, false);
    const view = {
        ...createFullscreenViewport(camera),
        clearColor: [0, 0, 0, 0] as [number, number, number, number],
      },
      previous = scene.overrideMaterial;
    try {
      scene.overrideMaterial = this.#material;
      for (const m of meshes) if (m.selected) m.node.layers = 0;
      r.render(scene, [view], undefined, buffers.depth);
      draw("depth", buffers.depth, buffers.occluders, {
        reverse: Number(buffers.depth.reversedDepthBuffer),
      });
      for (const m of meshes) m.node.layers = m.selected ? m.layers : 0;
      r.render(scene, [view], undefined, buffers.depth);
      draw(
        "mask",
        buffers.depth,
        buffers.mask,
        { reverse: Number(buffers.depth.reversedDepthBuffer) },
        { occluders: buffers.occluders.colorTexture },
      );
    } finally {
      scene.overrideMaterial = previous;
      for (const m of meshes) m.node.layers = m.layers;
    }
    r.renderEffect({
      kind: "effect",
      source: buffers.mask.colorTexture,
      target: buffers.small,
      effect: COPY_EFFECT,
    });
    draw("edge", buffers.small, buffers.edge, {
      texel: [1 / w, 1 / h],
      visible: this.visibleEdgeColor,
      hidden: this.hiddenEdgeColor,
    });
    draw("blur", buffers.edge, buffers.small, {
      delta: [this.edgeThickness / (4 * w), 0],
    });
    draw("blur", buffers.small, buffers.edge, {
      delta: [0, this.edgeThickness / (4 * h)],
    });
    draw(
      "overlay",
      source,
      target,
      { strength: this.edgeStrength },
      { mask: buffers.mask.colorTexture, edges: buffers.edge.colorTexture },
    );
  }
  /** Release the private depth, mask and convolution surfaces and capture material. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#material.dispose();
    if (this.#buffers)
      for (const t of Object.values(this.#buffers)) t.dispose();
  }
}
