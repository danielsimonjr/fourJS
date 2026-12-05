/**
 * Challenger cases for #1412b / PR #1527 — §46 inclusion masks on
 * {@link EffectRenderPass}. These attacks do not change implementation.
 *
 * three.js r187 `Layers` (`src/core/Layers.js`): 32 channels, constructor mask
 * `1 | 0` (layer 0 only), `test` is `(this.mask & layers.mask) !== 0`, `set`
 * uses `>>> 0`, `enable`/`disable`/`toggle` use signed `1 << channel | 0`.
 * Default objects are layer 0; they are not members of any other channel.
 */

import { FourError } from "@fourjs/core";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Frustum, Matrix4 } from "@fourjs/math";
import {
  ALL_LAYERS,
  DEFAULT_LAYER_NAME,
  Group,
  LAYER_COUNT,
  NO_LAYERS,
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  defineLayer,
  layerMask,
  resetLayers,
  resolveWorldTransforms,
  type Viewport,
} from "@fourjs/scene";
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  COPY_EFFECT,
  NullRenderer,
  RenderGraph,
  RenderTarget,
  Renderable,
  buildRenderList,
  buildViewRenderList,
  effectPassInclusionMask,
  effectPassIncludesContent,
  validateEffectRenderPass,
  type EffectRenderPass,
} from "../src/index.js";

afterEach(() => {
  resetLayers();
});

function view(camera = new OrthographicCamera()): Viewport {
  return createFullscreenViewport(camera);
}

function meshOn(...layers: readonly string[]): Renderable {
  const mesh = new Renderable(planeGeometry(), new UnlitMaterial());
  if (layers.length > 0) mesh.layers = layerMask(...layers);
  return mesh;
}

function sceneOnLayers(...layers: readonly string[]): Scene {
  const scene = new Scene();
  scene.add(meshOn(...layers));
  return scene;
}

function target(): RenderTarget {
  return new RenderTarget({ width: 4, height: 4 });
}

function effectPass(
  source: RenderTarget,
  inclusionMask: number | undefined,
  destination?: RenderTarget,
): EffectRenderPass {
  return {
    kind: "effect",
    source: source.colorTexture,
    effect: COPY_EFFECT,
    ...(destination === undefined ? {} : { target: destination }),
    ...(inclusionMask === undefined ? {} : { inclusionMask }),
  };
}

/** r187 `Layers.test` — signed 32-bit `&`, no `>>> 0`. */
function r187LayersTest(a: number, b: number): boolean {
  return (a & b) !== 0;
}

function r187Set(channel: number): number {
  return ((1 << channel) | 0) >>> 0;
}

function r187Enable(mask: number, channel: number): number {
  return mask | (1 << channel) | 0;
}

function r187Disable(mask: number, channel: number): number {
  return mask & ~((1 << channel) | 0);
}

function r187Toggle(mask: number, channel: number): number {
  return mask ^ ((1 << channel) | 0);
}

describe("challenger — backward compatibility (omitted inclusionMask)", () => {
  it("runs an unmasked effect with empty inputs, matching pre-#1412b", () => {
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("present", effectPass(target(), undefined));
    expect(graph.execute(renderer)).toBe(1);
    expect(renderer.renderEffectCount).toBe(1);
  });

  it("runs an unmasked effect whose scene input has no drawables", () => {
    const renderer = new NullRenderer();
    const source = target();
    const graph = new RenderGraph();
    graph.addPass("world", {
      root: new Scene(),
      views: [view()],
      target: source,
    });
    graph.addPass("present", effectPass(source, undefined), {
      inputs: ["world"],
    });
    expect(graph.execute(renderer)).toBe(2);
    expect(renderer.renderEffectCount).toBe(1);
  });

  it("runs an unmasked effect whose only input is a custom pass", () => {
    const renderer = new NullRenderer();
    const source = target();
    const graph = new RenderGraph();
    graph.addPass("bake", {
      kind: "custom",
      target: source,
      execute: (r) => {
        r.render(new Scene(), [view()], undefined, source);
      },
    });
    graph.addPass("present", effectPass(source, undefined), {
      inputs: ["bake"],
    });
    expect(graph.execute(renderer)).toBe(2);
    expect(renderer.renderEffectCount).toBe(1);
  });

  it("runs an unmasked chain whose source is another effect pass", () => {
    const renderer = new NullRenderer();
    const worldTarget = target();
    const mid = target();
    const graph = new RenderGraph();
    graph.addPass("world", {
      root: sceneOnLayers(DEFAULT_LAYER_NAME),
      views: [view()],
      target: worldTarget,
    });
    graph.addPass("copy", effectPass(worldTarget, undefined, mid), {
      inputs: ["world"],
    });
    graph.addPass("present", effectPass(mid, undefined), { inputs: ["copy"] });
    expect(graph.execute(renderer)).toBe(3);
    expect(renderer.renderEffectCount).toBe(2);
  });
});

