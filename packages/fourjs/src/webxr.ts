import {
  trackWebXRShapes,
  type WebXRLayerRequest,
  type WebXRMediaBinding,
  type WebXRCompositionLayer,
} from "./webxr-composition.js";
import {
  createProjectionTarget,
  type WebXRProjectionOptions,
  type WebXRProjectionSubImage,
  type WebXRProjectionLayer,
} from "./webxr-layers.js";
import { webXRDepthReader, type WebXRViewport } from "./webxr-depth.js";
import {
  trackWebXRAnchors,
  type WebXRAnchor,
  type WebXRAnchorOptions,
} from "./webxr-anchors.js";
import {
  trackWebXRHits,
  type WebXRHitTestOptions,
  type WebXRHitTest,
} from "./webxr-hits.js";
import {
  trackWebXRInputs,
  type WebXRControllerEvent,
  type WebXRController,
} from "./webxr-input.js";
import { Camera, resolveWorldTransforms, type Node } from "@fourjs/scene";
import type { WebglRenderer } from "@fourjs/render-webgl";

import type {
  WebXRDepthBinding,
  WebXRFrame,
  WebXRSession,
  WebXRLayer,
  WebXRInputSource,
} from "./webxr-types.js";
export type {
  WebXRFrame,
  WebXRSession,
  WebXRLayer,
  WebXRView,
  WebXRTransform,
  WebXRInputSource,
} from "./webxr-types.js";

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
  /** Use the WebXR Layers API instead of a conventional base layer. */
  projectionLayer?: WebXRProjectionOptions;
  /** Compositor surfaces in declaration order, with optional scene fallbacks. */
  compositionLayers?: readonly WebXRLayerRequest[];
  /** An existing XRMediaBinding associated with the supplied session. */
  mediaBinding?: WebXRMediaBinding;
  /** Receives source connection, disconnection and selection or squeeze actions. */
  onInput?: (event: WebXRControllerEvent) => void;
  /** Enable frame-local depth when the session omits enabledFeatures. Set false to skip depth reads. */
  depthSensing?: boolean;
  /** An existing XRWebGLBinding associated with this session and context. */
  depthBinding?: WebXRDepthBinding;
  /** Runs once per tracked XR frame before rendering all of its views. */
  onFrame?: (
    time: number,
    frame: WebXRFrame,
    views: readonly WebXRViewport[],
  ) => void;
}

/** A running WebXR presentation. Native session end events also stop the render loop. */
export interface WebXRPresentation {
  readonly compositionLayers: ReadonlyMap<
    WebXRLayerRequest,
    WebXRCompositionLayer
  >;
  readonly projectionLayer: WebXRProjectionLayer | null;
  readonly referenceSpace: object;
  readonly views: readonly WebXRViewport[];
  readonly active: boolean;
  /** Creates an anchor from an environmental hit or a frame-local rigid pose. */
  createAnchor(options: WebXRAnchorOptions): Promise<WebXRAnchor>;
  /** Request persistent or transient environmental hits from the active session. */
  requestHitTest(options?: WebXRHitTestOptions): Promise<WebXRHitTest>;
  readonly controllers: ReadonlyMap<WebXRInputSource, WebXRController>;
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

const presenting = /* @__PURE__ */ new WeakSet<object>();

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
  let anchors: ReturnType<typeof trackWebXRAnchors> | undefined;
  let hits: ReturnType<typeof trackWebXRHits> | undefined;
  let inputs: ReturnType<typeof trackWebXRInputs> | undefined;
  let shapes: ReturnType<typeof trackWebXRShapes> | undefined;
  let projection: ReturnType<typeof createProjectionTarget> | undefined;
  let frameDepth: ReturnType<typeof webXRDepthReader> | undefined;
  const views: WebXRViewport[] = [];
  const eyeViews: WebXRViewport[] = [];

  function detach(): void {
    if (!active) return;
    active = false;
    presenting.delete(session);
    try {
      try {
        session.removeEventListener("end", detach);
      } finally {
        if (scheduled !== null) session.cancelAnimationFrame(scheduled);
      }
    } finally {
      releaseResources();
    }
  }

  function releaseResources(): void {
    scheduled = null;
    views.length = 0;
    frameDepth?.clear();
    try {
      try {
        anchors?.end();
      } finally {
        hits?.end();
      }
    } finally {
      try {
        inputs?.end();
      } finally {
        try {
          shapes?.release();
        } finally {
          projection?.dispose();
        }
      }
    }
  }

