import type {
  FirstPersonControls,
  FirstPersonSurface,
  FlightKeyboard,
  FlightSurface,
  FlyControls,
} from "@fourjs/input";
import { Controls } from "../../controls.js";
import type { Object3D } from "../../object3d.js";

type Keyboard = FlightKeyboard & EventTarget;

/** Use the viewport's own window for keyboard input, including iframe canvases. */
export type NavigationElement = FirstPersonSurface &
  FlightSurface & {
    readonly ownerDocument: EventTarget & {
      readonly defaultView?: Keyboard | null;
    };
  };

/** Proxy live options, including those read by listeners between animation frames. */
export function forward<T extends object, K extends keyof T>(
  control: Pick<T, K>,
  driver: T,
  ...keys: K[]
) {
  for (const key of keys)
    Object.defineProperty(control, key, {
      configurable: true,
      enumerable: true,
      get: () => driver[key],
      set: (value: T[K]) => {
        driver[key] = value;
      },
    });
}

/** A viewport connection and elapsed-seconds clock shared by the two motion controllers. */
export abstract class NavigationControls<
  T extends Object3D,
  D extends FirstPersonControls | FlyControls,
> extends Controls<T> {
  declare domElement: NavigationElement | null;
  #disposed = false;
  protected constructor(
    object: T,
    protected readonly driver: D,
  ) {
    super(object);
    forward(this, driver, "enabled");
  }
  override connect(element: NavigationElement) {
    super.connect(element);
    const keyboard =
      element.ownerDocument.defaultView ??
      (globalThis as { window?: Keyboard }).window ??
      (element.ownerDocument as Keyboard);
    this.driver.connect(element, keyboard);
    this.#disposed = false;
  }
  override disconnect() {
    this.driver.disconnect();
  }
  override dispose() {
    this.disconnect();
    this.#disposed = true;
  }
  /** Integrate exactly the requested time, including a zero-duration pose refresh. */
  override update(delta = 0) {
    if (this.#disposed) return;
    if (!Number.isFinite(delta) || delta < 0)
      throw new RangeError(
        "Expected a finite, nonnegative elapsed time in seconds.",
      );
    this.driver.update(delta);
  }
}
