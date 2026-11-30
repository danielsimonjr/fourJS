# Three.js r187 math function ledger

This inventory covers public instance methods, static methods and iterator symbols for the types below. Each constructor maps to the native class of the same name. For a homogeneous point, explicitly pass W = 1 to the native Vector4 constructor. Counts exclude constructors, data properties, accessors and underscore-prefixed internal hooks. The reference is the installed three@0.187.0 package. [Reference math source](https://github.com/mrdoob/three.js/tree/r187/src/math)

A same-name entry records the corresponding public operation. The notes describe differences in inputs, output ownership and edge cases. Each family links its executable evidence. Counts describe the method inventory and do not imply exhaustive numerical equivalence for every input.

| Family              | r187 callables | Same-name | Other native expression |
| ------------------- | -------------: | --------: | ----------------------: |
| Vector2             |             51 |        50 |                       1 |
| Vector3             |             74 |        68 |                       6 |
| Vector4             |             49 |        48 |                       1 |
| Quaternion          |             30 |        29 |                       1 |
| Euler               |             11 |        11 |                       0 |
| Matrix2             |              3 |         3 |                       0 |
| Matrix3             |             25 |        25 |                       0 |
| Matrix4             |             37 |        37 |                       0 |
| Box2                |             22 |        22 |                       0 |
| Box3                |             33 |        29 |                       4 |
| Sphere              |             20 |        19 |                       1 |
| Line3               |             13 |        13 |                       0 |
| Ray                 |             20 |        20 |                       0 |
| Plane               |             21 |        21 |                       0 |
| Triangle            |             22 |        16 |                       6 |
| Frustum             |              9 |         6 |                       3 |
| FrustumArray        |              9 |         8 |                       1 |
| Spherical           |              6 |         6 |                       0 |
| Cylindrical         |              5 |         5 |                       0 |
| SphericalHarmonics3 |             14 |        14 |                       0 |
| **Total**           |            474 |       450 |                      24 |

## Calling conventions and numerical behavior

- FourJS rotations use radians. Vector and quaternion sampling takes a caller-supplied uniform stream. Directions and rotations are uniformly distributed. [Sampling tests](../../packages/math/tests/random-spatial.test.ts)
- `Vector3.applyMatrix4` takes an affine point transform. Use `applyProjection` for a homogeneous divide and `transformDirection(matrix).normalize()` for a unit direction. Native projection returns the origin when the homogeneous divisor is zero. Scene projection and unprojection use the active camera depth range. [Vector tests](../../packages/math/tests/vectors.test.ts), [Camera oracle](../../packages/fourjs/tests/three-object-optics.test.ts)
- `Matrix4.decompose(position, rotation, scale, true)` assigns odd reflections to X and returns a proper rotation. The default retains unsigned axis lengths. Native Matrix4 inversion preserves a singular input. Inspect its determinant when an inverse is required. [Matrix tests](../../packages/math/tests/matrices.test.ts), [Reflected affine oracle](../../packages/math/tests/math-function-parity.test.mjs)
- Ray transforms preserve direction magnitude for native picking. Normalize the direction when a distance requires a unit ray. [Ray tests](../../packages/math/tests/ray.test.ts)
- Projection ranges are `negative-one-to-one`, `zero-to-one` and `reversed-zero-to-one`. Frustum object/sprite tests use native authored geometry, transforms and conservative bounds. World-space subtree bounds live in `@fourjs/render`. [Frustum tests](../../packages/math/tests/frustum.test.ts), [World bounds tests](../../packages/render/tests/subtree-bounds.test.ts)
- Triangle static point/face queries can share one scratch triangle. Interpolation accepts two-, three- and four-component vector attributes and clears the output on a degenerate face. [Triangle oracle](../../packages/math/tests/math-function-parity.test.mjs)

### Vector2

Same-name native operations include `set`, `setScalar`, `setX`, `setY`, `setComponent`, `getComponent`, `clone`, `copy`, `add`, `addScalar`, `addVectors`, `addScaledVector`, `sub`, `subScalar`, `subVectors`, `multiply`, `multiplyScalar`, `divide`, `divideScalar`, `applyMatrix3`, `min`, `max`, `clamp`, `clampScalar`, `clampLength`, `floor`, `ceil`, `round`, `roundToZero`, `negate`, `dot`, `cross`, `lengthSq`, `length`, `manhattanLength`, `normalize`, `angle`, `angleTo`, `distanceTo`, `distanceToSquared`, `manhattanDistanceTo`, `setLength`, `lerp`, `lerpVectors`, `equals`, `fromArray`, `toArray`, `fromBufferAttribute`, `rotateAround`, `[Symbol.iterator]`.

| r187 callable | Native expression                     |
| ------------- | ------------------------------------- |
| `random`      | `sampleVectorComponents(source, out)` |

Family test evidence includes [vectors](../../packages/math/tests/vectors.test.ts), [vector-component-parity](../../packages/math/tests/vector-component-parity.test.mjs), [three-vector-arithmetic](../../packages/math/tests/three-vector-arithmetic.test.ts), [random-spatial](../../packages/math/tests/random-spatial.test.ts).

### Vector3

Same-name native operations include `set`, `setScalar`, `setX`, `setY`, `setZ`, `setComponent`, `getComponent`, `clone`, `copy`, `add`, `addScalar`, `addVectors`, `addScaledVector`, `sub`, `subScalar`, `subVectors`, `multiply`, `multiplyScalar`, `multiplyVectors`, `applyMatrix3`, `applyNormalMatrix`, `applyMatrix4`, `applyQuaternion`, `transformDirection`, `divide`, `divideScalar`, `min`, `max`, `clamp`, `clampScalar`, `clampLength`, `floor`, `ceil`, `round`, `roundToZero`, `negate`, `dot`, `lengthSq`, `length`, `manhattanLength`, `normalize`, `setLength`, `lerp`, `lerpVectors`, `cross`, `crossVectors`, `projectOnVector`, `projectOnPlane`, `reflect`, `angleTo`, `distanceTo`, `distanceToSquared`, `manhattanDistanceTo`, `setFromSpherical`, `setFromSphericalCoords`, `setFromCylindrical`, `setFromCylindricalCoords`, `setFromMatrixPosition`, `setFromMatrixScale`, `setFromMatrixColumn`, `setFromMatrix3Column`, `setFromEuler`, `setFromColor`, `equals`, `fromArray`, `toArray`, `fromBufferAttribute`, `[Symbol.iterator]`.

| r187 callable     | Native expression                                        |
| ----------------- | -------------------------------------------------------- |
| `applyEuler`      | `out.applyQuaternion(q.setFromEuler(euler))`             |
| `applyAxisAngle`  | `out.applyQuaternion(q.setFromAxisAngle(axis, radians))` |
| `project`         | `projectWorldToNdc(camera, input, out)`                  |
| `unproject`       | `unprojectNdcToWorld(camera, input, out)`                |
| `random`          | `sampleVectorComponents(source, out)`                    |
| `randomDirection` | `sampleUnitDirection(source, out)`                       |

Family test evidence includes [vectors](../../packages/math/tests/vectors.test.ts), [vector-component-parity](../../packages/math/tests/vector-component-parity.test.mjs), [three-vector-arithmetic](../../packages/math/tests/three-vector-arithmetic.test.ts), [random-spatial](../../packages/math/tests/random-spatial.test.ts), [math-function-parity](../../packages/math/tests/math-function-parity.test.mjs), [three-object-optics](../../packages/fourjs/tests/three-object-optics.test.ts).

### Vector4

Same-name native operations include `set`, `setScalar`, `setX`, `setY`, `setZ`, `setW`, `setComponent`, `getComponent`, `clone`, `copy`, `add`, `addScalar`, `addVectors`, `addScaledVector`, `sub`, `subScalar`, `subVectors`, `multiply`, `multiplyScalar`, `applyMatrix4`, `divide`, `divideScalar`, `setAxisAngleFromQuaternion`, `setAxisAngleFromRotationMatrix`, `setFromMatrixPosition`, `min`, `max`, `clamp`, `clampScalar`, `clampLength`, `floor`, `ceil`, `round`, `roundToZero`, `negate`, `dot`, `lengthSq`, `length`, `manhattanLength`, `normalize`, `setLength`, `lerp`, `lerpVectors`, `equals`, `fromArray`, `toArray`, `fromBufferAttribute`, `[Symbol.iterator]`.

| r187 callable | Native expression                     |
| ------------- | ------------------------------------- |
| `random`      | `sampleVectorComponents(source, out)` |

Family test evidence includes [vectors](../../packages/math/tests/vectors.test.ts), [axis-angle-extraction](../../packages/math/tests/axis-angle-extraction.test.ts), [vector-component-parity](../../packages/math/tests/vector-component-parity.test.mjs), [three-vector-arithmetic](../../packages/math/tests/three-vector-arithmetic.test.ts), [random-spatial](../../packages/math/tests/random-spatial.test.ts).

### Quaternion

Same-name native operations include `set`, `clone`, `copy`, `setFromEuler`, `setFromAxisAngle`, `setFromRotationMatrix`, `setFromUnitVectors`, `angleTo`, `rotateTowards`, `identity`, `invert`, `conjugate`, `dot`, `lengthSq`, `length`, `normalize`, `multiply`, `premultiply`, `multiplyQuaternions`, `slerp`, `slerpQuaternions`, `equals`, `fromArray`, `toArray`, `fromBufferAttribute`, `toJSON`, `[Symbol.iterator]`, `static slerpFlat`, `static multiplyQuaternionsFlat`.

| r187 callable | Native expression             |
| ------------- | ----------------------------- |
| `random`      | `sampleRotation(source, out)` |

Family test evidence includes [quaternion](../../packages/math/tests/quaternion.test.ts), [proper-euler](../../packages/math/tests/proper-euler.test.ts), [random-spatial](../../packages/math/tests/random-spatial.test.ts), [math-function-parity](../../packages/math/tests/math-function-parity.test.mjs).

### Euler

Same-name native operations include `set`, `clone`, `copy`, `setFromRotationMatrix`, `setFromQuaternion`, `setFromVector3`, `reorder`, `equals`, `fromArray`, `toArray`, `[Symbol.iterator]`.

Family test evidence includes [coordinates](../../packages/math/tests/coordinates.test.ts), [quaternion](../../packages/math/tests/quaternion.test.ts), [math-function-parity](../../packages/math/tests/math-function-parity.test.mjs), [proper-euler](../../packages/math/tests/proper-euler.test.ts).

### Matrix2

Same-name native operations include `identity`, `fromArray`, `set`.

Family test evidence includes [matrix2](../../packages/math/tests/matrix2.test.ts).

### Matrix3

Same-name native operations include `set`, `identity`, `copy`, `extractBasis`, `setFromMatrix4`, `multiply`, `premultiply`, `multiplyMatrices`, `multiplyScalar`, `determinant`, `invert`, `transpose`, `getNormalMatrix`, `transposeIntoArray`, `setUvTransform`, `scale`, `rotate`, `translate`, `makeTranslation`, `makeRotation`, `makeScale`, `equals`, `fromArray`, `toArray`, `clone`.

Family test evidence includes [matrices](../../packages/math/tests/matrices.test.ts).

### Matrix4

Same-name native operations include `set`, `identity`, `clone`, `copy`, `copyPosition`, `setFromMatrix3`, `extractBasis`, `makeBasis`, `extractRotation`, `makeRotationFromEuler`, `makeRotationFromQuaternion`, `lookAt`, `multiply`, `premultiply`, `multiplyMatrices`, `multiplyScalar`, `determinant`, `determinantAffine`, `transpose`, `setPosition`, `invert`, `scale`, `getMaxScaleOnAxis`, `makeTranslation`, `makeRotationX`, `makeRotationY`, `makeRotationZ`, `makeRotationAxis`, `makeScale`, `makeShear`, `compose`, `decompose`, `makePerspective`, `makeOrthographic`, `equals`, `fromArray`, `toArray`.

Family test evidence includes [matrices](../../packages/math/tests/matrices.test.ts), [axis-angle-extraction](../../packages/math/tests/axis-angle-extraction.test.ts), [math-function-parity](../../packages/math/tests/math-function-parity.test.mjs).

### Box2

Same-name native operations include `set`, `setFromPoints`, `setFromCenterAndSize`, `clone`, `copy`, `makeEmpty`, `isEmpty`, `getCenter`, `getSize`, `expandByPoint`, `expandByVector`, `expandByScalar`, `containsPoint`, `containsBox`, `getParameter`, `intersectsBox`, `clampPoint`, `distanceToPoint`, `intersect`, `union`, `translate`, `equals`.

Family test evidence includes [box2](../../packages/math/tests/box2.test.ts), [spatial-json](../../packages/math/tests/spatial-json.test.ts).

### Box3

Same-name native operations include `set`, `setFromArray`, `setFromBufferAttribute`, `setFromPoints`, `setFromCenterAndSize`, `clone`, `copy`, `makeEmpty`, `isEmpty`, `getCenter`, `getSize`, `expandByPoint`, `expandByVector`, `expandByScalar`, `containsPoint`, `containsBox`, `getParameter`, `intersectsBox`, `intersectsSphere`, `clampPoint`, `distanceToPoint`, `getBoundingSphere`, `intersect`, `union`, `applyMatrix4`, `translate`, `equals`, `toJSON`, `fromJSON`.

| r187 callable        | Native expression                       |
| -------------------- | --------------------------------------- |
| `setFromObject`      | `setBoxFromObject(out, node, precise)`  |
| `expandByObject`     | `expandBoxByObject(out, node, precise)` |
| `intersectsPlane`    | `plane.intersectsBox(box)`              |
| `intersectsTriangle` | `boxIntersectsTriangle(box, triangle)`  |

Family test evidence includes [bounds3](../../packages/math/tests/bounds3.test.ts), [box-triangle](../../packages/math/tests/box-triangle.test.ts), [plane-triangle](../../packages/math/tests/plane-triangle.test.ts), [spatial-json](../../packages/math/tests/spatial-json.test.ts), [subtree-bounds](../../packages/render/tests/subtree-bounds.test.ts).

### Sphere

Same-name native operations include `set`, `setFromPoints`, `copy`, `isEmpty`, `makeEmpty`, `containsPoint`, `distanceToPoint`, `intersectsSphere`, `intersectsBox`, `clampPoint`, `getBoundingBox`, `applyMatrix4`, `translate`, `expandByPoint`, `union`, `equals`, `clone`, `toJSON`, `fromJSON`.

| r187 callable     | Native expression                |
| ----------------- | -------------------------------- |
| `intersectsPlane` | `plane.intersectsSphere(sphere)` |

Family test evidence includes [bounds3](../../packages/math/tests/bounds3.test.ts), [spatial-json](../../packages/math/tests/spatial-json.test.ts).

### Line3

Same-name native operations include `set`, `copy`, `getCenter`, `delta`, `distanceSq`, `distance`, `at`, `closestPointToPointParameter`, `closestPointToPoint`, `distanceSqToLine3`, `applyMatrix4`, `equals`, `clone`.

Family test evidence includes [line3](../../packages/math/tests/line3.test.ts).

### Ray

Same-name native operations include `set`, `copy`, `at`, `lookAt`, `recast`, `closestPointToPoint`, `distanceToPoint`, `distanceSqToPoint`, `distanceSqToSegment`, `intersectSphere`, `intersectsSphere`, `distanceToPlane`, `intersectPlane`, `intersectsPlane`, `intersectBox`, `intersectsBox`, `intersectTriangle`, `applyMatrix4`, `equals`, `clone`.

Family test evidence includes [ray](../../packages/math/tests/ray.test.ts).

### Plane

Same-name native operations include `set`, `setComponents`, `setFromNormalAndCoplanarPoint`, `setFromCoplanarPoints`, `copy`, `normalize`, `negate`, `distanceToPoint`, `distanceToSphere`, `projectPoint`, `intersectLine`, `intersectsLine`, `intersectsBox`, `intersectsSphere`, `coplanarPoint`, `applyMatrix4`, `translate`, `equals`, `clone`, `toJSON`, `fromJSON`.

Family test evidence includes [plane-triangle](../../packages/math/tests/plane-triangle.test.ts), [spatial-json](../../packages/math/tests/spatial-json.test.ts).

### Triangle

Same-name native operations include `set`, `setFromPointsAndIndices`, `setFromAttributeAndIndices`, `clone`, `copy`, `getArea`, `getMidpoint`, `getNormal`, `getPlane`, `getBarycoord`, `getInterpolation`, `containsPoint`, `isFrontFacing`, `closestPointToPoint`, `equals`, `static getInterpolatedAttribute`.

| r187 callable             | Native expression                                                |
| ------------------------- | ---------------------------------------------------------------- |
| `intersectsBox`           | `boxIntersectsTriangle(box, triangle)`                           |
| `static getNormal`        | `triangle.set(a, b, c).getNormal(out)`                           |
| `static getBarycoord`     | `triangle.set(a, b, c).getBarycoord(point, out)`                 |
| `static containsPoint`    | `triangle.set(a, b, c).containsPoint(point)`                     |
| `static getInterpolation` | `triangle.set(a, b, c).getInterpolation(point, v1, v2, v3, out)` |
| `static isFrontFacing`    | `triangle.set(a, b, c).isFrontFacing(direction)`                 |

Family test evidence includes [plane-triangle](../../packages/math/tests/plane-triangle.test.ts), [box-triangle](../../packages/math/tests/box-triangle.test.ts), [math-function-parity](../../packages/math/tests/math-function-parity.test.mjs).

### Frustum

Same-name native operations include `set`, `copy`, `intersectsSphere`, `intersectsBox`, `containsPoint`, `clone`.

| r187 callable             | Native expression                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `setFromProjectionMatrix` | `frustum.setFromViewProjection(matrix, depthRange)`                                                                |
| `intersectsObject`        | `computeWorldBoundingSphere(geometry, worldMatrix, out) → frustum.intersectsSphere(out.center, out.radius)`        |
| `intersectsSprite`        | `computeWorldBoundingSphere(sprite.geometry, worldMatrix, out) → frustum.intersectsSphere(out.center, out.radius)` |

Family test evidence includes [frustum](../../packages/math/tests/frustum.test.ts), [bounds](../../packages/render/tests/bounds.test.ts), [view-list](../../packages/render/tests/view-list.test.ts).

### FrustumArray

Same-name native operations include `getFrustum`, `intersectsObject`, `intersectsSprite`, `intersectsSphere`, `intersectsBox`, `containsPoint`, `copy`, `clone`.

| r187 callable        | Native expression         |
| -------------------- | ------------------------- |
| `setFromArrayCamera` | `setFromCameras(cameras)` |

Family test evidence includes [frustum-array](../../packages/render/tests/frustum-array.test.ts), [view-list](../../packages/render/tests/view-list.test.ts).

### Spherical

Same-name native operations include `set`, `copy`, `makeSafe`, `setFromVector3`, `setFromCartesianCoords`, `clone`.

Family test evidence includes [coordinates](../../packages/math/tests/coordinates.test.ts).

### Cylindrical

Same-name native operations include `set`, `copy`, `setFromVector3`, `setFromCartesianCoords`, `clone`.

Family test evidence includes [coordinates](../../packages/math/tests/coordinates.test.ts).

### SphericalHarmonics3

Same-name native operations include `set`, `zero`, `getAt`, `getIrradianceAt`, `add`, `addScaledSH`, `scale`, `lerp`, `equals`, `copy`, `clone`, `fromArray`, `toArray`, `static getBasisAt`.

Family test evidence includes [harmonic evaluation and storage](../../packages/math/tests/three-vector-arithmetic.test.ts), [cube integration](../../packages/render/tests/cube-spherical-harmonics.test.ts).
