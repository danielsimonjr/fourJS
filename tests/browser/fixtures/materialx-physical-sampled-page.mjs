/**
 * Physical (lit) MaterialX sampled arithmetic against r187, on WebGL 2 and
 * WebGPU.
 *
 * The unlit sampled swatch in `materialx-sampled-swatch.ts` already compares
 * image-driven MaterialX arithmetic drawn as a flat colour. This page is the lit
 * sibling: the **same** graphs feed a physical surface's roughness and
 * metalness, so the sampled texels only become visible through r187's
 * direct-light model. A graph that read the wrong channel, the wrong texel, or
 * the texture's average would move the specular lobe and the diffuse/specular
 * split — not merely a colour.
 *
 * Three physical families are exercised — `gltf_pbr`, `standard_surface` and
 * `open_pbr_surface` — because fourJS maps their roughness and metalness from
 * different input names (`roughness`/`metallic`, `specular_roughness`/
 * `metalness`, `specular_roughness`/`base_metalness`). r187's own loader builds
 * each into a `MeshPhysicalNodeMaterial`, and its `roughnessNode` /
 * `metalnessNode` are what the reference draws.
 *
 * Three documents share one pair of graphs:
 *
 * - `base` — roughness ×0.5 and metalness ×0.75.
 * - `factorSwap` — the two scales exchanged, so both products must exchange.
 * - `dielectric` — metalness ×0, so every texel samples zero metalness and the
 *   surface must stay a dielectric.
 *
 * The images carry a different value in each of their two columns, and both
 * columns are compared, so a row that sampled the texture average (or the wrong
 * texel) cannot match the per-texel CPU value in
 * `materialx-physical-sampled-expected.mjs`.
 *
 * Every family and document contributes **two** rows:
 *
 * - `factors` — the sampled roughness and metalness themselves, read through
 *   `ShaderMaterialProperties.read` on the native side and through r187's
 *   `roughnessNode` / `metalnessNode` on the reference side. This is what proves
 *   the lit row below is driven by the graphs rather than by the material's
 *   scalar factors.
 * - `lit` — the shaded surface, which is the number the issue asks to compare.
 *
 * Readback conventions: fourJS reads its `rgba16float` target back as float32
 * (`RenderTarget` + `readPixels`); r187 reads a `THREE.HalfFloatType` target as
 * raw binary16 words, which `DataUtils.fromHalfFloat` decodes. The target is one
 * row tall, so the two backends' differing row order cannot matter, and both
 * sides sample the images with `nearest` at texel centres.
 */

