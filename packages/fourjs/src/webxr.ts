import {
  Camera,
  resolveWorldTransforms,
  type Node,
  type Viewport,
} from "@fourjs/scene";
import type { WebglRenderer } from "@fourjs/render-webgl";

/** The pose and projection supplied by the XR runtime for one eye. */
export interface WebXRView {
  readonly eye: string;
  readonly projectionMatrix: Float32Array;
  readonly transform: {
    readonly position: {
      readonly x: number;
      readonly y: number;
      readonly z: number;
    };
    readonly orientation: {
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly w: number;
    };
  };
}

/** The subset of XRFrame consumed by the stereo rendering loop. */
export interface WebXRFrame {
  getViewerPose(
    referenceSpace: object,
  ): { readonly views: readonly WebXRView[] } | null | undefined;
}

/** The compositor's conventional WebGL base layer. */
export interface WebXRLayer {
  readonly framebuffer: object | null;
  readonly framebufferWidth: number;
  readonly framebufferHeight: number;
  getViewport(view: WebXRView):
    | {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
      }
    | null
    | undefined;
}

/** The session operations used for WebGL base-layer presentation. */
export interface WebXRSession<Layer extends WebXRLayer = WebXRLayer> {
  readonly renderState: {
    readonly depthNear: number;
    readonly depthFar: number;
  };
  requestReferenceSpace(
    type: "viewer" | "local" | "local-floor" | "bounded-floor" | "unbounded",
  ): Promise<object>;
  updateRenderState(state: {
    baseLayer?: Layer | undefined;
  }): void | Promise<void>;
  requestAnimationFrame(
    callback: (time: number, frame: WebXRFrame) => void,
  ): number;
  cancelAnimationFrame(handle: number): void;
  addEventListener(type: "end", listener: () => void): void;
  removeEventListener(type: "end", listener: () => void): void;
  end(): Promise<void>;
}

/** Configuration for a WebXR presentation using an initialized WebGL 2 renderer. */
export interface WebXRPresentationOptions<
  Layer extends WebXRLayer = WebXRLayer,
> {
  session: WebXRSession<Layer>;
  renderer: WebglRenderer;
  scene: Node;
  /** Defaults to local tracking space. An existing offset reference space can also be supplied. */
  referenceSpace?: object;
  referenceSpaceType?: Parameters<WebXRSession["requestReferenceSpace"]>[0];
  /** Defaults to the browser's XRWebGLLayer constructor, with depth and alpha enabled. */
  createLayer?: (session: WebXRSession<Layer>, gl: object) => Layer;
  /** Runs once per tracked XR frame before rendering all of its views. */
  onFrame?: (
    time: number,
    frame: WebXRFrame,
    views: readonly Viewport[],
  ) => void;
}

/** A running WebXR presentation. Native session end events also stop the render loop. */
export interface WebXRPresentation {
  readonly referenceSpace: object;
  readonly views: readonly Viewport[];
  readonly active: boolean;
  end(): Promise<void>;
}

/** A native scene camera whose projection is explicitly supplied by the compositor. */
class EyeCamera extends Camera {
  override updateProjectionMatrix(): void {
    this.inverseProjectionMatrix.copy(this.projectionMatrix).invert();
  }
}

/** Creates the browser base layer lazily, so a non-XR import needs no host globals. */
function createBaseLayer<Layer extends WebXRLayer>(
  session: WebXRSession<Layer>,
  gl: object,
): Layer {
  const host = globalThis as {
    XRWebGLLayer?: new (
      session: WebXRSession<Layer>,
      gl: object,
      options: { alpha: boolean; depth: boolean; stencil: boolean },
    ) => Layer;
  };
  if (!host.XRWebGLLayer)
    throw new Error("XRWebGLLayer is unavailable in this host.");
  return new host.XRWebGLLayer(session, gl, {
    alpha: true,
    depth: true,
    stencil: false,
  });
}

const presenting = new WeakSet<object>();

