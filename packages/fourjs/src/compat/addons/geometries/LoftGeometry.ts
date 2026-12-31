import { loftGeometry, type Point3D, type LoftOptions } from "@fourjs/geometry";
import { reserve } from "../../../three-primitive-surface.js";
import { GeneratedGeometry } from "./generated.js";

type Sections = readonly (readonly Point3D[])[];
/** Control profile closure and caps at the ends of a loft. */
export type LoftGeometryOptions = LoftOptions;

/** Join corresponding points on 3D profiles, optionally capping either end. */
export class LoftGeometry extends GeneratedGeometry<{
  sections: Sections;
  options: LoftOptions;
}> {
  constructor(sections: Sections = [], options: LoftOptions = {}) {
    const width = sections[0]?.length ?? 0;
    const caps = Number(!!options.capStart) + Number(!!options.capEnd);
    if (caps && width > 4096)
      throw new RangeError("Loft caps support up to 4,096 points per section.");
    reserve(
      sections.length * (width + Number(options.closed !== false)) +
        caps * width,
    );
    super(
      sections.length ? loftGeometry(sections, options) : undefined,
      "LoftGeometry",
      { sections, options: { ...options } },
    );
  }
}
