import type { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { BufferGeometry } from "../../geometry.js";

/** Store editable draw streams in JSON. A callback, font or source mesh cannot be restored as a primitive. */
export function bakedJSON(source: BufferGeometry) {
  const baked = new BufferGeometry().copy(source);
  baked.uuid = source.uuid;
  try {
    return baked.toJSON();
  } finally {
    baked.dispose();
  }
}

/** Add-on surfaces retain typed construction parameters locally, independently of serialized vertices. */
export abstract class GeneratedGeometry<
  P extends Record<string, unknown>,
> extends BufferGeometry {
  declare parameters: P;
  protected constructor(
    source: NativeGeometry | undefined,
    type: string,
    parameters: P,
  ) {
    super(source);
    this.type = type;
    this.parameters = parameters;
  }
  override toJSON() {
    return bakedJSON(this);
  }
}
