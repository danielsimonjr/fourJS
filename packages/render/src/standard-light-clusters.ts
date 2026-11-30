import { Matrix4, Vector3 } from "@fourjs/math";
import { SpotLight, type PunctualLight, type Viewport } from "@fourjs/scene";
import { assignClusteredLights } from "./clustered-lights.js";

/** Per-view grid dimensions and maximum overflow lights affecting one cell. */
export interface StandardLightClusterOptions {
  columns?: number;
  rows?: number;
  slices?: number;
  capacity?: number;
}

/** Packs forward-overflow lights, view transforms and variable-length cluster
 * lists in RGBA32F words, shared by the native Standard shading pipelines.
 * A view header points to its projection and lists. Each light occupies four
 * words (position/profile, weighted RGB, cone axis and range/cone parameters). */
export function packStandardLightClusters(
  lights: readonly PunctualLight[],
  views: readonly Viewport[],
  options: StandardLightClusterOptions = {},
): Float32Array {
  if (!lights.length || !views.length) return new Float32Array(4);
  const { columns = 8, rows = 4, slices = 8, capacity = 64 } = options;
  const data = Array<number>((1 + views.length) * 4).fill(0);
  data[0] = views.length;
  const vector = new Vector3();
  for (const light of lights) {
    const p = light.getWorldPosition(vector);
    data.push(
      p.x,
      p.y,
      p.z,
      light.decay === undefined ? 0 : light.decay + 1,
      ...light.color.map((c) => c * light.intensity),
      0,
    );
    if (light instanceof SpotLight) {
      const axis = light.getWorldDirection(vector),
        outer = Math.cos(light.outerConeAngle);
      data.push(
        axis.x,
        axis.y,
        axis.z,
        0,
        light.range,
        outer,
        1 / Math.max(Math.cos(light.innerConeAngle) - outer, 1e-6),
        1,
      );
    } else data.push(0, 0, 0, 0, light.range, 0, 0, 0);
  }
  for (const [i, { camera, layerMask }] of views.entries()) {
    const mask = layerMask ?? camera.layers;
    const ids = lights
      .map((_, index) => index)
      .filter((index) => (lights[index].layers & mask) !== 0);
    if (!ids.length) continue;
    // A camera with no finite positive depth interval still sees unbounded lights.
    // Use one conservative cell when its logarithmic partition is undefined.
    const partitioned =
      camera.near > 0 &&
      Number.isFinite(camera.far) &&
      camera.far > camera.near;
    const cells = partitioned
      ? assignClusteredLights(
          ids.map((id) => lights[id]),
          camera,
          columns,
          rows,
          slices,
          capacity,
        )
      : [ids.slice(0, capacity).map((_, j) => j)];
    if (!partitioned) camera.updateViewMatrix();
    const at = data.length / 4;
    data[4 * (1 + i)] = at;
    const m = camera.viewMatrix.elements;
    data.push(
      partitioned ? columns : 1,
      partitioned ? rows : 1,
      partitioned ? slices : 1,
      at + 7,
      -m[2],
      -m[6],
      -m[10],
      -m[14],
    );
    data.push(
      ...new Matrix4().copy(camera.projectionMatrix).multiply(camera.viewMatrix)
        .elements,
    );
    data.push(
      partitioned ? 1 / camera.near : 1,
      partitioned ? 1 / Math.log(camera.far / camera.near) : 0,
      0,
      0,
    );
    const header = data.length;
    data.length += cells.length * 4;
    for (const [index, cell] of cells.entries()) {
      const address = header + index * 4;
      data[address] = data.length;
      data[address + 1] = cell.length;
      data[address + 2] = data[address + 3] = 0;
      for (const id of cell) data.push(1 + views.length + 4 * ids[id]);
    }
    while (data.length % 4 !== 0) data.push(0);
    if (data.length > 16777216)
      throw new RangeError(
        "Clustered PBR light data exceeds exact float addressing.",
      );
  }
  return Float32Array.from(data);
}
