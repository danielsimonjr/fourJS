import { Matrix3, Matrix4, Vector2, Vector3 } from "@fourjs/math";
import type { BufferAttribute } from "./buffer-attribute.js";
/** Writes leading components of a vertex/instance element in shader-space units. */
export function setAttributeElement(
  attribute: BufferAttribute,
  index: number,
  ...values: number[]
): BufferAttribute {
  if (!values.length || values.length > attribute.itemSize)
    throw new RangeError(
      "Attribute element width exceeds the stream declaration.",
    );
  for (let k = 0; k < values.length; k++)
    attribute.setComponent(index, k, values[k]);
  return attribute;
}
/** Copies raw stored components between equally wide elements, preserving encoded values and overlapping storage. */
export function copyAttributeElement(
  target: BufferAttribute,
  to: number,
  source: BufferAttribute,
  from: number,
): BufferAttribute {
  if (
    target.itemSize !== source.itemSize ||
    !Number.isSafeInteger(to) ||
    to < 0 ||
    to >= target.count ||
    !Number.isSafeInteger(from) ||
    from < 0 ||
    from >= source.count
  )
    throw new RangeError(
      "Attribute copy requires matching widths and valid element indices.",
    );
  const w = source.itemSize;
  target.array.set(source.array.subarray(from * w, (from + 1) * w), to * w);
  target.markDirty();
  return target;
}
/** Applies position, normal or direction transforms to packed or normalized streams in place. Components after XYZ are preserved. */
export function transformAttribute(
  attribute: BufferAttribute,
  matrix: Matrix3 | Matrix4,
  mode: "point" | "normal" | "direction" = "point",
): BufferAttribute {
  const m3 = matrix instanceof Matrix3;
  if (mode !== "point" && mode !== "normal" && mode !== "direction")
    throw new RangeError("Unknown attribute transform.");
  if (
    (mode === "normal" && !m3) ||
    (mode === "direction" && m3) ||
    (attribute.itemSize < 3 &&
      !(attribute.itemSize === 2 && m3 && mode === "point"))
  )
    throw new RangeError(
      "Attribute transform requires a compatible matrix and component count.",
    );
  const v = new Vector3(),
    uv = new Vector2();
  for (let i = 0; i < attribute.count; i++) {
    if (attribute.itemSize === 2) {
      uv.set(attribute.getX(i), attribute.getY(i)).applyMatrix3(
        matrix as Matrix3,
      );
      setAttributeElement(attribute, i, uv.x, uv.y);
      continue;
    }
    v.set(attribute.getX(i), attribute.getY(i), attribute.getZ(i));
    if (m3) {
      v.applyMatrix3(matrix);
      if (mode === "normal") v.normalize();
    } else if (mode === "direction") v.transformDirection(matrix).normalize();
    else v.applyMatrix4(matrix);
    setAttributeElement(attribute, i, v.x, v.y, v.z);
  }
  return attribute;
}

/** Publishes disjoint scalar-component edits to each renderer independently. A cache that misses a publication safely refreshes the whole stream. */
export function markAttributeRangesDirty(
  attribute: BufferAttribute,
  ranges: readonly { readonly start: number; readonly count: number }[],
): void {
  if (!ranges.length) return;
  const sorted = ranges
    .map(({ start, count }) => {
      if (
        !Number.isSafeInteger(start) ||
        start < 0 ||
        !Number.isSafeInteger(count) ||
        count < 1 ||
        start + count > attribute.array.length
      )
        throw new RangeError(
          "Attribute update range must name stored scalar components.",
        );
      return { start, count };
    })
    .sort((a, b) => a.start - b.start);
  const merged: typeof sorted = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last && range.start <= last.start + last.count)
      last.count = Math.max(last.count, range.start + range.count - last.start);
    else merged.push(range);
  }
  const prior = attribute.version;
  attribute.markDirty();
  const published = attribute.version;
  attribute.uploadRangesSince = (version) =>
    version === prior && attribute.version === published ? merged : undefined;
}
