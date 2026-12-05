/**
 * #1412b — §46 post-processing inclusion on {@link EffectRenderPass}
 * ({@link inclusionMask}), driven through {@link RenderGraph.execute}.
 */

import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  DEFAULT_LAYER_NAME,
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  defineLayer,
  layerMask,
  layerNames,
  resetLayers,
  type Viewport,
} from "@fourjs/scene";
import { afterEach, describe, expect, it } from "vitest";

import {
  COPY_EFFECT,
  NullRenderer,
  RenderGraph,
  RenderTarget,
  Renderable,
  effectPassIncludesContent,
  type EffectRenderPass,
  type RenderPass,
} from "../src/index.js";

afterEach(() => {
  resetLayers();
});

function view(camera = new OrthographicCamera()): Viewport {
  return createFullscreenViewport(camera);
}

function sceneOnLayers(...layers: readonly string[]): Scene {
  const scene = new Scene();
  const mesh = new Renderable(planeGeometry(), new UnlitMaterial());
  mesh.layers = layerMask(...layers);
  scene.add(mesh);
  return scene;
}

function effectPass(
  source: RenderTarget,
  inclusionMask: number | undefined,
): EffectRenderPass {
  return {
    kind: "effect",
    source: source.colorTexture,
    effect: COPY_EFFECT,
    ...(inclusionMask === undefined ? {} : { inclusionMask }),
  };
}

describe("EffectRenderPass inclusionMask (#1412b)", () => {
  it("treats bit 0 and bit 16 as distinct inclusion masks", () => {
    const lowMask = layerMask(DEFAULT_LAYER_NAME);
    expect(defineLayer(DEFAULT_LAYER_NAME)).toBe(0);
    while (layerNames().length < 16) {
      defineLayer(`effect-pass-pad-${String(layerNames().length)}`);
    }
    const highIndex = defineLayer("effect-pass-high-bit");
    expect(highIndex).toBe(16);
    const highMask = layerMask("effect-pass-high-bit");
    expect(lowMask).toBe(1);
    expect(highMask).toBe(65536);
    expect(lowMask).not.toBe(highMask);
    expect(
      effectPassIncludesContent(effectPass(target(), lowMask), highMask),
    ).toBe(false);
    expect(
      effectPassIncludesContent(effectPass(target(), highMask), lowMask),
    ).toBe(false);
  });

  it("skips a grade pass when only layer-B content reached the source scene pass", () => {
    const layerA = "effect-pass-layer-alpha";
    const layerB = "effect-pass-layer-beta";
    defineLayer(layerA);
    defineLayer(layerB);

    const source = new RenderTarget({ width: 4, height: 4 });
    const scene = sceneOnLayers(layerB);
    const camera = new OrthographicCamera();
    camera.layers = layerMask(layerB);
    const renderer = new NullRenderer();

    const graph = new RenderGraph();
    graph.addPass("world", {
      root: scene,
      views: [view(camera)],
      target: source,
    });
    const included: RenderPass = {
      ...effectPass(source, layerMask(layerA)),
      target: target(),
    };
    graph.addPass("present", included, { inputs: ["world"] });

    expect(graph.execute(renderer)).toBe(1);
    expect(renderer.renderEffectCount).toBe(0);
    expect(renderer.lastEffectPass).toBeNull();

    renderer.renderEffectCount = 0;
    const graphMatch = new RenderGraph();
    graphMatch.addPass("world", {
      root: scene,
      views: [view(camera)],
      target: source,
    });
    graphMatch.addPass("present", effectPass(source, layerMask(layerB)), {
      inputs: ["world"],
    });
    expect(graphMatch.execute(renderer)).toBe(2);
    expect(renderer.renderEffectCount).toBe(1);
    expect(renderer.lastEffectPass?.inclusionMask).toBe(layerMask(layerB));
  });

  it("does not treat DEFAULT_LAYER_NAME as always included unless the mask names it", () => {
    const onlyBeta = "effect-pass-only-beta";
    defineLayer(onlyBeta);
    const source = new RenderTarget({ width: 4, height: 4 });
    const scene = sceneOnLayers(onlyBeta);
    const camera = new OrthographicCamera();
    camera.layers = layerMask(onlyBeta);
    const renderer = new NullRenderer();
    const graph = new RenderGraph();
    graph.addPass("world", {
      root: scene,
      views: [view(camera)],
      target: source,
    });
    graph.addPass(
      "present",
      {
        ...effectPass(source, layerMask(DEFAULT_LAYER_NAME)),
        target: target(),
      },
      {
        inputs: ["world"],
      },
    );
    expect(graph.execute(renderer)).toBe(1);
    expect(renderer.renderEffectCount).toBe(0);
  });
});

function target(): RenderTarget {
  return new RenderTarget({ width: 4, height: 4 });
}
