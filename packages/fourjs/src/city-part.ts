import {
  BufferAttribute,
  type BufferGeometry,
  mergeGeometries,
  mergeVertices,
  transformGeometry,
} from "@fourjs/geometry";
import { Matrix4, type Quaternion } from "@fourjs/math";
import { parseObjectGeometry } from "./three-primitive.js";

/** Internal geometry accumulator for the component parts of a street-furniture model. */
export class CityPart {
  constructor(public geometry: BufferGeometry) {}
  private transform(matrix: Matrix4): this {
    const previous = this.geometry;
    try {
      this.geometry = transformGeometry(previous, matrix);
    } finally {
      previous.dispose();
    }
    return this;
  }
  translate(x: number, y: number, z: number): this {
    return this.transform(new Matrix4().makeTranslation(x, y, z));
  }
  rotateX(angle: number): this {
    return this.transform(new Matrix4().makeRotationX(angle));
  }
  rotateY(angle: number): this {
    return this.transform(new Matrix4().makeRotationY(angle));
  }
  rotateZ(angle: number): this {
    return this.transform(new Matrix4().makeRotationZ(angle));
  }
  scale(x: number, y: number, z: number): this {
    return this.transform(new Matrix4().makeScale(x, y, z));
  }
  applyQuaternion(q: Quaternion): this {
    return this.transform(new Matrix4().makeRotationFromQuaternion(q));
  }
}

/** Builds a native primitive with the indexed r187 surface layout. */
export const cityPrimitive = {
  box: (width: number, height: number, depth: number) =>
    new CityPart(
      parseObjectGeometry({ type: "BoxGeometry", width, height, depth })
        .geometry,
    ),
  cylinder: (
    radiusTop: number,
    radiusBottom: number,
    height: number,
    radialSegments: number,
    heightSegments = 1,
    openEnded = false,
  ) =>
    new CityPart(
      parseObjectGeometry({
        type: "CylinderGeometry",
        radiusTop,
        radiusBottom,
        height,
        radialSegments,
        heightSegments,
        openEnded,
      }).geometry,
    ),
  sphere: (
    radius: number,
    widthSegments: number,
    heightSegments: number,
    phiStart = 0,
    phiLength = Math.PI * 2,
    thetaStart = 0,
    thetaLength = Math.PI,
  ) =>
    new CityPart(
      parseObjectGeometry({
        type: "SphereGeometry",
        radius,
        widthSegments,
        heightSegments,
        phiStart,
        phiLength,
        thetaStart,
        thetaLength,
      }).geometry,
    ),
  ico: (radius: number, detail: number) =>
    new CityPart(
      parseObjectGeometry({ type: "IcosahedronGeometry", radius, detail })
        .geometry,
    ),
};
/** Sets the numeric surface material region before merging. */
export function part(source: CityPart, id: number): CityPart {
  if (!source.geometry.indices) {
    const previous = source.geometry;
    source.geometry = mergeVertices(previous);
    previous.dispose();
  }
  source.geometry.setAttribute(
    "partId",
    new BufferAttribute(
      new Float32Array(source.geometry.vertexCount).fill(id),
      1,
    ),
  );
  return source;
}
/** Merges and releases the source components while preserving their material region stream. */
export function mergeCityParts(sources: CityPart[]): CityPart {
  const originals = sources.map((p) => p.geometry);
  try {
    const result = mergeGeometries(originals);
    if (originals[0].getAttribute("partId")) {
      let offset = 0;
      const ids = new Float32Array(result.vertexCount);
      for (const g of originals) {
        ids.set(g.getAttribute("partId")!.array, offset);
        offset += g.vertexCount;
      }
      result.setAttribute("partId", new BufferAttribute(ids, 1));
    }
    return new CityPart(result);
  } finally {
    for (const g of originals) g.dispose();
  }
}
