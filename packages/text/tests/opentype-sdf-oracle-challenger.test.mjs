/**
 * Adversarial checks for #1529 (`createOutlineOracle` + moved per-texel atlas
 * gates). The PR's own gates live in `opentype-sdf-fixture-oracle.test.mjs`
 * and the browser fixture; this file is the challenger record.
 *
 * Naive `segmentDistance` / `pointIsInside` / `trueDistance` / `outlineCoverage`
 * below are copied verbatim from `main` at 55c083b33 (`opentype-sdf-expected.mjs`
 * as landed by #1521). They must not import the accelerated oracle.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  contourSegments,
  createOutlineOracle,
  decodeFontBytes,
  flattenCommands,
  GLYPH_CHARACTER,
  MSDF_RANGE,
  PIXELS_PER_EM,
} from "../../../tests/browser/fixtures/opentype-sdf-expected.mjs";
import {
  createOpenTypeMsdfAtlas,
  openTypeGlyphOutline,
} from "../src/opentype.js";

/** Unsigned distance from a point to one segment. (main, verbatim) */
function segmentDistance(px, py, segment) {
  const dx = segment.bx - segment.ax;
  const dy = segment.by - segment.ay;
  const span = dx * dx + dy * dy;
  const along =
    span === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((px - segment.ax) * dx + (py - segment.ay) * dy) / span),
        );
  return Math.hypot(
    px - (segment.ax + along * dx),
    py - (segment.ay + along * dy),
  );
}

/** Whether a point sits inside the closed contours, by nonzero winding. (main) */
function pointIsInside(px, py, segments) {
  let winding = 0;
  for (const segment of segments) {
    if (segment.ay <= py ? segment.by <= py : segment.by > py) continue;
    const cross =
      (segment.bx - segment.ax) * (py - segment.ay) -
      (segment.by - segment.ay) * (px - segment.ax);
    if (py < segment.by && cross > 0) winding += 1;
    else if (py >= segment.by && cross < 0) winding -= 1;
  }
  return winding !== 0;
}

/** Exact signed distance from a cell-space point to the flattened outline. (main) */
function trueDistance(px, py, segments) {
  let boundary = Infinity;
  for (const segment of segments) {
    boundary = Math.min(boundary, segmentDistance(px, py, segment));
  }
  return pointIsInside(px, py, segments) ? boundary : -boundary;
}

/** Exact fraction of the cell-space square the outline covers. (main) */
function outlineCoverage(x0, y0, x1, y1, segments) {
  const levels = [y0, y1];
  for (const segment of segments) {
    for (const height of [segment.ay, segment.by]) {
      if (height > y0 && height < y1) levels.push(height);
    }
  }
  levels.sort((a, b) => a - b);
  let area = 0;
  for (let level = 0; level + 1 < levels.length; level++) {
    const bottom = levels[level];
    const top = levels[level + 1];
    if (top === bottom) continue;
    const middle = (top + bottom) / 2;
    const crossings = [];
    for (const segment of segments) {
      const ay = segment.ay;
      const by = segment.by;
      if ((ay <= bottom && by <= bottom) || (ay >= top && by >= top)) continue;
      if (ay === by) continue;
      const at = (height) =>
        segment.ax + ((height - ay) * (segment.bx - segment.ax)) / (by - ay);
      crossings.push({ x: at(middle), direction: by > ay ? 1 : -1, at });
    }
    if (crossings.length < 2) continue;
    crossings.sort((a, b) => a.x - b.x);
    const spans = [];
    let winding = 0;
    let open = null;
    for (const crossing of crossings) {
      const before = winding !== 0;
      winding += crossing.direction;
      const after = winding !== 0;
      if (after && !before) open = crossing;
      else if (before && !after) spans.push([open, crossing]);
    }
    for (const [first, last] of spans) {
      const widthAt = (height) => {
        const left = Math.max(x0, Math.min(x1, first.at(height)));
        const right = Math.max(x0, Math.min(x1, last.at(height)));
        return Math.max(0, right - left);
      };
      area += ((widthAt(bottom) + widthAt(top)) / 2) * (top - bottom);
    }
  }
  return area;
}

const bytes = decodeFontBytes();
const fixtureCache = new Map();

