/** Projects a simple polygon onto its strongest coordinate plane. Convex faces keep their fan. */
export function splitMeshPolygon(
  ids: number[],
  positions: Float32Array,
  emit: (face: number[]) => void,
  reserve: (bytes: number) => void,
  reject: (reason: string) => never,
  outputIds = ids,
) {
  const component = (i: number, k: number) =>
    positions[ids[i] * 3 + k] - positions[ids[0] * 3 + k];
  const normal = [0, 0, 0];
  for (let i = 1; i + 1 < ids.length; i++)
    for (let k = 0; k < 3; k++) {
      const u = (k + 1) % 3,
        v = (k + 2) % 3;
      normal[k] +=
        component(i, u) * component(i + 1, v) -
        component(i, v) * component(i + 1, u);
    }
  let axis = 0;
  for (let k = 1; k < 3; k++)
    if (Math.abs(normal[k]) > Math.abs(normal[axis])) axis = k;
  if (!normal[axis]) reject("Degenerate mesh polygon.");
  const x = (axis + 1) % 3,
    y = (axis + 2) % 3,
    sign = Math.sign(normal[axis]);
  const turn = (i: number, j: number, k: number) =>
    sign *
    ((component(j, x) - component(i, x)) * (component(k, y) - component(i, y)) -
      (component(j, y) - component(i, y)) *
        (component(k, x) - component(i, x)));
  if (
    ids.every(
      (_, i) => turn(i, (i + 1) % ids.length, (i + 2) % ids.length) >= 0,
    )
  ) {
    emit(outputIds);
    return;
  }
  if (ids.length > 512)
    reject("Concave mesh polygon exceeds the 512-vertex triangulation bound.");
  reserve(ids.length * 8 + (ids.length - 2) * 72);
  const ring = ids.map((_, i) => i);
  while (ring.length > 3) {
    let clipped = false;
    for (let j = 0; j < ring.length; j++) {
      const a = ring[(j + ring.length - 1) % ring.length],
        b = ring[j],
        c = ring[(j + 1) % ring.length];
      if (turn(a, b, c) <= 0) continue;
      if (
        ring.some(
          (p) =>
            p !== a &&
            p !== b &&
            p !== c &&
            turn(a, b, p) >= 0 &&
            turn(b, c, p) >= 0 &&
            turn(c, a, p) >= 0,
        )
      )
        continue;
      emit([outputIds[a], outputIds[b], outputIds[c]]);
      ring.splice(j, 1);
      clipped = true;
      break;
    }
    if (!clipped) reject("Invalid concave mesh polygon.");
  }
  emit(ring.map((i) => outputIds[i]));
}
