/**
 * CPU oracle for the r187 `ReflectorNode` comparison. Imports no renderer: the
 * scene, camera and texel geometry live here as plain numbers, and the search
 * below derives the two compared texels from that geometry alone.
 *
 * Scene (world, Y-up): a mirror quad lies on the XZ plane with its local +Z
 * facing world +Y; a red sphere floats above it; a green ground quad lies just
 * below the plane behind the mirror. A centered perspective camera looks down
 * the diagonal (0, -1, -2) toward the origin. Reflected rays leave the mirror
 * upward and toward -Z, so the sphere's reflection lands near the mirror point
 * (0, 0, 2) while the direct sphere image sits higher on screen around the
 * mirror's far edge — the two never share a texel. The mirror shows the
 * reflection of the sphere in one texel and the capture's clear color
 * elsewhere; the ground quad is directly visible beyond the mirror.
 */

export const CLEAR_COLOR = Object.freeze([0.05, 0.1, 0.15, 1]);
export const GROUND_COLOR = Object.freeze([0, 0.5, 0.25, 1]);
export const SPHERE_COLOR = Object.freeze([1, 0, 0, 1]);

/** Output render size in texels; both engines render and read this target. */
export const OUTPUT = Object.freeze({ width: 32, height: 24 });

/**
 * The shared centered perspective camera: vertical field of view in radians,
 * aspect width/height, eye on the view ray through `lookAt`.
 */
export const CAMERA = Object.freeze({
  eye: Object.freeze([0, 1.789, 3.578]),
  lookAt: Object.freeze([0, 0, 0]),
  up: Object.freeze([0, 1, 0]),
  fieldOfViewRadians: 2 * Math.atan(0.6),
  aspect: OUTPUT.width / OUTPUT.height,
  near: 0.1,
  far: 50,
});

/** Mirror quad: 3 wide along world X, 6 deep along world Z, centered z = 1.5. */
export const MIRROR = Object.freeze({
  width: 3,
  depth: 6,
  center: Object.freeze([0, 0, 1.5]),
});

/** Ground quad: 16 wide along world X, 4.5 deep along world Z, centered z = -3.75. */
export const GROUND = Object.freeze({
  width: 16,
  depth: 4.5,
  center: Object.freeze([0, -0.001, -3.75]),
});

/**
 * The reflected object: unlit red, floating clear of the mirror plane. It sits
 * off-centre in X on purpose — a sphere on the mirror's own axis makes the
 * whole probe symmetric, so a sampler that flipped the capture horizontally
 * would draw the same picture. With the sphere at `x = -0.5` the mirrored
 * image lands in a different output column than a direct (unmirrored) view of
 * it would.
 */
export const SPHERE = Object.freeze({
  center: Object.freeze([-0.5, 1, 0]),
  radius: 0.9,
});

/** Minimum clearances a compared texel must keep, in texels. */
const MARGINS = {
  /** Capture texels between the sampled direction and the sphere's silhouette. */
  silhouette: 1.5,
  /** Output texels between the texel center and a quad edge it must stay inside. */
  quadEdge: 2,
  /** Output texels of angular clearance around the direct sphere image. */
  occlusion: 2,
};

