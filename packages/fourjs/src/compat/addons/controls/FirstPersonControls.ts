import { FirstPersonControls as NativeFirstPerson } from "@fourjs/input";
import type { Camera } from "../../cameras.js";
import { Vector3 } from "../../math.js";
import {
  forward,
  NavigationControls,
  type NavigationElement,
} from "./navigation.js";

/** Yaw-relative walking, damped press-relative steering and one- or two-finger travel. */
export class FirstPersonControls extends NavigationControls<
  Camera,
  NativeFirstPerson
> {
  declare movementSpeed: number;
  declare lookSpeed: number;
  declare dampingFactor: number;
  declare lookVertical: boolean;
  declare autoForward: boolean;
  declare heightSpeed: boolean;
  declare heightMin: number;
  declare heightMax: number;
  declare heightCoef: number;
  declare constrainVertical: boolean;
  declare verticalMin: number;
  declare verticalMax: number;
  viewHalfX = 0;
  viewHalfY = 0;

  constructor(object: Camera, domElement: NavigationElement | null = null) {
    super(object, new NativeFirstPerson(object.native));
    forward(
      this,
      this.driver,
      "movementSpeed",
      "lookSpeed",
      "dampingFactor",
      "lookVertical",
      "autoForward",
      "heightSpeed",
      "heightMin",
      "heightMax",
      "heightCoef",
      "constrainVertical",
      "verticalMin",
      "verticalMax",
    );
    if (domElement) this.connect(domElement);
  }
  get mouseDragOn() {
    return this.driver.mouseDragOn;
  }
  override connect(element: NavigationElement) {
    super.connect(element);
    this.handleResize();
  }
  /** Refresh the viewport midpoint in CSS pixels. Steering remains relative to the press. */
  handleResize() {
    const bounds = this.domElement?.getBoundingClientRect();
    this.viewHalfX = (bounds?.width ?? 0) / 2;
    this.viewHalfY = (bounds?.height ?? 0) / 2;
  }
  /** Aim the camera and synchronize subsequent movement to this direction. */
  lookAt(point: Vector3): this;
  lookAt(x: number, y: number, z: number): this;
  lookAt(point: Vector3 | number, y?: number, z?: number) {
    this.driver.lookAt(
      typeof point === "number" ? new Vector3(point, y, z) : point,
    );
    return this;
  }
}