describe("challenger — r187 Layers bit semantics", () => {
  it("treats default membership as layer 0 only, matching r187 constructor mask 1|0", () => {
    expect(layerMask(DEFAULT_LAYER_NAME)).toBe(1 | 0);
    const source = target();
    expect(effectPassIncludesContent(effectPass(source, 1 | 0), 1 | 0)).toBe(
      true,
    );
    expect(effectPassIncludesContent(effectPass(source, 1 << 1), 1 | 0)).toBe(
      false,
    );
  });

  it("matches r187 Layers.test for bits 0..31 including signed bit 31", () => {
    const source = target();
    for (let channel = 0; channel < LAYER_COUNT; channel += 1) {
      const signed = (1 << channel) | 0;
      const unsigned = signed >>> 0;
      const content = unsigned;
      expect(
        effectPassIncludesContent(effectPass(source, unsigned), content),
      ).toBe(r187LayersTest(unsigned, content));
      expect(
        effectPassIncludesContent(effectPass(source, signed), content),
      ).toBe(r187LayersTest(signed, content));
      expect(effectPassIncludesContent(effectPass(source, unsigned), 0)).toBe(
        false,
      );
    }
  });

  it("intersects multi-bit masks the way r187 test does", () => {
    const a = r187Enable(r187Set(0), 3);
    const b = r187Enable(r187Set(3), 7);
    const disjoint = r187Set(1);
    const source = target();
    expect(effectPassIncludesContent(effectPass(source, a), b)).toBe(
      r187LayersTest(a, b),
    );
    expect(effectPassIncludesContent(effectPass(source, a), disjoint)).toBe(
      r187LayersTest(a, disjoint),
    );
  });

  it("treats mask 0 as r187 disableAll: nothing included", () => {
    const source = target();
    expect(effectPassIncludesContent(effectPass(source, 0), 1)).toBe(
      r187LayersTest(0, 1),
    );
    expect(
      effectPassIncludesContent(effectPass(source, NO_LAYERS), ALL_LAYERS),
    ).toBe(false);
    const renderer = new NullRenderer();
    const world = target();
    const graph = new RenderGraph();
    graph.addPass("world", {
      root: sceneOnLayers(DEFAULT_LAYER_NAME),
      views: [view()],
      target: world,
    });
    graph.addPass("present", effectPass(world, NO_LAYERS, target()), {
      inputs: ["world"],
    });
    expect(graph.execute(renderer)).toBe(1);
    expect(renderer.renderEffectCount).toBe(0);
  });

  it("mirrors r187 set/enable/disable/toggle on the inclusion predicate", () => {
    let mask = r187Set(2);
    mask = r187Enable(mask, 5);
    mask = r187Toggle(mask, 2);
    mask = r187Disable(mask, 5);
    mask = r187Enable(mask, 0);
    const source = target();
    expect(effectPassIncludesContent(effectPass(source, mask), 1)).toBe(true);
    expect(effectPassIncludesContent(effectPass(source, mask), 1 << 2)).toBe(
      false,
    );
    expect(effectPassIncludesContent(effectPass(source, mask), 1 << 5)).toBe(
      false,
    );
  });

  it("accepts r187 enableAll's signed -1 the same way Layers.test accepts it", () => {
    const enableAll = 0xffffffff | 0;
    expect(enableAll).toBe(-1);
    const source = target();
    expect(effectPassIncludesContent(effectPass(source, enableAll), 1)).toBe(
      true,
    );
    expect(effectPassIncludesContent(effectPass(source, enableAll), 0)).toBe(
      false,
    );
    expect(() =>
      validateEffectRenderPass(effectPass(source, enableAll)),
    ).not.toThrow();
    const world = target();
    const graph = new RenderGraph();
    graph.addPass("world", {
      root: sceneOnLayers(DEFAULT_LAYER_NAME),
      views: [view()],
      target: world,
    });
    graph.addPass("present", effectPass(world, enableAll), {
      inputs: ["world"],
    });
    const renderer = new NullRenderer();
    expect(graph.execute(renderer)).toBe(2);
    expect(renderer.renderEffectCount).toBe(1);
  });

  it("does not run a no-input pass that declared a mask (content union is 0)", () => {
    const source = target();
    const pass = effectPass(source, 1 | 0);
    expect(effectPassIncludesContent(pass, 0)).toBe(false);
    const graph = new RenderGraph();
    graph.addPass("present", pass);
    const renderer = new NullRenderer();
    expect(graph.execute(renderer)).toBe(0);
    expect(renderer.renderEffectCount).toBe(0);
  });

  it("accepts signed 1<<31 (r187 enable(31)) as a well-formed inclusion mask", () => {
    const signedBit31 = (1 << 31) | 0;
    expect(signedBit31).toBeLessThan(0);
    const source = target();
    expect(
      effectPassIncludesContent(
        effectPass(source, signedBit31),
        signedBit31 >>> 0,
      ),
    ).toBe(true);
    expect(() =>
      validateEffectRenderPass(effectPass(source, signedBit31)),
    ).not.toThrow();
    const graph = new RenderGraph();
    expect(() =>
      graph.addPass("present", effectPass(source, signedBit31)),
    ).not.toThrow();
  });

  it("keeps omitted-mask execute behaviour identical to IncludesContent, including empty content", () => {
    const pass = effectPass(target(), undefined);
    expect(effectPassIncludesContent(pass, 0)).toBe(true);
    // Omitted mask is not layer-gated; `layersMatch` applies only when a mask is set.
    expect(effectPassInclusionMask(pass)).toBeUndefined();
  });
});

