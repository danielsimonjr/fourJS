import { boxLineGeometry } from "@fourjs/geometry";
import { reserve, segments } from "../../../three-primitive-surface.js";
import { GeneratedGeometry } from "./generated.js";

type Parameters = {
  width: number;
  height: number;
  depth: number;
  widthSegments: number;
  heightSegments: number;
  depthSegments: number;
};

/** Centered box grid for LineSegments. Shared box edges are emitted once. */
export class BoxLineGeometry extends GeneratedGeometry<Parameters> {
  constructor(
    width = 1,
    height = 1,
    depth = 1,
    widthSegments = 1,
    heightSegments = 1,
    depthSegments = 1,
  ) {
    const params = {
      width,
      height,
      depth,
      widthSegments,
      heightSegments,
      depthSegments,
    };
    params.widthSegments = segments(params, "widthSegments", 1);
    params.heightSegments = segments(params, "heightSegments", 1);
    params.depthSegments = segments(params, "depthSegments", 1);
    reserve(
      8 * (params.widthSegments + params.heightSegments + params.depthSegments),
    );
    super(boxLineGeometry(params), "BoxLineGeometry", params);
  }
}
