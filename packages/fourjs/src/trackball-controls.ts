import { Quaternion, Vector2, Vector3 } from "@fourjs/math";
import { OrthographicCamera, type PerspectiveCamera } from "@fourjs/scene";
import type { MapControlSurface } from "./map-controls.js";

type Action = "rotate" | "zoom" | "pan";
type Pointer = Event & {
  button: number;
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
};

/** Mouse-driven camera trackball with a freely rotating up axis. Call update once per frame. */
export class TrackballControls {
  enabled = true;
  staticMoving = false;
  dynamicDampingFactor = 0.2;
  rotateSpeed = 1;
  zoomSpeed = 1.2;
  panSpeed = 0.3;
  minDistance = 0;
  maxDistance = Infinity;
  minZoom = 0;
  maxZoom = Infinity;
  readonly up = new Vector3(0, 1, 0);
  readonly target = new Vector3();
  mouseButtons: [Action | null, Action | null, Action | null] = [
    "rotate",
    "zoom",
    "pan",
  ];
  keys: [string, string, string] = ["KeyA", "KeyS", "KeyD"];
  readonly #eye = new Vector3();
  readonly #axis = new Vector3();
  readonly #work = new Vector3();
  readonly #turn = new Quaternion();
  readonly #rotate = new Vector2();
  readonly #pan = new Vector2();
  #zoom = 0;
  #angle = 0;
  #width = 1;
  #surface?: MapControlSurface;
  #keyboard?: EventTarget;
  #touchAction = "";
  #pointer?: number;
  #action?: Action;
  #keyMode?: Action;
  #x = 0;
  #y = 0;
  constructor(
    readonly camera: PerspectiveCamera | OrthographicCamera,
    surface?: MapControlSurface,
    keyboard?: EventTarget,
  ) {
    if (surface) this.connect(surface, keyboard);
    this.update();
  }
  /** Connects mouse gestures and wheel input. Keyboard mode overrides can use a separate event target. */
  connect(
    surface: MapControlSurface,
    keyboard: EventTarget = surface.ownerDocument ?? surface,
  ): void {
    this.disconnect();
    this.#surface = surface;
    this.#keyboard = keyboard;
    this.#touchAction = surface.style.touchAction;
    surface.style.touchAction = "none";
    surface.addEventListener("pointerdown", this.#down);
    surface.addEventListener("pointermove", this.#move);
    surface.addEventListener("pointerup", this.#release);
    surface.addEventListener("pointercancel", this.#release);
    surface.addEventListener("wheel", this.#wheel, { passive: false });
    surface.addEventListener("contextmenu", this.#menu);
    keyboard.addEventListener("keydown", this.#key);
    keyboard.addEventListener("keyup", this.#key);
    keyboard.addEventListener("blur", this.#clear);
  }
  /** Detaches input, clearing any gesture or residual motion. */
  disconnect(): void {
    const s = this.#surface;
    if (!s) return;
    s.removeEventListener("pointerdown", this.#down);
    s.removeEventListener("pointermove", this.#move);
    s.removeEventListener("pointerup", this.#release);
    s.removeEventListener("pointercancel", this.#release);
    s.removeEventListener("wheel", this.#wheel);
    s.removeEventListener("contextmenu", this.#menu);
    this.#keyboard!.removeEventListener("keydown", this.#key);
    this.#keyboard!.removeEventListener("keyup", this.#key);
    this.#keyboard!.removeEventListener("blur", this.#clear);
    s.style.touchAction = this.#touchAction;
    this.#clear();
    this.#surface = this.#keyboard = undefined;
  }
  dispose(): void {
    this.disconnect();
  }
  #clear = () => {
    this.#pointer = undefined;
    this.#action = this.#keyMode = undefined;
    this.#angle = this.#zoom = 0;
    this.#rotate.set(0, 0);
    this.#pan.set(0, 0);
  };
  #menu = (e: Event) => {
    if (this.enabled) e.preventDefault();
  };
  #key = (event: Event) => {
    if (event.type === "keyup") {
      this.#keyMode = undefined;
      return;
    }
    if (this.enabled && !this.#keyMode)
      this.#keyMode = (["rotate", "zoom", "pan"] as const)[
        this.keys.indexOf((event as Event & { code: string }).code)
      ];
  };
  #down = (event: Event) => {
    const e = event as Pointer;
    if (
      !this.enabled ||
      e.pointerType === "touch" ||
      this.#pointer !== undefined
    )
      return;
    const action = this.#keyMode ?? this.mouseButtons[e.button];
    if (!action) return;
    this.#action = action;
    this.#pointer = e.pointerId;
    this.#x = e.clientX;
    this.#y = e.clientY;
    this.#surface!.setPointerCapture?.(e.pointerId);
    if (action === "rotate") this.#rotate.set(0, 0);
    else if (action === "zoom") this.#zoom = 0;
    else this.#pan.set(0, 0);
  };
  #release = (event: Event) => {
    if ((event as Pointer).pointerId === this.#pointer) {
      this.#pointer = undefined;
      this.#action = undefined;
    }
  };
  #move = (event: Event) => {
    const e = event as Pointer;
    if (!this.enabled || this.#pointer !== e.pointerId) return;
    const { width, height } = this.#surface!.getBoundingClientRect();
    if (!(width > 0 && height > 0)) return;
    this.#width = width;
    const dx = e.clientX - this.#x,
      dy = e.clientY - this.#y;
    this.#x = e.clientX;
    this.#y = e.clientY;
    if (this.#action === "rotate")
      this.#rotate.set((2 * dx) / width, (-2 * dy) / width);
    else if (this.#action === "zoom") this.#zoom += dy / height;
    else this.#pan.set(this.#pan.x + dx / width, this.#pan.y + dy / height);
  };
  #wheel = (event: Event) => {
    if (!this.enabled) return;
    const e = event as Event & { deltaMode: number; deltaY: number };
    e.preventDefault();
    this.#zoom +=
      e.deltaY *
      (e.deltaMode === 2 ? 0.025 : e.deltaMode === 1 ? 0.01 : 0.00025);
  };
  /** Applies pending drag input and one frame of residual rotation, pan and zoom. */
  update(): void {
    const eye = this.#eye.subVectors(this.camera.position, this.target),
      work = this.#work;
    const { x, y } = this.#rotate;
    if (x || y) {
      work
        .crossVectors(this.up, eye)
        .normalize()
        .scale(x)
        .addScaled(this.#axis.copy(this.up).normalize(), y);
      this.#axis.crossVectors(work, eye).normalize();
      this.#angle = Math.hypot(x, y) * this.rotateSpeed;
    } else
      this.#angle *= this.staticMoving
        ? 0
        : Math.sqrt(1 - this.dynamicDampingFactor);
    if (this.#angle) {
      this.#turn.setFromAxisAngle(this.#axis, this.#angle);
      eye.applyQuaternion(this.#turn);
      this.up.applyQuaternion(this.#turn);
    }
    this.#rotate.set(0, 0);
    const c = this.camera,
      ortho = c instanceof OrthographicCamera;
    const factor = 1 + this.#zoom * this.zoomSpeed;
    if (factor > 0 && factor !== 1) {
      if (ortho) {
        c.zoom = Math.max(
          this.minZoom,
          Math.min(this.maxZoom, c.zoom / factor),
        );
        c.updateProjectionMatrix(c.projectionDepthRange);
      } else eye.scale(factor);
    }
    if (this.#pan.x || this.#pan.y) {
      const gain = eye.length() * this.panSpeed;
      const sx = ortho ? (c.right - c.left) / c.zoom / this.#width : 1,
        sy = ortho ? (c.top - c.bottom) / c.zoom / this.#width : 1;
      this.target.addScaled(
        work.crossVectors(eye, this.up).normalize(),
        this.#pan.x * sx * gain,
      );
      this.target.addScaled(
        work.copy(this.up).normalize(),
        this.#pan.y * sy * gain,
      );
    }
    const decay = this.staticMoving ? 0 : 1 - this.dynamicDampingFactor;
    this.#pan.scale(decay);
    this.#zoom *= decay;
    if (!ortho) eye.clampLength(this.minDistance, this.maxDistance);
    c.position.copy(this.target).add(eye);
    c.rotation.setFromLookDirection(work.copy(eye).negate(), this.up);
  }
}
