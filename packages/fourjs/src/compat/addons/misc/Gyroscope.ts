import { Gyroscope as NativeGyroscope } from "@fourjs/scene";
import { Object3D } from "../../object3d.js";

/** Scene node whose world orientation stays decoupled from its parent hierarchy's rotation, backed by native {@link NativeGyroscope}. */
class CompatGyroscope extends Object3D {
  override type = "Gyroscope";
  declare readonly native: NativeGyroscope;

  constructor() {
    super(new NativeGyroscope());
  }
}

export { CompatGyroscope as Gyroscope };
