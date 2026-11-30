import { invalidVrml, vrmlNumbers, type VrmlNode } from "./vrml-fields.js";
import type { ModelBudget } from "./model-package.js";

/** Express the regular XZ grid as per-cell quads for the indexed face attribute decoder. */
export function vrmlGridFaces(grid: VrmlNode, budget: ModelBudget): VrmlNode {
  const nx = vrmlNumbers(grid, "xDimension", 1, [0])[0],
    nz = vrmlNumbers(grid, "zDimension", 1, [0])[0];
  const dx = vrmlNumbers(grid, "xSpacing", 1, [1])[0],
    dz = vrmlNumbers(grid, "zSpacing", 1, [1])[0];
  const height = vrmlNumbers(grid, "height");
  if (
    !Number.isSafeInteger(nx) ||
    !Number.isSafeInteger(nz) ||
    nx < 0 ||
    nz < 0 ||
    dx <= 0 ||
    dz <= 0 ||
    height.length !== nx * nz
  )
    invalidVrml(
      "Invalid VRML ElevationGrid dimensions, spacing or height count.",
    );
  const cells = Math.max(0, nx - 1) * Math.max(0, nz - 1);
  budget.take(nx * nz * 40 + cells * 40);
  const points: number[] = [],
    uvs: number[] = [],
    ids: number[] = [];
  for (let z = 0; nx > 0 && z < nz; z++)
    for (let x = 0; x < nx; x++) {
      const px = Math.fround(x * dx),
        pz = Math.fround(z * dz);
      if (!Number.isFinite(px) || !Number.isFinite(pz))
        invalidVrml("VRML grid coordinate overflow.");
      points.push(px, height[z * nx + x], pz);
      uvs.push(x / Math.max(1, nx - 1), z / Math.max(1, nz - 1));
      if (z + 1 < nz && x + 1 < nx) {
        const a = x + z * nx;
        ids.push(a, a + nx, a + nx + 1, a + 1, -1);
      }
    }
  const fields = new Map(grid.fields);
  fields.set("coord", {
    kind: "Coordinate",
    name: "",
    fields: new Map([["point", points]]),
  });
  fields.set("coordIndex", ids);
  if (!fields.get("texCoord"))
    fields.set("texCoord", {
      kind: "TextureCoordinate",
      name: "",
      fields: new Map([["point", uvs]]),
    });
  return { kind: "IndexedFaceSet", name: grid.name, fields };
}