describe("challenger — content bit collection", () => {
  it("ORs nested drawables and ignores a Group's own layer bits", () => {
    defineLayer("group-only");
    defineLayer("leaf");
    const scene = new Scene();
    const group = new Group();
    group.layers = layerMask("group-only");
    group.add(meshOn("leaf"));
    scene.add(group);
    const source = target();
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("world", { root: scene, views: [view()], target: source });
    graph.addPass(
      "present",
      effectPass(source, layerMask("group-only"), target()),
      {
        inputs: ["world"],
      },
    );
    expect(graph.execute(renderer)).toBe(1);
    expect(renderer.renderEffectCount).toBe(0);

    const graphLeaf = new RenderGraph();
    graphLeaf.addPass("world", {
      root: scene,
      views: [view()],
      target: source,
    });
    graphLeaf.addPass("present", effectPass(source, layerMask("leaf")), {
      inputs: ["world"],
    });
    expect(graphLeaf.execute(renderer)).toBe(2);
    expect(renderer.renderEffectCount).toBe(1);
  });

  it("recomputes the union each execute when a drawable's layers change", () => {
    defineLayer("alpha");
    defineLayer("beta");
    const mesh = meshOn("alpha");
    const scene = new Scene();
    scene.add(mesh);
    const source = target();
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("world", { root: scene, views: [view()], target: source });
    graph.addPass("present", effectPass(source, layerMask("beta"), target()), {
      inputs: ["world"],
    });
    expect(graph.execute(renderer)).toBe(1);
    expect(renderer.renderEffectCount).toBe(0);
    mesh.layers = layerMask("beta");
    renderer.renderEffectCount = 0;
    expect(graph.execute(renderer)).toBe(2);
    expect(renderer.renderEffectCount).toBe(1);
    mesh.layers = layerMask("alpha");
    renderer.renderEffectCount = 0;
    expect(graph.execute(renderer)).toBe(1);
    expect(renderer.renderEffectCount).toBe(0);
  });

  it("ORs multiple scene inputs and is idempotent for duplicate names", () => {
    defineLayer("a");
    defineLayer("b");
    const sourceA = target();
    const sourceB = target();
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("left", {
      root: sceneOnLayers("a"),
      views: [view()],
      target: sourceA,
    });
    graph.addPass("right", {
      root: sceneOnLayers("b"),
      views: [view()],
      target: sourceB,
    });
    graph.addPass("present", effectPass(sourceA, layerMask("b")), {
      inputs: ["left", "right", "left"],
    });
    expect(graph.execute(renderer)).toBe(3);
    expect(renderer.renderEffectCount).toBe(1);
  });

  it("does not count invisible drawables toward the union", () => {
    defineLayer("hidden-layer");
    const mesh = meshOn("hidden-layer");
    mesh.visible = false;
    const scene = new Scene();
    scene.add(mesh);
    const source = target();
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("world", { root: scene, views: [view()], target: source });
    graph.addPass(
      "present",
      effectPass(source, layerMask("hidden-layer"), target()),
      {
        inputs: ["world"],
      },
    );
    expect(graph.execute(renderer)).toBe(1);
    expect(renderer.renderEffectCount).toBe(0);
  });

  it("does not count a frustum-culled drawable that a scene pass would not draw", () => {
    defineLayer("offscreen");
    const mesh = meshOn("offscreen");
    mesh.transform.position.set(100, 0, 0);
    mesh.frustumCulled = true;
    const scene = new Scene();
    scene.add(mesh);
    resolveWorldTransforms(scene);
    const camera = new OrthographicCamera({
      left: -4,
      right: 4,
      bottom: -4,
      top: 4,
    });
    camera.transform.position.set(0, 0, 10);
    camera.updateProjectionMatrix();
    camera.updateViewMatrix();
    const frustum = new Frustum().setFromViewProjection(
      new Matrix4().copy(camera.projectionMatrix).multiply(camera.viewMatrix),
    );
    const items = buildRenderList(scene, []);
    expect(
      buildViewRenderList(items, view(camera), [], { frustum }),
    ).toHaveLength(0);

    const source = target();
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("world", {
      root: scene,
      views: [view(camera)],
      target: source,
    });
    graph.addPass(
      "present",
      effectPass(source, layerMask("offscreen"), target()),
      {
        inputs: ["world"],
      },
    );
    expect(graph.execute(renderer)).toBe(1);
    expect(renderer.renderEffectCount).toBe(0);
  });
});

