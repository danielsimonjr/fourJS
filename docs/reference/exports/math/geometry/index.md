[fourJS Reference](../../index.md) / Geometry

# Geometry

<!-- BEGIN GENERATED (api-docs-gen) -->

16 public exports in category **Geometry**.

| Export | Kind | Description |
| --- | --- | --- |
| [`Box2`](Box2.md) | class | `Box2` is a mutable 2D axis-aligned box, given by its lower corner `min` and its upper corner `max`. The edges are part of the box. |
| [`Box3`](Box3.md) | class | `Box3` is a mutable 3D axis-aligned box, given by its lower corner `min` and its upper corner `max`. The faces are part of the box. |
| [`boxIntersectsTriangle`](boxIntersectsTriangle.md) | function | `boxIntersectsTriangle(box, triangle)` returns true when a filled triangle has at least one point in common with an axis-aligned box. |
| [`Capsule`](Capsule.md) | class | `Capsule` is a mutable solid that contains every point within `radius` of the segment from `start` to `end`. The surface is part of the caps |
| [`capsuleTriangleContact`](capsuleTriangleContact.md) | function | `capsuleTriangleContact(capsule, triangle, out)` finds the contact between a capsule and a filled triangle. It writes the contact to `out` a |
| [`CapsuleTriangleContact`](CapsuleTriangleContact-class-2.md) | class | `CapsuleTriangleContact` is the output object of `capsuleTriangleContact`. It holds a pair of closest points, the direction between them and |
| [`Frustum`](Frustum.md) | class | `Frustum` holds the six clip planes of a view-projection matrix and tests points, spheres and axis-aligned boxes against them. |
| [`Line3`](Line3.md) | class | `Line3` is a mutable 3D line segment from `start` to `end`. |
| [`OBB`](OBB.md) | class | `OBB` is a mutable oriented box, given by its center, its half-size along each local axis and a rotation matrix. The surface is part of the  |
| [`Plane`](Plane.md) | class | `Plane` is a mutable oriented plane that contains every point `p` with `normal · p + constant = 0`. |
| [`Ray`](Ray.md) | class | `Ray` is a mutable half-line that starts at `origin` and contains the points `origin + t * direction` for `t` of 0 or more. |
| [`rayBoxParameter`](rayBoxParameter.md) | function | `rayBoxParameter(origin, direction, min, max, surface?)` returns the parameter `t` at which the ray `origin + t * direction` first meets an  |
| [`rayTriangleParameter`](rayTriangleParameter.md) | function | `rayTriangleParameter(origin, direction, a, b, c, side?, barycentric?)` returns the parameter `t` at which the ray `origin + t * direction`  |
| [`Rectangle2`](Rectangle2.md) | class | `Rectangle2` is a mutable axis-aligned rectangle with a corner at `x` and `y` and a size of `width` by `height`. |
| [`Sphere`](Sphere.md) | class | `Sphere` is a mutable sphere with a `center` and a `radius`. The surface is part of the sphere, and a negative radius means an empty sphere. |
| [`Triangle`](Triangle.md) | class | `Triangle` is a mutable 3D triangle with the vertices `a`, `b` and `c`. It calculates areas, normals, barycentric coordinates and closest po |

<!-- END GENERATED -->
