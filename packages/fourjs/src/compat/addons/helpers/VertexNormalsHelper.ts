import type { ColorRepresentation } from "../../basic.js";
import { VertexGuide, type VertexSource } from "./vertex-guide.js";

/** Inspect transformed vertex normals with constant-length world-space segments. */
export class VertexNormalsHelper extends VertexGuide {
  override type = "VertexNormalsHelper";
  readonly isVertexNormalsHelper = true;
  constructor(
    object: VertexSource,
    size = 1,
    color: ColorRepresentation = 0xff0000,
  ) {
    super(object, size, color, "normal");
  }
}
