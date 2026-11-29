import type { WebXRSession, WebXRView } from "./webxr-types.js";

/** A compositor projection layer created and owned by the presentation. */
export interface WebXRProjectionLayer {
  readonly textureWidth: number;
  readonly textureHeight: number;
  destroy(): void;
}

/** WebXR-owned textures for a single projection view on the current frame. */
export interface WebXRProjectionSubImage {
  readonly viewport: { x: number; y: number; width: number; height: number };
  readonly colorTexture: object;
  readonly depthStencilTexture: object | null;
  readonly imageIndex: number | null;
  readonly colorTextureWidth?: number;
  readonly colorTextureHeight?: number;
}

/** The XRWebGLBinding operations that create a projection layer and acquire its current eye textures. */
export interface WebXRProjectionBinding {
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
  const textureType = options.textureType ?? "texture";
  const Binding = (
    globalThis as {
      XRWebGLBinding?: new (
        session: WebXRSession,
        gl: object,
      ) => WebXRProjectionBinding;
    }
  ).XRWebGLBinding;
  const binding = options.binding ?? (Binding && new Binding(session, context));
  if (!binding)
    throw new Error("XRWebGLBinding is unavailable for projection layers.");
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
      gl.deleteRenderbuffer(depthBuffer);
      gl.deleteFramebuffer(framebuffer);
      layer.destroy();
    },
  };
}
