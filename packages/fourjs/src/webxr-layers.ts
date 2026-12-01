import { createXRMultiview } from "./webxr-multiview.js";
import type { WebglRenderer } from "@fourjs/render-webgl";
import type { Node, Viewport } from "@fourjs/scene";
import type { WebXRShapeBinding } from "./webxr-composition.js";
export type { WebXRProjectionSubImage } from "./webxr-types.js";
import type {
  WebXRProjectionSubImage,
  WebXRSession,
  WebXRView,
} from "./webxr-types.js";

/** A compositor projection layer created and owned by the presentation. */
export interface WebXRProjectionLayer {
  readonly textureWidth: number;
  readonly textureHeight: number;
  destroy(): void;
}

/** The XRWebGLBinding operations that create a projection layer and acquire its current eye textures. */
export interface WebXRProjectionBinding extends WebXRShapeBinding {
  createProjectionLayer(init: {
    textureType: "texture" | "texture-array";
    colorFormat: number;
    depthFormat: number;
    scaleFactor: number;
  }): WebXRProjectionLayer;
  getViewSubImage(
    layer: WebXRProjectionLayer,
    view: WebXRView,
  ): WebXRProjectionSubImage;
}

/** Selects the compositor texture layout, resolution and stacking order for a presentation. */
export interface WebXRProjectionOptions {
  binding?: WebXRProjectionBinding;
  textureType?: "texture" | "texture-array";
  /** Request a single native draw for compatible views on a multiview texture-array projection layer. */
  multiview?: boolean;
  scaleFactor?: number;
  /** Optional caller-owned composition layers in back-to-front stacking order. */
  underlays?: readonly object[];
  overlays?: readonly object[];
}

/** Minimal WebGL 2 operations needed to attach compositor-owned sub-images. */
interface ProjectionGL {
  DRAW_FRAMEBUFFER: number;
  DRAW_FRAMEBUFFER_BINDING: number;
  COLOR_ATTACHMENT0: number;
  DEPTH_ATTACHMENT: number;
  TEXTURE_2D: number;
  RENDERBUFFER: number;
  RENDERBUFFER_BINDING: number;
  RGBA8: number;
  DEPTH_COMPONENT24: number;
  FRAMEBUFFER_COMPLETE: number;
  createFramebuffer(): object | null;
  deleteFramebuffer(buffer: object | null): void;
  bindFramebuffer(target: number, buffer: object | null): void;
  checkFramebufferStatus(target: number): number;
  framebufferTextureLayer(
    target: number,
    attachment: number,
    texture: object,
    level: number,
    index: number,
  ): void;
  framebufferTexture2D(
    target: number,
    attachment: number,
    type: number,
    texture: object,
    level: number,
  ): void;
  createRenderbuffer(): object | null;
  deleteRenderbuffer(buffer: object | null): void;
  bindRenderbuffer(target: number, buffer: object | null): void;
  renderbufferStorage(
    target: number,
    format: number,
    width: number,
    height: number,
  ): void;
  framebufferRenderbuffer(
    target: number,
    attachment: number,
    type: number,
    buffer: object,
  ): void;
  getParameter(name: number): object | null;
}

/** Creates a session-owned projection layer and attaches each borrowed sub-image to a private draw framebuffer. */
export function createProjectionTarget(
  session: WebXRSession,
  context: object,
  options: WebXRProjectionOptions,
) {
  const gl = context as ProjectionGL;
  const stereo =
    options.multiview && options.textureType !== "texture"
      ? createXRMultiview(context)
      : undefined;
  const textureType =
    options.textureType ?? (stereo ? "texture-array" : "texture");
  const Binding = (
    globalThis as {
      XRWebGLBinding?: new (
        session: WebXRSession,
        gl: object,
      ) => WebXRProjectionBinding;
    }
  ).XRWebGLBinding;
  const binding = options.binding ?? (Binding && new Binding(session, context));
  if (!binding?.createProjectionLayer)
    throw Object.assign(
      new Error("XRWebGLBinding is unavailable for projection layers."),
      {
        name: "NotSupportedError",
      },
    );
  const layer = binding.createProjectionLayer({
    textureType,
    colorFormat: gl.RGBA8,
    depthFormat: gl.DEPTH_COMPONENT24,
    scaleFactor: options.scaleFactor ?? 1,
  });
  const framebuffer = gl.createFramebuffer();
  if (!framebuffer) {
    layer.destroy();
    throw new Error("Cannot allocate XR projection framebuffer.");
  }
  let depthBuffer: object | null = null;
  let depthWidth = 0,
    depthHeight = 0;
  return {
    layer,
    binding,
    renderStereo(
      renderer: WebglRenderer,
      scene: Node,
      views: readonly Viewport[],
      images: readonly WebXRProjectionSubImage[],
    ) {
      return stereo?.render(
        renderer,
        scene,
        views,
        images,
        framebuffer,
        images[0]?.colorTextureWidth ?? layer.textureWidth,
        images[0]?.colorTextureHeight ?? layer.textureHeight,
      );
    },
    image(view: WebXRView) {
      return binding.getViewSubImage(layer, view);
    },
    surface(image: WebXRProjectionSubImage) {
      const target = gl.DRAW_FRAMEBUFFER;
      const previous = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
      const width = image.colorTextureWidth ?? layer.textureWidth;
      const height = image.colorTextureHeight ?? layer.textureHeight;
      function attach(attachment: number, texture: object) {
        if (textureType === "texture-array") {
          if (image.imageIndex === null)
            throw new Error("XR projection texture array has no image index.");
          gl.framebufferTextureLayer(
            target,
            attachment,
            texture,
            0,
            image.imageIndex,
          );
        } else
          gl.framebufferTexture2D(
            target,
            attachment,
            gl.TEXTURE_2D,
            texture,
            0,
          );
      }
      gl.bindFramebuffer(target, framebuffer);
      try {
        attach(gl.COLOR_ATTACHMENT0, image.colorTexture);
        if (image.depthStencilTexture)
          attach(gl.DEPTH_ATTACHMENT, image.depthStencilTexture);
        else {
          // Keep ordinary scene depth testing even when the compositor consumes color alone.
          depthBuffer ??= gl.createRenderbuffer();
          if (!depthBuffer)
            throw new Error("Cannot allocate XR projection depth buffer.");
          if (depthWidth !== width || depthHeight !== height) {
            const previousBuffer = gl.getParameter(gl.RENDERBUFFER_BINDING);
            gl.bindRenderbuffer(gl.RENDERBUFFER, depthBuffer);
            try {
              gl.renderbufferStorage(
                gl.RENDERBUFFER,
                gl.DEPTH_COMPONENT24,
                width,
                height,
              );
            } finally {
              gl.bindRenderbuffer(gl.RENDERBUFFER, previousBuffer);
            }
            depthWidth = width;
            depthHeight = height;
          }
          gl.framebufferRenderbuffer(
            target,
            gl.DEPTH_ATTACHMENT,
            gl.RENDERBUFFER,
            depthBuffer,
          );
        }
        if (gl.checkFramebufferStatus(target) !== gl.FRAMEBUFFER_COMPLETE)
          throw new Error("Incomplete XR projection framebuffer.");
      } finally {
        gl.bindFramebuffer(target, previous);
      }
      return { framebuffer, width, height, stencil: false };
    },
    dispose() {
      stereo?.dispose();
      gl.deleteRenderbuffer(depthBuffer);
      gl.deleteFramebuffer(framebuffer);
      layer.destroy();
    },
  };
}