  function end(): Promise<void> {
    if (!active) return ending ?? Promise.resolve();
    try {
      detach();
    } catch (error) {
      ending = session.end().then(() => {
        throw error;
      });
      return ending;
    }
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

  try {
    session.addEventListener("end", detach);
    const gl = await renderer.getXRCompatibleContext();
    if (!active) throw new Error("XR session ended during presentation setup.");
    const referenceSpace =
      options.referenceSpace ??
      (await session.requestReferenceSpace(
        options.referenceSpaceType ?? "local",
      ));
    if (!active) throw new Error("XR session ended during presentation setup.");
    const requests = options.compositionLayers ?? [];
    const shapeLayers = trackWebXRShapes(scene, referenceSpace, requests);
    shapes = shapeLayers;
    const supportsBinding =
      options.projectionLayer?.binding || "XRWebGLBinding" in globalThis;
    const supportsLayers =
      supportsBinding && (session.enabledFeatures?.includes("layers") ?? true);
    const config = requests.length
      ? supportsLayers
        ? (options.projectionLayer ?? {})
        : undefined
      : options.projectionLayer;
    let layer: Layer | undefined;
    if (config) {
      try {
        projection = createProjectionTarget(session, gl, config);
        shapeLayers.setup(projection.binding, () => {
          if (options.mediaBinding) return options.mediaBinding;
          const Media = (
            globalThis as {
              XRMediaBinding?: new (session: WebXRSession) => WebXRMediaBinding;
            }
          ).XRMediaBinding;
          return Media && new Media(session);
        });
        await session.updateRenderState({
          layers: [
            ...(config.underlays ?? []),
            ...shapeLayers.stack("underlay"),
            projection.layer,
            ...shapeLayers.stack("overlay"),
            ...(config.overlays ?? []),
          ],
        });
      } catch (error) {
        if (
          !active ||
          !requests.length ||
          !(error instanceof Error && error.name === "NotSupportedError")
        )
          throw error;
        shapeLayers.release();
        projection?.dispose();
        projection = undefined;
      }
    }
    if (!projection) {
      shapeLayers.setup();
      layer = (options.createLayer ?? createBaseLayer)(session, gl);
      await session.updateRenderState({ baseLayer: layer });
    }
    if (!active) throw new Error("XR session ended during presentation setup.");
    const hitTests = trackWebXRHits(session, referenceSpace);
    hits = hitTests;
    const trackedAnchors = trackWebXRAnchors(
      session,
      referenceSpace,
      hitTests.find,
    );
    anchors = trackedAnchors;
    inputs = trackWebXRInputs(session, referenceSpace, options.onInput);
    inputs.start();
    if (!active) throw new Error("XR session ended during input setup.");
    const depth = webXRDepthReader(
      session,
      gl,
      options.depthSensing !== false &&
        (session.enabledFeatures?.includes("depth-sensing") ??
          options.depthSensing === true),
      options.depthBinding,
    );
    frameDepth = depth;
    const surface = {
      framebuffer: {} as object,
      width: 0,
      height: 0,
      stencil: false,
    };

    function frame(time: number, xrFrame: WebXRFrame): void {
      scheduled = null;
      if (!active) return;
      const images: WebXRProjectionSubImage[] = [];
      try {
        anchors?.update(xrFrame);
        hits?.update(xrFrame);
        inputs?.update(xrFrame);
        const pose = xrFrame.getViewerPose(referenceSpace);
        views.length = 0;
        if (pose) {
          for (let i = 0; i < pose.views.length; i++) {
            const eye = pose.views[i];
            const image = projection?.image(eye);
            const rect = image?.viewport ?? layer?.getViewport(eye);
            if (image) images.push(image);
            if (!rect) continue;
            let view = eyeViews[i];
            if (!view) {
              view = {
                id: `xr-${i}`,
                cameraIndex: i,
                eye: eye.eye,
                depth: null,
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
            view.eye = eye.eye;
            view.depth = depth.read(xrFrame, eye);
            views.push(view);
          }
          shapeLayers.draw(xrFrame);
          if (!active) return;
          options.onFrame?.(time, xrFrame, views);
          if (active && views.length) {
            resolveWorldTransforms(scene);
            if (projection) {
              if (!projection.renderStereo(renderer, scene, views, images))
                for (let i = 0; i < views.length; i++) {
                  renderer.render(
                    scene,
                    [views[i]],
                    undefined,
                    projection.surface(images[i]),
                  );
                }
            } else if (layer) {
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
        }
        if (active) scheduled = session.requestAnimationFrame(frame);
      } catch (error) {
        void endAfterFailure();
        throw error;
      } finally {
        depth.clear();
        for (const view of eyeViews) if (view) view.depth = null;
      }
    }
    scheduled = session.requestAnimationFrame(frame);
    return {
      referenceSpace,
      compositionLayers: shapeLayers.owned,
      projectionLayer: projection?.layer ?? null,
      controllers: inputs.controllers,
      requestHitTest: (options) => hitTests.request(options),
      createAnchor: (options) => trackedAnchors.create(options),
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
