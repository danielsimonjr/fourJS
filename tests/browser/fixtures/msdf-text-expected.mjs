// CPU oracle for the multi-channel (MSDF) text fixture — imports no renderer
// and no engine module. The fixture glyph is an L drawn from six known
// outline edges in cell texel coordinates (cell row 0 is the cell's bottom,
// §7a); nothing here comes from a system font. The L keeps one texel of clear
// space to every cell edge, which a filtered distance field needs.

/**
 * The fixture L as the two rectangles whose union it is, in cell texel
 * coordinates `[x0, y0, x1, y1]`: a 3-texel-wide stem and a 3-texel-tall
 * foot extending right, both inset one texel from the cell's edges. The
 * oracle integrates coverage from these.
 */
export const L_STEM = [1, 1, 4, 11];
export const L_FOOT = [1, 1, 5, 4];
/** Where the two rectangles overlap — the elbow joint, subtracted once. */
export const L_JOINT = [1, 1, 4, 4];

/**
 * The same L as its six counter-clockwise outline edges. The fixture field
 * and the contamination zones below are defined on these; a desync with the
 * rectangles above shows up as per-pixel mismatches in the rendered
 * comparison.
 */
export const L_EDGES = [
  [
    [1, 1],
    [5, 1],
  ],
  [
    [5, 1],
    [5, 4],
  ],
  [
    [5, 4],
    [4, 4],
  ],
  [
    [4, 4],
    [4, 11],
  ],
  [
    [4, 11],
    [1, 11],
  ],
  [
    [1, 11],
    [1, 1],
  ],
];

/** Distance the fixture uses everywhere outside the glyph's cell. */
export const OUTSIDE_DISTANCE = -4;

/** The atlas distance range the fixture encodes with, in texels. */
export const MSDF_RANGE = 2;

/**
 * The two corners whose far-edge contamination the fixture reproduces: the
 * concave corner where the stem's right edge meets the foot's top, and the
 * foot's convex far corner. Down the whole notch column right of the stem's
 * edge one channel carries the bottom edge's raw signed distance instead of
 * the true distance, and within {@link CONTAMINATION_RADIUS} texels of the
 * convex corner another carries the stem edge's — the wrong-signed values a
 * multi-channel field exhibits there, which the median must discard and a
 * mean would smear into the contour. The base channels all carry the exact
 * signed distance, so the median reconstructs the true field at every texel.
 */
const ERODE_CORNER = [5, 4];
const CONTAMINATION_RADIUS = 2.5;

/** Unsigned distance from a point to one edge's segment. */
function edgeDistance(px, py, [[ax, ay], [bx, by]]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(
    0,
    Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)),
  );
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Signed distance to one directed edge; positive on the interior (left) side. */
export function edgeSignedDistance(px, py, edge) {
  const [[ax, ay], [bx, by]] = edge;
  const dx = bx - ax;
  const dy = by - ay;
  const side = dx * (py - ay) - dy * (px - ax);
  return side >= 0 ? edgeDistance(px, py, edge) : -edgeDistance(px, py, edge);
}

/** Whether a cell-space point is inside the L, by the winding number. */
export function pointIsInside(px, py) {
  let winding = 0;
  for (let i = 0; i < L_EDGES.length; i++) {
    const [[x1, y1], [x2, y2]] = L_EDGES[i];
    if (y1 <= py) {
      if (y2 > py && (x2 - x1) * (py - y1) - (px - x1) * (y2 - y1) > 0) {
        winding += 1;
      }
    } else if (y2 <= py && (x2 - x1) * (py - y1) - (px - x1) * (y2 - y1) < 0) {
      winding -= 1;
    }
  }
  return winding !== 0;
}

/** Exact signed distance from a cell-space point to the L's boundary. */
export function trueDistance(px, py) {
  const distance = lBoundaryDistance(px, py);
  return pointIsInside(px, py) ? distance : -distance;
}

function withinRadius(px, py, [cx, cy]) {
  return Math.hypot(px - cx, py - cy) <= CONTAMINATION_RADIUS;
}

/**
 * One channel's value: the exact signed distance, except in the two
 * contamination zones where a single channel carries a far edge's raw signed
 * distance — positive (an ink leak) around the concave corner, negative (an
 * ink erosion) around the foot's convex corner. The median still
 * reconstructs the exact distance at every texel; the mean does not.
 */
export function channelDistance(px, py, channel) {
  if (channel === 1 && px > 4 && py > 4) {
    return edgeSignedDistance(px, py, L_EDGES[0]);
  }
  if (channel === 0 && withinRadius(px, py, ERODE_CORNER)) {
    return edgeSignedDistance(px, py, L_EDGES[3]);
  }
  return trueDistance(px, py);
}

/** Unsigned distance from a cell-space point to the L's outline. */
export function lBoundaryDistance(px, py) {
  let best = Infinity;
  for (const edge of L_EDGES) {
    best = Math.min(best, edgeDistance(px, py, edge));
  }
  return best;
}

/**
 * Fraction of the axis-aligned square `[x0,x1] × [y0,y1]` covered by one
 * rectangle — the exact area the oracle compares rendered alpha against.
 */
export function rectCoverage(x0, y0, x1, y1, rect) {
  const [rx0, ry0, rx1, ry1] = rect;
  const width = Math.max(0, Math.min(x1, rx1) - Math.max(x0, rx0));
  const height = Math.max(0, Math.min(y1, ry1) - Math.max(y0, ry0));
  return width * height;
}

/** Exact coverage fraction of a cell-space square inside the fixture L. */
export function lCoverage(x0, y0, x1, y1) {
  return (
    rectCoverage(x0, y0, x1, y1, L_STEM) +
    rectCoverage(x0, y0, x1, y1, L_FOOT) -
    rectCoverage(x0, y0, x1, y1, L_JOINT)
  );
}

/**
 * The middle of three values — the same min/max shape the `"rgb"` sample path
 * of `SdfTextMaterial` compiles. The gates a mean implementation fails:
 * the median of 0.2, 0.8, 0.5 is 0.5, and the median of 0.1, 0.2, 0.9 is 0.2
 * where the mean is 0.4.
 */
export function medianOfThree(a, b, c) {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  return Math.max(low, Math.min(high, c));
}

/**
 * Distance a decoded atlas texel carries through the median combine, in atlas
 * texels: each encoded channel stores `distance / (2 · range) + 0.5`.
 */
export function medianDistance(channels, range) {
  const [r, g, b] = channels;
  return (medianOfThree(r, g, b) - 0.5) * 2 * range;
}

/** The same decode through a mean combine — the implementation the gate excludes. */
export function meanDistance(channels, range) {
  const [r, g, b] = channels;
  return ((r + g + b) / 3 - 0.5) * 2 * range;
}

/**
 * Screen coverage the material reconstructs from a decoded distance at one
 * atlas texel per screen pixel — the clamp the shader applies.
 */
export function coverageFromDistance(distance) {
  return Math.max(0, Math.min(1, 0.5 + distance));
}
