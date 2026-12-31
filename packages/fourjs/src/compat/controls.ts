import { EventDispatcher } from "./events.js";

/** Base for controls managing a camera or other object. Subclasses install
 * their own listeners and release them in disconnect. */
export class Controls<
  TObject = unknown,
  TKeys = Record<string, string | number>,
> extends EventDispatcher {
  enabled = true;
  state = -1;
  keys: TKeys = {} as TKeys;
  mouseButtons: {
    LEFT: number | null;
    MIDDLE: number | null;
    RIGHT: number | null;
  } = { LEFT: null, MIDDLE: null, RIGHT: null };
  touches: { ONE: number | null; TWO: number | null } = {
    ONE: null,
    TWO: null,
  };
  constructor(
    public object: TObject,
    public domElement: EventTarget | null = null,
  ) {
    super();
  }

  /** Calls the subclass teardown hook while the previous target is still available. */
  connect(element: EventTarget): void {
    if (this.domElement !== null) this.disconnect();
    this.domElement = element;
  }
  /** Override to release input listeners. The base retains the last element. */
  disconnect(): void {}
  /** Override to release resources owned by this control. */
  dispose(): void {}
  /** Override to advance per-frame interaction. */
  update(_delta?: number): void {}
}
