import * as Classic from "three";
import { readableNodeTypes } from "./three-readable-node-types.mjs";
import * as Nodes from "three/webgpu";
import { attribute, vec3, vec4, float, uniform, texture } from "three/tsl";
import { parseThreeObject, writeThreeObject } from "fourJS";
import { RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerStandardPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Compare authored r187 toon bands, gradient texture channels and indirect emission. */
window.toonImportProbe = async (gpu, node = false) => {
  const T = node ? Nodes : Classic;
  registerStandardPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = node
    ? new Nodes.WebGPURenderer({ forceWebGL: !gpu })
    : new Classic.WebGLRenderer();
  if (node) await ref.init();
  ref.setClearColor(0, 1);
  const target = new RenderTarget({ width: 16, height: 16 }),
    rt = node
      ? new Nodes.RenderTarget(16, 16)
      : new Classic.WebGLRenderTarget(16, 16);
  const ortho = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    refOrtho = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  const perspective = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      aspect: 1,
      near: 0.1,
      far: 10,
    }),
    refPerspective = new T.PerspectiveCamera(60, 1, 0.1, 10);
  ortho.position.z =
    refOrtho.position.z =
    perspective.position.z =
    refPerspective.position.z =
      2;
  const source = new T.Scene(),
    material = node
      ? new Nodes.MeshToonNodeMaterial({ color: 0xd8b490 })
      : new Classic.MeshToonMaterial({ color: 0xd8b490 }),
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
  const gain = uniform(0.25);
  const point = new T.PointLight(0xffddaa, Math.PI * 0.4);
  const spot = new T.SpotLight(0xaaddff, Math.PI * 0.3, 8, 0.7, 0.2);
  point.position.set(0, 0, 1.2);
  spot.position.set(0.3, 0, 1.4);
  try {
    for (const variant of [
      "default",
      "ramp",
      "paint",
      "emissive",
      ...(node
        ? [
            "constant",
            "transparent",
            "live",
            "live-ramp",
            "live-base",
            "live-normal",
            "live-missed",
            "live-visible",
          ]
        : []),
      "minified",
    ]) {
      material.gradientMap =
        variant === "ramp" || variant === "paint" ? textures[0].source : null;
      const live = variant.startsWith("live");
      const customNormal = variant === "live-normal",
        customPosition =
          variant === "live-visible" || variant === "live-missed";
      const c = customNormal ? perspective : ortho,
        rc = customNormal ? refPerspective : refOrtho;
      const roll = customNormal ? 0.7 : 0;
      c.rotation.set(0, 0, Math.sin(roll / 2), Math.cos(roll / 2));
      rc.rotation.z = roll;
      resolveWorldTransforms(c);
      if (node) {
        material.normalNode = customNormal
          ? vec3(0.75, -0.5, 0.5).mul(gain)
          : null;
        material.normalMap = customNormal ? textures[1].source : null;
        material.positionNode = customPosition
          ? attribute("position", "vec3")
              .mul(0.5)
              .add(vec3(gain, 0, 0.3))
          : null;
        material.displacementMap = customPosition ? textures[1].source : null;
        material.displacementScale = customPosition ? 30 : 1;
      }
      if (variant === "live-ramp" || customPosition)
        source.add(point, spot, spot.target);
      else source.remove(point, spot, spot.target);
      if (variant === "live-ramp" || customNormal)
        material.gradientMap = textures[0].source;
      if (variant === "minified") {
        material.gradientMap = stripeSource;
        mesh.geometry = folded;
      }
      material.map = variant === "paint" ? textures[1].source : null;
      material.emissive.setHex(variant === "emissive" ? 0x606030 : 0);
      material.emissiveIntensity = 0.8;
      if (node) {
        material.colorNode =
          variant === "constant" || variant === "transparent"
            ? vec4(0.2, 0.35, 0.7, 0.85)
            : null;
        material.opacityNode = variant === "transparent" ? float(0.5) : null;
        material.emissiveNode =
          variant === "constant" ? vec3(0.3, 0.12, 0.02) : null;
        material.transparent = variant === "transparent";
        if (variant === "constant")
          material.map = material.emissiveMap = textures[1].source;
        else material.emissiveMap = null;
        if (live) {
          material.transparent = true;
          material.colorNode =
            variant === "live-base"
              ? null
              : texture(textures[1].source).mul(gain);
          material.emissiveNode =
            variant === "live-base" ? null : vec3(0.1, 0.2, 0.05).mul(gain);
          material.opacityNode = gain.mul(0.75);
        }
      }
      material.needsUpdate = true;
      for (const z of [-0.72, 0.2, 0.42, 0.83]) {
        light.position.set(Math.sqrt(1 - z * z), 0, z);
        source.updateMatrixWorld(true);
        gain.value = 0.25;
        const asset = parseThreeObject(source.toJSON(), {
          resolveTexture: (uuid) =>
            textures.find((t) => t.source.uuid === uuid)?.native,
        });
        try {
          if (live) {
            const imported = asset.materials.get(material.uuid);
            gain.value = variant === "live-visible" ? 0.25 : 0.8;
            imported.material.setUniform(
              imported.nodeUniforms.get(gain.uuid),
              gain.value,
            );
          }
          resolveWorldTransforms(asset.root);
          renderer.render(
            asset.root,
            [{ ...createFullscreenViewport(c), clearColor: [0, 0, 0, 1] }],
            undefined,
            target,
          );
          ref.setRenderTarget(rt);
          ref.render(source, rc);
          const sample = node
            ? (
                await ref.readRenderTargetPixelsAsync(rt, 8, gpu ? 7 : 8, 1, 1)
              ).slice(0, 4)
            : new Uint8Array(4);
          if (!node) ref.readRenderTargetPixels(rt, 8, 8, 1, 1, sample);
          const native = new Uint8Array(await renderer.readPixels(target));
          rows.push([
            Array.from(native.slice(4 * (8 * 16 + 8), 4 * (8 * 16 + 9))),
            Array.from(sample),
          ]);
          if (node || variant === "default") {
            const exported = writeThreeObject(asset.nodes.get(mesh.uuid));
            if (
              node &&
              ((customPosition &&
                exported.materials[0].inputNodes.positionNode !==
                  material.positionNode.uuid) ||
                (customNormal &&
                  exported.materials[0].inputNodes.normalNode !==
                    material.normalNode.uuid))
            )
              throw new Error("Lost toon input identity");
            const loader = node
              ? new Nodes.NodeObjectLoader()
                  .setNodes(readableNodeTypes(Nodes, exported.nodes))
                  .setNodeMaterials({
                    MeshToonNodeMaterial: Nodes.MeshToonNodeMaterial,
                  })
              : new Classic.ObjectLoader();
            const restored = loader.parse(exported);
            if (
              node
                ? !restored.material.isMeshToonNodeMaterial
                : !restored.material.isMeshToonMaterial
            )
              throw Error("Expected Three toon material");
            if (node) {
              mesh.material = restored.material;
              try {
                ref.render(source, rc);
                const roundtrip = await ref.readRenderTargetPixelsAsync(
                  rt,
                  8,
                  gpu ? 7 : 8,
                  1,
                  1,
                );
                if (sample.some((v, i) => Math.abs(v - roundtrip[i]) > 2))
                  throw new Error(
                    "Restored toon appearance differs: " +
                      JSON.stringify([
                        variant,
                        Array.from(sample),
                        Array.from(roundtrip),
                      ]),
                  );
              } finally {
                mesh.material = material;
              }
            }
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
    point.dispose();
    spot.dispose();
    ref.dispose();
    renderer.dispose();
  }
};
document.body.dataset.toonImport = "ready";
