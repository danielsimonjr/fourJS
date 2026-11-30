import {
  MaskedEffectSequence,
  RenderTarget,
  createCopyEffect,
} from "@fourjs/render";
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
import * as T from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import {
  MaskPass,
  ClearMaskPass,
} from "three/addons/postprocessing/MaskPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { CopyShader } from "three/addons/shaders/CopyShader.js";
async function probe(gpu: boolean) {
  registerEffectPipeline();
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const n = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await n.initialize({ canvas: document.createElement("canvas") });
  const r = new T.WebGLRenderer({ premultipliedAlpha: false, stencil: true });
  r.autoClear = false;
  const w = 12,
    h = 4,
    make = () => new RenderTarget({ width: w, height: h, depth: false }),
    src = make(),
    mask = make(),
    out = make();
  const sequence = new MaskedEffectSequence(),
    s = new Scene(),
    v = createFullscreenViewport(new OrthographicCamera());
  const rs = new T.WebGLRenderTarget(w, h, { stencilBuffer: true }),
    composer = new EffectComposer(r, rs);
  composer.renderToScreen = false;
  const maskScene = new T.Scene(),
    camera = new T.OrthographicCamera(0, 12, 4, 0, 0.1, 10);
  camera.position.z = 1;
  const geom = new T.PlaneGeometry(4, 4),
    mat = new T.MeshBasicMaterial(),
    plane = new T.Mesh(geom, mat);
  plane.position.y = 2;
  maskScene.add(plane);
  const start = new ShaderPass({
    ...CopyShader,
    fragmentShader: "void main(){gl_FragColor=vec4(0.8,0.4,0.2,0.6);}",
  });
  const mp = new MaskPass(maskScene, camera),
    clear = new ClearMaskPass();
  const copy = (opacity: number) => {
    const p = new ShaderPass(CopyShader);
    p.uniforms.opacity.value = opacity;
    return p;
  };
  const half = copy(0.5),
    again = copy(0.5),
    last = copy(0.8);
  for (const p of [start, mp, half, again, clear, last]) composer.addPass(p);
  const frames = [];
  try {
    for (const [x, inverse, enabled] of [
      [0, false, true],
      [4, true, true],
      [8, false, false],
      [8, false, true],
    ] as const) {
      n.render(s, [{ ...v, clearColor: [0.8, 0.4, 0.2, 0.6] }], undefined, src);
      n.render(
        s,
        [
          { ...v, clearColor: [0, 0, 0, 1] },
          {
            ...v,
            id: "covered",
            x: x / w,
            width: 4 / w,
            clearColor: [1, 1, 1, 1],
          },
        ],
        undefined,
        mask,
      );
      sequence.render(
        n,
        src,
        [
          ...(enabled
            ? [{ kind: "mask" as const, coverage: mask.colorTexture, inverse }]
            : []),
          createCopyEffect(0.5),
          createCopyEffect(0.5),
          { kind: "clear-mask" },
          createCopyEffect(0.8),
        ],
        out,
      );
      plane.position.x = x + 2;
      mp.inverse = inverse;
      mp.enabled = enabled;
      composer.render(0);
      const data = new Uint8Array(await n.readPixels(out)),
        expected = new Uint8Array(data.length);
      r.readRenderTargetPixels(composer.readBuffer, 0, 0, w, h, expected);
      frames.push({
        difference: Math.max(...data.map((v, i) => Math.abs(v - expected[i]))),
        left: data[0],
        middle: data[16],
      });
    }
  } finally {
    for (const p of [
      start,
      half,
      again,
      last,
      composer,
      geom,
      mat,
      sequence,
      src,
      mask,
      out,
      n,
      r,
    ])
      p.dispose();
  }
  return frames;
}
declare global {
  interface Window {
    composerMaskProbe: typeof probe;
  }
}
window.composerMaskProbe = probe;
document.body.dataset.composerMask = "ready";
