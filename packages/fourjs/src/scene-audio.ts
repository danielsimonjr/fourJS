import type { EmitterForwardAxis } from "./audio-cone-guide.js";
import type { FourPlugin, PluginContext } from "@fourjs/core";
import {
  PRIORITY_RENDER_INTERPOLATION,
  SIMULATION_SYSTEMS,
} from "@fourjs/motion";
import { resolveWorldTransform, type Node } from "@fourjs/scene";

interface PoseParam {
  value: number;
  linearRampToValueAtTime?(value: number, endTime: number): unknown;
}

function writePose(param: PoseParam, value: number, endTime?: number): void {
  if (endTime !== undefined && param.linearRampToValueAtTime)
    param.linearRampToValueAtTime(value, endTime);
  else param.value = value;
}

/** Writable Web Audio parameters for a world-space position. */
interface AudioPosition {
  readonly positionX: PoseParam;
  readonly positionY: PoseParam;
  readonly positionZ: PoseParam;
}

/** The pose parameters of a Web Audio AudioListener. */
export interface SpatialListener extends AudioPosition {
  readonly forwardX: PoseParam;
  readonly forwardY: PoseParam;
  readonly forwardZ: PoseParam;
  readonly upX: PoseParam;
  readonly upY: PoseParam;
  readonly upZ: PoseParam;
}

/** The pose parameters of a Web Audio PannerNode. Its audio routing is owned by the application. */
export interface SpatialEmitter extends AudioPosition {
  readonly orientationX: PoseParam;
  readonly orientationY: PoseParam;
  readonly orientationZ: PoseParam;
}

/** Copies translation and returns the resolved, column-major world matrix. */
function position(
  node: Node,
  target: AudioPosition,
  endTime?: number,
): Float64Array {
  const matrix = resolveWorldTransform(node).elements;
  writePose(target.positionX, matrix[12], endTime);
  writePose(target.positionY, matrix[13], endTime);
  writePose(target.positionZ, matrix[14], endTime);
  return matrix;
}

/** Connects scene transforms to Web Audio's listener and directional sound sources.
 *
 * Supply the AudioContext's listener and the node carrying the listener (often a camera).
 * Bind a PannerNode with attach, then connect any Web Audio source to that panner.
 * Applications own their AudioContext, graph connections and playback. Registering
 * the plugin with Application updates spatial audio after simulation. Offline renderers
 * and hosts with their own presentation loop can call update directly.
 */
export class SpatialAudioPlugin implements FourPlugin {
  readonly name = "fourJS:spatial-audio";
  readonly version = "1.0.0";
  readonly #emitters = new Map<
    SpatialEmitter,
    { node: Node; axis: EmitterForwardAxis }
  >();
  #unregister: (() => void) | undefined;

  constructor(
    public listenerNode: Node,
    readonly listener: SpatialListener,
    private readonly clock?: { readonly currentTime: number },
  ) {}

  /** Binds a panner to a scene node and synchronizes its initial pose immediately. */
  attach(
    node: Node,
    panner: SpatialEmitter,
    axis: EmitterForwardAxis = "negative-z",
  ): void {
    this.#emitters.set(panner, { node, axis });
    this.#updateEmitter(node, panner, axis);
  }

  /** Creates and connects a scene-bound panner with native distance, cone and panning options. */
  createPanner<
    D,
    P extends SpatialEmitter & {
      connect(destination: D): unknown;
      disconnect(destination: D): void;
    },
  >(
    node: Node,
    destination: D & { readonly context: { createPanner(): P } },
    configure?: (panner: P) => void,
    axis: EmitterForwardAxis = "negative-z",
  ): { panner: P; dispose(): void } {
    const panner = destination.context.createPanner();
    configure?.(panner);
    panner.connect(destination);
    this.attach(node, panner, axis);
    let disposed = false;
    return {
      panner,
      dispose: () => {
        if (disposed) return;
        disposed = true;
        this.detach(panner);
        panner.disconnect(destination);
      },
    };
  }

