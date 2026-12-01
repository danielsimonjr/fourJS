/** Emit the cellular feature search for MaterialX noise graphs, using the shared lattice hashes. */
export function materialXWorleySource(gpu: boolean): string {
  const vec = gpu ? "vec3f" : "vec3";
  const integer = gpu ? "i32" : "int";
  const scalar = gpu ? "f32" : "float";
  const variable = (type: string, name: string) =>
    gpu ? "var " + name : type + " " + name;
  const loop = (axis: string) =>
    "for (" +
    variable(integer, axis) +
    " = -1; " +
    axis +
    " <= 1; " +
    axis +
    "++)";
  const signature = gpu
    ? "fn mxWorley(p: vec3f, planar: bool, jitter: f32, style: i32, metric: i32, width: i32) -> vec3f"
    : "vec3 mxWorley(vec3 p, bool planar, float jitter, int style, int metric, int width)";
  return `${signature} {
    ${variable(vec, "origin")} = floor(p);
    ${variable(vec, "localPosition")} = p - origin;
    ${variable(vec, "nearest")} = ${vec}(1e6);
    ${variable(vec, "winner")} = ${vec}(0.0);
    ${loop("x")} {
      ${loop("y")} {
        ${loop("z")} {
          if (planar && z != 0) { continue; }
          ${variable(vec, "cell")} = ${vec}(${scalar}(x), ${scalar}(y), ${scalar}(z));
          ${variable(vec, "offset")} = (mxCell3(origin + cell, planar) - 0.5) * jitter + 0.5;
          ${variable(vec, "delta")} = cell + offset - localPosition;
          if (planar) { delta.z = 0.0; }
          ${variable(scalar, "distanceValue")} = dot(delta, delta);
          if (width != 1 && metric == 2) {
            ${variable(vec, "d")} = abs(delta);
            distanceValue = d.x + d.y + d.z;
          } else if (width != 1 && metric == 3) {
            ${variable(vec, "d")} = abs(delta);
            distanceValue = max(d.x, max(d.y, d.z));
          }
          if (distanceValue < nearest.x) {
            winner = delta;
            nearest = ${vec}(distanceValue, nearest.x, nearest.y);
          } else if (distanceValue < nearest.y) {
            nearest = ${vec}(nearest.x, distanceValue, nearest.y);
          } else if (distanceValue < nearest.z) {
            nearest.z = distanceValue;
          }
        }
      }
    }
    if (style == 1) {
      if (width == 1) { return ${vec}(mxCell1(winner + p, planar)); }
      return mxCell3(winner + p, planar);
    }
    if (width == 1 || metric == 0) { return sqrt(nearest); }
    return nearest;
  }`;
}
