import { Matrix4 } from "@fourjs/math";
import {
  buildRenderList,
  FrustumArray,
  getCubeBackgroundSettings,
  getSceneFog,
  getSceneTextureBackground,
  isViewMirrored,
  viewLayerMask,
  type RenderItem,
} from "@fourjs/render";
import {
  createStereoUnlitProgram,
  type WebglContext,
  type WebglRenderer,
} from "@fourjs/render-webgl";
import { copyCameraProjection, type Node, type Viewport } from "@fourjs/scene";
import type { WebXRProjectionSubImage } from "./webxr-types.js";

interface MultiviewExtension {
  MAX_VIEWS_OVR: number;
  framebufferTextureMultiviewOVR(
    target: number,
    attachment: number,
    texture: object,
    level: number,
    base: number,
    count: number,
  ): void;
}
interface LayerContext {
  DRAW_FRAMEBUFFER: number;
  DRAW_FRAMEBUFFER_BINDING: number;
  COLOR_ATTACHMENT0: number;
  DEPTH_ATTACHMENT: number;
  FRAMEBUFFER_COMPLETE: number;
  getExtension?(key: string): MultiviewExtension | null;
  getParameter(key: number): unknown;
  bindFramebuffer(target: number, framebuffer: unknown): void;
  checkFramebufferStatus(target: number): number;
}

/** Creates a shared native draw pass when the driver can render two array layers simultaneously. */
export function createXRMultiview(context: object) {
  const gl = context as LayerContext;
  const extension = gl.getExtension?.("OVR_multiview2");
  if (!extension || Number(gl.getParameter(extension.MAX_VIEWS_OVR)) < 2)
    return;
  const frustum = new FrustumArray();
  const right = new Matrix4();
  const left = new Matrix4();
  const items: RenderItem[] = [];
  let shader: ReturnType<typeof createStereoUnlitProgram> | undefined;
  let disabled = false;
  return {
    render(
      renderer: WebglRenderer,
      scene: Node,
      views: readonly Viewport[],
      images: readonly WebXRProjectionSubImage[],
      framebuffer: object,
      width: number,
      height: number,
    ) {
      if (
        disabled ||
        renderer.contextLost ||
        renderer.batching ||
        views.length !== 2 ||
        images.length !== 2
      )
        return false;
      const [a, b] = views;
      const [first, second] = images;
      const index = first.imageIndex;
      if (
        index === null ||
        !Number.isInteger(index) ||
        index < 0 ||
        second.imageIndex !== index + 1 ||
        !first.depthStencilTexture ||
        first.depthStencilTexture !== second.depthStencilTexture ||
        first.colorTexture !== second.colorTexture ||
        a.x !== b.x ||
        a.y !== b.y ||
        a.width !== b.width ||
        a.height !== b.height ||
        a.normalized !== b.normalized ||
        viewLayerMask(a) !== viewLayerMask(b) ||
        a.clearColor?.join() !== b.clearColor?.join() ||
        a.cullingFrustum ||
        b.cullingFrustum ||
        getSceneFog(scene) ||
        getCubeBackgroundSettings(scene) ||
        getSceneTextureBackground(scene)
      )
        return false;
      if (
        buildRenderList(scene, items, viewLayerMask(a)).some(
          (item) =>
            item.kind !== "unlit" ||
            item.transparent ||
            item.lod ||
            item.clip ||
            item.geometry.positions1 ||
            item.geometry.drawRange.instanceCount !== undefined,
        )
      )
        return false;
      const range = renderer.reversedDepthBuffer
        ? "reversed-zero-to-one"
        : "negative-one-to-one";
      a.camera.updateViewMatrix();
      b.camera.updateViewMatrix();
      copyCameraProjection(a.camera, left, range);
      copyCameraProjection(b.camera, right, range);
      if (
        isViewMirrored(left, a.camera.viewMatrix) !==
        isViewMirrored(right, b.camera.viewMatrix)
      )
        return false;
      const target = gl.DRAW_FRAMEBUFFER;
      const previous = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
      try {
        gl.bindFramebuffer(target, framebuffer);
        extension.framebufferTextureMultiviewOVR(
          target,
          gl.COLOR_ATTACHMENT0,
          first.colorTexture,
          0,
          index,
          2,
        );
        extension.framebufferTextureMultiviewOVR(
          target,
          gl.DEPTH_ATTACHMENT,
          first.depthStencilTexture,
          0,
          index,
          2,
        );
        if (gl.checkFramebufferStatus(target) !== gl.FRAMEBUFFER_COMPLETE)
          return false;
      } finally {
        gl.bindFramebuffer(target, previous);
      }
      try {
        shader ??= createStereoUnlitProgram(context as WebglContext);
      } catch {
        disabled = true;
        return false;
      }
      shader.setRight(right.multiply(b.camera.viewMatrix));
      renderer.render(
        scene,
        [{ ...a, cullingFrustum: frustum.setFromCameras(views) }],
        undefined,
        {
          framebuffer,
          width,
          height,
          stencil: false,
          stereoProgram: shader.program,
        },
      );
      return true;
    },
    dispose() {
      shader?.program.dispose();
    },
  };
}
