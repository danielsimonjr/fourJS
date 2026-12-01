import * as T from "three/webgpu";
import { vec3, vec4, uniform, shininess } from "three/tsl";
import { NodeMaterialBuilder, shaderPhongShininess } from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
import { parseThreeObject } from "fourJS";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

/** Samples genuine r187 Lambert/Phong node materials and their native scene imports. */
window.classicNodeProbe = async (gpu, inspectShininess = false) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({ forceWebGL: !gpu });
  await ref.init();
  const target = new RenderTarget({ width: 16, height: 16 }),
    rt = new T.RenderTarget(16, 16);
  ref.setRenderTarget(rt);
  ref.setClearColor(0, 1);
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 2;
  resolveWorldTransforms(camera);
  const geometry = new T.PlaneGeometry(2, 2),
    source = new T.Scene(),
    sun = new T.DirectionalLight(0xffcca0, 1.2),
    ambient = new T.AmbientLight(0xaac8ef, 0.6);
  sun.position.set(0.45, 0, 1);
  source.add(sun, sun.target, ambient);
  const rows = [];
  try {
    if (inspectShininess)
      return await probeShininess({
        renderer,
        ref,
        target,
        rt,
        camera,
        rc,
        geometry,
        source,
      });
    for (const Material of [
      T.MeshLambertNodeMaterial,
      T.MeshPhongNodeMaterial,
    ]) {
      const phong = Material === T.MeshPhongNodeMaterial;
      for (const variant of [
        "base",
        "custom",
        "transparent",
        "emissive",
        "highlight",
      ]) {
        if (!phong && variant === "highlight") continue;
        const m = new Material({
          color: 0x89a044,
          emissive: 0x221014,
          opacity: 0.4,
          transparent: variant === "transparent",
        });
        if (phong) {
          m.shininess = 12;
          m.specular.setHex(0x707070);
        }
        const gain = uniform(0.25);
        if (variant === "custom" || variant === "transparent")
          m.colorNode = vec3(0.4, 0.2, 0.85).mul(gain);
        if (variant === "transparent") m.opacityNode = gain.mul(0.8);
        if (variant === "emissive")
          m.emissiveNode = vec3(0.1, 0.3, 0.15).mul(gain);
        if (variant === "highlight") {
          m.specularNode = vec3(0.7, 0.1, 0.3).mul(gain);
          m.shininessNode = gain.mul(36);
        }
        const mesh = new T.Mesh(geometry, m);
        source.add(mesh);
        source.updateMatrixWorld(true);
        const asset = parseThreeObject(source.toJSON());
        try {
          const loaded = asset.materials.get(m.uuid);
          for (const value of [0.25, 0.75]) {
            gain.value = value;
            if (variant !== "base")
              loaded.material.setUniform(
                loaded.nodeUniforms.get(gain.uuid),
                value,
              );
            resolveWorldTransforms(asset.root);
            renderer.render(
              asset.root,
              [
                {
                  ...createFullscreenViewport(camera),
                  clearColor: [0, 0, 0, 1],
                },
              ],
              undefined,
              target,
            );
            ref.render(source, rc);
            const reference = await ref.readRenderTargetPixelsAsync(
              rt,
              8,
              8,
              1,
              1,
            );
            const native = new Uint8Array(await renderer.readPixels(target));
            rows.push([
              Array.from(native.slice(4 * (8 * 16 + 8), 4 * (8 * 16 + 9))),
              Array.from(reference.slice(0, 4)),
            ]);
          }
        } finally {
          asset.dispose();
          source.remove(mesh);
          m.dispose();
        }
      }
    }
    return rows;
  } finally {
    geometry.dispose();
    sun.dispose();
    target.dispose();
    rt.dispose();
    renderer.dispose();
    ref.dispose();
  }
};
async function probeShininess({
  renderer,
  ref,
  target,
  rt,
  camera,
  rc,
  geometry,
  source,
}) {
  const b = new NodeMaterialBuilder(),
    term = shaderPhongShininess(b.uniform("exponent", "float"));
  b.output.color = b.vec4(
    term.multiply(4000).min(1),
    term.divide(32).min(1),
    term.divide(128).min(1),
    1,
  );
  const diagnostic = b.build(),
    plane = planeGeometry({ width: 2, height: 2 }),
    nativeScene = new Scene();
  nativeScene.add(new Mesh(plane, diagnostic));
  resolveWorldTransforms(nativeScene);
  const rows = [];
  async function pixels(nativeScene) {
    renderer.render(
      nativeScene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    ref.render(source, rc);
    const a = new Uint8Array(await renderer.readPixels(target)),
      v = await ref.readRenderTargetPixelsAsync(rt, 0, 8, 16, 1);
    return [
      [4, 8, 12].flatMap((x) =>
        Array.from(a.slice(4 * (8 * 16 + x), 4 * (8 * 16 + x) + 4)),
      ),
      [4, 8, 12].flatMap((x) => Array.from(v.slice(4 * x, 4 * x + 4))),
    ];
  }
  try {
    for (const authored of [false, true]) {
      const m = new T.MeshPhongNodeMaterial({
          color: 0x080808,
          specular: 0xa06040,
          shininess: 16,
        }),
        probe = m.clone(),
        gain = uniform(16);
      if (authored) m.shininessNode = probe.shininessNode = gain;
      probe.outputNode = vec4(
        shininess.mul(4000).min(1),
        shininess.div(32).min(1),
        shininess.div(128).min(1),
        1,
      );
      const mesh = new T.Mesh(geometry, m);
      source.add(mesh);
      source.updateMatrixWorld(true);
      const asset = parseThreeObject(source.toJSON());
      const loaded = asset.materials.get(m.uuid);
      try {
        for (const value of [-4, 0, 0.00005, 0.75, 8, 48]) {
          gain.value = m.shininess = probe.shininess = value;
          loaded.material.setUniform(
            authored ? loaded.nodeUniforms.get(gain.uuid) : "shininess",
            value,
          );
          diagnostic.setUniform("exponent", value);
          resolveWorldTransforms(asset.root);
          mesh.material = m;
          const [lit, litReference] = await pixels(asset.root);
          mesh.material = probe;
          const [term, termReference] = await pixels(nativeScene);
          rows.push({
            authored,
            value,
            lit,
            litReference,
            term,
            termReference,
          });
        }
      } finally {
        asset.dispose();
        source.remove(mesh);
        probe.dispose();
        m.dispose();
      }
    }
    return rows;
  } finally {
    diagnostic.dispose();
    plane.dispose();
  }
}
document.body.dataset.classicNode = "ready";
