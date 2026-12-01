import * as T from "three/webgpu";
import {
  cubeTexture,
  cubeTextureBase,
  getParallaxCorrectNormal,
  uniformCubeTexture,
  reflectVector,
  refractVector,
  reflectView,
  refractView,
  uniform,
  uv,
  vec3,
  vec4,
} from "three/tsl";
import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  shaderParallaxCorrectNormal,
} from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  Scene,
  OrthographicCamera,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import { packThreeCubeFaces } from "../../../packages/fourjs/src/three-cube-faces.js";

function makeCube(offset) {
  const size = 8;
  const faces = Array.from({ length: 6 }, (_, face) => {
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        data.set(
          [
            20 + face * 31 + offset,
            17 + x * 22,
            15 + y * 23 + ((x + y) % 2) * 40,
            255,
          ],
          (y * size + x) * 4,
        );
    return { width: size, height: size, data };
  });
  const reference = new T.CubeTexture(
    faces.map((f) => new T.DataTexture(f.data, size, size)),
  );
  reference.minFilter = T.NearestMipmapNearestFilter;
  reference.magFilter = T.NearestFilter;
  reference.generateMipmaps = true;
  reference.needsUpdate = true;
  const native = new Texture({
    width: size,
    height: size,
    layers: 6,
    dimension: "cube",
    data: packThreeCubeFaces(faces),
    mipmaps: true,
    filter: "nearest",
    minFilter: "nearest-mipmap-nearest",
  });
  return { native, reference };
}