/**
 * Presents a scene on a session obtained from navigator.xr.requestSession().
 * The controller owns the XR frame loop and closes the supplied session on setup or rendering failure.
 * Camera transforms use the chosen XR reference space as the scene's world space.
 */
export async function startWebXRPresentation<Layer extends WebXRLayer>(
  options: WebXRPresentationOptions<Layer>,
): Promise<WebXRPresentation> {
  const { session, renderer, scene } = options;
  if (presenting.has(session))
    throw new Error("This XR session already has a fourJS presentation.");
  presenting.add(session);
  let active = true;
  let scheduled: number | null = null;
  let ending: Promise<void> | undefined;
  const views: Viewport[] = [];
  const eyeViews: Viewport[] = [];

  function detach(): void {
    if (!active) return;
    active = false;
    presenting.delete(session);
    session.removeEventListener("end", detach);
    if (scheduled !== null) session.cancelAnimationFrame(scheduled);
    scheduled = null;
    views.length = 0;
  }

  function end(): Promise<void> {
    if (!active) return ending ?? Promise.resolve();
    detach();
    ending = session.end();
    return ending;
  }

  async function endAfterFailure(): Promise<void> {
    try {
      await end();
    } catch {
      // The setup or frame error is the actionable failure if the device is already gone.
    }
  }

  session.addEventListener("end", detach);
  try {
    const gl = await renderer.getXRCompatibleContext();
    const referenceSpace =
      options.referenceSpace ??
      (await session.requestReferenceSpace(
        options.referenceSpaceType ?? "local",
      ));
    if (!active) throw new Error("XR session ended during presentation setup.");
    const layer = (options.createLayer ?? createBaseLayer)(session, gl);
    await session.updateRenderState({ baseLayer: layer });
    if (!active) throw new Error("XR session ended during presentation setup.");
    const surface = {
      framebuffer: {} as object,
      width: 0,
      height: 0,
      stencil: false,
    };

    function frame(time: number, xrFrame: WebXRFrame): void {
      scheduled = null;
      if (!active) return;
      try {
        const pose = xrFrame.getViewerPose(referenceSpace);
        views.length = 0;
        if (pose) {
          for (let i = 0; i < pose.views.length; i++) {
            const eye = pose.views[i];
            const rect = layer.getViewport(eye);
            if (!rect) continue;
            let view = eyeViews[i];
            if (!view) {
              view = {
                id: `xr-${i}`,
                camera: new EyeCamera(),
                x: 0,
                y: 0,
                width: 0,
                height: 0,
                clearColor: [0, 0, 0, 0],
              };
              eyeViews[i] = view;
            }
            const { camera } = view;
            const { position, orientation } = eye.transform;
            camera.transform.position.set(position.x, position.y, position.z);
            camera.transform.rotation.set(
              orientation.x,
              orientation.y,
              orientation.z,
              orientation.w,
            );
            camera.near = session.renderState.depthNear;
            camera.far = session.renderState.depthFar;
            camera.projectionMatrix.fromArray(eye.projectionMatrix);
            camera.updateProjectionMatrix();
            camera.updateViewMatrix();
            view.x = rect.x;
            view.y = rect.y;
            view.width = rect.width;
            view.height = rect.height;
            views.push(view);
          }
          options.onFrame?.(time, xrFrame, views);
          if (active && views.length) {
            resolveWorldTransforms(scene);
            const framebuffer = layer.framebuffer;
            if (framebuffer !== null) {
              surface.framebuffer = framebuffer;
              surface.width = layer.framebufferWidth;
              surface.height = layer.framebufferHeight;
              renderer.render(scene, views, undefined, surface);
            } else {
              renderer.render(scene, views);
            }
          }
        }
        if (active) scheduled = session.requestAnimationFrame(frame);
      } catch (error) {
        void endAfterFailure();
        throw error;
      }
    }
    scheduled = session.requestAnimationFrame(frame);
    return {
      referenceSpace,
      views,
      get active() {
        return active;
      },
      end,
    };
  } catch (error) {
    await endAfterFailure();
    throw error;
  }
}