import { createMaterialXLoader } from "@fourjs/assets";
import { instantiateMaterialXSurface } from "fourJS";
import { NodeMaterialBuilder, StandardMaterial } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderMaterialProperties,
  Texture,
  setShaderDrawHooks,
} from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import {
  DirectionalLight,
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
  registerStandardPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import * as T from "three/webgpu";
import { vec4 } from "three/tsl";
import { MaterialXLoader } from "three/addons/loaders/MaterialXLoader.js";
import {
  DOCUMENTS,
  DOCUMENT_NAMES,
  METAL_IMAGE,
  ROUGH_IMAGE,
  WIDTH,
} from "./materialx-physical-sampled-expected.mjs";

/** Encodes a 2 × 1 RGBA byte image as a PNG data URL for r187's loader. */
function png(data) {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = 1;
  canvas
    .getContext("2d")
    .putImageData(new ImageData(Uint8ClampedArray.from(data), WIDTH, 1), 0, 0);
  return canvas.toDataURL("image/png");
}

/**
 * The two `multiply(channel, scale)` nodes every document shares. `rough` reads
 * the roughness image's green lane and `metal` the metalness image's blue lane —
 * the two channels fourJS's `sampledMaterialXFactors` recognises and the two the
 * r187 material mappings read from their `roughness`/`metallic` inputs.
 */
function graph(roughnessScale, metalnessScale) {
  return `<nodegraph name="G">
    <image name="a" type="color3"><input name="file" type="filename" value="a.png"/></image>
    <image name="b" type="color3"><input name="file" type="filename" value="b.png"/></image>
    <separate3 name="sa" type="multioutput"><input name="in" type="color3" nodename="a"/></separate3>
    <separate3 name="sb" type="multioutput"><input name="in" type="color3" nodename="b"/></separate3>
    <multiply name="rough" type="float"><input name="in1" type="float" nodename="sa" output="outy"/><input name="in2" type="float" value="${roughnessScale}"/></multiply>
    <multiply name="metal" type="float"><input name="in1" type="float" value="${metalnessScale}"/><input name="in2" type="float" nodename="sb" output="outz"/></multiply>
    <output name="r" type="float" nodename="rough"/><output name="m" type="float" nodename="metal"/></nodegraph>`;
}

/** The three physical surface families, each with its own roughness/metalness input names. */
const FAMILIES = {
  gltf_pbr: (nodes) =>
    `${nodes}<gltf_pbr name="ink" type="surfaceshader"><input name="base_color" type="color3" value=".8,.7,.6"/><input name="roughness" type="float" nodegraph="G" output="r"/><input name="metallic" type="float" nodegraph="G" output="m"/></gltf_pbr>`,
  standard_surface: (nodes) =>
    `${nodes}<standard_surface name="ink" type="surfaceshader"><input name="base" type="float" value="1"/><input name="base_color" type="color3" value=".8,.7,.6"/><input name="specular_roughness" type="float" nodegraph="G" output="r"/><input name="metalness" type="float" nodegraph="G" output="m"/></standard_surface>`,
  open_pbr_surface: (nodes) =>
    `${nodes}<open_pbr_surface name="ink" type="surfaceshader"><input name="base_color" type="color3" value=".8,.7,.6"/><input name="specular_roughness" type="float" nodegraph="G" output="r"/><input name="base_metalness" type="float" nodegraph="G" output="m"/></open_pbr_surface>`,
};

/** One rendered row: the sampled factors, or the lit surface they produce. */
export async function materialxPhysicalSampledProbe(gpu) {
  registerStandardPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: !gpu,
  });
  await ref.init();
  ref.outputColorSpace = T.LinearSRGBColorSpace;

  const target = new RenderTarget({
    width: WIDTH,
    height: 1,
    format: "rgba16float",
  });
  const rt = new T.RenderTarget(WIDTH, 1, { type: T.HalfFloatType });
  rt.texture.colorSpace = T.NoColorSpace;

  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  const rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 2;
  const view = createFullscreenViewport(camera);

  const geometry = planeGeometry({ width: 2, height: 2 });
  const rg = new T.PlaneGeometry(2, 2);
  const scene = new Scene();
  const referenceScene = new T.Scene();
  const light = new DirectionalLight({ intensity: 1 });
  const referenceLight = new T.DirectionalLight(0xffffff, Math.PI);
  light.transform.rotation.set(0, Math.sin(0.3), 0, Math.cos(0.3));
  referenceLight.position.set(Math.sin(0.6), 0, Math.cos(0.6));
  scene.ambientLight.fill(0);

  // Both source images stay alive for every document, family and row. Releasing
  // them after the first read would make the later rows sample black.
  const textures = [ROUGH_IMAGE, METAL_IMAGE].map(
    (data) =>
      new Texture({
        width: WIDTH,
        height: 1,
        data: Uint8Array.from(data),
        filter: "nearest",
        colorSpace: "linear",
      }),
  );
  const resolve = (image) =>
    image.url === "a.png"
      ? textures[0]
      : image.url === "b.png"
        ? textures[1]
        : null;

  /** Draws both sides and returns their decoded RGBA rows. */
  const read = async () => {
    renderer.render(scene, [view], undefined, target);
    ref.setRenderTarget(rt);
    ref.render(referenceScene, rc);
    return {
      actual: Array.from(new Float32Array(await renderer.readPixels(target))),
      reference: Array.from(
        await ref.readRenderTargetPixelsAsync(rt, 0, 0, WIDTH, 1),
        (half) => T.DataUtils.fromHalfFloat(half),
      ),
    };
  };

  const rows = [];
  try {
    for (const document of DOCUMENT_NAMES) {
      const { roughnessScale, metalnessScale } = DOCUMENTS[document];
      const nodes = graph(roughnessScale, metalnessScale);
      for (const [family, build] of Object.entries(FAMILIES)) {
        const body = `<materialx version="1.39">${build(nodes)}
          <surfacematerial name="swatch" type="material"><input name="surfaceshader" type="surfaceshader" nodename="ink"/></surfacematerial></materialx>`;
        const url = URL.createObjectURL(
          new Blob([body], { type: "application/xml" }),
        );
        const resources = new Map([
          ["swatch.mtlx", url],
          ["a.png", png(ROUGH_IMAGE)],
          ["b.png", png(METAL_IMAGE)],
        ]);
        const manager = new T.LoadingManager();
        manager.setURLModifier((name) => {
          const resource = resources.get(name);
          if (!resource)
            throw new Error("Unexpected MaterialX resource " + name);
          return resource;
        });
        const asset = await createMaterialXLoader().load(
          new Response(body),
          "swatch.mtlx",
        );
        const loaded = await new MaterialXLoader(manager).loadAsync(
          "swatch.mtlx",
        );
        const reference = loaded.materials["swatch"];
        const material = instantiateMaterialXSurface(
          asset.materials[0],
          resolve,
        );
        if (!(material instanceof StandardMaterial))
          throw new Error("Expected a physical native MaterialX surface");
        if (!reference.roughnessNode || !reference.metalnessNode)
          throw new Error("Expected two physical r187 MaterialX factor nodes");

        const mesh = new Mesh(geometry, material);
        const referenceMesh = new T.Mesh(rg, reference);
        scene.add(mesh, light);
        referenceScene.add(referenceMesh, referenceLight);
        resolveWorldTransforms(scene);
        try {
          const builder = new NodeMaterialBuilder();
          const bindings = new ShaderMaterialProperties(builder, material);
          builder.output.color = builder.vec4(
            bindings.read("roughness"),
            bindings.read("metalness"),
            0,
            1,
          );
          const probe = builder.build();
          setShaderDrawHooks(probe, { object: bindings.update });
          try {
            mesh.material = probe;
            reference.fragmentNode = vec4(
              reference.roughnessNode,
              reference.metalnessNode,
              0,
              1,
            );
            reference.needsUpdate = true;
            rows.push({
              family,
              document,
              kind: "factors",
              ...(await read()),
            });
            mesh.material = material;
            reference.fragmentNode = null;
            reference.needsUpdate = true;
            rows.push({ family, document, kind: "lit", ...(await read()) });
          } finally {
            mesh.material = material;
            reference.fragmentNode = null;
            reference.needsUpdate = true;
            setShaderDrawHooks(probe, null);
            bindings.dispose();
            probe.dispose();
          }
        } finally {
          scene.remove(mesh);
          referenceScene.remove(referenceMesh);
          mesh.dispose();
          material.dispose();
          URL.revokeObjectURL(url);
        }
      }
    }
  } finally {
    for (const texture of textures) texture.dispose();
    geometry.dispose();
    rg.dispose();
    target.dispose();
    rt.dispose();
    renderer.dispose();
    await ref.dispose();
  }
  return rows;
}

window.materialxPhysicalSampledProbe = materialxPhysicalSampledProbe;
document.body.dataset.materialxPhysicalSampled = "ready";