describe("challenger — skipping a pass must not leak a previous-frame target", () => {
  it("does not let a downstream unguarded pass sample a skipped pass's last write", () => {
    defineLayer("bloom");
    const mesh = meshOn("bloom");
    const scene = new Scene();
    scene.add(mesh);
    const world = target();
    const bloomOut = target();
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("world", { root: scene, views: [view()], target: world });
    graph.addPass("bloom", effectPass(world, layerMask("bloom"), bloomOut), {
      inputs: ["world"],
    });
    graph.addPass("present", effectPass(bloomOut, undefined), {
      inputs: ["bloom"],
    });

    expect(graph.execute(renderer)).toBe(3);
    expect(renderer.renderEffectCount).toBe(2);

    mesh.layers = layerMask(DEFAULT_LAYER_NAME);
    renderer.renderEffectCount = 0;
    const executed = graph.execute(renderer);
    expect(renderer.renderEffectCount).toBe(1);
    expect(renderer.lastEffectPass?.source).toBe(world.colorTexture);
    expect(renderer.lastEffectPass?.effect.kind).toBe("copy");
    expect(executed).toBe(2);
  });

  it("skips a length-3 chain after the first gated effect is skipped", () => {
    defineLayer("fx");
    const world = target();
    const a = target();
    const b = target();
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("world", {
      root: sceneOnLayers(DEFAULT_LAYER_NAME),
      views: [view()],
      target: world,
    });
    graph.addPass("a", effectPass(world, layerMask("fx"), a), {
      inputs: ["world"],
    });
    graph.addPass("b", effectPass(a, undefined, b), { inputs: ["a"] });
    graph.addPass("present", effectPass(b, undefined), { inputs: ["b"] });
    expect(graph.execute(renderer)).toBe(2);
    expect(renderer.renderEffectCount).toBe(1);
    expect(renderer.lastEffectPass?.source).toBe(world.colorTexture);
  });

  it("skips a diamond composite when one arm did not produce", () => {
    defineLayer("bloom");
    const world = target();
    const bloomOut = target();
    const copyOut = target();
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("world", {
      root: sceneOnLayers(DEFAULT_LAYER_NAME),
      views: [view()],
      target: world,
    });
    graph.addPass("bloom", effectPass(world, layerMask("bloom"), bloomOut), {
      inputs: ["world"],
    });
    graph.addPass("copy", effectPass(world, undefined, copyOut), {
      inputs: ["world"],
    });
    graph.addPass("composite", effectPass(bloomOut, undefined, target()), {
      inputs: ["bloom", "copy"],
    });
    expect(graph.execute(renderer)).toBe(2);
    expect(renderer.renderEffectCount).toBe(1);
  });

  it("skips a custom consumer of a skipped effect", () => {
    defineLayer("fx");
    const world = target();
    const fxOut = target();
    let customRan = 0;
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("world", {
      root: sceneOnLayers(DEFAULT_LAYER_NAME),
      views: [view()],
      target: world,
    });
    graph.addPass("fx", effectPass(world, layerMask("fx"), fxOut), {
      inputs: ["world"],
    });
    graph.addPass(
      "custom",
      {
        kind: "custom",
        target: target(),
        execute: () => {
          customRan += 1;
        },
      },
      { inputs: ["fx"] },
    );
    expect(graph.execute(renderer)).toBe(1);
    expect(customRan).toBe(0);
  });

  it("keeps graph order: world still renders when a later gated effect is skipped", () => {
    defineLayer("fx");
    const source = target();
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("world", {
      root: sceneOnLayers(DEFAULT_LAYER_NAME),
      views: [view()],
      target: source,
    });
    graph.addPass("present", effectPass(source, layerMask("fx")), {
      inputs: ["world"],
    });
    expect(graph.execute(renderer)).toBe(2);
    expect(renderer.renderCount).toBe(1);
    expect(renderer.renderEffectCount).toBe(1);
    expect(renderer.lastEffectPass?.source).toBe(source.colorTexture);
    expect(renderer.lastEffectPass?.effect.kind).toBe("copy");
  });
});

