import { teapotGeometry } from "@fourjs/geometry";
import {
  reserve,
  segments as subdivisions,
} from "../../../three-primitive-surface.js";
import { GeneratedGeometry } from "./generated.js";

type Parameters = {
  size: number;
  segments: number;
  bottom: boolean;
  lid: boolean;
  body: boolean;
  fitLid: boolean;
  blinn: boolean;
};

/** Tessellate the Utah teapot patches with analytic normals and selectable components. */
export class TeapotGeometry extends GeneratedGeometry<Parameters> {
  constructor(
    size = 50,
    segments = 10,
    bottom = true,
    lid = true,
    body = true,
    fitLid = true,
    blinn = true,
  ) {
    const n = subdivisions({ segments }, "segments", 10, 2);
    reserve(32 * (n + 1) ** 2);
    const params = { size, segments: n, bottom, lid, body, fitLid, blinn };
    super(teapotGeometry(params), "TeapotGeometry", params);
  }
}
