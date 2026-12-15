import {
  WebGLRenderer,
  WebGLRenderTarget,
  Scene as RefScene,
  OrthographicCamera as RefCamera,
  Mesh as RefMesh,
  PlaneGeometry,
  MeshBasicMaterial,
  Vector2,
  Vector4,
  Color,
} from "three";
import { WebglRenderer } from "@fourjs/render-webgl";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import { Mesh, RenderTarget, saveRendererState } from "@fourjs/render";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
const once = (canvas, event) =>
  new Promise((resolve) =>
    canvas.addEventListener(event, resolve, { once: true }),
  );
window.webglContextProbe = async () => {
  const canvas = document.createElement("canvas");
  const native = new WebglRenderer();
  const ref = new WebGLRenderer({ antialias: false, alpha: true });
  const rt = new WebGLRenderTarget(8, 8),
    target = new RenderTarget({ width: 8, height: 8 });
  const scene = new Scene(),
    rs = new RefScene();
  const camera = new OrthographicCamera({
      left: -1,
      right: 1,
      top: 1,
      bottom: -1,
      near: 0.1,
      far: 10,
    }),
    rc = new RefCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.set(0, 0, 2);
  rc.position.z = 2;
  const geometry = planeGeometry({ width: 1, height: 1 }),
    rg = new PlaneGeometry(1, 1);
  const material = new UnlitMaterial({ color: [1, 0, 0, 1] }),
    rm = new MeshBasicMaterial({ color: 0xff0000 });
  scene.add(new Mesh(geometry, material), camera);
  rs.add(new RefMesh(rg, rm));
  resolveWorldTransforms(scene);
  const rows = [];
  try {
    await native.initialize({ canvas, antialias: false });
    const context = canvas.getContext("webgl2");
    const extension = context.getExtension("WEBGL_lose_context");
    if (!extension) throw Error("WEBGL_lose_context required");
    for (const frame of [0, 1]) {
      if (frame) {
        const lost = Promise.all([
          once(canvas, "webglcontextlost"),
          once(ref.domElement, "webglcontextlost"),
        ]);
        extension.loseContext();
        ref.forceContextLoss();
        await lost;
        if (!native.contextLost || !ref.getContext().isContextLost())
          throw Error("loss");
        const restored = Promise.all([
          once(canvas, "webglcontextrestored"),
          once(ref.domElement, "webglcontextrestored"),
        ]);
        // Let Chromium finish dispatching the cancelable loss event before restoration.
        await new Promise(requestAnimationFrame);
        extension.restoreContext();
        ref.forceContextRestore();
        await restored;
        if (native.contextLost || ref.getContext().isContextLost())
          throw Error("restoration");
      }
      const scale = frame + 1;
      ref.setRenderTarget(null);
      ref.setDrawingBufferSize(8, 8, scale);
      native.resize(8, 8, scale);
      if (
        native.capabilities.canvasAntialias !==
        ref.getContextAttributes().antialias
      )
        throw Error("antialias");
      const size = ref.getSize(new Vector2());
      const pixels = ref.getDrawingBufferSize(new Vector2());
      if (
        ref.getPixelRatio() !== scale ||
        size.x * scale !== canvas.width ||
        size.y * scale !== canvas.height ||
        pixels.x !== canvas.width ||
        pixels.y !== canvas.height
      )
        throw Error("size");
      ref.setViewport(1, 2, 5, 4);
      ref.setScissor(1, 2, 5, 4);
      ref.setScissorTest(true);
      const view = {
        ...createFullscreenViewport(camera),
        normalized: true,
        x: 1 / 8,
        y: 2 / 8,
        width: 5 / 8,
        height: 4 / 8,
      };
      native.render(scene, [view]);
      if (!ref.getScissorTest() || !context.isEnabled(context.SCISSOR_TEST))
        throw Error("scissor test");
      for (const [parameter, expected] of [
        [context.VIEWPORT, ref.getCurrentViewport(new Vector4())],
        [
          context.SCISSOR_BOX,
          ref.getScissor(new Vector4()).multiplyScalar(scale),
        ],
      ]) {
        if (
          context.getParameter(parameter).join() !== expected.toArray().join()
        )
          throw Error("viewport/scissor");
      }
      if (!ref.getViewport(new Vector4()).equals(ref.getScissor(new Vector4())))
        throw Error("logical viewport");
      ref.setScissorTest(false);
      ref.setRenderTarget(rt);
      ref.setClearColor(0x0000ff);
      ref.setClearAlpha(1);
      const saved = saveRendererState(ref);
      if (
        saved.renderTarget !== ref.getRenderTarget() ||
        saved.activeCubeFace !== ref.getActiveCubeFace() ||
        saved.activeMipmapLevel !== ref.getActiveMipmapLevel() ||
        saved.clearAlpha !== ref.getClearAlpha() ||
        saved.clearColor.b !== ref.getClearColor(new Color()).b
      )
        throw Error("bound target");
      ref.autoClear = false;
      ref.clearColor();
      ref.clearDepth();
      ref.clearStencil();
      if (frame === 0) ref.compile(rs, rc);
      else await ref.compileAsync(rs, rc);
      ref.render(rs, rc);
      native.render(
        scene,
        [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 1, 1] }],
        undefined,
        target,
      );
      const actual = new Uint8Array(await native.readPixels(target)),
        expected = new Uint8Array(actual.length);
      ref.readRenderTargetPixels(rt, 0, 0, 8, 8, expected);
      if (!actual.every((value, i) => value === expected[i]))
        throw Error("restored framebuffer");
      rows.push([actual[2], actual[4 * 36], actual[4 * 36 + 2]]);
    }
    return rows;
  } finally {
    geometry.dispose();
    rg.dispose();
    material.dispose();
    rm.dispose();
    rt.dispose();
    target.dispose();
    native.dispose();
    ref.dispose();
  }
};
document.body.dataset.webglContextProbe = "ready";
