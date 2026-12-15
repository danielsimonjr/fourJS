import {
  ShaderGraphBuilder,
  type ShaderGraph,
  type ColorRGB,
} from "@fourjs/materials";
import { Matrix4, Vector4 } from "@fourjs/math";
import {
  Group,
  copyCameraProjection,
  resolveWorldTransform,
  type Node,
  type Viewport,
} from "@fourjs/scene";
import { COPY_EFFECT, type EffectRenderPass } from "./effect-pass.js";
import type { RenderTarget, RenderTargetTexture } from "./render-target.js";
import { resolveViewRect } from "./viewport-pixels.js";
import type { Texture } from "./texture.js";

/** A textured, additive square measured in framebuffer pixels. Distance 0 anchors it to the source, 0.5 to the viewport center and 1 to the opposite side. */
export class LensflareElement {
  constructor(
    public texture: Texture,
    public size = 1,
    public distance = 0,
    public color: ColorRGB = [1, 1, 1],
  ) {}
}

/** A transformable light-source position with camera-projected optical elements. */
export class Lensflare extends Group {
  readonly elements: LensflareElement[] = [];
  /** Appends an element. Rebuild the pass list after changing its membership. */
  addElement(element: LensflareElement): void {
    this.elements.push(element);
  }
}

/** Options for compositing a source and its elements over a resolved camera view. */
export interface LensflareOptions {
  /** One source or a collection sharing the same scene depth and camera view. */
  readonly flare: Lensflare | readonly Lensflare[];
  readonly view: Viewport;
  /** Scene color and sampleable depth, recorded from the same view. */
  readonly source: RenderTarget;
  readonly target?: RenderTarget | null;
  /** Caller-owned color surfaces. Two batches need one intermediate; larger collections alternate between two. */
  readonly scratch?: readonly RenderTarget[];
}

const graphs = new Map<string, ShaderGraph>();
function flareGraph(count: number, previous: boolean): ShaderGraph {
  const key = count + "/" + previous;
  const existing = graphs.get(key);
  if (existing) return existing;
  const b = new ShaderGraphBuilder("screen");
  const uv = b.attribute("uv");
  const base = b.sampler(previous ? "previous" : "source");
  const pixel = b.uniform("pixel", "vec2");
  const rect = b.uniform("viewport", "vec4");
  const light = b.uniform("light", "vec4");
  const center = light.swizzle("xy"),
    direction = light.swizzle("w");
  let visibility = b.constant(0);
  for (const y of [-6, 0, 6])
    for (const x of [-6, 0, 6]) {
      const depth = b
        .sampler("sourceDepth", center.add(pixel.multiply([x, y])))
        .swizzle("x");
      visibility = visibility.add(
        b
          .constant(0)
          .step(depth.subtract(light.swizzle("z")).multiply(direction)),
      );
    }
  const inside = (p: ReturnType<typeof b.attribute>) => {
    const v = b
      .constant(0)
      .step(p)
      .multiply(p.step([1, 1]));
    return v.swizzle("x").multiply(v.swizzle("y"));
  };
  visibility = visibility
    .multiply(1 / 9)
    .multiply(direction.abs())
    .multiply(
      inside(uv.subtract(rect.swizzle("xy")).divide(rect.swizzle("zw"))),
    );
  const midpoint = rect.swizzle("xy").add(rect.swizzle("zw").multiply(0.5));
  let rgb = base.swizzle("xyz");
  for (let i = 0; i < count; i++) {
    const shape = b.uniform("shape" + i, "vec2");
    const position = center.add(
      midpoint.subtract(center).multiply(shape.swizzle("y")).multiply(2),
    );
    const coord = uv
      .subtract(position)
      .divide(pixel.multiply(shape.swizzle("x").max(0.00001)))
      .add([0.5, 0.5]);
    const texel = b.sampler("element" + i, coord);
    const tint = b.uniform("tint" + i, "vec3");
    rgb = rgb.add(
      texel
        .swizzle("xyz")
        .multiply(tint)
        .multiply(texel.swizzle("w"))
        .multiply(inside(coord))
        .multiply(visibility),
    );
  }
  b.output.color = b.vec4(rgb, base.swizzle("w"));
  const graph = b.graph();
  graphs.set(key, graph);
  return graph;
}

