import type {
  WebglRenderer,
  WebglFramebufferSurface,
} from "@fourjs/render-webgl";
import type {
  WebXRFrame,
  WebXRInputSource,
  WebXRLayer,
  WebXRSession,
} from "../webxr-types.js";
import type { Camera } from "./cameras.js";
import { EventDispatcher } from "./events.js";
import { WebXRController } from "./xr-controller.js";
import { presenting } from "../webxr-input.js";
import { XRViews } from "./xr-views.js";

type SpaceType = Parameters<WebXRSession["requestReferenceSpace"]>[0];
type Layer = WebXRLayer & { fixedFoveation?: number | null };
interface LayerOptions {
  alpha: boolean;
  antialias: boolean;
  depth: boolean;
  stencil: boolean;
  framebufferScaleFactor: number;
}

const actions = [
  "selectstart",
  "select",
  "selectend",
  "squeezestart",
  "squeeze",
  "squeezeend",
] as const;
type Inputs = {
  inputsourceschange: {
    added: readonly WebXRInputSource[];
    removed: readonly WebXRInputSource[];
  };
} & Record<
  (typeof actions)[number],
  { type: string; frame: WebXRFrame; inputSource: WebXRInputSource }
>;
type Runtime = WebXRSession & {
  readonly environmentBlendMode?: string;
  addEventListener<K extends keyof Inputs>(
    type: K,
    listener: (event: Inputs[K]) => void,
  ): void;
  removeEventListener<K extends keyof Inputs>(
    type: K,
    listener: (event: Inputs[K]) => void,
  ): void;
};

/** WebGL base-layer presentation for a browser session acquired by the application. */
export class WebXRManager extends EventDispatcher {
  enabled = false;
  cameraAutoUpdate = true;
  readonly #controllers = new Map<number, WebXRController>();
  readonly #slots = new Map<WebXRInputSource, number>();
  readonly #views = new XRViews();
  #session: Runtime | null = null;
  #frame: WebXRFrame | null = null;
  #layer: Layer | null = null;
  #spaceType: SpaceType = "local-floor";
  #space: object | null = null;
  #offset: object | null = null;
  #scale = 1;
  #foveation = 1;
  #scheduled?: number;
  #disposed = false;
  constructor(
    private readonly backend: WebglRenderer,
    private readonly changeLoop: () => void,
    private readonly animate: (time: number, frame: WebXRFrame) => void,
    private readonly attributes: { antialias?: boolean; stencil?: boolean },
  ) {
    super();
  }

