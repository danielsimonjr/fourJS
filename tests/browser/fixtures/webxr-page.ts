import { mediaVideoProbe } from "./webxr-media-video.js";
import { shapeTextureProbe } from "./webxr-shape-textures.js";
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
export async function probeXrFramebuffer(
  mode: "base" | "texture" | "texture-array" = "base",
  stereo?: "forward" | "reversed",
): Promise<number[][]> {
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
  const arrayColor = gl.createTexture(),
    arrayDepth = gl.createTexture();
  for (const [handle, format] of [
    [arrayColor, gl.RGBA8],
    [arrayDepth, gl.DEPTH_COMPONENT24],
  ] as const) {
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, handle);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, format, 16, 16, 2);
  }
  const underlay = {},
    overlay = {};
  let destroyed = 0;
  const projectionLayer = {
    textureWidth: mode === "texture-array" ? 16 : 32,
    textureHeight: 16,
    destroy() {
      destroyed++;
    },
  };
  const scene = new Scene(),
    geometry = planeGeometry({ width: 1, height: 1 });
  const red = new Mesh(geometry, new UnlitMaterial({ color: [1, 0, 0, 1] })),
    green = new Mesh(geometry, new UnlitMaterial({ color: [0, 1, 0, 1] }));
  red.transform.position.x = -2;
  green.transform.position.x = 2;
  scene.add(red, green);
  const maxViews = gl.getExtension("OVR_multiview2");
  let draws = 0;
  if (stereo) {
    red.frustumCulled = green.frustumCulled = false;
    const draw = gl.drawElements.bind(gl);
    gl.drawElements = (...args) => {
      draws++;
      draw(...args);
    };
  }
  function layerIndex(left: boolean) {
    return left === (stereo === "forward") ? 0 : 1;
  }
  let scheduled: ((t: number, frame: WebXRFrame) => void) | undefined;
  const media =
    mode === "texture-array" && !stereo ? await mediaVideoProbe() : undefined;
  const shapes =
    mode === "texture-array" && !stereo ? shapeTextureProbe(gl) : undefined;
  const depthProbe = createDepthArrayProbe(gl);
  const depthPixels: number[][] = [];
  const session: WebXRSession = {
    enabledFeatures: ["depth-sensing", "layers"],
    depthUsage: "gpu-optimized",
    depthDataFormat: "unsigned-short",
    renderState: { depthNear: 0.1, depthFar: 20 },
    requestReferenceSpace: () => Promise.resolve({}),
    updateRenderState(state) {
      if (
        mode !== "base" &&
        (!state.layers ||
          state.layers[0] !== underlay ||
          state.layers[1] !== projectionLayer ||
          state.layers.at(-1) !== overlay)
      )
        throw new Error("Incorrect composition layer order");
    },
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
    compositionLayers:
      shapes && media ? [...shapes.requests, media.request] : undefined,
    mediaBinding: media?.binding,
    projectionLayer:
      mode === "base"
        ? undefined
        : {
            textureType: mode,
            multiview: Boolean(stereo),
            underlays: [underlay],
            overlays: [overlay],
            binding: {
              ...shapes?.binding,
              createProjectionLayer(init) {
                if (
                  init.textureType !== mode ||
                  init.depthFormat !== gl.DEPTH_COMPONENT24
                )
                  throw new Error("Unexpected projection settings");
                return projectionLayer;
              },
              getViewSubImage(layer, eye) {
                if (layer !== projectionLayer)
                  throw new Error("Wrong projection layer");
                const left = eye.eye === "left";
                return {
                  viewport: {
                    x: mode === "texture" && !left ? 16 : 0,
                    y: 0,
                    width: 16,
                    height: 16,
                  },
                  colorTexture: mode === "texture-array" ? arrayColor : texture,
                  depthStencilTexture:
                    mode === "texture-array" ? arrayDepth : null,
                  imageIndex:
                    mode === "texture-array" ? layerIndex(left) : null,
                };
              },
            },
          },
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
    draws = 0;
    scheduled!(0, { getViewerPose: () => ({ views }) });
    const pixel = new Uint8Array(4);
    function sample(x: number): number[] {
      gl.readPixels(x, 8, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return Array.from(pixel);
    }
    const canvasPixel = sample(8);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    function sampleEye(left: boolean): number[] {
      if (mode !== "texture-array") return sample(left ? 8 : 24);
      gl.framebufferTextureLayer(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        arrayColor,
        0,
        layerIndex(left),
      );
      return sample(8);
    }
    const pixels = [
      sampleEye(true),
      sampleEye(false),
      canvasPixel,
      ...(stereo
        ? [
            [
              draws,
              maxViews
                ? (gl.getParameter(maxViews.MAX_VIEWS_OVR) as number)
                : 0,
            ],
          ]
        : []),
      ...depthPixels,
      ...(shapes?.pixels ?? []),
      ...(media?.pixels() ?? []),
    ];
    await p.end();
    if (
      mode !== "base" &&
      (destroyed !== 1 || !gl.isTexture(arrayColor) || !gl.isTexture(texture))
    )
      throw new Error("Incorrect projection disposal");
    return pixels;
  } finally {
    await p.end();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    depthProbe.dispose();
    shapes?.dispose();
    media?.dispose();
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(arrayColor);
    gl.deleteTexture(arrayDepth);
    gl.deleteTexture(texture);
    renderer.dispose();
  }
}
