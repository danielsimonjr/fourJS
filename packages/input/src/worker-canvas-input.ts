import type { SurfaceKeyEvent, SurfaceKeyListener } from "./keyboard-input.js";
import type {
  SurfacePointerEvent,
  SurfacePointerListener,
  SurfaceRect,
} from "./pointer-input.js";

const pointerEvents = [
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "lostpointercapture",
] as const;
const keyEvents = ["keydown", "keyup", "blur"] as const;
const eventTypes = [...pointerEvents, ...keyEvents, "wheel"] as const;
type InputType = (typeof eventTypes)[number];

const modifiers = ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const;
const fields = [
  ...modifiers,
  "clientX",
  "clientY",
  "movementX",
  "movementY",
  "pointerId",
  "pointerType",
  "isPrimary",
  "pressure",
  "button",
  "buttons",
  "deltaX",
  "deltaY",
  "deltaZ",
  "deltaMode",
  "code",
  "key",
  "repeat",
] as const;
type Fields = Partial<
  Record<(typeof fields)[number], string | number | boolean>
>;
interface Packet {
  protocol: "fourjs/canvas-input";
  bounds: SurfaceRect;
  type?: InputType;
  fields?: Fields;
}

/** Browser surface used to snapshot layout and optionally capture pointer drags. */
interface InputCanvas extends EventTarget {
  getBoundingClientRect(): SurfaceRect;
  setPointerCapture?(pointerId: number): void;
  releasePointerCapture?(pointerId: number): void;
  hasPointerCapture?(pointerId: number): boolean;
}

/** Host-side policy for keyboard focus, pointer capture and synchronous browser default suppression. */
export interface WorkerCanvasInputOptions {
  readonly keyboardTarget?: EventTarget;
  readonly capturePointers?: boolean;
  readonly preventDefault?: readonly InputType[];
}

/** Forwards serializable DOM input and the matching CSS bounds to a worker or MessagePort. */
export function forwardCanvasInput(
  canvas: InputCanvas,
  port: { postMessage(message: unknown): void },
  options: WorkerCanvasInputOptions = {},
) {
  const keyboard = options.keyboardTarget ?? canvas;
  const captured = new Set<number>();
  let disposed = false;
  function bounds() {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    return { left, top, width, height };
  }
  function syncBounds() {
    if (!disposed)
      port.postMessage({
        protocol: "fourjs/canvas-input",
        bounds: bounds(),
      } satisfies Packet);
  }
  function forward(event: Event) {
    const type = event.type as InputType;
    if (options.preventDefault?.includes(type)) event.preventDefault();
    const input = event as Event & Fields;
    const data: Fields = {};
    for (const field of fields) {
      if (input[field] !== undefined) data[field] = input[field];
    }
    if (typeof input.pointerId === "number") {
      if (
        type === "pointerdown" &&
        options.capturePointers &&
        canvas.setPointerCapture
      ) {
        canvas.setPointerCapture(input.pointerId);
        captured.add(input.pointerId);
      }
      if (
        type === "pointerup" ||
        type === "pointercancel" ||
        type === "lostpointercapture"
      )
        captured.delete(input.pointerId);
    }
    port.postMessage({
      protocol: "fourjs/canvas-input",
      bounds: bounds(),
      type,
      fields: data,
    } satisfies Packet);
  }
  syncBounds();
  for (const type of [...pointerEvents, "wheel"])
    canvas.addEventListener(type, forward, { passive: false });
  for (const type of keyEvents) keyboard.addEventListener(type, forward);
  return {
    syncBounds,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const type of [...pointerEvents, "wheel"])
        canvas.removeEventListener(type, forward);
      for (const type of keyEvents) keyboard.removeEventListener(type, forward);
      for (const id of captured)
        if (!canvas.hasPointerCapture || canvas.hasPointerCapture(id))
          canvas.releasePointerCapture?.(id);
      captured.clear();
    },
  };
}

type ForwardedEvent<T extends InputType> = Event &
  (T extends (typeof pointerEvents)[number]
    ? SurfacePointerEvent
    : T extends "keydown" | "keyup"
      ? SurfaceKeyEvent
      : T extends "wheel"
        ? {
            readonly deltaX: number;
            readonly deltaY: number;
            readonly deltaZ: number;
            readonly deltaMode: number;
          }
        : object);
type Listener = Parameters<EventTarget["addEventListener"]>[1];
type ListenOptions = Parameters<EventTarget["addEventListener"]>[2];
type RemoveOptions = Parameters<EventTarget["removeEventListener"]>[2];

/** Worker-side event target for PointerInput, KeyboardInput and wheel listeners on a transferred canvas. */
export class WorkerCanvasInput extends EventTarget {
  readonly #port: EventTarget;
  #bounds: SurfaceRect = { left: 0, top: 0, width: 0, height: 0 };
  readonly #receive = (message: Event) => {
    const packet = (message as Event & { data?: Packet }).data;
    if (packet?.protocol !== "fourjs/canvas-input") return;
    this.#bounds = packet.bounds;
    if (packet.type)
      this.dispatchEvent(
        Object.assign(
          new Event(packet.type, { cancelable: true }),
          packet.fields,
        ),
      );
  };

  constructor(port: EventTarget & { start?(): void }) {
    super();
    this.#port = port;
    port.addEventListener("message", this.#receive);
    port.start?.();
  }

  /** Returns the viewport bounds sampled before the current input was posted. */
  getBoundingClientRect(): SurfaceRect {
    return { ...this.#bounds };
  }
  /** Registers a native input listener or a scene input adapter. */
  override addEventListener<T extends InputType>(
    type: T,
    listener: (event: ForwardedEvent<T>) => void,
    options?: ListenOptions,
  ): void;
  override addEventListener(
    type: string,
    listener: Listener | SurfacePointerListener | SurfaceKeyListener,
    options?: ListenOptions,
  ): void;
  override addEventListener(
    type: string,
    listener: unknown,
    options?: ListenOptions,
  ) {
    super.addEventListener(type, listener as Listener, options);
  }
  /** Removes a previously registered listener. */
  override removeEventListener<T extends InputType>(
    type: T,
    listener: (event: ForwardedEvent<T>) => void,
    options?: RemoveOptions,
  ): void;
  override removeEventListener(
    type: string,
    listener: Listener | SurfacePointerListener | SurfaceKeyListener,
    options?: RemoveOptions,
  ): void;
  override removeEventListener(
    type: string,
    listener: unknown,
    options?: RemoveOptions,
  ) {
    super.removeEventListener(type, listener as Listener, options);
  }
  /** Stops receiving events and leaves ownership of the port with the caller. */
  dispose() {
    this.#port.removeEventListener("message", this.#receive);
  }
}