window.cubeAccessorProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const ref = new T.WebGPURenderer({ forceWebGL: !gpu });
  await ref.init();
  const width = 9,
    height = 1;
  const target = new RenderTarget({ width, height }),
    rt = new T.RenderTarget(width, height);
  const rs = new T.Scene(),
    scene = new Scene();
  const geometry = planeGeometry({ width: 8, height: 8 }),
    rg = new T.PlaneGeometry(8, 8);
  const normal = [0.39, 0.21, Math.sqrt(1 - 0.39 ** 2 - 0.21 ** 2)];
  for (let i = 0; i < geometry.vertexCount; i++)
    geometry.normals.set(normal, i * 3);
  for (let i = 0; i < rg.attributes.normal.count; i++)
    rg.attributes.normal.setXYZ(i, ...normal);
  const cube = makeCube(0),
    other = makeCube(51),
    rows = [];
  const ortho = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  const cam = new PerspectiveCamera({
    fieldOfView: Math.PI / 3,
    aspect: 1,
    near: 0.1,
    far: 10,
  });
  const ro = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10),
    rc = new T.PerspectiveCamera(60, 1, 0.1, 10);
  for (const c of [ortho, cam, ro, rc]) c.position.z = 2;
  cam.rotation.set(0, Math.sin(0.12), 0, Math.cos(0.12));
  rc.rotation.y = 0.24;
  try {
    for (const mode of [
      "boxDirection",
      "boxSample",
      "base",
      "class",
      "clone",
      "uniform",
      "bias",
      "reflect",
      "refract",
      "reflectVector",
      "refractVector",
      "reflectView",
      "refractView",
    ]) {
      const b = new NodeMaterialBuilder(),
        rm = new T.MeshBasicNodeMaterial();
      const reflection = mode.startsWith("reflect");
      const automatic = reflection || mode.startsWith("refract");
      const vector = { reflectVector, refractVector, reflectView, refractView }[
        mode
      ];
      let rd, rl;
      let updateBinding;
      const boxed = mode.startsWith("box");
      let boxCenter;
      if (boxed) {
        rd = uniform(new T.Vector3());
        boxCenter = uniform(new T.Vector3());
        const size = [5.4, 4.2, 3.8];
        const world = b.interpolate(
          b
            .modelMatrix()
            .multiply(b.vec4(b.attribute("position"), 1))
            .swizzle("xyz"),
        );
        const ray = shaderParallaxCorrectNormal(
          b,
          b.uniform("direction", "vec3"),
          size,
          b.uniform("center", "vec3"),
          world,
        );
        const rr = getParallaxCorrectNormal(rd, vec3(...size), boxCenter);
        if (mode === "boxDirection") {
          b.output.color = b.vec4(ray.multiply(0.15).add(0.5), 1);
          rm.fragmentNode = vec4(rr.mul(0.15).add(0.5), 1);
        } else {
          b.output.color = b.sampler("sky", ray, "cube").level(0);
          rm.fragmentNode = cubeTexture(cube.reference, rr, 0);
        }
      } else if (automatic) {
        cube.reference.mapping = reflection
          ? T.CubeReflectionMapping
          : T.CubeRefractionMapping;
        rm.refractionRatio = 0.62;
        rm.side = T.DoubleSide;
        if (vector) {
          const direction = b.cubeDirection(
            reflection ? undefined : 0.62,
            mode.endsWith("View") ? "view" : "world",
          );
          b.output.color = b.vec4(direction.multiply(0.5).add(0.5), 1);
          rm.fragmentNode = vec4(vector.mul(0.5).add(0.5), 1);
        } else {
          b.output.color = b.sampler(
            "sky",
            reflection ? undefined : b.cubeDirection(0.62),
            "cube",
          );
          rm.fragmentNode = cubeTexture(cube.reference);
        }
      } else {
        const direction = b.uniform("direction", "vec3");
        rd = uniform(new T.Vector3());
        const spread = b.uv().swizzle("x").subtract(0.5).multiply(2.2);
        const ray = direction.add(b.vec3(spread, 0, 0));
        const rr = rd.add(vec3(uv().x.sub(0.5).mul(2.2), 0, 0));
        const sample = b.sampler("sky", ray, "cube");
        if (mode === "uniform") {
          const a = uniformCubeTexture(cube.reference),
            c = uniformCubeTexture(cube.reference);
          const second = b.sampler("second", ray, "cube");
          b.output.color = b.vec4(
            sample.swizzle("x"),
            second.swizzle("x"),
            second.swizzle("y"),
            1,
          );
          rm.fragmentNode = vec4(
            a.sample(rr).r,
            c.sample(rr).r,
            c.sample(rr).g,
            1,
          );
          updateBinding = (m, source) => {
            m.setTexture("second", source.native);
            c.value = source.reference;
          };
        } else {
          const lod = b.uniform("lod", "float");
          rl = uniform(0);
          if (mode === "clone") {
            const original = cubeTexture(cube.reference, vec3(0, 1, 0));
            b.output.color = sample.level(lod);
            rm.fragmentNode = cubeTexture(original, rr, rl);
            updateBinding = (m, source) => {
              m.setTexture("sky", source.native);
              original.value = source.reference;
            };
          } else if (mode === "class") {
            b.output.color = b.texture(cube.native, ray).level(lod);
            rm.fragmentNode = new T.CubeTextureNode(cube.reference, rr, rl);
          } else if (mode === "bias") {
            b.output.color = sample.bias(lod);
            rm.fragmentNode = cubeTextureBase(cube.reference, rr, null, rl);
          } else {
            b.output.color = sample.level(lod);
            rm.fragmentNode = cubeTextureBase(cube.reference, rr, rl);
          }
        }
      }
      const material = b.build();
      if (automatic) material.side = "double";
      if (mode !== "class" && mode !== "boxDirection" && !vector)
        material.setTexture("sky", cube.native);
      if (mode === "uniform") material.setTexture("second", cube.native);
      const mesh = new Mesh(geometry, material),
        rmesh = new T.Mesh(rg, rm);
      mesh.scale.set(1.1, 0.9, 0.8);
      rmesh.scale.set(1.1, 0.9, 0.8);
      scene.add(mesh);
      rs.add(rmesh);
      try {
        const directions = boxed
          ? [
              [1, 0, 0],
              [0, -1, 0],
              [0, 0, -1],
              [-0.7, 0.37, 0.55],
              [0.23, -0.65, 0.84],
            ]
          : automatic
            ? [[0, 0, 1]]
            : [
                [1, 0.19, -0.37],
                [-1, 0.23, 0.33],
                [0.29, 1, -0.41],
                [0.33, -1, 0.21],
                [0.31, -0.25, 1],
                [-0.23, 0.31, -1],
              ];
        for (const [di, d] of directions.entries()) {
          if (rd) {
            material.setUniform("direction", d);
            rd.value.set(...d);
          }
          for (const variant of automatic
            ? [0, 1, 2, 3]
            : mode === "uniform" || mode === "clone"
              ? [0, 1]
              : mode === "bias"
                ? [0, 6]
                : [0, 2]) {
            if (boxed) {
              const center = variant
                ? [0.45, -0.31, 0.27]
                : [0.13, 0.17, -0.21];
              boxCenter.value.set(...center);
              material.setUniform("center", center);
              for (const m of [mesh, rmesh])
                m.position.set(variant ? 0.22 : 0, 0, variant ? -0.27 : 0);
              for (const c of [ortho, ro])
                c.position.set(variant ? -0.26 : 0, variant ? 0.27 : 0, 2);
            }
            updateBinding?.(material, variant ? other : cube);
            if (rl) {
              material.setUniform("lod", variant);
              rl.value = variant;
            }
            if (automatic) {
              mesh.rotation.set(0, variant > 1 ? 1 : 0, 0, variant > 1 ? 0 : 1);
              rmesh.rotation.y = variant > 1 ? Math.PI : 0;
            }
            resolveWorldTransforms(scene);
            renderer.render(
              scene,
              [
                createFullscreenViewport(
                  automatic && variant % 2 ? cam : ortho,
                ),
              ],
              undefined,
              target,
            );
            ref.setRenderTarget(rt);
            ref.render(rs, automatic && variant % 2 ? rc : ro);
            const a = new Uint8Array(await renderer.readPixels(target));
            const e = await ref.readRenderTargetPixelsAsync(
              rt,
              0,
              0,
              width,
              height,
            );
            let max = 0;
            for (let i = 0; i < a.length; i++)
              max = Math.max(max, Math.abs(a[i] - e[i]));
            rows.push({
              mode,
              direction: di,
              variant,
              max,
              center: Array.from(a.slice(16, 20)),
            });
          }
        }
      } finally {
        for (const c of [ortho, ro]) c.position.set(0, 0, 2);
        scene.remove(mesh);
        rs.remove(rmesh);
        material.dispose();
        rm.dispose();
      }
    }
    return rows;
  } finally {
    for (const c of [cube, other]) {
      c.native.dispose();
      c.reference.dispose();
    }
    geometry.dispose();
    rg.dispose();
    target.dispose();
    rt.dispose();
    renderer.dispose();
    ref.dispose();
  }
};
document.body.dataset.cubeAccessors = "ready";