function fixtureGlyph(character) {
  const hit = fixtureCache.get(character);
  if (hit) return hit;
  const outline = openTypeGlyphOutline(bytes, character);
  const atlas = createOpenTypeMsdfAtlas(bytes, {
    characters: character,
    pixelsPerEm: PIXELS_PER_EM,
    distanceRange: MSDF_RANGE,
  });
  const cell = atlas.glyphs.get(character);
  const contours = flattenCommands(
    outline.commands,
    PIXELS_PER_EM / outline.unitsPerEm,
    atlas.descent,
  );
  const segments = contourSegments(contours);
  const oracle = createOutlineOracle(segments, cell.width, cell.height);
  const ready = { atlas, cell, contours, segments, oracle };
  fixtureCache.set(character, ready);
  return ready;
}

function collectAdversarialPoints(segments, width, height) {
  const points = [];
  // Full texel-centre grid lives in opentype-sdf-fixture-oracle.test.mjs.
  for (let y = 0; y < height; y += 4) {
    for (let x = 0; x < width; x += 4) points.push([x + 0.5, y + 0.5, "texel"]);
  }
  const seen = new Set();
  for (const segment of segments) {
    const keys = [
      [segment.ax, segment.ay, "endpoint-a"],
      [segment.bx, segment.by, "endpoint-b"],
    ];
    for (const [x, y, kind] of keys) {
      const id = `${x},${y}`;
      if (seen.has(id)) continue;
      seen.add(id);
      if (seen.size % 16 !== 1) continue;
      points.push([x, y, kind]);
      points.push([x + 1e-9, y, "near-end"]);
    }
  }
  for (let i = 0; i < segments.length; i += 64) {
    const segment = segments[i];
    points.push([
      (segment.ax + segment.bx) / 2,
      (segment.ay + segment.by) / 2,
      "mid",
    ]);
  }
  for (let i = 0; i <= width; i += 4) {
    points.push([i, 0, "border"]);
    points.push([i, height, "border"]);
    points.push([0, i, "border"]);
    points.push([width, i, "border"]);
    points.push([i + 1e-12, 4, "cell-border"]);
  }
  points.push([-1, -1, "outside"]);
  points.push([-0.5, height / 2, "outside"]);
  points.push([width + 5, height + 5, "outside"]);
  points.push([1e6, 1e6, "outside"]);
  points.push([-100, 20, "outside"]);
  points.push([20, -100, "outside"]);
  points.push([width + 0.5, -80.24, "outside"]);
  points.push([65.76238161511719, -80.23995099286549, "cull-repro"]);
  let seed = 1;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  for (let i = 0; i < 200; i++) {
    points.push([
      rnd() * width * 3 - width,
      rnd() * height * 3 - height,
      "random",
    ]);
  }
  return points;
}

