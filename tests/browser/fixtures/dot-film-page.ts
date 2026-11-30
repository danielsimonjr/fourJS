import { DotScreenPass, FilmPass, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerEffectPipeline,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import * as THREE from "three";
import { DotScreenPass as ThreeDots } from "three/examples/jsm/postprocessing/DotScreenPass.js";
import { FilmPass as ThreeFilm } from "three/examples/jsm/postprocessing/FilmPass.js";

async function probe(gpu: boolean) {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  const reference = new THREE.WebGLRenderer({ premultipliedAlpha: false });
  const dots = new DotScreenPass(),
    film = new FilmPass(),
    rd = new ThreeDots(),
    rf = new ThreeFilm();
  const dotUniforms = rd.uniforms as {
    center: { value: THREE.Vector2 };
    angle: { value: number };
    scale: { value: number };
  };
  const filmUniforms = rf.uniforms as {
    intensity: { value: number };
    grayscale: { value: boolean };
  };
  const source = new RenderTarget({ width: 8, height: 4, depth: false }),
    target = new RenderTarget({ width: 8, height: 4, depth: false });
  const rs = new THREE.WebGLRenderTarget(8, 4),
    rt = new THREE.WebGLRenderTarget(8, 4);
  const camera = new OrthographicCamera(),
    scene = new Scene(),
    view = createFullscreenViewport(camera);
  const colors: [number, number, number, number][] = [
    [51 / 255, 102 / 255, 153 / 255, 204 / 255],
    [177 / 255, 127 / 255, 77 / 255, 51 / 255],
  ];
  function input(w: number, h: number) {
    source.resize(w, h);
    target.resize(w, h);
    rs.setSize(w, h);
    rt.setSize(w, h);
    native.render(
      scene,
      colors.map((clearColor, i) => ({
        ...view,
        id: "v" + i,
        x: i * 0.5,
        width: 0.5,
        clearColor,
      })),
      undefined,
      source,
    );
    reference.setRenderTarget(rs);
    reference.setScissorTest(true);
    for (const [i, c] of colors.entries()) {
      reference.setScissor((i * w) / 2, 0, w / 2, h);
      reference.setClearColor(new THREE.Color(c[0], c[1], c[2]), c[3]);
      reference.clear();
    }
    reference.setScissorTest(false);
  }
  const samples: {
    name: string;
    max: number;
    mean: number;
    alpha: number;
    range: number;
  }[] = [];
  async function compare(name: string) {
    const actual = new Uint8Array(await native.readPixels(target)),
      oracle = new Uint8Array(actual.length);
    reference.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, oracle);
    let max = 0,
      total = 0,
      alpha = 0;
    const reds = [];
    for (let i = 0; i < actual.length; i++) {
      const diff = Math.abs(actual[i] - oracle[i]);
      max = Math.max(max, diff);
      total += diff;
      if (i % 4 === 3) alpha = Math.max(alpha, diff);
      if (i % 4 === 0) reds.push(actual[i]);
    }
    samples.push({
      name,
      max,
      mean: total / actual.length,
      alpha,
      range: Math.max(...reds) - Math.min(...reds),
    });
  }
  try {
    input(8, 4);
    dots.render(native, source, target);
    rd.render(reference, rt, rs, 0, false);
    await compare("dots");
    input(16, 8);
    dots.center.set(3, 2);
    dots.angle = 0.4;
    dots.scale = 0.3;
    dotUniforms.center.value.set(3, 2);
    dotUniforms.angle.value = 0.4;
    dotUniforms.scale.value = 0.3;
    dots.render(native, source, target);
    rd.render(reference, rt, rs, 0, false);
    await compare("resized dots");
    for (const [name, intensity, gray, delta] of [
      ["identity", 0, false, 0],
      ["grain", 0.5, false, 0.125],
      ["animated", 1, false, 0.25],
      ["gray", 0.5, true, 0],
    ] as const) {
      film.intensity = intensity;
      film.grayscale = gray;
      filmUniforms.intensity.value = intensity;
      filmUniforms.grayscale.value = gray;
      film.render(native, source, target, delta);
      rf.render(reference, rt, rs, delta, false);
      await compare(name);
    }
    return samples;
  } finally {
    source.dispose();
    target.dispose();
    native.dispose();
    rd.dispose();
    rf.dispose();
    rs.dispose();
    rt.dispose();
    reference.dispose();
  }
}
declare global {
  interface Window {
    dotFilmProbe: typeof probe;
  }
}
window.dotFilmProbe = probe;
document.body.dataset.dotFilm = "ready";