describe("challenger — frustum union matches the scene pass views", () => {
  it("ORs drawables visible in any view of a multi-view scene pass", () => {
    defineLayer("left-only");
    const mesh = meshOn("left-only");
    mesh.transform.position.set(-8, 0, 0);
    mesh.frustumCulled = true;
    const scene = new Scene();
    scene.add(mesh);
    resolveWorldTransforms(scene);
    const left = new OrthographicCamera({
      left: -12,
      right: -4,
      bottom: -4,
      top: 4,
    });
    left.transform.position.set(-8, 0, 10);
    left.updateProjectionMatrix();
    left.updateViewMatrix();
    const right = new OrthographicCamera({
      left: -4,
      right: 4,
      bottom: -4,
      top: 4,
    });
    right.transform.position.set(0, 0, 10);
    right.updateProjectionMatrix();
    right.updateViewMatrix();
    const source = target();
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("world", {
      root: scene,
      views: [view(left), view(right)],
      target: source,
    });
    graph.addPass("present", effectPass(source, layerMask("left-only")), {
      inputs: ["world"],
    });
    expect(graph.execute(renderer)).toBe(2);
    expect(renderer.renderEffectCount).toBe(1);
  });

  it("recomputes the union after the camera moves a drawable into the frustum", () => {
    defineLayer("offscreen");
    const mesh = meshOn("offscreen");
    mesh.transform.position.set(100, 0, 0);
    mesh.frustumCulled = true;
    const scene = new Scene();
    scene.add(mesh);
    resolveWorldTransforms(scene);
    const camera = new OrthographicCamera({
      left: -4,
      right: 4,
      bottom: -4,
      top: 4,
    });
    camera.transform.position.set(0, 0, 10);
    camera.updateProjectionMatrix();
    camera.updateViewMatrix();
    const source = target();
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("world", {
      root: scene,
      views: [view(camera)],
      target: source,
    });
    graph.addPass("present", effectPass(source, layerMask("offscreen")), {
      inputs: ["world"],
    });
    expect(graph.execute(renderer)).toBe(2);
    expect(renderer.renderEffectCount).toBe(1);
    expect(renderer.lastEffectPass?.source).toBe(source.colorTexture);
    camera.transform.position.set(100, 0, 10);
    camera.updateViewMatrix();
    resolveWorldTransforms(scene);
    renderer.renderEffectCount = 0;
    expect(graph.execute(renderer)).toBe(2);
    expect(renderer.renderEffectCount).toBe(1);
    expect(renderer.lastEffectPass?.effect.kind).not.toBeUndefined();
  });
});