  /** Releases the panner binding. The audio graph remains owned by its creator. */
  detach(panner: SpatialEmitter): boolean {
    return this.#emitters.delete(panner);
  }

  /** Synchronizes every pose, immediately, or ramps Web Audio parameters to an absolute audio-context time in seconds. */
  update(endTime?: number): void {
    if (endTime !== undefined && (!Number.isFinite(endTime) || endTime < 0))
      throw new RangeError(
        "Spatial audio end time must be finite and nonnegative.",
      );
    const listener = this.listener;
    const m = position(this.listenerNode, listener, endTime);
    const length = Math.hypot(m[8], m[9], m[10]);
    const x = length ? -m[8] / length : 0;
    const y = length ? -m[9] / length : 0;
    const z = length ? -m[10] / length : -1;
    writePose(listener.forwardX, x, endTime);
    writePose(listener.forwardY, y, endTime);
    writePose(listener.forwardZ, z, endTime);
    // Remove shear from the up axis. Web Audio expects an orthonormal listener frame.
    const dot = x * m[4] + y * m[5] + z * m[6];
    let ux = m[4] - dot * x;
    let uy = m[5] - dot * y;
    let uz = m[6] - dot * z;
    let upLength = Math.hypot(ux, uy, uz);
    if (upLength === 0) {
      // Project the global axis least aligned with the forward direction.
      const vertical = Math.abs(y) < 0.9;
      const projection = vertical ? y : x;
      ux = (vertical ? 0 : 1) - projection * x;
      uy = (vertical ? 1 : 0) - projection * y;
      uz = -projection * z;
      upLength = Math.hypot(ux, uy, uz);
    }
    writePose(listener.upX, ux / upLength, endTime);
    writePose(listener.upY, uy / upLength, endTime);
    writePose(listener.upZ, uz / upLength, endTime);
    for (const [panner, binding] of this.#emitters)
      this.#updateEmitter(binding.node, panner, binding.axis, endTime);
  }

  /** Registers pose updates in the presentation phase of each fixed step. */
  install(context: PluginContext): void {
    if (this.#unregister)
      throw new Error("Spatial audio is already installed.");
    this.#unregister = context.require(SIMULATION_SYSTEMS).register({
      priority: PRIORITY_RENDER_INTERPOLATION,
      initialize: () => this.update(this.clock?.currentTime),
      fixedUpdate: ({ time }) =>
        this.update(this.clock && this.clock.currentTime + time.fixedDeltaTime),
      dispose: () => {
        this.#unregister = undefined;
      },
    });
  }

  /** Removes scheduled updates and releases references to the attached panners. */
  uninstall(): void {
    this.#unregister?.();
    this.#emitters.clear();
  }

  #updateEmitter(
    node: Node,
    panner: SpatialEmitter,
    axis: EmitterForwardAxis,
    endTime?: number,
  ): void {
    const sign = axis === "positive-z" ? 1 : -1;
    const m = position(node, panner, endTime);
    const length = Math.hypot(m[8], m[9], m[10]);
    writePose(
      panner.orientationX,
      length ? (sign * m[8]) / length : 0,
      endTime,
    );
    writePose(
      panner.orientationY,
      length ? (sign * m[9]) / length : 0,
      endTime,
    );
    writePose(
      panner.orientationZ,
      length ? (sign * m[10]) / length : sign,
      endTime,
    );
  }
}

export {
  AudioBufferPlayer,
  AudioFrequencyAnalyser,
  type AudioSpectrumNode,
  type BufferPlaybackContext,
} from "./buffer-audio.js";

export { AudioBus, type AudioRouteNode } from "./audio-bus.js";

export { createAudioBufferLoader } from "./audio-loader.js";

export {
  collectAudioConeGuide,
  type AudioConeGuideOptions,
  type EmitterForwardAxis,
} from "./audio-cone-guide.js";
