import * as T from "three";
import { BufferGeometry } from "@fourjs/geometry";
import { Mesh, Texture, RenderTarget } from "@fourjs/render";
import { parseThreeMaterial } from "fourJS";
import { WebglRenderer, registerStandardPipeline } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  DirectionalLight,
  resolveWorldTransforms,
  createFullscreenViewport,
} from "@fourjs/scene";

window.normalAxisScales = async (gpu) => {
  registerStandardPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const reference = new T.WebGLRenderer(),
    rt = new T.WebGLRenderTarget(16, 16);
  const target = new RenderTarget({ width: 16, height: 16 });
  const rg = new T.PlaneGeometry(2, 2);
  const geometry = new BufferGeometry({
    positions: rg.attributes.position.array,
    normals: rg.attributes.normal.array,
    uvs: rg.attributes.uv.array,
    indices: rg.index.array,
  });
  const data = Uint8Array.of(189, 198, 224, 255);
  const texture = new Texture({ width: 1, height: 1, data });
  const image = new T.DataTexture(data, 1, 1);
  image.needsUpdate = true;
  const scene = new Scene(),
    rs = new T.Scene();
  scene.ambientLight.fill(0);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  const rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 3;
  const angle = -0.57,
    light = new DirectionalLight({ intensity: 0.62 }),
    rl = new T.DirectionalLight(0xffffff, 0.62 * Math.PI);
  light.transform.rotation.set(Math.sin(angle / 2), 0, 0, Math.cos(angle / 2));
  rl.position.set(0, -Math.sin(angle), Math.cos(angle));
  scene.add(camera, light);
  rs.add(rl);
  const rows = [];
  try {
    for (const coat of [false, true]) {
      light.intensity = coat ? 18 : 0.62;
      rl.intensity = light.intensity * Math.PI;
      const rm = new T.MeshPhysicalMaterial({
        color: coat ? 0 : 0xffffff,
        roughness: 1,
        ior: 1,
        clearcoat: coat ? 1 : 0,
        clearcoatRoughness: 0.55,
      });
      const slot = coat ? "clearcoatNormalMap" : "normalMap";
      const scale = coat ? "clearcoatNormalScale" : "normalScale";
      rm[slot] = image;
      rm[scale].set(0, -1.5);
      const material = parseThreeMaterial(rm.toJSON(), {
        resolveTexture: () => texture,
      }).material;
      const mesh = new Mesh(geometry, material),
        rmesh = new T.Mesh(rg, rm);
      scene.add(mesh);
      rs.add(rmesh);
      const row = [];
      try {
        for (const [i, [x, y]] of [
          [0, -1.5],
          [-1, 0],
          [0.4, 1.75],
          [0.4, -0.5],
        ].entries()) {
          if (i) {
            material[scale] = x;
            material[scale + "Y"] = y;
            rm[scale].set(x, y);
          }
          resolveWorldTransforms(scene);
          renderer.render(
            scene,
            [createFullscreenViewport(camera)],
            undefined,
            target,
          );
          reference.setRenderTarget(rt);
          reference.render(rs, rc);
          const actual = new Uint8Array(await renderer.readPixels(target));
          const expected = new Uint8Array(4);
          reference.readRenderTargetPixels(rt, 8, 8, 1, 1, expected);
          row.push([actual[(8 * 16 + 8) * 4], expected[0]]);
        }
      } finally {
        scene.remove(mesh);
        rs.remove(rmesh);
        mesh.dispose();
        material.dispose();
        rm.dispose();
      }
      rows.push(row);
    }
    return rows;
  } finally {
    texture.dispose();
    image.dispose();
    geometry.dispose();
    rg.dispose();
    target.dispose();
    rt.dispose();
    renderer.dispose();
    reference.dispose();
  }
};
document.body.dataset.normalAxisScales = "ready";
