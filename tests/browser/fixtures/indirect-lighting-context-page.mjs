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
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/indirect-lighting-context-page.json" with { type: "json" };

const recorded = recordedPage(recording);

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

window.indirectLightingContextProbe = async (gpu) => {
  const r187 = recorded.inOrder(gpu ? "webgpu" : "webgl");
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const target = new RenderTarget({ width: 4, height: 1 });
  const geo = planeGeometry({ width: 2, height: 2 });
  const cam = new OrthographicCamera({
    left: -1,
    right: 1,
    top: 1,
    bottom: -1,
    near: 0.1,
    far: 10,
  });
  cam.position.z = 2;
  const source = new Scene();
  source.ambientLight.splice(0, 3, ...ambient);
  source.add(new DirectionalLight({ color: direct }));
  const bytes = Uint8Array.of(96, 0, 0, 255);
  const aoMap = new Texture({
    width: 1,
    height: 1,
    data: bytes,
    colorSpace: "linear",
    mipmaps: false,
  });
  const rows = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    resolveWorldTransforms(cam);
    for (const [name, model, gi, mapped, transparent] of variants) {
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
      const mesh = new Mesh(geo, material);
      source.add(mesh);
      resolveWorldTransforms(source);
      try {
        for (const value of [0, 0.75]) {
          if (!transparent) material.setUniform("phase", value);
          native.render(
            source,
            [createFullscreenViewport(cam)],
            undefined,
            target,
          );
          const actual = new Uint8Array(await native.readPixels(target));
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
              reference: r187("reference"),
              expected: [...expected, 255],
            });
          }
        }
      } finally {
        source.remove(mesh);
        material.dispose();
      }
    }
    return rows;
  } finally {
    for (const item of [geo, aoMap, target, native]) item.dispose();
  }
};
document.body.dataset.indirectLightingContext = "ready";
