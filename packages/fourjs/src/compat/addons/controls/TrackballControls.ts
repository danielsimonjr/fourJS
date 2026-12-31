import { TrackballControls as Driver } from "../../../trackball-controls.js";
import type { MapControlSurface } from "../../../map-controls.js";
import { MOUSE } from "../../constants.js";
import { BallControls, type GestureElement, type Lens } from "./gestures.js";
import { forward } from "./navigation.js";

const actions = ["rotate", "zoom", "pan"] as const;
function action(value: number | null) {
  return value === null ? null : (actions[value] ?? null);
}

/** Orbit freely with a rotating up axis. Call update once per frame to apply input and damping. */
export class TrackballControls extends BallControls<[string, string, string]> {
  declare staticMoving: boolean;
  declare dynamicDampingFactor: number;
  declare noZoom: boolean;
  declare noRotate: boolean;
  declare noPan: boolean;
  declare rotateSpeed: number;
  declare zoomSpeed: number;
  declare panSpeed: number;
  declare minDistance: number;
  declare maxDistance: number;
  declare minZoom: number;
  declare maxZoom: number;
  declare multiTouchRoll: boolean;
  declare rollSpeed: number;
  readonly screen = { left: 0, top: 0, width: 0, height: 0 };
  readonly #driver: Driver;
  readonly #initial;
  constructor(object: Lens, element: GestureElement | null = null) {
    super(object);
    this.#initial = {
      position: object.position.clone(),
      up: object.up.clone(),
      zoom: object.zoom,
    };
    this.#driver = new Driver(object.native);
    forward(
      this,
      this.#driver,
      "enabled",
      "keys",
      "noRotate",
      "noPan",
      "noZoom",
      "staticMoving",
      "dynamicDampingFactor",
      "rotateSpeed",
      "zoomSpeed",
      "panSpeed",
      "minDistance",
      "maxDistance",
      "minZoom",
      "maxZoom",
      "multiTouchRoll",
      "rollSpeed",
    );
    this.mouseButtons = {
      LEFT: MOUSE.ROTATE,
      MIDDLE: MOUSE.DOLLY,
      RIGHT: MOUSE.PAN,
    };
    if (element) this.connect(element);
    this.update();
  }
  protected override attach(surface: MapControlSurface, keyboard: EventTarget) {
    this.#driver.connect(surface, keyboard);
    this.handleResize();
  }
  protected override detach() {
    this.#driver.disconnect();
  }
  protected override prepare() {
    this.#driver.mouseButtons = [
      action(this.mouseButtons.LEFT),
      action(this.mouseButtons.MIDDLE),
      action(this.mouseButtons.RIGHT),
    ];
  }
  protected override moved() {}
  protected override wheelEnabled() {
    return !this.noZoom;
  }
  /** Read viewport layout in CSS pixels. Gestures reread it when handling input. */
  handleResize() {
    if (!this.domElement) return;
    const { left, top, width, height } =
      this.domElement.getBoundingClientRect();
    Object.assign(this.screen, { left, top, width, height });
  }
  /** Clear accumulated motion and return to the original camera pose. */
  reset() {
    if (this.domElement) this.connect(this.domElement);
    this.target.set(0, 0, 0);
    this.object.position.copy(this.#initial.position);
    this.object.up.copy(this.#initial.up);
    this.object.zoom = this.#initial.zoom;
    this.object.lookAt(this.target);
    this.object.updateProjectionMatrix();
    this.changed(true);
  }
  override update() {
    if (!this.enabled) return;
    const driver = this.#driver;
    if (!(this.dynamicDampingFactor >= 0 && this.dynamicDampingFactor <= 1))
      throw new RangeError("Damping must be between zero and one.");
    driver.target.copy(this.target);
    driver.up.copy(this.object.up);
    driver.update();
    this.target.copy(driver.target);
    this.object.up.copy(driver.up);
    this.state = driver.action ? actions.indexOf(driver.action) : -1;
    this.changed();
  }
}
