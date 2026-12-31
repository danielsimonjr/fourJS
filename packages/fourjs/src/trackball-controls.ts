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
  noRotate = false;
  noZoom = false;
  noPan = false;
  /** Current mouse action, including a held keyboard override. */
  get action() {
    return this.#action;
  }
  staticMoving = false;
  dynamicDampingFactor = 0.2;
  rotateSpeed = 1;
  /** Twist the camera up vector around the viewing axis with two fingers. */
  multiTouchRoll = false;
  rollSpeed = 1;
  readonly #touches = new Map<number, Vector2>();
  readonly #touchStarts = new Map<number, Vector2>();
  readonly #midpoint = new Vector2();
  #pinch = 1;
  #touchZoom = false;
  #distance = 0;
  #twist?: number;
  #roll = 0;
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
    this.#touches.clear();
    this.#touchStarts.clear();
    this.#touchZoom = false;
    this.#pinch = 1;
    this.#twist = undefined;
    this.#angle = this.#zoom = this.#roll = 0;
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
    if (!this.enabled || this.#pointer !== undefined) return;
    if (e.pointerType === "touch") {
      const press = new Vector2(e.clientX, e.clientY);
      this.#touchStarts.set(e.pointerId, press);
      this.#touches.set(e.pointerId, press.clone());
      this.#surface!.setPointerCapture?.(e.pointerId);
      if (this.#touches.size === 1) {
        this.#rotate.set(0, 0);
      } else {
        this.#touchZoom = true;
        const [first, second] = this.#touchStarts.values();
        this.#distance = first.distanceTo(second);
        this.#midpoint.copy(first).add(second).scale(0.5);
        this.#pan.set(0, 0);
        this.#pinch = 1;
        if (this.#touches.size === 2) this.#twist = undefined;
      }
      return;
    }
    if (this.#touches.size) return;
    const action = this.#keyMode ?? this.mouseButtons[e.button];
    if (
      !action ||
      (action === "rotate" && this.noRotate) ||
      (action === "zoom" && this.noZoom) ||
      (action === "pan" && this.noPan)
    )
      return;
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
    const id = (event as Pointer).pointerId;
    if (this.#touchStarts.delete(id)) {
      const [first, second] = this.#touches.keys();
      this.#touches.delete(id);
      if (!this.#touches.size) this.#touchZoom = false;
      if (first === id || second === id) this.#twist = undefined;
      this.#rotate.set(0, 0);
      return;
    }
    if (id === this.#pointer) {
      this.#pointer = undefined;
      this.#action = undefined;
    }
  };
  #move = (event: Event) => {
    const e = event as Pointer;
    const touch = this.#touches.get(e.pointerId);
    if (!this.enabled || (!touch && this.#pointer !== e.pointerId)) return;
    const { width, height } = this.#surface!.getBoundingClientRect();
    if (!(width > 0 && height > 0)) return;
    this.#width = width;
    if (touch) {
      const dx = e.clientX - touch.x,
        dy = e.clientY - touch.y;
      touch.set(e.clientX, e.clientY);
      if (this.#touches.size === 1)
        this.#rotate.set(
          this.#rotate.x + (2 * dx) / width,
          this.#rotate.y - (2 * dy) / width,
        );
      else {
        const [first, second] = this.#touches.values();
        const other = touch === first ? second : first;
        const distance = touch.distanceTo(other);
        if (distance > 0 && this.#distance > 0)
          this.#pinch *= this.#distance / distance;
        this.#distance = distance;
        const x = (touch.x + other.x) / 2,
          y = (touch.y + other.y) / 2;
        this.#pan.set(
          this.#pan.x + (x - this.#midpoint.x) / width,
          this.#pan.y + (y - this.#midpoint.y) / height,
        );
        this.#midpoint.set(x, y);
      }
      return;
    }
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
    if (!this.enabled || this.noZoom) return;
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
    if (this.noRotate) {
      this.#angle = this.#roll = 0;
      this.#rotate.set(0, 0);
    }
    if (this.noPan) this.#pan.set(0, 0);
    if (this.noZoom) {
      this.#zoom = 0;
      this.#pinch = 1;
    }
    const { x, y } = this.#rotate;
    if (x || y) {
      work
        .crossVectors(this.up, eye)
        .normalize()
        .scale(x)
        .addScaled(this.#axis.copy(this.up).normalize(), y);
      this.#axis.crossVectors(work, eye).normalize();
      this.#angle = Math.hypot(x, y) * this.rotateSpeed;
    } else if (!this.staticMoving) {
      this.#angle *= Math.sqrt(1 - this.dynamicDampingFactor);
    }
    if (this.#angle && (x || y || !this.staticMoving)) {
      this.#turn.setFromAxisAngle(this.#axis, this.#angle);
      eye.applyQuaternion(this.#turn);
      this.up.applyQuaternion(this.#turn);
    }
    this.#rotate.set(0, 0);
    const c = this.camera,
      ortho = c instanceof OrthographicCamera;
    const pinching = this.#touches.size >= 2;
    if (this.multiTouchRoll && !this.noRotate) {
      let angle = 0;
      if (pinching) {
        const [a, b] = this.#touches.values();
        const twist = Math.atan2(b.y - a.y, b.x - a.x);
        if (this.#twist !== undefined) {
          const delta = twist - this.#twist;
          angle = Math.atan2(Math.sin(delta), Math.cos(delta));
        }
        this.#twist = twist;
      }
      if (angle) this.#roll = angle * this.rollSpeed;
      else if (!this.staticMoving)
        this.#roll *= Math.sqrt(1 - this.dynamicDampingFactor);
      if (this.#roll && (angle || !this.staticMoving))
        this.up.applyQuaternion(
          this.#turn.setFromAxisAngle(work.copy(eye).normalize(), this.#roll),
        );
    }
    const factor = this.#touchZoom
      ? this.#pinch
      : 1 + this.#zoom * this.zoomSpeed;
    this.#pinch = 1;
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
    if (!this.#touchZoom) this.#zoom *= decay;
    if (!ortho) eye.clampLength(this.minDistance, this.maxDistance);
    c.position.copy(this.target).add(eye);
    c.rotation.setFromLookDirection(work.copy(eye).negate(), this.up);
  }
}
