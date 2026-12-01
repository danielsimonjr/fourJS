import { planeGeometry } from "@fourjs/geometry";
import { createClassicLightingMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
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
import {
  builtinAOContext,
  builtinGIContext,
  uniform,
  uv,
  vec3,
} from "three/tsl";

const ambient = [0.12, 0.2, 0.18],
  direct = [0.1, 0.08, 0.06];
const emission = [0.025, 0.0125, 0],
  albedo = [0.8, 0.7, 0.6],
  bounce = [0.18, 0.07, 0.13];
const irradiance = bounce.map((value) => value * Math.PI);
const variants = [
  ["ao", "lambert", false, false, false],
  ["ao-map", "phong", false, true, false],
  ["gi", "phong", true, false, false],
  ["gi-map", "toon", true, true, false],
  ["transparent-ao", "lambert", false, true, true],
  ["transparent-gi", "phong", true, true, true],
];
const models = {
  lambert: T.MeshLambertNodeMaterial,
  phong: T.MeshPhongNodeMaterial,
  toon: T.MeshToonNodeMaterial,
};

window.indirectLightingContextProbe = async (gpu) => {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const reference = new T.WebGPURenderer({ forceWebGL: !gpu });
  const target = new RenderTarget({ width: 4, height: 1 }),
    rt = new T.RenderTarget(4, 1);
  const geo = planeGeometry({ width: 2, height: 2 }),
    rg = new T.PlaneGeometry(2, 2);
  const cam = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    rc = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  cam.position.z = rc.position.z = 2;
  const source = new Scene(),
    refScene = new T.Scene();
  source.ambientLight.splice(0, 3, ...ambient);
  source.add(new DirectionalLight({ color: direct }));
  const sun = new T.DirectionalLight(new T.Color(...direct), Math.PI);
  sun.position.set(0, 0, 2);
  refScene.add(
    new T.AmbientLight(new T.Color(...ambient), Math.PI),
    sun,
    sun.target,
  );
  const bytes = Uint8Array.of(96, 0, 0, 255);
  const aoMap = new Texture({
      width: 1,
      height: 1,
      data: bytes,
      colorSpace: "linear",
      mipmaps: false,
    }),
    refAo = new T.DataTexture(bytes, 1, 1);
  refAo.needsUpdate = true;
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    await reference.init();
    reference.setRenderTarget(rt);
    resolveWorldTransforms(cam);
    for (const [name, model, gi, mapped, transparent] of variants) {
      const phase = uniform(0);
      const visibility = uv().x.step(0.5).mul(phase);
      const rm = new models[model]({
        color: new T.Color(...albedo),
        emissive: new T.Color(...emission),
        transparent,
      });
      if (model === "phong") rm.specular.setRGB(0, 0, 0);
      if (mapped) rm.aoMap = refAo;
      rm.contextNode = gi
        ? builtinGIContext(visibility, vec3(...irradiance))
        : builtinAOContext(visibility);
      const material = createClassicLightingMaterial({
        model,
        color: albedo,
        emissive: emission,
        specular: [0, 0, 0],
        aoMap: mapped ? aoMap : undefined,
        transparent,
        indirectLighting: (g) => ({
          visibility: g
            .constant(0.5)
            .step(g.uv().swizzle("x"))
            .multiply(g.uniform("phase", "float")),
          irradiance: gi ? g.constant(irradiance) : undefined,
        }),
      });
      const mesh = new Mesh(geo, material),
        refMesh = new T.Mesh(rg, rm);
      source.add(mesh);
      refScene.add(refMesh);
      resolveWorldTransforms(source);
      try {
        for (const value of [0, 0.75]) {
          phase.value = value;
          if (!transparent) material.setUniform("phase", value);
          native.render(
            source,
            [createFullscreenViewport(cam)],
            undefined,
            target,
          );
          reference.render(refScene, rc);
          const actual = new Uint8Array(await native.readPixels(target));
          const ref = await reference.readRenderTargetPixelsAsync(
            rt,
            0,
            0,
            4,
            1,
          );
          for (const x of [0, 3]) {
            const visibility = transparent ? 1 : x === 3 ? value : 0;
            const v =
              gi && !transparent ? Math.max(0.001, visibility) : visibility;
            const expected = albedo.map((color, i) =>
              Math.round(
                255 *
                  (emission[i] +
                    color *
                      (direct[i] +
                        (ambient[i] * v +
                          (gi && !transparent ? bounce[i] : 0)) *
                          (mapped ? 96 / 255 : 1))),
              ),
            );
            rows.push({
              name,
              x,
              value,
              actual: Array.from(actual.slice(4 * x, 4 * x + 4)),
              reference: Array.from(ref.slice(4 * x, 4 * x + 4)),
              expected: [...expected, 255],
            });
          }
        }
      } finally {
        source.remove(mesh);
        refScene.remove(refMesh);
        material.dispose();
        rm.dispose();
      }
    }
    return rows;
  } finally {
    for (const item of [geo, rg, aoMap, refAo, target, rt, sun, native])
      item.dispose();
    await reference.dispose();
  }
};
document.body.dataset.indirectLightingContext = "ready";