describe("challenger — malformed inclusion masks", () => {
  it("refuses non-integers, NaN, strings, and out-of-range values with INVALID_SCENE_GRAPH", () => {
    const source = target();
    const bad = [
      Number.NaN,
      1.5,
      Number.POSITIVE_INFINITY,
      0x1ffffffff,
      -2147483649,
    ];
    for (const mask of bad) {
      try {
        validateEffectRenderPass(effectPass(source, mask));
        expect.unreachable(`expected FourError for ${String(mask)}`);
      } catch (error) {
        expect(error).toBeInstanceOf(FourError);
        expect((error as FourError).code).toBe("INVALID_SCENE_GRAPH");
      }
    }
    const asString = effectPass(source, 1);
    Object.assign(asString, { inclusionMask: "1" });
    try {
      validateEffectRenderPass(asString);
      expect.unreachable("expected FourError for string mask");
    } catch (error) {
      expect((error as FourError).code).toBe("INVALID_SCENE_GRAPH");
    }
  });

  it("treats signed -1, 1<<31 and unsigned 0xffffffff as well-formed masks", () => {
    const source = target();
    for (const mask of [-1, (1 << 31) | 0, 0xffffffff]) {
      expect(() =>
        validateEffectRenderPass(effectPass(source, mask)),
      ).not.toThrow();
      expect(effectPassIncludesContent(effectPass(source, mask), 1)).toBe(
        (mask & 1) !== 0,
      );
    }
    expect(effectPassIncludesContent(effectPass(source, -1), 1 << 31)).toBe(
      true,
    );
    expect(
      effectPassIncludesContent(effectPass(source, 0xffffffff), 1 << 31),
    ).toBe(true);
  });
});

describe("challenger — execute hot path allocation (§7b)", () => {
  it("constructs no Map while executing a warmed scene+effect graph", () => {
    const source = target();
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("world", {
      root: sceneOnLayers(DEFAULT_LAYER_NAME),
      views: [view()],
      target: source,
    });
    graph.addPass(
      "present",
      effectPass(source, layerMask(DEFAULT_LAYER_NAME)),
      {
        inputs: ["world"],
      },
    );
    graph.execute(renderer);

    const OriginalMap = globalThis.Map;
    let constructed = 0;
    class CountingMap<K, V> extends OriginalMap<K, V> {
      constructor(entries?: Iterable<readonly [K, V]> | null) {
        super(entries);
        constructed += 1;
      }
    }
    globalThis.Map = CountingMap;
    try {
      graph.execute(renderer);
    } finally {
      globalThis.Map = OriginalMap;
    }
    expect(constructed).toBe(0);
  });

  it("constructs no Map after a pass is removed and the graph is re-executed", () => {
    const source = target();
    const extra = target();
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("world", {
      root: sceneOnLayers(DEFAULT_LAYER_NAME),
      views: [view()],
      target: source,
    });
    graph.addPass(
      "present",
      effectPass(source, layerMask(DEFAULT_LAYER_NAME)),
      { inputs: ["world"] },
    );
    graph.addPass("later", effectPass(extra, undefined));
    graph.execute(renderer);
    expect(graph.removePass("later")).toBe(true);
    const OriginalMap = globalThis.Map;
    let constructed = 0;
    class CountingMap<K, V> extends OriginalMap<K, V> {
      constructor(entries?: Iterable<readonly [K, V]> | null) {
        super(entries);
        constructed += 1;
      }
    }
    globalThis.Map = CountingMap;
    try {
      graph.execute(renderer);
    } finally {
      globalThis.Map = OriginalMap;
    }
    expect(constructed).toBe(0);
  });
});

describe("challenger — public API, docs, ledger", () => {
  it("exports the new helpers from @fourjs/render", () => {
    expect(typeof effectPassInclusionMask).toBe("function");
    expect(typeof effectPassIncludesContent).toBe("function");
  });

  it("does not throw FourError INVALID_SCENE_GRAPH on a canonical unsigned ALL_LAYERS mask", () => {
    expect(() =>
      validateEffectRenderPass(effectPass(target(), ALL_LAYERS)),
    ).not.toThrow(FourError);
  });

  it("keeps the TSL parity ledger at 815/819", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
    const ledger = JSON.parse(
      readFileSync(join(root, "docs/parity-score.json"), "utf8"),
    ) as { creditedLowerBound: number; totalPublicBindings: number };
    expect(ledger.creditedLowerBound).toBe(815);
    expect(ledger.totalPublicBindings).toBe(819);
  });
});
