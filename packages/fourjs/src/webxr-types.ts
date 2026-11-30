/** The structural XRInputSource fields used by native controller tracking. */
export interface WebXRInputSource {
  readonly handedness: string;
  readonly targetRayMode: string;
  readonly profiles: readonly string[];
  /** Named XR joint spaces, if hand-tracking was granted for this input source. */
  readonly hand?: Iterable<readonly [string, object]> | null;
  readonly targetRaySpace: object;
  readonly gripSpace?: object | null;
}

/** The pose and projection supplied by the XR runtime for one eye. */
export interface WebXRView {
  readonly eye: string;
  readonly projectionMatrix: Float32Array;
  readonly transform: WebXRTransform;
}

/** Rigid pose relative to a WebXR reference space. */
export interface WebXRTransform {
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
}

/** The subset of XRFrame consumed by the stereo rendering loop. */
export interface WebXRFrame {
  /** Owning session for native frames. */
  readonly session?: object;
  /** Anchors whose poses the runtime can track on this frame. */
  readonly trackedAnchors?: ReadonlySet<WebXRNativeAnchor>;
  createAnchor?(
    pose: WebXRTransform,
    space: object,
  ): Promise<WebXRNativeAnchor>;

  getJointPose?(
    jointSpace: object,
    referenceSpace: object,
  ): { readonly transform: WebXRTransform; readonly radius: number } | null;

  getPose?(
    space: object,
    referenceSpace: object,
  ): { readonly transform: WebXRTransform } | null;
  getViewerPose(
    referenceSpace: object,
  ): { readonly views: readonly WebXRView[] } | null | undefined;
  getHitTestResults?(source: WebXRHitSource): readonly WebXRHitResult[];
  getHitTestResultsForTransientInput?(source: WebXRHitSource): readonly {
    readonly inputSource: WebXRInputSource;
    readonly results: readonly WebXRHitResult[];
  }[];
  getDepthInformation?(view: WebXRView): WebXRRuntimeCpuDepth | null;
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
  requestHitTestSource?(
    options: WebXRHitRayOptions & { space: object },
  ): Promise<WebXRHitSource>;
  requestHitTestSourceForTransientInput?(
    options: WebXRHitRayOptions & { profile: string },
  ): Promise<WebXRHitSource>;
  readonly enabledFeatures?: readonly string[];
  readonly depthUsage?: "cpu-optimized" | "gpu-optimized";
  readonly depthActive?: boolean;
  readonly depthDataFormat?: WebXRDepthFormat;
  readonly inputSources?: ArrayLike<WebXRInputSource>;
  readonly renderState: {
    readonly depthNear: number;
    readonly depthFar: number;
  };
  requestReferenceSpace(
    type: "viewer" | "local" | "local-floor" | "bounded-floor" | "unbounded",
  ): Promise<object>;
  updateRenderState(state: {
    baseLayer?: Layer | undefined;
    layers?: object[];
  }): void | Promise<void>;
  requestAnimationFrame(
    callback: (time: number, frame: WebXRFrame) => void,
  ): number;
  cancelAnimationFrame(handle: number): void;
  addEventListener(type: "end", listener: () => void): void;
  removeEventListener(type: "end", listener: () => void): void;
  end(): Promise<void>;
}

/** Categories accepted by the WebXR Hit Test Module. */
export type WebXRTrackable = "point" | "plane" | "mesh";

/** The browser's cancellable hit-test source. */
export interface WebXRHitSource {
  cancel(): void;
}

/** A runtime hit with a pose relative to the requested XR space. */
export interface WebXRHitResult {
  createAnchor?(): Promise<WebXRNativeAnchor>;
  getPose(
    space: object,
  ): { readonly transform: { readonly matrix: Float32Array } } | null;
}

/** Ray offsets use a native XRRay; entity types are forwarded to the runtime. */
export interface WebXRHitRayOptions {
  readonly offsetRay?: object;
  readonly entityTypes?: WebXRTrackable[];
}

/** Raw depth formats negotiated by the WebXR Depth Sensing Module. */
export type WebXRDepthFormat = "luminance-alpha" | "unsigned-short" | "float32";

/** The WebXR runtime's common per-eye depth metadata. */
export interface WebXRDepthInformation {
  readonly width: number;
  readonly height: number;
  readonly rawValueToMeters: number;
  readonly normDepthBufferFromNormView: { readonly matrix: Float32Array };
}

/** Raw WebXR CPU depth, stored row-major without padding. */
export interface WebXRRuntimeCpuDepth extends WebXRDepthInformation {
  readonly data: ArrayBuffer;
}

/** Raw opaque WebGL texture supplied by the WebXR runtime. */
export interface WebXRRuntimeGpuDepth extends WebXRDepthInformation {
  readonly texture: object;
  readonly textureType: "texture" | "texture-array";
  readonly imageIndex: number | null;
}

/** Structural depth-sensing portion of XRWebGLBinding. */
export interface WebXRDepthBinding {
  getDepthInformation(view: WebXRView): WebXRRuntimeGpuDepth | null;
}

/** Underlying XRAnchor acquired from the runtime. */
export interface WebXRNativeAnchor {
  readonly anchorSpace: object;
  delete(): void;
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
