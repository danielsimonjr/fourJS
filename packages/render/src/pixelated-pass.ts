import {
  ShaderGraphBuilder,
  NodeMaterialBuilder,
  type NodeMaterial,
  type ShaderGraph,
} from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import {
  copyCameraProjection,
  createFullscreenViewport,
  type Scene,
  type Camera,
  type Viewport,
} from "@fourjs/scene";
import type { ScreenEffectRenderer } from "./effect-pass.js";
import type { Renderer } from "./renderer.js";
import { RenderTarget } from "./render-target.js";

function normalMaterial(): NodeMaterial {
  const b = new NodeMaterialBuilder();
  const mv = b
    .uniform("inverseProjection", "mat4")
    .multiply(b.modelViewProjection());
  const x = mv.multiply([1, 0, 0, 0]).swizzle("xyz"),
    y = mv.multiply([0, 1, 0, 0]).swizzle("xyz"),
    z = mv.multiply([0, 0, 1, 0]).swizzle("xyz");
  const normal = b.attribute("normal"),
    yz = y.cross(z);
  // Cofactor columns give the inverse-transpose direction under nonuniform scale.
  const sign = b.constant(0).step(x.dot(yz)).multiply(2).subtract(1);
  const n = yz
    .multiply(normal.swizzle("x"))
    .add(z.cross(x).multiply(normal.swizzle("y")))
    .add(x.cross(y).multiply(normal.swizzle("z")))
    .normalize()
    .multiply(sign);
  b.output.color = b.vec4(n.multiply(0.5).add(0.5), 1);
  return b.build();
}
const graphs = new Map<number, ShaderGraph>();
function pixelGraph(depthEdges: boolean, normalEdges: boolean): ShaderGraph {
  const key = Number(depthEdges) + 2 * Number(normalEdges),
    cached = graphs.get(key);
  if (cached) return cached;
  const b = new ShaderGraphBuilder("screen"),
    size = b.uniform("grid", "vec2"),
    uv = b.uv().multiply(size).floor().add(0.5).divide(size);
  const color = b.sampler("source", uv);
  if (depthEdges || normalEdges) {
    const z = b.sampler("sourceDepth", uv).swizzle("x"),
      sign = b.uniform("depthSign", "float");
    const readNormal = (coord: typeof uv) =>
      b.sampler("normals", coord).swizzle("xyz").multiply(2).subtract(1);
    const n = normalEdges ? readNormal(uv) : null;
    let depthSum = b.constant(0),
      normalSum = b.constant(0);
    for (const direction of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const neighbor = uv.add(b.constant(direction).divide(size));
      const dz = b
        .sampler("sourceDepth", neighbor)
        .swizzle("x")
        .subtract(z)
        .multiply(sign);
      if (depthEdges) depthSum = depthSum.add(dz.saturate());
      if (n) {
        const other = readNormal(neighbor),
          bias = n.subtract(other).dot([1, 1, 1]).smoothstep(-0.01, 0.01);
        const shallower = b.constant(1).subtract(dz.step(-0.01));
        normalSum = normalSum.add(
          b
            .constant(1)
            .subtract(n.dot(other))
            .multiply(shallower)
            .multiply(bias),
        );
      }
    }
    const depth = depthSum.smoothstep(0.01, 0.02).multiply(2).floor().divide(2);
    const normalStrength = normalEdges
      ? b
          .constant(0.1)
          .step(normalSum)
          .multiply(b.uniform("normalStrength", "float"))
      : b.constant(0);
    const strength = depthEdges
      ? b
          .constant(1)
          .add(normalStrength)
          .mix(
            b
              .constant(1)
              .subtract(depth.multiply(b.uniform("depthStrength", "float"))),
            b.constant(0.25).step(depth),
          )
      : b.constant(1).add(normalStrength);
    b.output.color = color.multiply(strength);
  } else b.output.color = color;
  const graph = b.graph();
  graphs.set(key, graph);
  return graph;
}
type PixelRenderer = ScreenEffectRenderer &
  Pick<Renderer, "render" | "capabilities">;
