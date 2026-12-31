import { Spherical, Vector3, Quaternion } from "../../math.js";
import { EventDispatcher } from "../../events.js";
import { PerspectiveCamera, type OrthographicCamera } from "../../cameras.js";

type Lens = PerspectiveCamera | OrthographicCamera;
interface Viewport extends EventTarget {
  readonly clientWidth: number;
  readonly clientHeight: number;
  readonly ownerDocument: EventTarget;
  style: { touchAction: string; cursor: string };
  getBoundingClientRect(): {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  setPointerCapture?(id: number): void;
  releasePointerCapture?(id: number): void;
}
type Input = Event & {
  pageX: number;
  pageY: number;
  clientX: number;
  clientY: number;
  pointerId: number;
  pointerType: string;
  button: number;
  ctrlKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  code: string;
  key: string;
  deltaY: number;
  deltaMode: number;
};
const turn = 2 * Math.PI;
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(n, max));
function wrap(angle: number) {
  return Math.abs(angle) > Math.PI ? angle - Math.sign(angle) * turn : angle;
}
function constrain(theta: number, min: number, max: number) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return theta;
  const low = wrap(min),
    high = wrap(max);
  if (low <= high) return clamp(theta, low, high);
  return theta > (low + high) / 2
    ? Math.max(theta, low)
    : Math.min(theta, high);
}

/** Recompute the orbit from the camera and target on every update so application
 * edits between frames remain authoritative, including with non-Y up axes. */