function compareSigned(oracle, segments, points) {
  const failures = [];
  for (const [px, py, kind] of points) {
    let accelerated;
    try {
      accelerated = oracle.signedDistance(px, py);
    } catch (error) {
      failures.push({
        kind,
        px,
        py,
        error: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    const naive = trueDistance(px, py, segments);
    if (accelerated !== naive) {
      failures.push({
        kind,
        px,
        py,
        accelerated,
        naive,
        delta: accelerated - naive,
      });
    }
  }
  return failures;
}

function closedRect(x0, y0, x1, y1) {
  return [
    { ax: x0, ay: y0, bx: x1, by: y0 },
    { ax: x1, ay: y0, bx: x1, by: y1 },
    { ax: x1, ay: y1, bx: x0, by: y1 },
    { ax: x0, ay: y1, bx: x0, by: y0 },
  ];
}

function inGrid(points, width, height) {
  return points.filter(
    ([px, py]) => px >= 0 && py >= 0 && px <= width && py <= height,
  );
}

describe("createOutlineOracle vs naive main outline (challenger)", () => {
  it("matches naive trueDistance on B-cell lattice samples and in-grid endpoints", () => {
    const { cell, segments, oracle } = fixtureGlyph(GLYPH_CHARACTER);
    const points = collectAdversarialPoints(segments, cell.width, cell.height);
    const failures = compareSigned(
      oracle,
      segments,
      inGrid(points, cell.width, cell.height),
    );
    expect(failures).toEqual([]);
  });

  it("matches naïve trueDistance on B outside the cell grid (culling and scanline buckets)", () => {
    const { cell, segments, oracle } = fixtureGlyph(GLYPH_CHARACTER);
    const points = collectAdversarialPoints(
      segments,
      cell.width,
      cell.height,
    ).filter(
      ([px, py]) => px < 0 || py < 0 || px > cell.width || py > cell.height,
    );
    const failures = compareSigned(oracle, segments, points);
    expect(
      failures.slice(0, 8),
      "out-of-grid signedDistance must not throw or cull the nearest segment",
    ).toEqual([]);
    expect(failures).toHaveLength(0);
  });

  it("matches naïve trueDistance on O (counter/hole) cell texels and in-grid endpoints", () => {
    const { cell, segments, oracle } = fixtureGlyph("O");
    const points = collectAdversarialPoints(segments, cell.width, cell.height);
    const failures = compareSigned(
      oracle,
      segments,
      inGrid(points, cell.width, cell.height),
    );
    expect(failures).toEqual([]);
  });

  it("matches naïve trueDistance on O outside the cell grid", () => {
    const { cell, segments, oracle } = fixtureGlyph("O");
    const points = collectAdversarialPoints(
      segments,
      cell.width,
      cell.height,
    ).filter(
      ([px, py]) => px < 0 || py < 0 || px > cell.width || py > cell.height,
    );
    const failures = compareSigned(oracle, segments, points);
    expect(failures.slice(0, 8)).toEqual([]);
    expect(failures).toHaveLength(0);
  });

  it("matches naïve distance on a hole, a self-touch, and a zero-length segment", () => {
    const hole = [...closedRect(2, 2, 18, 18), ...closedRect(7, 7, 13, 13)];
    const touch = [...closedRect(0, 0, 8, 8), ...closedRect(8, 8, 16, 16)];
    const degenerate = [
      ...closedRect(1, 1, 10, 10),
      { ax: 5, ay: 5, bx: 5, by: 5 },
    ];
    const cases = [
      ["hole", hole, 24, 24],
      ["self-touch", touch, 20, 20],
      ["zero-length", degenerate, 16, 16],
    ];
    const failures = [];
    for (const [name, segments, width, height] of cases) {
      const oracle = createOutlineOracle(segments, width, height);
      const points = collectAdversarialPoints(segments, width, height);
      for (const item of compareSigned(oracle, segments, points)) {
        failures.push({ name, ...item });
      }
    }
    expect(failures.slice(0, 8)).toEqual([]);
    expect(failures).toHaveLength(0);
  });

  it("subset scanline coverage matches naïve outlineCoverage on a holed rectangle and the B fixture still integrates 96×96×4 pixels", () => {
    const hole = [...closedRect(2, 2, 18, 18), ...closedRect(7, 7, 13, 13)];
    const oracle = createOutlineOracle(hole, 24, 24);
    const mismatches = [];
    for (let py = 0; py < 24; py++) {
      for (let px = 0; px < 24; px++) {
        const accelerated = oracle.coverage(px, py, px + 1, py + 1);
        const naive = outlineCoverage(px, py, px + 1, py + 1, hole);
        if (accelerated !== naive) {
          mismatches.push({ px, py, accelerated, naive });
        }
      }
    }
    expect(mismatches).toEqual([]);

    const check = readFileSync(
      new URL(
        "../../../tests/browser/fixtures/opentype-sdf-check.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const pixelLoops = [
      ...check.matchAll(/for \(let py = 0; py < SIZE; py\+\+\)/g),
    ].length;
    const size = Number(/const SIZE = (\d+)/.exec(check)?.[1]);
    const rowLoop = /for \(const row of probe\.rows\)/.test(check);
    expect({ size, pixelLoops, rowLoop }).toEqual({
      size: 96,
      pixelLoops: 1,
      rowLoop: true,
    });
    expect(
      size * size * 4,
      "main walked 96×96 pixels on each of 4 rows (36864 coverage samples)",
    ).toBe(36864);
  });

  it("matches naïve trueDistance on a dense off-grid / far / negative / boundary sweep to float identity", () => {
    const { cell, segments, oracle } = fixtureGlyph(GLYPH_CHARACTER);
    const points = [];
    let seed = 20261205;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    for (let i = 0; i < 4000; i++) {
      points.push([
        rnd() * cell.width * 8 - cell.width * 2,
        rnd() * cell.height * 8 - cell.height * 2,
        "dense-random",
      ]);
    }
    for (const x of [
      -2,
      -1e-9,
      0,
      0.5,
      cell.width / 2,
      cell.width,
      cell.width + 1e-9,
      1e5,
    ]) {
      for (const y of [-80.24, -1, 0, cell.height / 2, cell.height, 1e6]) {
        points.push([x, y, "axis"]);
      }
    }
    const failures = compareSigned(oracle, segments, points);
    expect(failures.slice(0, 8)).toEqual([]);
    expect(failures).toHaveLength(0);
  }, 20_000);

  it("ring search visits far fewer segments than the naïve scan (no unseen-segment brute pass)", () => {
    const { cell, segments, oracle } = fixtureGlyph(GLYPH_CHARACTER);
    oracle.stats.distanceQueries = 0;
    oracle.stats.distanceSegmentVisits = 0;
    oracle.stats.bruteQueries = 0;
    const t0 = performance.now();
    for (let y = 0; y < cell.height; y += 3) {
      for (let x = 0; x < cell.width; x += 3) {
        oracle.signedDistance(x + 0.5, y + 0.5);
      }
    }
    const acceleratedMs = performance.now() - t0;
    const queries = oracle.stats.distanceQueries;
    const visits = oracle.stats.distanceSegmentVisits;
    const naiveWork = queries * segments.length;
    expect(oracle.stats.bruteQueries).toBe(0);
    expect(visits).toBeGreaterThan(0);
    expect(visits).toBeLessThan(naiveWork / 3);
    const t1 = performance.now();
    let acc = 0;
    for (let y = 0; y < cell.height; y += 3) {
      for (let x = 0; x < cell.width; x += 3) {
        acc += trueDistance(x + 0.5, y + 0.5, segments);
      }
    }
    const naiveMs = performance.now() - t1;
    expect(acc).not.toBe(NaN);
    expect(
      acceleratedMs,
      `accelerated ${acceleratedMs.toFixed(1)} ms vs naïve ${naiveMs.toFixed(1)} ms; visits ${visits} / ${naiveWork}`,
    ).toBeLessThan(naiveMs);
  });
});

describe("coverage preservation (challenger)", () => {
  it("sampledChannels still clamps against the full atlas, and createOpenTypeMsdfAtlas does not rewrite packed bytes for bilinear parity", () => {
    const check = readFileSync(
      new URL(
        "../../../tests/browser/fixtures/opentype-sdf-check.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const sampled = check.slice(
      check.indexOf("function sampledChannels"),
      check.indexOf("export function registerOpenTypeSdfTest"),
    );
    expect(sampled).toContain("atlasWidth");
    expect(sampled).toContain("atlasHeight");
    expect(sampled).toContain("cell.x");
    expect(sampled).toContain("cell.y");
    expect(sampled).not.toMatch(/cell\.width\s*-\s*1/);
    const generator = readFileSync(
      new URL("../src/opentype.ts", import.meta.url),
      "utf8",
    );
    expect(generator).not.toContain("extrapolateGlyphClampMargins");
    expect(generator).toMatch(
      /return createMsdfGlyphAtlas\(layout, field, distanceRange\)/,
    );
  });

  it("the per-texel median/spread gates still run on the atlas the browser page uploaded", () => {
    const check = readFileSync(
      new URL(
        "../../../tests/browser/fixtures/opentype-sdf-check.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const pkg = readFileSync(
      new URL("./opentype-sdf-fixture-oracle.test.mjs", import.meta.url),
      "utf8",
    );
    const page = readFileSync(
      new URL(
        "../../../tests/browser/fixtures/opentype-sdf-page.mjs",
        import.meta.url,
      ),
      "utf8",
    );
    const perTexelLoopOnBrowser =
      /saturatedInside/.test(check) && /FLATTENING_BOUND_TEXELS/.test(check);
    const gatesOnNodeRegen = /createOpenTypeMsdfAtlas/.test(pkg);
    const pageCropsCell = /cellData/.test(page) && !/\batlasData\b/.test(page);
    expect(
      {
        perTexelLoopOnBrowser,
        gatesOnNodeRegen,
        pageCropsCell,
      },
      "main ran median/spread/saturation on probe.atlasData in the browser; the PR regenerates the atlas in Node and crops the GPU-uploaded bytes to the cell",
    ).toEqual({
      perTexelLoopOnBrowser: true,
      gatesOnNodeRegen: false,
      pageCropsCell: false,
    });
  });

  it("chromium and webgpu specs both still register the same probe", () => {
    const chromium = readFileSync(
      new URL("../../../tests/browser/opentype-sdf.spec.ts", import.meta.url),
      "utf8",
    );
    const webgpu = readFileSync(
      new URL(
        "../../../tests/browser/webgpu/webgpu-opentype-sdf.spec.ts",
        import.meta.url,
      ),
      "utf8",
    );
    expect(chromium).toContain("registerOpenTypeSdfTest");
    expect(webgpu).toContain("registerOpenTypeSdfTest");
  });
});
