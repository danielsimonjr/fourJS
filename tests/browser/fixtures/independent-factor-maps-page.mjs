import { parseThreeMaterial } from "fourJS";
import { planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, StandardMaterial } from "@fourjs/materials";
import {
  Mesh,
  RenderTarget,
  ShaderMaterialProperties,
  setShaderDrawHooks,
  Texture,
} from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  registerStandardPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  createFullscreenViewport,
  DirectionalLight,
  OrthographicCamera,
  resolveWorldTransforms,
  Scene,
} from "@fourjs/scene";
import * as T from "three/webgpu";
import { materialRoughness, materialMetalness, vec4 } from "three/tsl";

function dataTexture(data) {
  return new Texture({
    width: 2,
    height: 1,
    data,
    filter: "nearest",
    wrap: "repeat",
  });
}
function referenceTexture(data, channel) {
  const image = new T.DataTexture(data, 2, 1);
  image.channel = channel;
  image.offset.x = 0.5;
  image.wrapS = image.wrapT = T.RepeatWrapping;
  image.needsUpdate = true;
  return image;
}

window.independentFactorMaps = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  registerStandardPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({ forceWebGL: !gpu });
  const target = new RenderTarget({ width: 2, height: 1 }),
    rt = new T.RenderTarget(2, 1);
  const geometry = planeGeometry({ width: 2, height: 2 }),
    rg = new T.PlaneGeometry(2, 2);
  geometry.uvs1 = geometry.uvs.map((value, i) => (i % 2 ? value : 1 - value));
  const uv1 = rg.getAttribute("uv").clone();
  for (let i = 0; i < uv1.count; i++) uv1.setX(i, 1 - uv1.getX(i));
  rg.setAttribute("uv1", uv1);
  const camera = new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 0.1,
    far: 10,
  });
  const rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = rc.position.z = 2;
  const light = new DirectionalLight({ intensity: 0.015 });
  const scene = new Scene(),
    rs = new T.Scene();
  scene.ambientLight.fill(0.2);
  scene.add(light);
  const view = createFullscreenViewport(camera);
  async function draw(material) {
    const mesh = new Mesh(geometry, material);
    scene.add(mesh);
    try {
      resolveWorldTransforms(scene);
      renderer.render(scene, [view], undefined, target);
      return [...new Uint8Array(await renderer.readPixels(target))];
    } finally {
      scene.remove(mesh);
      mesh.dispose();
    }
  }
  const frames = [];
  try {
    await renderer.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    reference.setRenderTarget(rt);
    for (const mode of ["both", "roughness", "metalness"]) {
      const rdata = Uint8Array.of(1, 48, 241, 255, 2, 176, 211, 255),
        mdata = Uint8Array.of(3, 238, 32, 255, 4, 116, 224, 255);
      const r = dataTexture(rdata),
        m = dataTexture(mdata);
      const rr = referenceTexture(rdata, 0),
        rm = referenceTexture(mdata, 1);
      const props = {
        color: new T.Color(0.12, 0.19, 0.25),
        roughness: 0.5,
        metalness: 0.75,
        roughnessMap: mode === "metalness" ? null : rr,
        metalnessMap: mode === "roughness" ? null : rm,
      };
      const descriptor =
        mode === "both"
          ? new T.MeshPhysicalMaterial(props)
          : new T.MeshStandardMaterial(props);
      const material = parseThreeMaterial(descriptor.toJSON(), {
        resolveTexture: (id) =>
          id === rr.uuid ? r : id === rm.uuid ? m : null,
      }).material;
      const refMaterial =
        mode === "both"
          ? new T.MeshPhysicalNodeMaterial(props)
          : new T.MeshStandardNodeMaterial(props);
      refMaterial.fragmentNode = vec4(
        materialRoughness,
        materialMetalness,
        0,
        1,
      );
      const refMesh = new T.Mesh(rg, refMaterial);
      rs.add(refMesh);
      const b = new NodeMaterialBuilder(),
        inputs = new ShaderMaterialProperties(b, material);
      b.output.color = b.vec4(
        inputs.read("roughness"),
        inputs.read("metalness"),
        0,
        1,
      );
      const observed = b.build();
      setShaderDrawHooks(observed, { object: inputs.update });
      try {
        for (const revision of [0, 1]) {
          if (revision) {
            rdata[1] = 64;
            rdata[5] = 160;
            mdata[2] = 240;
            mdata[6] = 80;
            r.markDirty();
            m.markDirty();
            rr.needsUpdate = rm.needsUpdate = true;
          }
          const packed = new Uint8Array(8).fill(255);
          for (let i = 0; i < 2; i++) {
            if (mode !== "metalness")
              packed[i * 4 + 1] = rdata[(1 - i) * 4 + 1];
            if (mode !== "roughness") packed[i * 4 + 2] = mdata[i * 4 + 2];
          }
          const map = dataTexture(packed);
          const control = new StandardMaterial({
            baseColor: material.baseColor,
            roughness: 0.5,
            metalness: 0.75,
            metalRoughnessMap: map,
          });
          try {
            const native = await draw(observed),
              lit = await draw(material),
              controlLit = await draw(control);
            reference.render(rs, rc);
            const original = [
              ...(await reference.readRenderTargetPixelsAsync(rt, 0, 0, 2, 1)),
            ];
            const expected = [0, 1].flatMap((i) => [
              Math.round(packed[i * 4 + 1] * 0.5),
              Math.round(packed[i * 4 + 2] * 0.75),
              0,
              255,
            ]);
            frames.push({
              mode,
              revision,
              native,
              lit,
              controlLit,
              original,
              expected,
            });
          } finally {
            control.dispose();
            map.dispose();
          }
        }
      } finally {
        rs.remove(refMesh);
        inputs.dispose();
        observed.dispose();
        material.dispose();
        descriptor.dispose();
        refMaterial.dispose();
        r.dispose();
        m.dispose();
        rr.dispose();
        rm.dispose();
      }
    }
    return frames;
  } finally {
    for (const resource of [geometry, rg, target, rt, renderer])
      resource.dispose();
    await reference.dispose();
  }
};
document.body.dataset.independentFactors = "ready";
