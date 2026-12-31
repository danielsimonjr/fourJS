import {
  Line2NodeMaterial,
  type Line2NodeMaterialParameters,
} from "../../wide-line-material.js";

/** The typed wide-line parameters shared by WebGL and WebGPU. */
export type LineMaterialParameters = Line2NodeMaterialParameters;

/** Wide-line surface using screen pixels by default, or world diameter when requested. */
export class LineMaterial extends Line2NodeMaterial {
  readonly isLineMaterial = true;
  override readonly type = "LineMaterial";
}