function normalize(v) {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** The camera basis the engines' `lookAt` builds: right, up, forward. */
function cameraBasis() {
  const forward = normalize([
    CAMERA.lookAt[0] - CAMERA.eye[0],
    CAMERA.lookAt[1] - CAMERA.eye[1],
    CAMERA.lookAt[2] - CAMERA.eye[2],
  ]);
  const right = normalize(cross(forward, CAMERA.up));
  const up = cross(right, forward);
  return { forward, right, up };
}

/**
 * World direction of the ray through one output texel center. Row 0 is the
 * top image row; both engines' readbacks are bottom-up, which the check
 * converts before indexing.
 */
function texelDirection(column, row) {
  const { right, up, forward } = cameraBasis();
  const tanV = Math.tan(CAMERA.fieldOfViewRadians / 2);
  const tanH = tanV * CAMERA.aspect;
  const ndcX = (2 * (column + 0.5)) / OUTPUT.width - 1;
  const ndcY = 1 - (2 * (row + 0.5)) / OUTPUT.height;
  return normalize([
    right[0] * ndcX * tanH + up[0] * ndcY * tanV + forward[0],
    right[1] * ndcX * tanH + up[1] * ndcY * tanV + forward[1],
    right[2] * ndcX * tanH + up[2] * ndcY * tanV + forward[2],
  ]);
}

/** Distance from a point to the line through `origin` with unit `direction`. */
function quadCovers(hit, quad, margin) {
  return (
    Math.abs(hit.point[0] - quad.center[0]) <= quad.width / 2 + margin &&
    Math.abs(hit.point[2] - quad.center[2]) <= quad.depth / 2 + margin
  );
}

/**
 * Where the texel's ray meets a horizontal plane, and the depth along the
 * view axis, which sets the plane's texel pitch there.
 */
function planeHit(direction, planeY) {
  const t = (planeY - CAMERA.eye[1]) / direction[1];
  const point = [
    CAMERA.eye[0] + t * direction[0],
    planeY,
    CAMERA.eye[2] + t * direction[2],
  ];
  const depth = dot(
    [
      point[0] - CAMERA.eye[0],
      point[1] - CAMERA.eye[1],
      point[2] - CAMERA.eye[2],
    ],
    cameraBasis().forward,
  );
  return { point, depth };
}

/** World size of one output texel along each world axis, at the hit's depth. */
function quadPitch(hit) {
  const tanV = Math.tan(CAMERA.fieldOfViewRadians / 2);
  return {
    x: (2 * hit.depth * tanV * CAMERA.aspect) / OUTPUT.width,
    z: (2 * hit.depth * tanV) / OUTPUT.height / Math.abs(cameraBasis().up[2]),
  };
}

/** Distance from the hit to each quad edge, in output texels. */
function edgeMargins(hit, quad) {
  const pitch = quadPitch(hit);
  return [
    (quad.width / 2 - Math.abs(hit.point[0] - quad.center[0])) / pitch.x,
    (quad.depth / 2 - Math.abs(hit.point[2] - quad.center[2])) / pitch.z,
  ];
}

/**
 * Angular clearance, in capture texels, between the reflected ray through
 * `point` and the sphere's silhouette as seen from that point. Positive means
 * the reflected ray crosses the sphere; the value scales how deeply.
 */
function silhouetteMargin(point, direction, sphere) {
  const toSphere = [
    sphere.center[0] - point[0],
    sphere.center[1] - point[1],
    sphere.center[2] - point[2],
  ];
  const reach = Math.hypot(...toSphere);
  const toward = normalize(toSphere);
  const reflected = [direction[0], -direction[1], direction[2]];
  const offAxis = Math.acos(Math.max(-1, Math.min(1, dot(toward, reflected))));
  const angular = Math.asin(Math.min(1, sphere.radius / reach)) - offAxis;
  const texelAngle =
    (2 * Math.tan(CAMERA.fieldOfViewRadians / 2)) / OUTPUT.height;
  return angular / texelAngle;
}

/**
 * Angular clearance, in output texels, between the texel's sightline and the
 * sphere's direct image — the sightline must pass the silhouette by this much
 * or the direct sphere, not the mirror, colors the texel.
 */
function occlusionMargin(direction, sphere) {
  const toSphere = [
    sphere.center[0] - CAMERA.eye[0],
    sphere.center[1] - CAMERA.eye[1],
    sphere.center[2] - CAMERA.eye[2],
  ];
  const reach = Math.hypot(...toSphere);
  const angular =
    Math.acos(Math.max(-1, Math.min(1, dot(normalize(toSphere), direction)))) -
    Math.asin(Math.min(1, sphere.radius / reach));
  return (
    angular / ((2 * Math.tan(CAMERA.fieldOfViewRadians / 2)) / OUTPUT.height)
  );
}

/**
 * Picks the two compared texels from the scene geometry alone: the texel
 * whose reflected ray crosses the sphere most deeply, and the ground texel
 * farthest from every boundary it must avoid. Throws when the scene leaves no
 * candidate, so a scene edit that breaks the geometry fails here first.
 */
/**
 * Optional scene edits for oracle tests. Production fixtures pass nothing; the
 * frozen exports stay the scene both engines draw. Tests must not mutate those
 * objects — they pass a copy here so a failed restore cannot leak into the
 * browser probe.
 */
export function reflectorExpectedRows(overrides = {}) {
  const sphere = {
    center: overrides.sphere?.center ?? SPHERE.center,
    radius: overrides.sphere?.radius ?? SPHERE.radius,
  };
  const ground = {
    center: overrides.ground?.center ?? GROUND.center,
    width: overrides.ground?.width ?? GROUND.width,
    depth: overrides.ground?.depth ?? GROUND.depth,
  };
  const mirror = {
    center: overrides.mirror?.center ?? MIRROR.center,
    width: overrides.mirror?.width ?? MIRROR.width,
    depth: overrides.mirror?.depth ?? MIRROR.depth,
  };
  let reflection = null;
  let groundRow = null;
  for (let row = 0; row < OUTPUT.height; row += 1) {
    for (let column = 0; column < OUTPUT.width; column += 1) {
      const direction = texelDirection(column, row);
      if (occlusionMargin(direction, sphere) < MARGINS.occlusion) continue;
      const mirrorHit = planeHit(direction, 0);
      const groundHit = planeHit(direction, ground.center[1]);
      // A ray that ascends meets the planes behind the camera; its "hit" is
      // spurious and its pitch turns negative, so require real depth.
      if (mirrorHit.depth <= 0 || groundHit.depth <= 0) continue;
      const mirrorInside = edgeMargins(mirrorHit, mirror).every(
        (m) => m >= MARGINS.quadEdge,
      );
      const groundInside =
        edgeMargins(groundHit, ground).every((m) => m >= MARGINS.quadEdge) &&
        // A texel whose sightline crosses the mirror quad shows the mirror,
        // not the ground behind it.
        !quadCovers(mirrorHit, mirror, 1);
      const reflectionScore = silhouetteMargin(
        mirrorHit.point,
        direction,
        sphere,
      );
      if (
        mirrorInside &&
        // `MARGINS.silhouette` exists for exactly this: a "reflection" texel
        // whose reflected ray only grazes (or misses) the sphere is ground or
        // clear colour, so it cannot stand for the mirrored image. Without the
        // bound a sphere dragged beside the mirror still produced a row.
        reflectionScore >= MARGINS.silhouette &&
        (reflection === null || reflectionScore > reflection.score)
      )
        reflection = { column, row, score: reflectionScore };
      const groundScore = Math.min(...edgeMargins(groundHit, ground));
      if (groundInside && (groundRow === null || groundScore > groundRow.score))
        groundRow = { column, row, score: groundScore };
    }
  }
  if (!reflection || !groundRow)
    throw new Error("No texel satisfies the reflector scene's clearances.");
  if (
    reflection.column === groundRow.column &&
    reflection.row === groundRow.row
  )
    throw new Error("The reflection and ground texels must differ.");
  return {
    reflection: {
      texel: [reflection.column, reflection.row],
      expected: SPHERE_COLOR,
    },
    ground: {
      texel: [groundRow.column, groundRow.row],
      expected: GROUND_COLOR,
    },
  };
}