/** Renders a scene onto a low-resolution grid and highlights its depth discontinuities and normal creases. */
export class RenderPixelatedPass {
  depthEdgeStrength = 0.4;
  normalEdgeStrength = 0.3;
  #pixelSize: number = 1;
  #beauty?: RenderTarget;
  #normals?: RenderTarget;
  #normalMaterial?: NodeMaterial;
  #disposed = false;
  readonly #projection = new Matrix4();
  constructor(pixelSize = 6) {
    this.pixelSize = pixelSize;
  }
  /** Output pixels per low-resolution sample. */
  get pixelSize(): number {
    return this.#pixelSize;
  }
  set pixelSize(value: number) {
    if (!Number.isFinite(value) || value < 1)
      throw RangeError("Pixel size must be finite and at least one.");
    this.#pixelSize = value;
  }
  /** Render a pixelated scene into the caller's target. The grid tracks target resizes and uses nearest sampling. */
  render(
    renderer: PixelRenderer,
    scene: Scene,
    camera: Camera,
    target: RenderTarget,
    clearColor: Viewport["clearColor"] = [0, 0, 0, 0],
  ): void {
    if (this.#disposed || target.disposed)
      throw Error("Pixelation requires a live pass and target.");
    if (
      ![this.depthEdgeStrength, this.normalEdgeStrength].every(
        (v) => Number.isFinite(v) && v >= 0,
      )
    )
      throw RangeError(
        "Pixelation edge strengths must be finite and nonnegative.",
      );
    const w = Math.max(1, Math.floor(target.width / this.pixelSize)),
      h = Math.max(1, Math.floor(target.height / this.pixelSize));
    const depthEdges = this.depthEdgeStrength > 0,
      normalEdges = this.normalEdgeStrength > 0;
    const capture = (depthTexture: boolean) =>
      new RenderTarget({
        width: w,
        height: h,
        format: "rgba16float",
        depthTexture,
      });
    const resize = (t: RenderTarget) => {
      if (t.width !== w || t.height !== h) t.resize(w, h);
      return t;
    };
    const beauty = resize((this.#beauty ??= capture(true))),
      view = { ...createFullscreenViewport(camera), clearColor };
    renderer.render(scene, [view], undefined, beauty);
    if (normalEdges) {
      const t = resize((this.#normals ??= capture(false))),
        m = (this.#normalMaterial ??= normalMaterial()),
        old = scene.overrideMaterial;
      const range = beauty.reversedDepthBuffer
        ? "reversed-zero-to-one"
        : renderer.capabilities.backend === "webgpu"
          ? "zero-to-one"
          : "negative-one-to-one";
      m.setUniform(
        "inverseProjection",
        Array.from(
          copyCameraProjection(camera, this.#projection, range).invert()
            .elements,
        ),
      );
      try {
        scene.overrideMaterial = m;
        renderer.render(scene, [view], undefined, t);
      } finally {
        scene.overrideMaterial = old;
      }
    }
    renderer.renderEffect({
      kind: "effect",
      source: beauty.colorTexture,
      target,
      effect: {
        kind: "graph",
        graph: pixelGraph(depthEdges, normalEdges),
        sourceDepth: depthEdges || normalEdges,
        textures: normalEdges
          ? { normals: this.#normals!.colorTexture }
          : undefined,
        uniforms: {
          grid: [w, h],
          ...(depthEdges || normalEdges
            ? { depthSign: beauty.reversedDepthBuffer ? -1 : 1 }
            : {}),
          ...(depthEdges ? { depthStrength: this.depthEdgeStrength } : {}),
          ...(normalEdges ? { normalStrength: this.normalEdgeStrength } : {}),
        },
      },
    });
  }
  /** Release owned beauty, normal and depth targets and the normal material. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#beauty?.dispose();
    this.#normals?.dispose();
    this.#normalMaterial?.dispose();
  }
}