  #controller(index: number) {
    if (!Number.isSafeInteger(index) || index < 0)
      throw new RangeError("Expected a non-negative controller index.");
    let controller = this.#controllers.get(index);
    if (!controller) {
      controller = new WebXRController();
      this.#controllers.set(index, controller);
    }
    return controller;
  }
  getController(index: number) {
    return this.#controller(index).getTargetRaySpace();
  }
  getControllerGrip(index: number) {
    return this.#controller(index).getGripSpace();
  }
  getHand(index: number) {
    return this.#controller(index).getHandSpace();
  }
  getSession(): WebXRSession | null {
    return this.#session;
  }
  getFrame() {
    return this.#frame;
  }
  getBaseLayer() {
    return this.#layer;
  }
  getReferenceSpace() {
    return this.#offset ?? this.#space;
  }
  getEnvironmentBlendMode() {
    return this.#session?.environmentBlendMode;
  }
  getCamera() {
    return this.#views.camera;
  }
  get isPresenting() {
    return this.#layer !== null;
  }
  getFoveation() {
    return this.#layer?.fixedFoveation ?? undefined;
  }
  setFoveation(value: number) {
    if (!(value >= 0 && value <= 1))
      throw new RangeError("Foveation must be between 0 and 1.");
    this.#foveation = value;
    if (this.#layer?.fixedFoveation != null) this.#layer.fixedFoveation = value;
  }
  setFramebufferScaleFactor(value: number) {
    if (!(value > 0 && Number.isFinite(value)))
      throw new RangeError("Expected a positive framebuffer scale.");
    if (this.#session)
      throw new Error("Set the framebuffer scale before starting XR.");
    this.#scale = value;
  }
  setReferenceSpaceType(value: SpaceType) {
    if (this.#session)
      throw new Error("Set the reference space type before starting XR.");
    this.#spaceType = value;
  }
  setReferenceSpace(value: object | null) {
    this.#offset = value;
  }
  updateCamera(camera: Camera) {
    if (this.#session) this.#views.update(camera, this.#session);
  }

  /** Borrow the compositor framebuffer only during a live XR frame. */
  surface(): WebglFramebufferSurface | undefined {
    const layer = this.#layer;
    if (!this.#frame || !layer?.framebuffer) return;
    return {
      framebuffer: layer.framebuffer,
      width: layer.framebufferWidth,
      height: layer.framebufferHeight,
      stencil: !!this.attributes.stencil,
    };
  }

  readonly #sources = ({ added, removed }: Inputs["inputsourceschange"]) => {
    for (const source of removed) {
      const index = this.#slots.get(source);
      if (index === undefined) continue;
      this.#slots.delete(source);
      this.#controller(index).disconnect(source);
    }
    const used = new Set(this.#slots.values());
    let next = 0;
    for (const source of added) {
      if (!this.#session || this.#slots.has(source)) continue;
      while (used.has(next)) next++;
      this.#slots.set(source, next);
      this.#controller(next++).connect(source);
    }
  };

  readonly #action = ({ inputSource, frame, type }: Inputs["select"]) => {
    const index = this.#slots.get(inputSource);
    const space = this.getReferenceSpace();
    if (index === undefined || !space) return;
    const controller = this.#controller(index);
    controller.update(inputSource, frame, space);
    controller.dispatchEvent({ type, data: inputSource });
  };

  readonly #tick = (time: number, frame: WebXRFrame) => {
    const session = this.#session;
    const space = this.getReferenceSpace();
    const layer = this.#layer;
    if (
      !session ||
      !space ||
      !layer ||
      (frame.session && frame.session !== session)
    )
      return;
    this.#frame = frame;
    try {
      this.#scheduled = session.requestAnimationFrame(this.#tick);
      const pose = frame.getViewerPose(space);
      if (pose) this.#views.sample(pose, layer, session);
      else this.#views.camera.cameras.length = 0;
      for (const [source, index] of this.#slots)
        this.#controller(index).update(source, frame, space);
      if (pose && this.#session === session) this.animate(time, frame);
    } catch (error) {
      // Do not continue drawing on a failed session or mask the frame error.
      if (this.#session === session)
        void this.setSession(null).catch(() => undefined);
      throw error;
    } finally {
      this.#frame = null;
    }
  };

  readonly #end = () => {
    const session = this.#session;
    if (!session) return;
    const wasPresenting = this.isPresenting;
    this.#session = null;
    presenting.delete(session);
    this.#frame = this.#layer = this.#space = this.#offset = null;
    session.removeEventListener("end", this.#end);
    if (this.#scheduled !== undefined)
      session.cancelAnimationFrame(this.#scheduled);
    this.#scheduled = undefined;
    if (!wasPresenting) return;
    session.removeEventListener("inputsourceschange", this.#sources);
    for (const type of actions) session.removeEventListener(type, this.#action);
    this.#views.reset();
    try {
      this.#sources({ removed: [...this.#slots.keys()], added: [] });
    } finally {
      this.changeLoop();
      this.dispatchEvent({ type: "sessionend" });
    }
  };

  /** Start presentation or explicitly release and end the current session. */
  async setSession(value: WebXRSession | null) {
    if (!value) {
      const session = this.#session;
      try {
        this.#end();
      } finally {
        await session?.end();
      }
      return;
    }
    if (this.#disposed) throw new Error("The WebXR manager is disposed.");
    if (this.#session || presenting.has(value))
      throw new Error("An XR session is already in use.");
    const session = (this.#session = value as Runtime);
    presenting.add(session);
    const check = () => {
      if (this.#session !== session)
        throw new Error("XR session ended during setup.");
    };
    try {
      session.addEventListener("end", this.#end);
      const gl = await this.backend.getXRCompatibleContext();
      check();
      const Layer = (
        globalThis as {
          XRWebGLLayer?: new (
            session: WebXRSession,
            gl: object,
            options: LayerOptions,
          ) => Layer;
        }
      ).XRWebGLLayer;
      if (!Layer) throw new Error("XRWebGLLayer is unavailable in this host.");
      const layer = new Layer(session, gl, {
        alpha: true,
        antialias: !!this.attributes.antialias,
        depth: true,
        stencil: !!this.attributes.stencil,
        framebufferScaleFactor: this.#scale,
      });
      await session.updateRenderState({ baseLayer: layer });
      check();
      const space = await session.requestReferenceSpace(this.#spaceType);
      check();
      this.#space = space;
      this.#layer = layer;
      this.setFoveation(this.#foveation);
      session.addEventListener("inputsourceschange", this.#sources);
      for (const type of actions) session.addEventListener(type, this.#action);
      this.#sources({
        added: Array.from(session.inputSources ?? []),
        removed: [],
      });
      check();
      this.changeLoop();
      this.#scheduled = session.requestAnimationFrame(this.#tick);
      this.dispatchEvent({ type: "sessionstart" });
    } catch (error) {
      if (this.#session === session)
        await this.setSession(null).catch(() => undefined);
      throw error;
    }
  }

  /** Detach all controller listeners before disposing the underlying renderer. */
  dispose() {
    this.#disposed = true;
    void this.setSession(null).catch(() => undefined);
  }
}
