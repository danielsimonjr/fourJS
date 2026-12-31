import { BufferAttribute, type BufferGeometry } from "../../../geometry.js";
import {
  dFdx,
  dFdy,
  normalize,
  vec3,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/**
 * Tags every vertex of a geometry with a numeric `partId` attribute so merged
 * procedural city meshes can route surface zones to distinct material regions.
 */
export function part<G extends BufferGeometry>(geometry: G, id: number): G {
  const position = geometry.getAttribute("position");
  const count = position ? position.count : 0;
  const ids = new Float32Array(count);
  ids.fill(id);
  geometry.setAttribute("partId", new BufferAttribute(ids, 1));
  return geometry;
}

/**
 * Builds a typed tangent-space bump-normal node from a scalar height expression
 * using screen-space derivatives in the fourJS TSL graph.
 */
export function bumpNormal(height: TslInput, strength = 1): TslNode {
  const dx = dFdx(height).mul(-strength);
  const dy = dFdy(height).mul(-strength);
  return normalize(vec3(dx, dy, 1));
}
