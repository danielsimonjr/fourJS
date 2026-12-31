import type { ColorRepresentation } from "../../basic.js";
import { VertexGuide, type VertexSource } from "./vertex-guide.js";

/** Inspect transformed vertex tangents with constant-length world-space segments. */
export class VertexTangentsHelper extends VertexGuide {
  override type = "VertexTangentsHelper";
  readonly isVertexTangentsHelper = true;
  constructor(
    object: VertexSource,
    size = 1,
    color: ColorRepresentation = 0x00ffff,
  ) {
    super(object, size, color, "tangent");
  }
}
