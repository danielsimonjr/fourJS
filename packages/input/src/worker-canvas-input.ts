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
  "pointerleave",
  "lostpointercapture",
] as const;
const canvasEvents = [...pointerEvents, "wheel", "contextmenu"] as const;
const keyEvents = ["keydown", "keyup", "blur"] as const;
const eventTypes = [...canvasEvents, ...keyEvents] as const;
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
const boundsKeys = ["left", "top", "width", "height"] as const;
interface Packet {
  protocol: "fourjs/canvas-input";
  bounds: SurfaceRect;
  type?: InputType;
  fields?: Fields;
}

/** Browser surface used to snapshot layout and optionally capture pointer drags. */
interface InputCanvas extends EventTarget {
  readonly style?: { touchAction: string };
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
  port: { postMessage(message: unknown): void; start?(): void } & Partial<
    Pick<EventTarget, "addEventListener" | "removeEventListener">
  >,
  options: WorkerCanvasInputOptions = {},
) {
  const keyboard = options.keyboardTarget ?? canvas;
  const captured = new Set<number>();
  let disposed = false;
  let originalAction: string | undefined;
  let appliedAction: string | undefined;
  function setTouchAction(action: string) {
    const style = canvas.style;
    if (!style) return;
    if (action === "") {
      if (originalAction !== undefined && style.touchAction === appliedAction)
        style.touchAction = originalAction;
      originalAction = undefined;
      appliedAction = undefined;
    } else {
      if (originalAction === undefined || style.touchAction !== appliedAction)
        originalAction = style.touchAction;
      style.touchAction = action;
      appliedAction = style.touchAction;
    }
  }
  function controlMessage(event: Event) {
    const command = (
      event as Event & { data?: { protocol?: string; touchAction?: string } }
    ).data;
    if (
      command?.protocol === "fourjs/canvas-style" &&
      typeof command.touchAction === "string"
    )
      setTouchAction(command.touchAction);
  }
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
  port.addEventListener?.("message", controlMessage);
  port.start?.();
  for (const type of canvasEvents)
    canvas.addEventListener(type, forward, { passive: false });
  for (const type of keyEvents) keyboard.addEventListener(type, forward);
  return {
    syncBounds,
    dispose() {
      if (disposed) return;
      disposed = true;
      port.removeEventListener?.("message", controlMessage);
      setTouchAction("");
      for (const type of canvasEvents)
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
    : T extends "contextmenu"
      ? Readonly<
          Record<"button" | "buttons" | "clientX" | "clientY", number> &
            Record<(typeof modifiers)[number], boolean>
        >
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
  #disposed = false;
  /** The worker control’s touch-action override, mirrored to the connected HTML canvas. */
  readonly style: { touchAction: string };
  /** Document-level listeners on native camera controls receive input from the same port. */
  get ownerDocument(): EventTarget {
    return this;
  }
  /** Width of the displayed canvas in CSS pixels. */
  get clientWidth() {
    return this.#bounds.width;
  }
  /** Height of the displayed canvas in CSS pixels. */
  get clientHeight() {
    return this.#bounds.height;
  }

  #bounds: SurfaceRect = { left: 0, top: 0, width: 0, height: 0 };
  readonly #receive = (message: Event) => {
    // The packet is whatever the other end of the port posted. Only the shape
    // `forwardCanvasInput` writes is acted on: finite bounds, a listed event
    // type, and listed fields holding primitives.
    const packet = (message as Event & { data?: Partial<Packet> | null }).data;
    if (packet?.protocol !== "fourjs/canvas-input") return;
    const bounds = packet.bounds as Partial<SurfaceRect> | null | undefined;
    if (
      typeof bounds !== "object" ||
      bounds === null ||
      !boundsKeys.every((key) => Number.isFinite(bounds[key]))
    )
      return;
    const { left, top, width, height } = bounds as SurfaceRect;
    this.#bounds = { left, top, width, height };
    const type = packet.type;
    if (type === undefined) return;
    if (!(eventTypes as readonly unknown[]).includes(type)) return;
    const source: unknown = packet.fields;
    const data: Fields = {};
    if (typeof source === "object" && source !== null)
      for (const field of fields) {
        const value = (source as Fields)[field];
        if (
          typeof value === "number" ||
          typeof value === "string" ||
          typeof value === "boolean"
        )
          data[field] = value;
      }
    this.dispatchEvent(
      Object.assign(new Event(type, { cancelable: true }), data),
    );
  };

  constructor(
    port: EventTarget & {
      start?(): void;
      postMessage?(message: unknown): void;
    },
  ) {
    super();
    this.#port = port;
    let action = "";
    const sendAction = (value: string) => {
      if (this.#disposed || value === action) return;
      action = value;
      port.postMessage?.({
        protocol: "fourjs/canvas-style",
        touchAction: value,
      });
    };
    this.style = {
      get touchAction() {
        return action;
      },
      set touchAction(value) {
        sendAction(value);
      },
    };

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
    this.style.touchAction = "";
    this.#disposed = true;
    this.#port.removeEventListener("message", this.#receive);
  }
}
