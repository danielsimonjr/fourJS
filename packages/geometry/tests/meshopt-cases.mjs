/**
 * Meshes for the recorded comparison with meshoptimizer. They use only exact
 * arithmetic and square roots, so every machine builds the same bytes.
 */

/** A linear congruential generator over 32 bits, scaled to 0..1. */
function generator(state) {
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** A sheet of cells in the unit square. */
function sheet(columns, rows, height = () => 0) {
  const positions = [],
    indices = [];
  for (let y = 0; y <= rows; y++)
    for (let x = 0; x <= columns; x++)
      positions.push(x / columns, y / rows, height());
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++) {
      const a = y * (columns + 1) + x,
        c = a + columns + 1;
      if ((x + y) % 2) indices.push(a, a + 1, c + 1, a, c + 1, c);
      else indices.push(a, a + 1, c, a + 1, c + 1, c);
    }
  return { positions, indices };
}

/** Gives the cells right of a column their own copies of its vertices in the first `length` rows. */
function cut({ positions, indices }, columns, column, length) {
  const result = { positions: [...positions], indices: [...indices] },
    base = positions.length / 3;
  for (let y = 0; y < length; y++) {
    const vertex = y * (columns + 1) + column;
    result.positions.push(...positions.slice(vertex * 3, vertex * 3 + 3));
  }
  indices.forEach((vertex, i) => {
    const cell = Math.floor(i / 6) % columns;
    if (cell >= column && vertex % (columns + 1) === column) {
      const row = Math.floor(vertex / (columns + 1));
      if (row < length) result.indices[i] = base + row;
    }
  });
  return result;
}

/** A sphere made of six square faces, so every cube edge is an attribute seam. */
function cubeSphere(cells) {
  const positions = [],
    indices = [],
    face = sheet(cells, cells);
  for (let axis = 0; axis < 3; axis++)
    for (const side of [1, -1]) {
      const base = positions.length / 3;
      for (let i = 0; i < face.positions.length; i += 3) {
        const u = (2 * face.positions[i] - 1) * side,
          v = 2 * face.positions[i + 1] - 1,
          length = Math.sqrt(1 + u * u + v * v),
          point = [side / length, u / length, v / length];
        for (let c = 0; c < 3; c++) positions.push(point[(c + 3 - axis) % 3]);
      }
      for (const vertex of face.indices) indices.push(base + vertex);
    }
  return { positions, indices };
}

/** Three sheets that meet in one line. The third one repeats its vertices. */
function book(cells) {
  const { positions, indices } = sheet(cells, cells),
    page = [...positions],
    pageIndices = [...indices],
    count = page.length / 3;
  for (const [x, z] of [
    [-1, 0],
    [0, 1],
  ])
    for (let i = 0; i < count; i++)
      positions.push(page[i * 3] * x, page[i * 3 + 1], page[i * 3] * z);
  for (const vertex of pageIndices)
    indices.push(vertex % (cells + 1) ? count + vertex : vertex);
  for (const vertex of pageIndices) indices.push(2 * count + vertex);
  return { positions, indices };
}

/** Adds tilted normals and stretched planar UVs. */
function mesh(name, { positions, indices }, random, scale = [1, 1, 1]) {
  const count = positions.length / 3,
    normals = new Float32Array(count * 3),
    uvs = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = positions.slice(i * 3),
      length = Math.sqrt(x * x + y * y + z * z) || 1;
    normals[i * 3] = x / length + random() * 0.2;
    normals[i * 3 + 1] = y / length + random() * 0.2;
    normals[i * 3 + 2] = z / length + random() * 0.2;
    uvs[i * 2] = x + z;
    uvs[i * 2 + 1] = 2 * y + random() * 0.1;
  }
  return {
    name,
    positions: Float32Array.from(positions, (value, i) => value * scale[i % 3]),
    normals,
    uvs,
    indices: Uint32Array.from(indices),
  };
}

export function meshoptCases() {
  const random = generator(187),
    integer = (limit) => Math.floor(random() * limit),
    height = () => random() * 0.2,
    open = sheet(12, 9, height),
    holes = sheet(11, 9, height),
    damaged = sheet(9, 8, height),
    soup = { positions: [], indices: [] };

  holes.indices = holes.indices.filter((_, i) => Math.floor(i / 6) % 13 !== 5);

  // Repeated, reversed and degenerate triangles.
  for (let i = 0; i < 6; i++) {
    const [a, b, c] = damaged.indices.slice(integer(144) * 3);
    damaged.indices.push(a, b, c, a, c, b, b, b, integer(90));
  }

  // Some coordinates are negative zero.
  for (let i = 0; i < 40 * 3; i++) soup.positions.push(integer(4) || -(i % 2));
  for (let i = 0; i < 90 * 3; i++) soup.indices.push(integer(40));

  return [
    mesh("sphere with seams", cubeSphere(5), random),
    mesh("open sheet", open, random),
    mesh("sheet with a seam", cut(sheet(10, 9, height), 10, 4, 10), random),
    mesh("sheet with holes", holes, random),
    mesh("repeated and degenerate triangles", damaged, random),
    mesh("three sheets on one line", book(6), random),
    mesh("triangle soup", soup, random),
    mesh("flat sheet", sheet(9, 9), random),
    mesh("subnormal sheet", open, random, [1e-41, 1e-41, 1e-41]),
    mesh("huge sheet", open, random, [3e38, 3e38, 3e38]),
    mesh("stretched sheet", open, random, [1e6, 1, 1e-3]),
    mesh("sheet with a short seam", cut(sheet(8, 9, height), 8, 3, 5), random),
  ];
}

/** The attribute sets and index budgets to compare for one mesh. */
export function meshoptRuns({ indices, normals, uvs }) {
  const runs = [];
  for (const [streams, weights] of [
    ["positions", []],
    ["normals", [0.25, 0.25, 0.25]],
    ["UVs", [0.5, 0.5]],
    ["normals and UVs", [0.25, 0.25, 0.25, 0.5, 0.5]],
  ]) {
    const attributes = new Float32Array((normals.length / 3) * weights.length);
    for (let i = 0; i < attributes.length; i++) {
      const vertex = Math.floor(i / weights.length),
        k = i % weights.length;
      if (weights.length === 2) attributes[i] = uvs[vertex * 2 + k];
      else
        attributes[i] =
          k < 3 ? normals[vertex * 3 + k] : uvs[vertex * 2 + k - 3];
    }
    for (const ratio of [0, 0.3, 0.7]) {
      const target = Math.max(3, Math.floor((indices.length * ratio) / 3) * 3);
      runs.push({
        label: `${streams} to ${target} indices`,
        attributes,
        weights,
        target,
      });
    }
  }
  return runs;
}
