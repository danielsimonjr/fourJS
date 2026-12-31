import { FlyControls as NativeFly } from "@fourjs/input";
import type { Object3D } from "../../object3d.js";
import {
  forward,
  NavigationControls,
  type NavigationElement,
} from "./navigation.js";

/** Object-local flight with keyboard roll and continuous or drag-only pointer steering. */
export class FlyControls extends NavigationControls<Object3D, NativeFly> {
  declare movementSpeed: number;
  declare rollSpeed: number;
  declare dragToLook: boolean;
  declare autoForward: boolean;

  constructor(object: Object3D, domElement: NavigationElement | null = null) {
    super(object, new NativeFly(object.native));
    forward(
      this,
      this.driver,
      "movementSpeed",
      "rollSpeed",
      "dragToLook",
      "autoForward",
    );
    this.driver.on("change", () => this.dispatchEvent({ type: "change" }));
    if (domElement) this.connect(domElement);
  }
}
