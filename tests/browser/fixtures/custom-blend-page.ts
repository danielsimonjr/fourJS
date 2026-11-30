import * as THREE from "three";
import { planeGeometry } from "@fourjs/geometry";
import {
  customBlending,
  UnlitMaterial,
  type CustomBlendOptions,
  type BlendFactor,
} from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

const factors = {
  zero: THREE.ZeroFactor,
  one: THREE.OneFactor,
  src: THREE.SrcColorFactor,
  "one-minus-src": THREE.OneMinusSrcColorFactor,
  "src-alpha": THREE.SrcAlphaFactor,
  "one-minus-src-alpha": THREE.OneMinusSrcAlphaFactor,
  dst: THREE.DstColorFactor,
  "one-minus-dst": THREE.OneMinusDstColorFactor,
  "dst-alpha": THREE.DstAlphaFactor,
  "one-minus-dst-alpha": THREE.OneMinusDstAlphaFactor,
  "src-alpha-saturated": THREE.SrcAlphaSaturateFactor,
  "constant-color": THREE.ConstantColorFactor,
  "one-minus-constant-color": THREE.OneMinusConstantColorFactor,
  "constant-alpha": THREE.ConstantAlphaFactor,
  "one-minus-constant-alpha": THREE.OneMinusConstantAlphaFactor,
} as const;
const equations = {
  add: THREE.AddEquation,
  subtract: THREE.SubtractEquation,
  "reverse-subtract": THREE.ReverseSubtractEquation,
  min: THREE.MinEquation,
  max: THREE.MaxEquation,
} as const;
const constant = [0.8, 0.2, 0.4, 0.6] as const,
  background = [0.2, 0.4, 0.6, 0.8] as const,
  foreground = [0.75, 0.5, 0.25, 0.5] as const;
const cases: CustomBlendOptions[] = [];
for (const f of Object.keys(factors) as BlendFactor[])
  cases.push(
    { src: f, dst: "zero", constant },
    { src: "zero", dst: f, constant },
  );
for (const equation of Object.keys(equations) as (keyof typeof equations)[])
  cases.push({
    equation,
    src: "one",
    dst: "one",
    equationAlpha: "subtract",
    srcAlpha: "one",
    dstAlpha: "zero",
  });
cases.push(
  {
    src: "constant-color",
    dst: "one-minus-constant-color",
    srcAlpha: "zero",
    dstAlpha: "one",
    constant,
  },
  {
    src: "constant-color",
    dst: "one-minus-constant-color",
    srcAlpha: "zero",
    dstAlpha: "one",
    constant: [0.1, 0.3, 0.7, 0.1],
  },
);

function reference() {
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    premultipliedAlpha: false,
  });
  const target = new THREE.WebGLRenderTarget(2, 2),
    scene = new THREE.Scene(),
    camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(foreground[0], foreground[1], foreground[2]),
    opacity: foreground[3],
    blending: THREE.CustomBlending,
    depthTest: false,
    depthWrite: false,
  });
  const geometry = new THREE.PlaneGeometry(2, 2);
  scene.add(new THREE.Mesh(geometry, mat));
  renderer.setClearColor(
    new THREE.Color(...(background.slice(0, 3) as [number, number, number])),
    background[3],
  );
  renderer.setRenderTarget(target);
  const pixels: number[][] = [];
  try {
    for (const c of cases) {
      mat.blendEquation = equations[c.equation ?? "add"];
      mat.blendEquationAlpha = c.equationAlpha
        ? equations[c.equationAlpha]
        : null;
      mat.blendSrc = factors[c.src ?? "src-alpha"];
      mat.blendDst = factors[
        c.dst ?? "one-minus-src-alpha"
      ] as THREE.BlendingDstFactor;
      mat.blendSrcAlpha = c.srcAlpha ? factors[c.srcAlpha] : null;
      mat.blendDstAlpha = c.dstAlpha
        ? (factors[c.dstAlpha] as THREE.BlendingDstFactor)
        : null;
      const k = c.constant ?? [0, 0, 0, 0];
      mat.blendColor.setRGB(k[0], k[1], k[2]);
      mat.blendAlpha = k[3];
      renderer.render(scene, camera);
      const pixel = new Uint8Array(4);
      renderer.readRenderTargetPixels(target, 0, 0, 1, 1, pixel);
      pixels.push(Array.from(pixel));
    }
    return pixels;
  } finally {
    target.dispose();
    geometry.dispose();
    mat.dispose();
    renderer.dispose();
  }
}

async function probe(backend: "webgl" | "webgpu") {
  const renderer =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  const canvas = document.createElement("canvas");
  await renderer.initialize({ canvas });
  const target = new RenderTarget({ width: 2, height: 2 }),
    multi = new RenderTarget({ width: 2, height: 2, samples: 4 }),
    geometry = planeGeometry({ width: 2, height: 2 }),
    mat = new UnlitMaterial({
      color: [...foreground],
      depthTest: false,
      depthWrite: false,
    });
  const scene = new Scene(),
    camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    });
  camera.position.z = 2;
  scene.add(camera, new Mesh(geometry, mat));
  resolveWorldTransforms(scene);
  const view = {
    ...createFullscreenViewport(camera),
    clearColor: [...background] as [number, number, number, number],
  };
  const draw = async (t: RenderTarget) => {
    renderer.render(scene, [view], undefined, t);
    return Array.from(new Uint8Array(await renderer.readPixels(t)).slice(0, 4));
  };
  try {
    const pixels: number[][] = [];
    for (const c of cases) {
      mat.blendMode = customBlending(c);
      pixels.push(await draw(target));
    }
    const msaa = await draw(multi);
    const gl = backend === "webgl" ? canvas.getContext("webgl2") : null;
    const restored = gl
      ? [
          gl.getParameter(gl.BLEND_EQUATION_RGB),
          gl.getParameter(gl.BLEND_EQUATION_ALPHA),
          ...(gl.getParameter(gl.BLEND_COLOR) as Float32Array),
        ]
      : null;
    mat.blendMode = "normal";
    const opaque = await draw(target);
    return { pixels, oracle: reference(), msaa, restored, opaque };
  } finally {
    mat.dispose();
    geometry.dispose();
    target.dispose();
    multi.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    fourCustomBlend: typeof probe;
  }
}
window.fourCustomBlend = probe;
document.body.dataset["customBlend"] = "ready";
