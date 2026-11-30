import { BufferGeometry } from "@fourjs/geometry";
import { createToonShaderMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  registerNodeMaterialPipeline,
  WebglRenderer,
} from "@fourjs/render-webgl";
import {
  registerWebgpuNodeMaterialPipeline,
  WebgpuRenderer,
} from "@fourjs/render-webgpu";
import {
  Scene,
  resolveWorldTransforms,
  PerspectiveCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import * as T from "three";
import {
  ToonShader1,
  ToonShader2,
  ToonShaderDotted,
  ToonShaderHatching,
} from "three/addons/shaders/ToonShader.js";

async function probe(gpu: boolean) {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const width = 43,
    height = 37,
    r = new T.WebGLRenderer({ antialias: false }),
    target = new RenderTarget({ width, height }),
    rt = new T.WebGLRenderTarget(width, height);
  const positions = new Float32Array([
    -1.8, -1.8, 0, 1.8, -1.8, -0.2, 1.8, 1.8, 0, -1.8, 1.8, 0.2,
  ]);
  const normals = new Float32Array([
    -0.9, -0.1, 0.43, 0.8, -0.3, 0.47, 0.75, 0.45, 0.48, -0.7, 0.6, 0.38,
  ]);
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const geometry = new BufferGeometry({ positions, normals, indices }),
    tg = new T.BufferGeometry();
  tg.setAttribute("position", new T.BufferAttribute(positions, 3));
  tg.setAttribute("normal", new T.BufferAttribute(normals, 3));
  tg.setIndex(new T.BufferAttribute(indices, 1));
  const camera = new PerspectiveCamera({
      fieldOfView: Math.PI / 3,
      aspect: 1.2,
      near: 0.1,
      far: 20,
    }),
    tc = new T.PerspectiveCamera(60, 1.2, 0.1, 20);
  camera.position.set(0.4, 0.1, 3);
  camera.rotation.set(0, Math.sin(0.08), 0, Math.cos(0.08));
  tc.position.set(0.4, 0.1, 3);
  tc.quaternion.set(
    camera.rotation.x,
    camera.rotation.y,
    camera.rotation.z,
    camera.rotation.w,
  );
  const x = 3,
    y = 2,
    w = 36,
    h = 30,
    view = {
      ...createFullscreenViewport(camera),
      x,
      y,
      width: w,
      height: h,
      normalized: false,
      clearColor: [0, 0, 0, 0] as [number, number, number, number],
    };
  rt.viewport.set(x, y, w, h);
  r.setRenderTarget(rt);
  r.setClearColor(0, 0);
  const lineColors = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 1, 0],
  ] as const;
  const frames = [];
  try {
    for (const [style, shader] of [
      ["rim", ToonShader1],
      ["bands", ToonShader2],
      ["hatching", ToonShaderHatching],
      ["dotted", ToonShaderDotted],
    ] as const) {
      const mat = createToonShaderMaterial({
        style,
        baseColor: [0.42, 0.64, 0.8],
        lightDirection: [0.2, -0.4, 0.9],
        ambientColor: [0.01, 0.01, 0.01],
        lineColors,
      });
      const tm = new T.ShaderMaterial({
        ...shader,
        uniforms: T.UniformsUtils.clone(shader.uniforms),
      });
      tm.uniforms.uBaseColor.value.setRGB(0.42, 0.64, 0.8);
      tm.uniforms.uDirLightPos.value.set(0.2, -0.4, 0.9);
      tm.uniforms.uAmbientLightColor.value.setRGB(0.01, 0.01, 0.01);
      for (const [i, color] of lineColors.entries())
        tm.uniforms["uLineColor" + (i + 1)]?.value.setRGB(...color);
      const mesh = new Mesh(geometry, mat),
        tmsh = new T.Mesh(tg, tm),
        scene = new Scene(),
        ts = new T.Scene();
      mesh.scale.set(1.12, 0.83, 1.4);
      tmsh.scale.set(1.12, 0.83, 1.4);
      mesh.rotation.set(Math.sin(0.14), 0, 0, Math.cos(0.14));
      tmsh.quaternion.set(mesh.rotation.x, 0, 0, mesh.rotation.w);
      scene.add(mesh);
      ts.add(tmsh);
      try {
        for (const light of [0.15, 0.75, 1.5]) {
          mat.setUniform("lightColor", [light, light, light]);
          tm.uniforms.uDirLightColor.value.setRGB(light, light, light);
          resolveWorldTransforms(scene);
          renderer.render(scene, [view], undefined, target);
          r.render(ts, tc);
          const native = new Uint8Array(await renderer.readPixels(target)),
            ref = new Uint8Array(width * height * 4);
          r.readRenderTargetPixels(rt, 0, 0, width, height, ref);
          let max = 0,
            compared = 0;
          const colors = new Set<number>();
          for (let j = y + 1; j < y + h - 1; j++)
            for (let i = x + 1; i < x + w - 1; i++) {
              const id = 4 * (j * width + i);
              if (!ref[id + 3]) continue;
              compared++;
              colors.add(ref[id] * 65536 + ref[id + 1] * 256 + ref[id + 2]);
              const diff = Math.max(
                ...ref
                  .slice(id, id + 4)
                  .map((v, c) => Math.abs(v - native[id + c])),
              );
              max = Math.max(max, diff);
            }
          frames.push({
            style,
            light,
            max,
            compared,
            colors: colors.size,
          });
        }
      } finally {
        tm.dispose();
        mat.dispose();
      }
    }
    return frames;
  } finally {
    rt.dispose();
    target.dispose();
    tg.dispose();
    geometry.dispose();
    r.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    toonStylesProbe: typeof probe;
  }
}
window.toonStylesProbe = probe;
document.body.dataset.toonStyles = "ready";
