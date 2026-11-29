import { createDepthArrayProbe } from "./webxr-depth-texture.js";
import {
  startWebXRPresentation,
  type WebXRFrame,
  type WebXRSession,
} from "fourJS";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { WebglRenderer } from "@fourjs/render-webgl";
import { Scene } from "@fourjs/scene";

/** Drives a simulated XR session with a real WebGL framebuffer and reads each eye's center pixel. */
export async function probeXrFramebuffer(): Promise<number[][]> {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 16;
  const renderer = new WebglRenderer();
  await renderer.initialize({ canvas });
  renderer.resize(32, 16);
  const gl = canvas.getContext("webgl2")!;
  // The simulated device accepts this context. Framebuffer creation and drawing use real WebGL.
  Object.defineProperty(gl, "makeXRCompatible", { value: async () => {} });
  const framebuffer = gl.createFramebuffer(),
    texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    32,
    16,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    null,
  );
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    texture,
    0,
  );
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
    throw new Error("Incomplete simulated XR framebuffer");
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const scene = new Scene(),
    geometry = planeGeometry({ width: 1, height: 1 });
  const red = new Mesh(geometry, new UnlitMaterial({ color: [1, 0, 0, 1] })),
    green = new Mesh(geometry, new UnlitMaterial({ color: [0, 1, 0, 1] }));
  red.transform.position.x = -2;
  green.transform.position.x = 2;
  scene.add(red, green);
  let scheduled: ((t: number, frame: WebXRFrame) => void) | undefined;
  const depthProbe = createDepthArrayProbe(gl);
  const depthPixels: number[][] = [];
  const session: WebXRSession = {
    enabledFeatures: ["depth-sensing"],
    depthUsage: "gpu-optimized",
    depthDataFormat: "unsigned-short",
    renderState: { depthNear: 0.1, depthFar: 20 },
    requestReferenceSpace: () => Promise.resolve({}),
    updateRenderState() {},
    requestAnimationFrame(cb) {
      scheduled = cb;
      return 1;
    },
    cancelAnimationFrame() {
      scheduled = undefined;
    },
    addEventListener() {},
    removeEventListener() {},
    end: async () => {},
  };
  const p = await startWebXRPresentation({
    session,
    scene,
    renderer,
    depthBinding: {
      getDepthInformation(view) {
        return {
          width: 1,
          height: 1,
          texture: depthProbe.texture,
          textureType: "texture-array",
          imageIndex: view.eye === "left" ? 0 : 1,
          rawValueToMeters: 0.001,
          normDepthBufferFromNormView: {
            matrix: new Float32Array(new Matrix4().elements),
          },
        };
      },
    },
    onFrame(_time, _frame, views) {
      for (const view of views) depthPixels.push(depthProbe.read(view.depth));
    },
    createLayer: () => ({
      framebuffer,
      framebufferWidth: 32,
      framebufferHeight: 16,
      getViewport(eye) {
        return { x: eye.eye === "left" ? 0 : 16, y: 0, width: 16, height: 16 };
      },
    }),
  });
  const projectionMatrix = new Float32Array(
    new Matrix4().setOrthographic(-0.5, 0.5, -0.5, 0.5, 0.1, 20).elements,
  );
  const views = ["left", "right"].map((eye) => ({
    eye,
    projectionMatrix,
    transform: {
      position: { x: eye === "left" ? -2 : 2, y: 0, z: 2 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    },
  }));
  try {
    scheduled!(0, { getViewerPose: () => ({ views }) });
    const pixel = new Uint8Array(4);
    function sample(x: number): number[] {
      gl.readPixels(x, 8, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return Array.from(pixel);
    }
    const canvasPixel = sample(8);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    return [sample(8), sample(24), canvasPixel, ...depthPixels];
  } finally {
    await p.end();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    depthProbe.dispose();
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
    renderer.dispose();
  }
}
