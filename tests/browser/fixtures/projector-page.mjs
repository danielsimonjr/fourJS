import { Vector3 } from "@fourjs/math";
import * as T from "three/webgpu";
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

async function measure(
  gpu,
  cookie = false,
  circular = false,
  authored = false,
  photometric = false,
) {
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
  const tr = new T.WebGPURenderer({ forceWebGL: !gpu });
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
  const rs = new T.Scene(),
    rc = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 10);
  rc.position.z = 3;
  const Source = photometric
    ? T.IESSpotLight
    : circular
      ? T.SpotLight
      : T.ProjectorLight;
  const rl = new Source(0xffffff, 0.9 * Math.PI, 0, 0.65, 1 - 0.3 / 0.65, 2);
  rl.position.set(0, 0, 1);
  const rg = new T.PlaneGeometry(4, 4),
    rm = new T.MeshLambertMaterial({ color: 0xffffff });
  rs.add(rl, rl.target, new T.Mesh(rg, rm));
  const rt = new T.RenderTarget(size, size);
  const frames = [];
  const data = Uint8Array.from({ length: 48 }, (_, i) =>
    i % 4 === 3 ? 255 : (i * 43 + 17) % 256,
  );
  const maps = [];
  let map, refMap;
  try {
    await r.initialize({ canvas: document.createElement("canvas") });
    await tr.init();
    tr.setRenderTarget(rt);
    for (const [frame, aspect] of [1, 2, 0.5, 2, 2, 2, 2].entries()) {
      if (photometric) {
        const width = 5 + Math.min(frame, 2) * 4,
          height = 4;
        const words = new Uint16Array(width * height * 4);
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const angle = x / (width - 1);
            const power =
              0.18 +
              0.56 * Math.sin((angle * Math.PI) / 2) +
              0.17 * Math.sin(0.5 * Math.PI * y) * Math.sin(angle * Math.PI);
            words[4 * (y * width + x)] = T.DataUtils.toHalfFloat(power);
            words[4 * (y * width + x) + 3] = T.DataUtils.toHalfFloat(1);
          }
        map = new Texture({
          width,
          height,
          format: "rgba16float",
          data: new Uint8Array(words.buffer),
        });
        refMap = new T.DataTexture(
          words,
          width,
          height,
          T.RGBAFormat,
          T.HalfFloatType,
        );
        refMap.wrapT = T.RepeatWrapping;
        refMap.minFilter = refMap.magFilter = T.LinearFilter;
        refMap.needsUpdate = true;
        light.iesMap = map;
        rl.iesMap = refMap;
        maps.push(map, refMap);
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
        refMap = new T.DataTexture(
          data,
          4,
          3,
          T.RGBAFormat,
          T.UnsignedByteType,
        );
        refMap.colorSpace = T.SRGBColorSpace;
        refMap.minFilter = refMap.magFilter = nearest
          ? T.NearestFilter
          : T.LinearFilter;
        refMap.needsUpdate = true;
        rl.map = refMap;
        light.projectorMap = map;
        maps.push(map, refMap);
      }
      rl.aspect = aspect;
      if (circular || photometric) rl.shadow.aspect = aspect;
      setSpotShadowProjection(light, 1, aspect);
      if (frame >= 3) {
        const up =
          frame === 4 ? [1, 0, 0] : frame === 5 ? [0.4, 0.8, 0.1] : undefined;
        light.shadow.cameraUp = up && new Vector3(...up);
        rl.shadow.camera.up.set(...(up ?? [0, 1, 0]));
      }
      if (cookie && (frame === 2 || frame === 3)) {
        light.shadow.near = rl.shadow.camera.near = frame === 2 ? 1.5 : 0.5;
        rl.shadow.camera.updateProjectionMatrix();
      }
      await new Promise(requestAnimationFrame);
      resolveWorldTransforms(scene);
      r.render(scene, [createFullscreenViewport(camera)], undefined, target);
      tr.render(rs, rc);
      const bytes = new Uint8Array(await r.readPixels(target));
      const native = points.flatMap(([x, y]) =>
        Array.from(
          bytes.slice(
            (y * size + x) * 4,
            (y * size + x) * 4 + (cookie ? 3 : 1),
          ),
        ),
      );
      const reference = [];
      for (const [x, y] of points)
        reference.push(
          ...(
            await tr.readRenderTargetPixelsAsync(
              rt,
              x,
              gpu ? size - 1 - y : y,
              1,
              1,
            )
          ).slice(0, cookie ? 3 : 1),
        );
      frames.push({ native, reference });
    }
    return frames;
  } finally {
    for (const texture of maps) texture.dispose();
    target.dispose();
    geom.dispose();
    mat.dispose();
    r.dispose();
    rt.dispose();
    rg.dispose();
    rm.dispose();
    rl.dispose();
    tr.dispose();
  }
}
window.projectorProbe = measure;
document.body.dataset.projector = "ready";
