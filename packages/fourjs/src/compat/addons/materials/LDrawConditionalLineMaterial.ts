import {
  MeshBasicMaterial,
  type MeshBasicMaterialParameters,
} from "../../basic.js";

/**
 * Material for LDraw conditional control-point edge lines. It is a plain basic
 * material: it draws every segment and does not test the control points.
 */
export class LDrawConditionalLineMaterial extends MeshBasicMaterial {
  static readonly type = "LDrawConditionalLineMaterial";
  readonly isLDrawConditionalLineMaterial = true;

  constructor(parameters: MeshBasicMaterialParameters = {}) {
    super(parameters);
  }
}