export class OrbitControls extends EventDispatcher {
  domElement: Viewport | null = null;
  enabled = true;
  state = -1;
  target = new Vector3();
  cursor = new Vector3();
  minDistance = 0;
  maxDistance = Infinity;
  minZoom = 0;
  maxZoom = Infinity;
  minPolarAngle = 0;
  maxPolarAngle = Math.PI;
  minAzimuthAngle = -Infinity;
  maxAzimuthAngle = Infinity;
  minTargetRadius = 0;
  maxTargetRadius = Infinity;
  enableZoom = true;
  enableRotate = true;
  enablePan = true;
  zoomToCursor = false;
  zoomSpeed = 1;
  rotateSpeed = 1;
  panSpeed = 1;
  autoRotate = false;
  autoRotateSpeed = 2;
  enableDamping = false;
  dampingFactor = 0.05;
  screenSpacePanning = true;
  keyPanSpeed = 7;
  keyRotateSpeed = 1;
  keys = {
    LEFT: "ArrowLeft",
    RIGHT: "ArrowRight",
    UP: "ArrowUp",
    BOTTOM: "ArrowDown",
  };
  touches: { ONE: number | null; TWO: number | null } = { ONE: 0, TWO: 2 };
  mouseButtons: {
    LEFT: number | null;
    MIDDLE: number | null;
    RIGHT: number | null;
  } = { LEFT: 0, MIDDLE: 1, RIGHT: 2 };
  target0 = new Vector3();
  position0 = new Vector3();
  zoom0 = 1;
  private readonly angles = new Spherical();
  private readonly offset = new Vector3();
  protected readonly panOffset = new Vector3();
  /** A ground-plane pan can preserve a world-space point under the mouse. */
  protected groundPan?: (x: number, y: number, begin: boolean) => void;
  private readonly lastEye = new Vector3();
  private readonly lastAim = new Vector3();
  private readonly lastRotation = new Quaternion();
  private readonly toY: Quaternion;
  private readonly fromY: Quaternion;
  private yaw = 0;
  private pitch = 0;
  private scale = 1;
  private keyboard: EventTarget | null = null;
  private controlHeld = false;
  private readonly mouse = new Vector3();
  private readonly aim = new Vector3();
  private cursorZoom = false;
  private pointer?: number;
  private readonly contacts = new Map<number, { x: number; y: number }>();
  private span = 0;
  private x = 0;
  private y = 0;
  private cursorMode = "auto";
  constructor(
    readonly object: Lens,
    domElement: Viewport | null = null,
  ) {
    super();
    this.toY = new Quaternion().setFromUnitVectors(
      object.up,
      new Vector3(0, 1, 0),
    );
    this.fromY = new Quaternion().copy(this.toY).invert();
    this.saveState();
    if (domElement) this.connect(domElement);
    this.update();
  }
  get cursorStyle() {
    return this.cursorMode;
  }
  set cursorStyle(value: string) {
    this.cursorMode = value;
    if (this.domElement)
      this.domElement.style.cursor = value === "grab" ? "grab" : "auto";
  }
  getPolarAngle() {
    return this.angles.phi;
  }
  getAzimuthalAngle() {
    return this.angles.theta;
  }
  getDistance() {
    return this.object.position.distanceTo(this.target);
  }
  saveState() {
    this.position0.copy(this.object.position);
    this.zoom0 = this.object.zoom;
    this.target0.copy(this.target);
  }
  reset() {
    this.object.position.copy(this.position0);
    this.target.copy(this.target0);
    this.object.zoom = this.zoom0;
    this.object.updateProjectionMatrix();
    this.dispatchEvent({ type: "change" });
    this.update();
    this.state = -1;
  }
  rotateLeft(angle: number) {
    this.yaw -= angle;
    this.update();
  }
  rotateUp(angle: number) {
    this.pitch -= angle;
    this.update();
  }
  dollyIn(scale: number) {
    this.scale *= scale;
    this.update();
  }
  dollyOut(scale: number) {
    this.scale /= scale;
    this.update();
  }
  pan(x: number, y: number) {
    const surface = this.domElement;
    if (!surface) return;
    const camera = this.object;
    let dx: number, dy: number;
    if (camera instanceof PerspectiveCamera) {
      const unit =
        (2 * this.getDistance() * Math.tan((camera.fov * Math.PI) / 360)) /
        surface.clientHeight;
      dx = x * unit;
      dy = y * unit;
    } else {
      dx =
        (x * (camera.right - camera.left)) /
        (camera.zoom * surface.clientWidth);
      dy =
        (y * (camera.top - camera.bottom)) /
        (camera.zoom * surface.clientHeight);
    }
    const axis = this.offset.setFromMatrixColumn(camera.matrix, 0);
    this.panOffset.addScaledVector(axis, -dx);
    if (this.screenSpacePanning) axis.setFromMatrixColumn(camera.matrix, 1);
    else axis.crossVectors(camera.up, axis);
    this.panOffset.addScaledVector(axis, dy);
    this.update();
  }
  update(deltaTime: number | null = null): boolean {
    const camera = this.object;
    const orbit = this.angles.setFromVector3(
      this.offset
        .subVectors(camera.position, this.target)
        .applyQuaternion(this.toY),
    );
    const weight = this.enableDamping ? this.dampingFactor : 1;
    if (this.autoRotate && this.state === -1)
      this.yaw -= (turn * this.autoRotateSpeed * (deltaTime ?? 1 / 60)) / 60;
    orbit.theta = constrain(
      orbit.theta + weight * this.yaw,
      this.minAzimuthAngle,
      this.maxAzimuthAngle,
    );
    orbit.phi = clamp(
      orbit.phi + weight * this.pitch,
      this.minPolarAngle,
      this.maxPolarAngle,
    );
    orbit.makeSafe();
    this.target
      .addScaledVector(this.panOffset, weight)
      .sub(this.cursor)
      .clampLength(this.minTargetRadius, this.maxTargetRadius)
      .add(this.cursor);
    this.yaw *= 1 - weight;
    this.pitch *= 1 - weight;
    this.panOffset.multiplyScalar(1 - weight);
    const perspective = camera instanceof PerspectiveCamera;
    const cursorZoom = this.cursorZoom && this.zoomToCursor;
    this.cursorZoom = false;
    const previous = orbit.radius;
    orbit.radius = clamp(
      previous * (perspective && !cursorZoom ? this.scale : 1),
      this.minDistance,
      this.maxDistance,
    );
    camera.position
      .copy(this.target)
      .add(this.offset.setFromSpherical(orbit).applyQuaternion(this.fromY));
    camera.lookAt(this.target);
    let zoomChanged = perspective && previous !== orbit.radius;
    let radius = orbit.radius;
    if (perspective && cursorZoom) {
      radius = clamp(
        orbit.radius * this.scale,
        this.minDistance,
        this.maxDistance,
      );
      const distance = orbit.radius - radius;
      camera.position.addScaledVector(this.aim, distance);
      zoomChanged = distance !== 0;
    }
    if (!perspective) {
      if (cursorZoom) this.aim.copy(this.mouse).unproject(camera);
      const zoom = clamp(camera.zoom / this.scale, this.minZoom, this.maxZoom);
      if (camera.zoom !== zoom) {
        camera.zoom = zoom;
        camera.updateProjectionMatrix();
        zoomChanged = true;
      }
      if (cursorZoom)
        camera.position.add(
          this.aim.sub(this.offset.copy(this.mouse).unproject(camera)),
        );
    }
    if (cursorZoom) {
      camera.updateMatrixWorld();
      const forward = this.offset
        .set(0, 0, -1)
        .transformDirection(camera.matrix);
      if (this.screenSpacePanning)
        this.target.copy(camera.position).addScaledVector(forward, radius);
      else {
        const incline = camera.up.dot(forward);
        if (Math.abs(incline) < Math.cos((70 * Math.PI) / 180))
          camera.lookAt(this.target);
        else {
          const t =
            this.aim.subVectors(this.target, camera.position).dot(camera.up) /
            incline;
          if (t >= 0)
            this.target.copy(camera.position).addScaledVector(forward, t);
        }
      }
    }
    this.scale = 1;
    const changed =
      zoomChanged ||
      this.lastEye.distanceToSquared(camera.position) > 1e-6 ||
      this.lastAim.distanceToSquared(this.target) > 1e-6 ||
      8 * (1 - this.lastRotation.dot(camera.quaternion)) > 1e-6;
    if (changed) {
      this.dispatchEvent({ type: "change" });
      this.lastEye.copy(camera.position);
      this.lastAim.copy(this.target);
      this.lastRotation.copy(camera.quaternion);
    }
    return changed;
  }
  connect(element: Viewport) {
    if (this.domElement) this.disconnect();
    this.domElement = element;
    element.ownerDocument.addEventListener("keydown", this.control, true);
    element.ownerDocument.addEventListener("keyup", this.control, true);
    element.style.touchAction = "none";
    element.addEventListener("contextmenu", this.context);
    element.addEventListener("wheel", this.wheel, { passive: false });
    element.addEventListener("pointerdown", this.down);
    element.addEventListener("pointercancel", this.up);
  }
  disconnect() {
    this.stopListenToKeyEvents();
    const element = this.domElement;
    if (!element) return;
    this.release();
    element.ownerDocument.removeEventListener("keydown", this.control, true);
    element.ownerDocument.removeEventListener("keyup", this.control, true);
    this.controlHeld = false;
    element.removeEventListener("pointerdown", this.down);
    element.removeEventListener("pointercancel", this.up);
    element.removeEventListener("wheel", this.wheel);
    element.removeEventListener("contextmenu", this.context);
    element.style.touchAction = "";
    element.style.cursor = "auto";
  }
  dispose() {
    this.disconnect();
  }
  listenToKeyEvents(element: EventTarget) {
    this.stopListenToKeyEvents();
    this.keyboard = element;
    element.addEventListener("keydown", this.key);
  }
  stopListenToKeyEvents() {
    this.keyboard?.removeEventListener("keydown", this.key);
    this.keyboard = null;
  }
  private key = (event: Event) => {
    if (!this.enabled || !this.domElement) return;
    const e = event as Input;
    const x =
        Number(e.code === this.keys.LEFT) - Number(e.code === this.keys.RIGHT),
      y = Number(e.code === this.keys.UP) - Number(e.code === this.keys.BOTTOM);
    if (!x && !y) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      if (!this.enableRotate) return;
      this.rotate(x, y, this.keyRotateSpeed);
    } else if (this.enablePan)
      this.pan(x * this.keyPanSpeed, y * this.keyPanSpeed);
  };
  private context = (event: Event) => {
    if (this.enabled) event.preventDefault();
  };
  private zoom(delta: number) {
    const factor = 0.95 ** (Math.abs(delta) * 0.01 * this.zoomSpeed);
    if (delta > 0) this.dollyOut(factor);
    else if (delta < 0) this.dollyIn(factor);
    else this.update();
  }
  private control = (event: Event) => {
    if ((event as Input).key === "Control")
      this.controlHeld = event.type === "keydown";
  };
  private focusAt(x: number, y: number) {
    if (!this.zoomToCursor || !this.domElement) return;
    const { left, top, width, height } =
      this.domElement.getBoundingClientRect();
    this.mouse.set(
      (2 * (x - left)) / width - 1,
      1 - (2 * (y - top)) / height,
      0,
    );
    this.cursorZoom = true;
    this.aim
      .set(this.mouse.x, this.mouse.y, 1)
      .unproject(this.object)
      .sub(this.object.position)
      .normalize();
  }
  private wheel = (event: Event) => {
    if (!this.enabled || !this.enableZoom || this.state !== -1) return;
    event.preventDefault();
    const e = event as Input;
    const units = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
    this.dispatchEvent({ type: "start" });
    this.focusAt(e.clientX, e.clientY);
    this.zoom(e.deltaY * units * (e.ctrlKey && !this.controlHeld ? 10 : 1));
    this.dispatchEvent({ type: "end" });
  };
  private touchFrame(begin: boolean) {
    const [a, b] = this.contacts.values();
    if (!a || this.contacts.size > 2) {
      this.state = -1;
      return;
    }
    const x = b ? (a.x + b.x) / 2 : a.x;
    const y = b ? (a.y + b.y) / 2 : a.y;
    const distance = b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    const dx = x - this.x,
      dy = y - this.y;
    const previous = this.span;
    this.span = distance;
    this.x = x;
    this.y = y;
    if (begin) {
      const mode = b ? this.touches.TWO : this.touches.ONE;
      this.state = mode === null ? -1 : mode + 3;
      if (
        (this.state === 3 && !this.enableRotate) ||
        (this.state === 4 && !this.enablePan)
      )
        this.state = -1;
      if (this.state !== -1) this.dispatchEvent({ type: "start" });
      return;
    }
    if (this.state === -1) return;
    if (b && this.enableZoom && distance > 0 && previous > 0) {
      this.scale *= (previous / distance) ** this.zoomSpeed;
      this.focusAt(x, y);
    }
    if ((this.state === 3 || this.state === 6) && this.enableRotate)
      this.rotate(dx, dy, this.rotateSpeed);
    else if ((this.state === 4 || this.state === 5) && this.enablePan)
      this.pan(dx * this.panSpeed, dy * this.panSpeed);
    else this.update();
  }
  private down = (event: Event) => {
    const element = this.domElement;
    if (!this.enabled || !element) return;
    const e = event as Input;
    const touch = e.pointerType === "touch";
    if (
      this.pointer !== undefined &&
      (!touch || !this.contacts.size || this.contacts.has(e.pointerId))
    )
      return;
    if (touch) {
      this.contacts.set(e.pointerId, { x: e.pageX, y: e.pageY });
    } else {
      const buttons = this.mouseButtons;
      let mode = [buttons.LEFT, buttons.MIDDLE, buttons.RIGHT][e.button];
      if (mode == null) return;
      if ((e.ctrlKey || e.metaKey || e.shiftKey) && mode !== 1) mode = 2 - mode;
      if (![this.enableRotate, this.enableZoom, this.enablePan][mode]) return;
      if (mode === 1) this.focusAt(e.clientX, e.clientY);
      if (mode === 2 && !this.screenSpacePanning)
        this.groundPan?.(e.clientX, e.clientY, true);
      this.x = e.clientX;
      this.y = e.clientY;
      this.state = mode;
    }
    if (this.pointer === undefined) {
      this.pointer = e.pointerId;
      element.setPointerCapture?.(e.pointerId);
      element.ownerDocument.addEventListener("pointermove", this.move);
      element.ownerDocument.addEventListener("pointerup", this.up);
    }
    if (this.cursorStyle === "grab") element.style.cursor = "grabbing";
    if (touch) this.touchFrame(true);
    else this.dispatchEvent({ type: "start" });
  };
  private rotate(dx: number, dy: number, speed: number) {
    if (!this.domElement) return;
    const radians = (turn * speed) / this.domElement.clientHeight;
    this.yaw -= dx * radians;
    this.pitch -= dy * radians;
    this.update();
  }
  private move = (event: Event) => {
    const e = event as Input;
    if (!this.enabled) return;
    const contact = this.contacts.get(e.pointerId);
    if (contact) {
      contact.x = e.pageX;
      contact.y = e.pageY;
      this.touchFrame(false);
      return;
    }
    if (e.pointerId !== this.pointer) return;
    const dx = e.clientX - this.x,
      dy = e.clientY - this.y;
    this.x = e.clientX;
    this.y = e.clientY;
    if ((this.state === 0 || this.state === 3) && this.enableRotate)
      this.rotate(dx, dy, this.rotateSpeed);
    if (this.state === 1 && this.enableZoom) {
      if (this.zoomToCursor) {
        this.aim
          .set(this.mouse.x, this.mouse.y, 1)
          .unproject(this.object)
          .sub(this.object.position)
          .normalize();
        this.cursorZoom = true;
      }
      this.zoom(dy);
    }
    if (this.state === 2 && this.enablePan) {
      if (!this.screenSpacePanning && this.groundPan)
        this.groundPan(e.clientX, e.clientY, false);
      else this.pan(dx * this.panSpeed, dy * this.panSpeed);
    }
  };
  private release() {
    const element = this.domElement;
    if (!element || this.pointer === undefined) return;
    element.ownerDocument.removeEventListener("pointermove", this.move);
    element.ownerDocument.removeEventListener("pointerup", this.up);
    element.releasePointerCapture?.(this.pointer);
    if (this.cursorStyle === "grab") element.style.cursor = "grab";
    this.contacts.clear();
    this.pointer = undefined;
    this.state = -1;
  }
  private up = (event: Event) => {
    const id = (event as Input).pointerId;
    if (this.contacts.delete(id)) {
      if (this.contacts.size) {
        if (this.pointer === id)
          this.pointer = this.contacts.keys().next().value;
        this.touchFrame(true);
        return;
      }
    } else if (id !== this.pointer) return;
    this.release();
    this.dispatchEvent({ type: "end" });
  };
}
