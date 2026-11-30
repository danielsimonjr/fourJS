import * as T from "three";
import { parseThreeObject, writeThreeObject } from "fourJS";
import { RenderTarget, Texture } from "@fourjs/render";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Compare authored r187 toon bands, gradient texture channels and indirect emission. */
window.toonImportProbe = async (gpu) => {
  registerStandardPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGLRenderer(),
    target = new RenderTarget({ width: 16, height: 16 }),
    rt = new T.WebGLRenderTarget(16, 16);
  const c = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  c.position.z = rc.position.z = 2;
  resolveWorldTransforms(c);
  const source = new T.Scene(),
    material = new T.MeshToonMaterial({ color: 0xd8b490 }),
    mesh = new T.Mesh(new T.PlaneGeometry(2, 2), material),
    light = new T.DirectionalLight(0xffffff, Math.PI * 0.75),
    ambient = new T.AmbientLight(0xffffff, Math.PI * 0.1);
  source.add(mesh, light, light.target, ambient);
  const textures = [
    Uint8Array.of(
      20,
      255,
      0,
      255,
      70,
      0,
      255,
      255,
      180,
      255,
      0,
      255,
      245,
      0,
      255,
      255,
    ),
    Uint8Array.of(255, 130, 180, 255),
  ].map((data, i) => {
    const width = data.length / 4,
      source = new T.DataTexture(data, width, 1);
    source.magFilter = source.minFilter = i ? T.LinearFilter : T.NearestFilter;
    source.needsUpdate = true;
    return {
      source,
      native: new Texture({
        width,
        height: 1,
        data,
        filter: i ? "linear" : "nearest",
      }),
    };
  });
  const stripes = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++)
    stripes.set([i % 2 ? 255 : 0, 0, 0, 255], i * 4);
  const stripeSource = new T.DataTexture(stripes, 256, 1);
  stripeSource.magFilter = T.NearestFilter;
  stripeSource.minFilter = T.NearestMipmapNearestFilter;
  stripeSource.generateMipmaps = true;
  stripeSource.needsUpdate = true;
  textures.push({
    source: stripeSource,
    native: new Texture({
      width: 256,
      height: 1,
      data: stripes,
      filter: "nearest",
      mipmaps: true,
      minFilter: "nearest-mipmap-nearest",
    }),
  });
  const original = mesh.geometry;
  const folded = new T.BufferGeometry().copy(original);
  for (let i = 0; i < 4; i++)
    folded.attributes.normal.setXYZ(
      i,
      folded.attributes.position.getX(i) * 0.95,
      0,
      0.31225,
    );
  const rows = [];
  try {
    for (const variant of [
      "default",
      "ramp",
      "paint",
      "emissive",
      "minified",
    ]) {
      material.gradientMap =
        variant === "ramp" || variant === "paint" ? textures[0].source : null;
      if (variant === "minified") {
        material.gradientMap = stripeSource;
        mesh.geometry = folded;
      }
      material.map = variant === "paint" ? textures[1].source : null;
      material.emissive.setHex(variant === "emissive" ? 0x606030 : 0);
      material.emissiveIntensity = 0.8;
      material.needsUpdate = true;
      for (const z of [-0.72, 0.2, 0.42, 0.83]) {
        light.position.set(Math.sqrt(1 - z * z), 0, z);
        source.updateMatrixWorld(true);
        const asset = parseThreeObject(source.toJSON(), {
          resolveTexture: (uuid) =>
            textures.find((t) => t.source.uuid === uuid)?.native,
        });
        try {
          resolveWorldTransforms(asset.root);
          renderer.render(
            asset.root,
            [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 1] }],
            undefined,
            target,
          );
          ref.setRenderTarget(rt);
          ref.render(source, rc);
          const sample = new Uint8Array(4);
          ref.readRenderTargetPixels(rt, 8, 8, 1, 1, sample);
          const native = new Uint8Array(await renderer.readPixels(target));
          rows.push([
            Array.from(native.slice(4 * (8 * 16 + 8), 4 * (8 * 16 + 9))),
            Array.from(sample),
          ]);
          if (variant === "default") {
            const restored = new T.ObjectLoader().parse(
              writeThreeObject(asset.nodes.get(mesh.uuid)),
            );
            if (!restored.material.isMeshToonMaterial)
              throw Error("Expected Three toon material");
            restored.geometry.dispose();
            restored.material.dispose();
          }
        } finally {
          asset.dispose();
        }
      }
    }
    return rows;
  } finally {
    for (const t of textures) {
      t.source.dispose();
      t.native.dispose();
    }
    folded.dispose();
    original.dispose();
    material.dispose();
    rt.dispose();
    target.dispose();
    ref.dispose();
    renderer.dispose();
  }
};
document.body.dataset.toonImport = "ready";
