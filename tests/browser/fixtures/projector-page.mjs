import { Vector3 } from "@fourjs/math";
import { planeGeometry } from "@fourjs/geometry";
import { LitMaterial, createClassicLightingMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget, Texture } from "@fourjs/render";
import {
  WebglRenderer,
  registerGlIesLights,
  registerNodeMaterialPipeline,
  registerShadowPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuIesLights,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  SpotLight,
  setSpotShadowProjection,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/projector-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function measure(
  gpu,
  cookie = false,
  circular = false,
  authored = false,
  photometric = false,
) {
  const r187 = recorded.inOrder(
    [
      gpu ? "webgpu" : "webgl",
      cookie && "cookie",
      circular && "circular",
      authored && "authored",
      photometric && "photometric",
    ]
      .filter(Boolean)
      .join(" "),
  );
  if (authored) {
    registerNodeMaterialPipeline();
    registerWebgpuNodeMaterialPipeline();
  }
  if (cookie || photometric) {
    registerGlIesLights();
    registerShadowPipeline();
    registerWebgpuIesLights();
  }
  const size = 33,
    points = [
      [16, 16],
      [20, 16],
      [24, 16],
      [16, 20],
      [16, 24],
      [20, 20],
      [24, 20],
      [2, 16],
      [14, 14],
      [18, 14],
      [14, 18],
      [18, 18],
    ];
  const r = gpu ? new WebgpuRenderer() : new WebglRenderer();
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -2,
      right: 2,
      top: 2,
      bottom: -2,
      near: 0.1,
      far: 10,
    });
  scene.ambientLight.fill(0);
  camera.position.z = 3;
  camera.updateProjectionMatrix();
  const light = new SpotLight({
    projector: !circular && !photometric,
    outerConeAngle: 0.65,
    innerConeAngle: 0.3,
    intensity: 0.9,
    decay: 2,
  });
  light.position.z = 1;
  const geom = planeGeometry({ width: 4, height: 4 }),
    mat = authored
      ? createClassicLightingMaterial(
          { model: "lambert", color: [1, 1, 1] },
          (b) => ({
            lightingModel: {
              direct(surface, direction, incident) {
                return incident
                  .multiply(surface.normal.dot(direction).saturate())
                  .divide(Math.PI);
              },
              indirect() {
                return b.constant([0, 0, 0]);
              },
            },
          }),
        )
      : new LitMaterial({ color: [1, 1, 1, 1] });
  scene.add(camera, light, new Mesh(geom, mat));
  const target = new RenderTarget({ width: size, height: size });
  const frames = [];
  const data = Uint8Array.from({ length: 48 }, (_, i) =>
    i % 4 === 3 ? 255 : (i * 43 + 17) % 256,
  );
  const maps = [];
  let map;
  try {
    await r.initialize({ canvas: document.createElement("canvas") });
    for (const [frame, aspect] of [1, 2, 0.5, 2, 2, 2, 2].entries()) {
      if (photometric) {
        const width = 5 + Math.min(frame, 2) * 4,
          height = 4;
        const words = r187("profile");
        map = new Texture({
          width,
          height,
          format: "rgba16float",
          data: new Uint8Array(words.buffer),
        });
        light.iesMap = map;
        maps.push(map);
      }
      if (cookie) {
        const nearest = frame === 0 || frame === 2;
        map = new Texture({
          width: 4,
          height: 3,
          data,
          filter: nearest ? "nearest" : "linear",
          colorSpace: "srgb",
        });
        light.projectorMap = map;
        maps.push(map);
      }
      setSpotShadowProjection(light, 1, aspect);
      if (frame >= 3) {
        const up =
          frame === 4 ? [1, 0, 0] : frame === 5 ? [0.4, 0.8, 0.1] : undefined;
        light.shadow.cameraUp = up && new Vector3(...up);
      }
      if (cookie && (frame === 2 || frame === 3)) {
        light.shadow.near = frame === 2 ? 1.5 : 0.5;
      }
      await new Promise(requestAnimationFrame);
      resolveWorldTransforms(scene);
      r.render(scene, [createFullscreenViewport(camera)], undefined, target);
      const bytes = new Uint8Array(await r.readPixels(target));
      const native = points.flatMap(([x, y]) =>
        Array.from(
          bytes.slice(
            (y * size + x) * 4,
            (y * size + x) * 4 + (cookie ? 3 : 1),
          ),
        ),
      );
      const reference = r187("pixels");
      frames.push({ native, reference });
    }
    return frames;
  } finally {
    for (const texture of maps) texture.dispose();
    target.dispose();
    geom.dispose();
    mat.dispose();
    r.dispose();
  }
}
window.projectorProbe = measure;
document.body.dataset.projector = "ready";
