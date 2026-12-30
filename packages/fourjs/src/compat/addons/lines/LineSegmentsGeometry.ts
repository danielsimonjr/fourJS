import { Box3, type Matrix4, Sphere, Vector3 } from "../../math.js";
import {
  BufferGeometry,
  Float32BufferAttribute,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  WireframeGeometry,
} from "../../geometry.js";
import { requireReadableFields } from "../../gl-buffer-attribute.js";
import type { Object3D } from "../../object3d.js";

import { checkedLength, vertices, type Tuples } from "./line-data.js";

type Shape = Object3D & { geometry: BufferGeometry };

function checked(values: Tuples) {
  checkedLength(values, false);
  const data =
    values instanceof Float32Array ? values : new Float32Array(values);
  if (!data.every(Number.isFinite))
    throw new RangeError("Wide-line tuples must contain finite numbers.");
  return data;
}

/** One instanced ribbon per endpoint pair. The shared UV template covers the body and two caps. */
export class LineSegmentsGeometry extends InstancedBufferGeometry {
  readonly isLineSegmentsGeometry = true;
  override type = "LineSegmentsGeometry";
  boundingBox: Box3 | null = null;
  constructor() {
    super();
    const uv = [-1, -1, 1, -1, -1, 0, 1, 0, -1, 1, 1, 1, -1, 2, 1, 2];
    this.setAttribute(
      "position",
      new Float32BufferAttribute(
        [
          -1, -1, 0, 1, -1, 0, -1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0, -1, 2, 0,
          1, 2, 0,
        ],
        3,
      ),
    );
    this.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    this.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6, 6, 5, 7]);
    this.pairs(new Float32Array());
  }
  #fields(name: string, data: Float32Array, width: 1 | 3) {
    const stream = new InstancedInterleavedBuffer(data, 2 * width, 1);
    this.setAttribute(
      "instance" + name + "Start",
      new InterleavedBufferAttribute(stream, width, 0),
    );
    this.setAttribute(
      "instance" + name + "End",
      new InterleavedBufferAttribute(stream, width, width),
    );
  }
  /** Contiguous original centers for native picking and bounds, excluding the template vertices. */
  get endpoints() {
    const start = this.attributes["instanceStart"];
    const end = this.attributes["instanceEnd"];
    if (
      !(start instanceof InterleavedBufferAttribute) ||
      !(end instanceof InterleavedBufferAttribute) ||
      start.data !== end.data ||
      start.data.stride !== 6 ||
      start.offset !== 0 ||
      end.offset !== 3 ||
      start.itemSize !== 3 ||
      end.itemSize !== 3 ||
      !(start.array instanceof Float32Array)
    )
      throw new TypeError(
        "Expected paired instanceStart and instanceEnd. Use setPositions().",
      );
    return start.array;
  }
  protected pairs(data: Float32Array): this {
    const distances = pathLengths(data);
    const count = data.length / 6;
    this.#fields("", data, 3);
    this.#fields("Distance", distances, 1);
    if (this.attributes["instanceColorStart"]?.count !== count)
      this.#fields("Color", new Float32Array(data.length).fill(1), 3);
    this.instanceCount = count;
    this.computeBoundingBox();
    this.computeBoundingSphere();
    return this;
  }
  /** Set independent segments from XYZ pairs. */
  setPositions(values: Tuples): this {
    return this.pairs(checked(values));
  }
  /** Set linear RGB endpoints in the same order as the segments. */
  setColors(values: Tuples): this {
    if (values.length !== this.endpoints.length)
      throw new RangeError("Expected one color per line endpoint.");
    this.#fields("Color", checked(values), 3);
    return this;
  }
  /** Rebuild cumulative local distances after editing endpoint fields. */
  updateDistances() {
    this.#fields("Distance", pathLengths(this.endpoints), 1);
  }
  /** Transform endpoints in place and refresh the path lengths and local bounds. */
  applyMatrix4(matrix: Matrix4): this {
    const points = this.endpoints;
    const data = new Float32Array(points.length);
    const p = new Vector3();
    for (let i = 0; i < points.length; i += 3)
      p.fromArray(points, i).applyMatrix4(matrix).toArray(data, i);
    const distances = pathLengths(data);
    points.set(data);
    this.attributes["instanceStart"].needsUpdate = true;
    this.#fields("Distance", distances, 1);
    this.computeBoundingBox();
    this.computeBoundingSphere();
    return this;
  }
  computeBoundingBox() {
    const box = (this.boundingBox ??= new Box3());
    box.makeEmpty();
    const p = new Vector3(),
      data = this.endpoints;
    for (let i = 0; i < data.length; i += 3)
      box.expandByPoint(p.fromArray(data, i));
  }
  override computeBoundingSphere() {
    const sphere = (this.boundingSphere ??= new Sphere());
    if (!this.boundingBox) this.computeBoundingBox();
    this.boundingBox!.getCenter(sphere.center);
    const p = new Vector3(),
      data = this.endpoints;
    let max = 0;
    for (let i = 0; i < data.length; i += 3)
      max = Math.max(
        max,
        sphere.center.distanceToSquared(p.fromArray(data, i)),
      );
    sphere.radius = Math.sqrt(max);
  }
  fromEdgesGeometry(source: BufferGeometry) {
    return this.pairs(vertices(source));
  }
  fromWireframeGeometry(source: BufferGeometry) {
    return this.fromEdgesGeometry(source);
  }
  fromLineSegments(source: Shape) {
    return this.fromEdgesGeometry(source.geometry);
  }
  fromMesh(source: Shape) {
    return this.meshEdges(source.geometry);
  }
  protected meshEdges(source: BufferGeometry) {
    requireReadableFields(source);
    const geometry = new WireframeGeometry(source);
    try {
      return this.fromWireframeGeometry(geometry);
    } finally {
      geometry.dispose();
    }
  }
  override copy(source: LineSegmentsGeometry): this {
    super.copy(source);
    this.boundingBox = source.boundingBox?.clone() ?? null;
    return this;
  }
  /** The interleaved endpoint fields remain in the standard instanced buffer schema. */
  override toJSON() {
    return { ...super.toJSON(), type: this.type };
  }
}

function pathLengths(data: Float32Array) {
  checkedLength(data, false);
  const lengths = new Float32Array(data.length / 3);
  let distance = 0;
  for (let i = 0, j = 0; i < data.length; i += 6) {
    lengths[j++] = distance;
    distance += Math.hypot(
      data[i + 3] - data[i],
      data[i + 4] - data[i + 1],
      data[i + 5] - data[i + 2],
    );
    lengths[j++] = distance;
  }
  if (!Number.isFinite(Math.fround(distance)))
    throw new RangeError(
      "Expected finite wide-line positions and path length.",
    );
  return lengths;
}
