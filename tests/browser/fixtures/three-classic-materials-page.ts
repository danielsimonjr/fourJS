import * as THREE from "three";
import { parseThreeObject } from "fourJS";
import { RenderTarget } from "@fourjs/render";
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
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

async function sample(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const oracle = new THREE.WebGLRenderer({ antialias: false });
  const size = 9,
    target = new RenderTarget({ width: size, height: size }),
    refTarget = new THREE.WebGLRenderTarget(size, size);
  const scene = new THREE.Scene(),
    eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
  eye.position.z = 3;
  const shape = new THREE.BufferGeometry().copy(
    new THREE.PlaneGeometry(2.5, 2.5),
  );
  const uvs = shape.getAttribute("uv"),
    uv1 = new Float32Array(uvs.count * 2);
  for (let i = 0; i < uvs.count; i++) {
    uv1[i * 2] = 1 - uvs.getX(i);
    uv1[i * 2 + 1] = uvs.getY(i);
  }
  shape.setAttribute("uv1", new THREE.BufferAttribute(uv1, 2));
  const maps = Array.from({ length: 3 }, (_, i) => {
    const texture = new THREE.DataTexture(
      new Uint8Array([
        201, 46, 16, 255, 14, 153, 244, 255, 70, 190, 25, 255, 183, 83, 129,
        255,
      ]),
      4,
      1,
    );
    texture.channel = i === 1 ? 0 : 1;
    texture.offset.set([0.1, 0.33, -0.17][i], 0);
    texture.center.set(0.5, 0.5);
    texture.repeat.set(i === 2 ? -0.75 : 0.7, 1);
    texture.rotation = 0.18 * i;
    texture.wrapS = THREE.RepeatWrapping;
    texture.needsUpdate = true;
    return texture;
  });
  const common = {
    color: 0x976a4b,
    emissive: 0x192612,
    emissiveIntensity: 0.8,
  };
  const diffuse = new THREE.MeshLambertMaterial(common);
  const glossy = new THREE.MeshPhongMaterial({
    ...common,
    specular: 0xdb9463,
    shininess: 9,
  });
  const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(
    shape,
    diffuse,
  );
  const ambient = new THREE.AmbientLight(0xcde4ff, 0.48);
  const sun = new THREE.DirectionalLight(0xffe2cf, 1.7);
  sun.position.set(1.3, 0.2, 2.4);
  const bulb = new THREE.PointLight(0xe2ebff, 4, 8, 2);
  bulb.position.set(-0.6, 0, 1.6);
  const spot = new THREE.SpotLight(0xffdaad, 5, 7, 0.6, 0.25, 2);
  spot.position.set(0.7, 0.1, 2);
  scene.add(eye, mesh, ambient);
  const samples: { name: string; native: number[]; reference: number[] }[] = [];
  function sourcePixels(data: Uint8Array) {
    return [2, 4, 6].flatMap((x) =>
      Array.from(data.slice((4 * size + x) * 4, (4 * size + x) * 4 + 4)),
    );
  }
  try {
    for (const [materialName, material] of [
      ["lambert", diffuse],
      ["phong", glossy],
    ] as const) {
      mesh.material = material;
      for (const [lightName, light, side, angle, mirror] of [
        ["ambient", null, THREE.FrontSide, 0, 1],
        ["sun", sun, THREE.FrontSide, 0, 1],
        ["point", bulb, THREE.FrontSide, 0, 1],
        ["spot", spot, THREE.FrontSide, 0, 1],
        ["back", sun, THREE.BackSide, Math.PI, 1],
        ["double-front", sun, THREE.DoubleSide, 0, 1],
        ["double-back", sun, THREE.DoubleSide, Math.PI, 1],
        ["mirrored-front", sun, THREE.DoubleSide, 0, -1],
        ["mirrored-back", sun, THREE.DoubleSide, Math.PI, -1],
        ["culled", sun, THREE.BackSide, 0, 1],
        ["mapped", sun, THREE.DoubleSide, 0, 1],
        ["baked", null, THREE.FrontSide, 0, 1],
        ["occluded", sun, THREE.FrontSide, 0, 1],
        ["normal", sun, THREE.FrontSide, 0, 1],
        ["normal-back", sun, THREE.BackSide, Math.PI, 1],
        ["normal-double", sun, THREE.DoubleSide, Math.PI, -1],
        ["object-normal", sun, THREE.DoubleSide, Math.PI, -1],
        ["tangent-normal", sun, THREE.FrontSide, 0, 1],
        ["tangent-normal-back", sun, THREE.BackSide, Math.PI, 1],
        ["tangent-normal-mirror", sun, THREE.DoubleSide, Math.PI, -1],
        ["tangent-normal-negative", sun, THREE.FrontSide, 0, 1],
        ["bump", sun, THREE.FrontSide, 0, 1],
        ["bump-back", sun, THREE.BackSide, Math.PI, 1],
      ] as const) {
        if (lightName.startsWith("tangent")) {
          const handed = lightName.endsWith("negative") ? -1 : 1;
          shape.setAttribute(
            "tangent",
            new THREE.Float32BufferAttribute(
              Array.from({ length: uvs.count }, () => [0, 1, 0, handed]).flat(),
              4,
            ),
          );
        } else shape.deleteAttribute("tangent");
        material.normalMap = lightName.includes("normal") ? maps[1] : null;
        material.normalMapType =
          lightName === "object-normal"
            ? THREE.ObjectSpaceNormalMap
            : THREE.TangentSpaceNormalMap;
        material.normalScale.set(0.5, -0.8);
        material.bumpMap = lightName.includes("bump") ? maps[2] : null;
        material.bumpScale = 0.75;
        material.lightMap =
          lightName === "baked" || lightName === "occluded" ? maps[0] : null;
        material.lightMapIntensity = 1.75;
        material.aoMap = lightName === "occluded" ? maps[1] : null;
        material.aoMapIntensity = 0.8;
        material.map = lightName === "mapped" ? maps[0] : null;
        material.emissiveMap = lightName === "mapped" ? maps[1] : null;
        if (material instanceof THREE.MeshPhongMaterial)
          material.specularMap = lightName === "mapped" ? maps[2] : null;
        material.side = side;
        material.needsUpdate = true;
        mesh.rotation.y = angle;
        mesh.scale.x = mirror;
        if (light) scene.add(light);
        scene.updateMatrixWorld(true);
        oracle.setRenderTarget(refTarget);
        oracle.render(scene, eye);
        const expected = new Uint8Array(size * size * 4);
        oracle.readRenderTargetPixels(refTarget, 0, 0, size, size, expected);
        const imported = parseThreeObject(scene.toJSON());
        try {
          const camera = imported.nodes.get(eye.uuid) as OrthographicCamera;
          resolveWorldTransforms(imported.root);
          native.render(
            imported.root,
            [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
            undefined,
            target,
          );
          samples.push({
            name: materialName + " " + lightName,
            reference: sourcePixels(expected),
            native: sourcePixels(
              new Uint8Array(await native.readPixels(target)),
            ),
          });
        } finally {
          imported.dispose();
          if (light) scene.remove(light);
        }
      }
    }
    return samples;
  } finally {
    for (const texture of maps) texture.dispose();
    shape.dispose();
    diffuse.dispose();
    glossy.dispose();
    target.dispose();
    refTarget.dispose();
    oracle.dispose();
    native.dispose();
  }
}
declare global {
  interface Window {
    classicMaterialSamples: typeof sample;
  }
}
window.classicMaterialSamples = sample;
document.body.dataset.classicMaterials = "ready";
