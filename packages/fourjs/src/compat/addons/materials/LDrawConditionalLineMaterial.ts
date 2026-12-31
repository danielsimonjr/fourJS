import {
  MeshBasicMaterial,
  type MeshBasicMaterialParameters,
} from "../../basic.js";

/** Material for LDraw conditional control-point edge lines. */
export class LDrawConditionalLineMaterial extends MeshBasicMaterial {
  static readonly type = "LDrawConditionalLineMaterial";
  readonly isLDrawConditionalLineMaterial = true;

  constructor(parameters: MeshBasicMaterialParameters = {}) {
    super(parameters);
  }
}
