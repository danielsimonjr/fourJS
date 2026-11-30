import { NodeMaterialBuilder } from "@fourjs/materials";
import { planeGeometry } from "@fourjs/geometry";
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
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as THREE from "three/webgpu";
import { mat2, vec2, vec4, uniform, transpose, determinant } from "three/tsl";

async function probe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new THREE.WebGPURenderer({
    canvas: document.createElement("canvas"),
    forceWebGL: true,
  });
  await ref.init();
  // r187's uniform uploader omits Matrix2Uniform. Assemble the TSL matrix
  // from two supported vec2 uniforms while native receives one mat2.
  const column0 = uniform(new THREE.Vector2()),
    column1 = uniform(new THREE.Vector2()),
    source = mat2(column0, column1),
    tail = uniform(new THREE.Vector2(0.02, 0.03));
  const cols = mat2(vec2(0.6, 0.1), vec2(0.2, 0.7)),
    product = source.mul(cols);
  const v = product.mul(vec2(0.4, 0.7)).add(tail),
    row = vec2(0.3, 0.2).mul(transpose(source));
  const mat = new THREE.MeshBasicNodeMaterial();
  mat.fragmentNode = vec4(v, row.x, determinant(source));
  const rs = new THREE.Scene(),
    rc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  rc.position.z = 2;
  const rg = new THREE.PlaneGeometry(2, 2);
  rs.add(new THREE.Mesh(rg, mat));
  const rt = new THREE.RenderTarget(4, 4);
  rt.texture.colorSpace = THREE.NoColorSpace;
  const c = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  c.position.set(0, 0, 2);
  const geometry = planeGeometry({ width: 2, height: 2 }),
    target = new RenderTarget({ width: 4, height: 4 }),
    view = createFullscreenViewport(c);
  const results: { expected: number[]; actual: number[] }[] = [];
  try {
    for (const block of [false, true]) {
      const b = new NodeMaterialBuilder();
      if (block) b.useUniformBlock();
      const m = b.uniform("basis", "mat2"),
        offset = b.uniform("tail", "vec2");
      const p = m
        .multiply(b.mat2([0.6, 0.1], [0.2, 0.7]))
        .multiply([0.4, 0.7])
        .add(offset);
      const r = b.vec2(0.3, 0.2).multiply(m.transpose());
      b.output.color = b.vec4(p, r.swizzle("x"), m.determinant());
      const material = b.build();
      material.setUniform("tail", [0.02, 0.03]);
      const scene = new Scene();
      scene.add(new Mesh(geometry, material));
      resolveWorldTransforms(scene);
      for (const values of [
        [0.6, 0.2, 0.1, 0.8],
        [0.2, 0.1, 0.7, 0.9],
      ]) {
        material.setUniform("basis", values);
        column0.value.set(values[0], values[1]);
        column1.value.set(values[2], values[3]);
        ref.setRenderTarget(rt);
        ref.render(rs, rc);
        const oracle = await ref.readRenderTargetPixelsAsync(rt, 1, 1, 1, 1);
        native.render(scene, [view], undefined, target);
        const pixel = new Uint8Array(await native.readPixels(target));
        results.push({
          expected: Array.from(oracle).slice(0, 4),
          actual: Array.from(pixel.slice(20, 24)),
        });
      }
      material.dispose();
    }
    return results;
  } finally {
    await ref.dispose();
    rt.dispose();
    rg.dispose();
    mat.dispose();
    native.dispose();
    target.dispose();
    geometry.dispose();
  }
}
declare global {
  interface Window {
    shaderMat2Probe: typeof probe;
  }
}
window.shaderMat2Probe = probe;
document.body.dataset.shaderMat2 = "ready";
