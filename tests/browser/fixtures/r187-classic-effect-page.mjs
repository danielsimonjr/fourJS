import { planeGeometry } from "@fourjs/geometry";
import { ShaderGraphBuilder, UnlitMaterial } from "@fourjs/materials";
import { Mesh, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import {
  WebGLRenderer,
  HalfFloatType,
  Mesh as RefMesh,
  Scene as RefScene,
  OrthographicCamera as RefCamera,
  PlaneGeometry,
} from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { vec4 } from "three/tsl";
import { WebGLNodesHandler } from "three/addons/tsl/WebGLNodesHandler.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";

window.classicEffectProbe = async () => {
  registerNodeMaterialPipeline();
  const native = new WebglRenderer();
  const ref = new WebGLRenderer({ outputBufferType: HalfFloatType });
  ref.setNodesHandler(new WebGLNodesHandler());
  ref.setSize(8, 8, false);
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      bottom: -1,
      top: 1,
      near: 0.1,
      far: 10,
    }),
    rc = new RefCamera(-1, 1, 1, -1, 0.1, 10);
  const scene = new Scene(),
    rs = new RefScene();
  const geometry = planeGeometry({ width: 2, height: 2 }),
    rg = new PlaneGeometry(2, 2);
  const mat = new UnlitMaterial({ color: [1, 0, 0, 1] }),
    rm = new MeshBasicNodeMaterial();
  rm.fragmentNode = vec4(1, 0, 0, 1);
  scene.add(new Mesh(geometry, mat), camera);
  const mesh = new RefMesh(rg, rm);
  rs.add(mesh);
  camera.position.set(0, 0, 3);
  rc.position.z = 3;
  resolveWorldTransforms(scene);
  const input = new RenderTarget({ width: 8, height: 8 }),
    target = new RenderTarget({ width: 8, height: 8 });
  const b = new ShaderGraphBuilder("screen");
  b.output.color = b.sampler("source").swizzle("zyxw");
  const graph = b.graph();
  const pass = new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader:
      "varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position,1.0);}",
    fragmentShader:
      "uniform sampler2D tDiffuse; varying vec2 vUv; void main(){gl_FragColor=texture2D(tDiffuse,vUv).bgra;}",
  });
  let meshDraws = 0;
  const draw = ref.renderBufferDirect;
  ref.renderBufferDirect = function (...args) {
    if (args[4] === mesh) meshDraws++;
    return draw.apply(this, args);
  };
  const frames = [];
  try {
    await native.initialize({ canvas: document.createElement("canvas") });
    const gl = ref.getContext();
    for (const enabled of [true, false]) {
      ref.setEffects(enabled ? [pass] : null);
      // The native renderer uses an externally driven frame. Both must submit
      // once on the next frame, with no stale effect after removal.
      const expected = new Uint8Array(256);
      await new Promise((resolve, reject) => {
        ref.setAnimationLoop(() => {
          ref.setAnimationLoop(null);
          try {
            ref.render(rs, rc);
            gl.readPixels(0, 0, 8, 8, gl.RGBA, gl.UNSIGNED_BYTE, expected);
            native.render(
              scene,
              [createFullscreenViewport(camera)],
              undefined,
              input,
            );
            if (enabled)
              native.renderEffect({
                kind: "effect",
                source: input.colorTexture,
                target,
                effect: { kind: "graph", graph },
              });
            resolve();
          } catch (error) {
            reject(error);
          }
        });
      });
      const actual = new Uint8Array(
        await native.readPixels(enabled ? target : input),
      );

      if (!actual.every((v, i) => v === expected[i]))
        throw Error(
          "effect " +
            enabled +
            " " +
            actual.slice(0, 4) +
            " vs " +
            expected.slice(0, 4),
        );
      frames.push(Array.from(actual.slice(0, 4)));
    }
    if (meshDraws !== 2) throw Error("mesh submissions " + meshDraws);
    return frames;
  } finally {
    ref.setAnimationLoop(null);
    ref.renderBufferDirect = draw;
    for (const resource of [
      geometry,
      rg,
      mat,
      rm,
      input,
      target,
      pass,
      native,
      ref,
    ])
      resource.dispose();
  }
};
document.body.dataset.classicEffect = "ready";
