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
  const authoredNormals = shape.getAttribute("normal");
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
        ["fold-smooth", sun, THREE.FrontSide, 0, 1],
        ["fold-flat", sun, THREE.FrontSide, 0, 1],
        ["fold-flat-back", sun, THREE.BackSide, Math.PI, 1],
        ["fold-flat-mirrored", sun, THREE.DoubleSide, 0, -1],
        ["fold-flat-no-stream", sun, THREE.FrontSide, 0, 1],
        ["fold-flat-bump", sun, THREE.DoubleSide, 0, 1],
        ["fold-flat-normal", sun, THREE.FrontSide, 0, 1],
      ] as const) {
        if (lightName === "fold-flat-no-stream")
          shape.deleteAttribute("normal");
        else shape.setAttribute("normal", authoredNormals);
        const vertices = shape.getAttribute("position");
        vertices.setZ(3, lightName.startsWith("fold") ? 1.1 : 0);
        vertices.needsUpdate = true;
        material.flatShading = lightName.startsWith("fold-flat");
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
async function alphaSamples(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new THREE.WebGLRenderer({ antialias: false }),
    size = 48,
    rt = new THREE.WebGLRenderTarget(size, size),
    target = new RenderTarget({ width: size, height: size });
  const scene = new THREE.Scene(),
    eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  eye.position.z = 2;
  const mask = new THREE.DataTexture(
    Uint8Array.of(
      255,
      0,
      0,
      255,
      0,
      80,
      255,
      255,
      255,
      170,
      0,
      255,
      0,
      255,
      255,
      255,
    ),
    4,
    1,
  );
  mask.needsUpdate = true;
  const shape = new THREE.BufferGeometry().copy(new THREE.PlaneGeometry(2, 2));
  const uv = shape.getAttribute("uv"),
    uv1 = uv.clone();
  for (let i = 0; i < uv.count; i++) uv1.setX(i, 1 - uv.getX(i));
  shape.setAttribute("uv1", uv1);
  const white = new THREE.DataTexture(Uint8Array.of(255, 255, 255, 0), 1, 1);
  white.needsUpdate = true;
  const rows = [];
  try {
    for (const m of [
      new THREE.MeshLambertMaterial({ emissive: 0xffffff }),
      new THREE.MeshPhongMaterial({ emissive: 0xffffff }),
      new THREE.MeshMatcapMaterial({ matcap: white }),
    ]) {
      m.alphaMap = mask;
      m.opacity = 0.8;
      if (m instanceof THREE.MeshMatcapMaterial) {
        mask.channel = 1;
        mask.repeat.x = -1;
        mask.offset.x = 1;
      }
      const mesh = new THREE.Mesh(shape, m);
      scene.add(eye, mesh);
      const kinds = [
        "cutoff",
        "hash",
        "both",
        "transparent",
        ...(m instanceof THREE.MeshMatcapMaterial
          ? ["opaque-map", "blend-map"]
          : []),
      ];
      for (const kind of kinds) {
        m.alphaTest = kind === "hash" || kind.endsWith("-map") ? 0 : 0.3;
        m.alphaHash = kind === "hash" || kind === "both";
        m.transparent = kind === "transparent" || kind === "blend-map";
        m.needsUpdate = true;
        scene.updateMatrixWorld(true);
        ref.setRenderTarget(rt);
        ref.render(scene, eye);
        const expected = new Uint8Array(4 * size * size);
        ref.readRenderTargetPixels(rt, 0, 0, size, size, expected);
        const imported = parseThreeObject(scene.toJSON());
        try {
          resolveWorldTransforms(imported.root);
          native.render(
            imported.root,
            [
              {
                ...createFullscreenViewport(
                  imported.nodes.get(eye.uuid) as OrthographicCamera,
                ),
                clearColor: [0, 0, 0, 1],
              },
            ],
            undefined,
            target,
          );
          const actual = new Uint8Array(await native.readPixels(target));
          const counts = (pixels: Uint8Array) =>
            Array.from({ length: 4 }, (_, band) => {
              let n = 0;
              for (let y = 0; y < size; y++)
                for (let x = band * 12; x < (band + 1) * 12; x++)
                  if (pixels[4 * (y * size + x)] > 0) n++;
              return n;
            });
          let maxError = 0;
          for (let i = 0; i < actual.length; i++)
            maxError = Math.max(maxError, Math.abs(actual[i] - expected[i]));
          rows.push({
            kind,
            actual: counts(actual),
            reference: counts(expected),
            maxError,
          });
        } finally {
          imported.dispose();
        }
      }
      scene.remove(mesh);
      m.dispose();
    }
    return rows;
  } finally {
    shape.dispose();
    mask.dispose();
    white.dispose();
    rt.dispose();
    target.dispose();
    ref.dispose();
    native.dispose();
  }
}
async function environmentSamples(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const ref = new THREE.WebGLRenderer({ antialias: false }),
    size = 15,
    rt = new THREE.WebGLRenderTarget(size, size),
    target = new RenderTarget({ width: size, height: size });
  const faces = Array.from(
    { length: 6 },
    (_, f) =>
      new THREE.DataTexture(
        Uint8Array.from({ length: 64 }, (_, i) =>
          i % 4 === 3 ? 255 : (40 + 31 * f + 17 * (i % 4)) % 255,
        ),
        4,
        4,
      ),
  );
  const cube = new THREE.CubeTexture(faces);
  cube.minFilter = cube.magFilter = THREE.NearestFilter;
  cube.generateMipmaps = false;
  cube.needsUpdate = true;
  const panorama = new THREE.DataTexture(
    Uint8Array.from({ length: 64 * 32 * 4 }, (_, i) =>
      i % 4 === 3
        ? 255
        : i % 4 === 0
          ? (Math.floor(i / 4) % 64) * 3
          : i % 4 === 1
            ? Math.floor(i / 256) * 7
            : 100,
    ),
    64,
    32,
  );
  panorama.magFilter = panorama.minFilter = THREE.LinearFilter;
  panorama.needsUpdate = true;
  const mask = new THREE.DataTexture(
    Uint8Array.of(55, 255, 0, 255, 190, 0, 255, 255),
    2,
    1,
  );
  mask.needsUpdate = true;
  const scene = new THREE.Scene(),
    eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10),
    perspective = new THREE.PerspectiveCamera(48, 1, 0.1, 10);
  eye.position.z = 2;
  perspective.position.z = 2;
  scene.add(eye, perspective);
  const plane = new THREE.PlaneGeometry(4, 4),
    rows = [];
  try {
    for (const C of [THREE.MeshLambertMaterial, THREE.MeshPhongMaterial]) {
      const m = new C({
        emissive: 0x827953,
        color: 0x402010,
        side: THREE.DoubleSide,
        specularMap: mask,
        reflectivity: 0.72,
      });
      const mesh = new THREE.Mesh(plane, m);
      mesh.rotation.y = 0.4;
      scene.add(mesh);
      for (const [kind, tex, combine, refract, angle, camera] of [
        ["multiply", cube, THREE.MultiplyOperation, false, 0, eye],
        ["mix", cube, THREE.MixOperation, false, 1.15, perspective],
        ["add", cube, THREE.AddOperation, false, -1.25, eye],
        ["refract", cube, THREE.MixOperation, true, 0, perspective],
        ["panorama", panorama, THREE.MixOperation, false, 0.3, eye],
        [
          "refract-panorama",
          panorama,
          THREE.MixOperation,
          true,
          0.2,
          perspective,
        ],
      ] as const) {
        tex.mapping =
          tex === cube
            ? refract
              ? THREE.CubeRefractionMapping
              : THREE.CubeReflectionMapping
            : refract
              ? THREE.EquirectangularRefractionMapping
              : THREE.EquirectangularReflectionMapping;
        m.envMap = tex;
        m.combine = combine;
        m.envMapRotation.set(0.16, angle, 0.1, "ZYX");
        m.refractionRatio = 0.76;
        m.envMapIntensity = 0.37;
        m.needsUpdate = true;
        scene.updateMatrixWorld(true);
        ref.setRenderTarget(rt);
        ref.render(scene, camera);
        const expected = new Uint8Array(4 * size * size);
        ref.readRenderTargetPixels(rt, 0, 0, size, size, expected);
        const imported = parseThreeObject(scene.toJSON());
        try {
          resolveWorldTransforms(imported.root);
          native.render(
            imported.root,
            [
              {
                ...createFullscreenViewport(
                  imported.nodes.get(camera.uuid) as OrthographicCamera,
                ),
                clearColor: [0, 0, 0, 1],
              },
            ],
            undefined,
            target,
          );
          const actual = new Uint8Array(await native.readPixels(target));
          const picks = (b: Uint8Array) =>
            [4, 7, 10].flatMap((x) =>
              Array.from(b.slice((7 * size + x) * 4, (7 * size + x) * 4 + 3)),
            );
          rows.push({
            kind,
            reference: picks(expected),
            native: picks(actual),
          });
        } finally {
          imported.dispose();
        }
      }
      scene.remove(mesh);
      m.dispose();
    }
    return rows;
  } finally {
    plane.dispose();
    cube.dispose();
    panorama.dispose();
    for (const f of faces) f.dispose();
    mask.dispose();
    target.dispose();
    rt.dispose();
    native.dispose();
    ref.dispose();
  }
}
declare global {
  interface Window {
    classicMaterialSamples: typeof sample;
    classicAlphaSamples: typeof alphaSamples;
    classicEnvironmentSamples: typeof environmentSamples;
  }
}
window.classicMaterialSamples = sample;
window.classicAlphaSamples = alphaSamples;
window.classicEnvironmentSamples = environmentSamples;
document.body.dataset.classicMaterials = "ready";