/** Builds depth-tested flare passes. Each pass samples a nine-point footprint spanning the source's 16-pixel occlusion area. Moving the camera, source or elements updates the existing passes. */
export function createLensflarePasses(
  options: LensflareOptions,
): EffectRenderPass[] {
  const { source, view, flare, target = null, scratch = [] } = options;
  const groups = (flare instanceof Lensflare ? [flare] : flare).flatMap(
    (node) => {
      const slices = [];
      for (let i = 0; i < node.elements.length; i += 6)
        slices.push({ node, elements: node.elements.slice(i, i + 6) });
      return slices;
    },
  );
  const batches = groups.length;
  const intermediate = scratch.slice(0, Math.max(0, Math.min(2, batches - 1)));
  if (
    !source.depthTexture ||
    target === source ||
    intermediate.length < Math.min(2, batches - 1) ||
    new Set([source, target, ...intermediate]).size !== 2 + intermediate.length
  )
    throw new RangeError(
      "Lens flares require sampleable scene depth and distinct source, destination and scratch surfaces.",
    );
  if (!batches)
    return [
      {
        kind: "effect",
        source: source.colorTexture,
        target,
        effect: COPY_EFFECT,
      },
    ];
  const pos = new Vector4(),
    projection = new Matrix4();
  const rect = { x: 0, y: 0, width: 0, height: 0 };
  function viewport() {
    resolveViewRect(view, source.width, source.height, rect);
    return [
      rect.x / source.width,
      rect.y / source.height,
      Math.max(1, rect.width) / source.width,
      Math.max(1, rect.height) / source.height,
    ];
  }
  function light(node: Lensflare) {
    for (let p: Node | null = node; p; p = p.parent)
      if (!p.visible || !p.enabled) return [0, 0, 0, 0];
    if (!(node.layers & (view.layerMask ?? view.camera.layers)))
      return [0, 0, 0, 0];
    resolveWorldTransform(node);
    const m = node.transform.worldMatrix.elements;
    view.camera.updateViewMatrix();
    pos.set(m[12], m[13], m[14], 1).applyMatrix4(view.camera.viewMatrix);
    if (pos.z > 0) return [0, 0, 0, 0];
    pos.applyMatrix4(
      copyCameraProjection(
        view.camera,
        projection,
        source.reversedDepthBuffer ? "reversed-zero-to-one" : "zero-to-one",
      ),
    );
    const [left, bottom, width, height] = viewport();
    const x = left + (pos.x / pos.w + 1) * width * 0.5,
      y = bottom + (pos.y / pos.w + 1) * height * 0.5;
    const z = pos.z / pos.w;
    const dx = 8 / source.width,
      dy = 8 / source.height;
    if (!(
      pos.w > 0 &&
      z >= 0 &&
      z <= 1 &&
      x >= Math.max(0, left) + dx &&
      x <= Math.min(1, left + width) - dx &&
      y >= Math.max(0, bottom) + dy &&
      y <= Math.min(1, bottom + height) - dy
    ))
      return [0, 0, 0, 0];
    return [x, y, z, source.reversedDepthBuffer ? -1 : 1];
  }
  const passes: EffectRenderPass[] = [];
  for (let batch = 0; batch < batches; batch++) {
    const { node, elements } = groups[batch];
    const uniforms: Record<string, number | readonly number[]> = {
      get light() {
        return light(node);
      },
      get pixel() {
        return [1 / source.width, 1 / source.height];
      },
      get viewport() {
        return viewport();
      },
    };
    const textures: Record<string, Texture | RenderTargetTexture> = {};
    if (batch) textures.previous = intermediate[(batch - 1) % 2].colorTexture;
    elements.forEach((element, i) => {
      Object.defineProperty(uniforms, "shape" + i, {
        enumerable: true,
        get: () => [element.size, element.distance],
      });
      Object.defineProperty(uniforms, "tint" + i, {
        enumerable: true,
        get: () => element.color,
      });
      Object.defineProperty(textures, "element" + i, {
        enumerable: true,
        get: () => element.texture,
      });
    });
    passes.push({
      kind: "effect",
      source: source.colorTexture,
      target: batch === batches - 1 ? target : intermediate[batch % 2],
      effect: {
        kind: "graph",
        sourceDepth: true,
        graph: flareGraph(elements.length, batch > 0),
        uniforms,
        textures,
      },
    });
  }
  return passes;
}
