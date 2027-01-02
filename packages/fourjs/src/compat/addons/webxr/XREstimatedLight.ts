import { DirectionalLight, LightProbe } from "../../lights.js";
import { Group } from "../../object3d.js";

/** WebXR light estimation reading compatible with `XRLightEstimate`. */
export interface XRLightEstimateLike {
  readonly primaryLightDirection?: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
  readonly primaryLightIntensity?: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
  readonly sphericalHarmonicsCoefficients?: ArrayLike<number>;
}

/** Minimal renderer shape accepted by {@link XREstimatedLight}. */
export interface XREstimatedLightRendererLike {
  readonly xr?: {
    addEventListener?: (type: string, listener: () => void) => void;
    removeEventListener?: (type: string, listener: () => void) => void;
    getSession?: () => unknown;
  };
}

interface LightEstimationSession {
  requestLightProbe?(): Promise<unknown>;
  requestAnimationFrame?(
    callback: (
      time: number,
      frame: { getLightEstimate?(probe: unknown): XRLightEstimateLike | null },
    ) => void,
  ): number;
  cancelAnimationFrame?(handle: number): void;
}

/**
 * WebXR estimated lighting rig combining a directional primary light and a
 * 9-band spherical harmonics {@link LightProbe}.
 */
export class XREstimatedLight extends Group {
  readonly lightProbe: LightProbe;
  readonly directionalLight: DirectionalLight;
  environment: unknown = null;
  readonly #renderer: XREstimatedLightRendererLike;
  #stopSampling?: () => void;
  readonly #onSessionStart = () => {
    this.#stopSampling?.();
    const session = this.#renderer.xr?.getSession?.() as
      LightEstimationSession | undefined;
    if (session?.requestLightProbe && session.requestAnimationFrame) {
      const schedule = session.requestAnimationFrame.bind(session);
      let active = true;
      let handle: number | undefined;
      this.#stopSampling = () => {
        active = false;
        if (handle !== undefined) session.cancelAnimationFrame?.(handle);
        this.#stopSampling = undefined;
      };
      void session.requestLightProbe().then(
        (probe) => {
          if (!active) return;
          const sample: Parameters<typeof schedule>[0] = (_, frame) => {
            if (!active) return;
            const estimate = frame.getLightEstimate?.(probe);
            if (estimate) this.applyEstimate(estimate);
            if (active) handle = schedule(sample);
          };
          handle = schedule(sample);
        },
        (error: unknown) => {
          if (active) this.dispatchEvent({ type: "error", error });
        },
      );
    }
    this.dispatchEvent({ type: "estimationstart" });
  };
  readonly #onSessionEnd = () => {
    this.#stopSampling?.();
    this.dispatchEvent({ type: "estimationend" });
  };

  constructor(
    renderer: XREstimatedLightRendererLike,
    environmentEstimation = true,
  ) {
    super();
    this.#renderer = renderer;
    this.lightProbe = new LightProbe();
    this.directionalLight = new DirectionalLight(0xffffff, 1);
    this.add(
      this.lightProbe,
      this.directionalLight,
      this.directionalLight.target,
    );
    if (!environmentEstimation) this.environment = null;
    renderer.xr?.addEventListener?.("sessionstart", this.#onSessionStart);
    renderer.xr?.addEventListener?.("sessionend", this.#onSessionEnd);
  }

  /** Applies a WebXR `XRLightEstimate` reading to the directional light and SH probe. */
  applyEstimate(estimate: XRLightEstimateLike): void {
    if (estimate.primaryLightDirection) {
      const { x, y, z } = estimate.primaryLightDirection;
      this.directionalLight.position.set(x, y, z);
    }
    if (estimate.primaryLightIntensity) {
      const { x, y, z } = estimate.primaryLightIntensity;
      const intensity = Math.max(1, x, y, z);
      this.directionalLight.color.setRGB(
        x / intensity,
        y / intensity,
        z / intensity,
      );
      this.directionalLight.intensity = intensity;
    }
    const sh = estimate.sphericalHarmonicsCoefficients;
    if (sh && sh.length >= 27) {
      const coeffs = this.lightProbe.sh.coefficients;
      for (let i = 0; i < 9 && i < coeffs.length; i++) {
        coeffs[i].set(sh[i * 3], sh[i * 3 + 1], sh[i * 3 + 2]);
      }
      this.lightProbe.intensity = 1;
    }
  }

  /** Detaches XR session listeners and clears owned lights. */
  dispose(): void {
    this.#stopSampling?.();
    this.#renderer.xr?.removeEventListener?.(
      "sessionstart",
      this.#onSessionStart,
    );
    this.#renderer.xr?.removeEventListener?.("sessionend", this.#onSessionEnd);
    this.clear();
  }
}
