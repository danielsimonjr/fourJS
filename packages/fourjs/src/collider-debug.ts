import type { DebugColor, DebugDrawBuffer } from "@fourjs/diagnostics";
import { ConvexHull } from "@fourjs/geometry";
import { Quaternion, Vector3 } from "@fourjs/math";
import {
  Collider,
  type CollisionShape,
  type PhysicsDimension,
} from "@fourjs/physics";
import { Node } from "@fourjs/scene";

/** Presentation options for a single world's §84 collider overlay. */
export interface ColliderDebugOptions {
  /** Dimension of the world. Capsules have different outlines in each. */
  dimension: PhysicsDimension;
  /** Linear RGBA for solid colliders. */
  color?: DebugColor;
  /** Linear RGBA for sensors. */
  sensorColor?: DebugColor;
  /** Include hidden branches, e.g. invisible triggers. Disabled branches stay excluded. */
  includeHidden?: boolean;
  /** Restrict to a world or layer, e.g. c => world.getColliderHandle(c) !== undefined. */
  filter?: (collider: Collider) => boolean;
}

const solid: DebugColor = [0, 1, 1, 1];
const sensor: DebugColor = [1, 0.6, 0, 1];

/**
 * Append §24 shape wires to a shared line buffer and return the number of
 * colliders drawn. Walk the scene in insertion order, including compound
 * children. Resolve offsets in the owning body's pose just as PhysicsWorld
 * does. Child grouping transforms, scale and pivot do not resize a collider.
 *
 * Uses current scene components, not solver internals. Unattached, disposed
 * and body-less components are skipped. Invalid shapes and dimension
 * mismatches throw before drawing that shape. A hull needs noncoplanar points.
 * Curves use 32 chords per revolution. Mesh and hull triangles share edges
 * which are emitted once per face. Height fields show the sample grid.
 */
export function collectColliderShapes(
  root: Node,
  buffer: DebugDrawBuffer,
  options: ColliderDebugOptions,
): number {
  const a = new Vector3(),
    b = new Vector3(),
    position = new Vector3(),
    rotation = new Quaternion();
  let count = 0;
  let color: DebugColor = solid;
  function line(
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    w: number,
  ): void {
    buffer.addLine(
      a.set(x, y, z).applyQuaternion(rotation).add(position),
      b.set(u, v, w).applyQuaternion(rotation).add(position),
      color,
    );
  }
  function visit(node: Node): void {
    if (!node.enabled || (!options.includeHidden && !node.visible)) return;
    const collider = node.getComponent(Collider);
    const body = collider?.body;
    if (
      collider &&
      !collider.disposed &&
      body &&
      !body.disposed &&
      body.host instanceof Node &&
      (options.filter?.(collider) ?? true)
    ) {
      collider.validateFor(options.dimension);
      const pose = body.host.transform;
      position
        .copy(collider.offset.position)
        .applyQuaternion(pose.rotation)
        .add(pose.position);
      rotation.multiplyQuaternions(pose.rotation, collider.offset.rotation);
      color = collider.sensor
        ? (options.sensorColor ?? sensor)
        : (options.color ?? solid);
      drawShape(collider.shape, options.dimension, line);
      count++;
    }
    for (const child of node.children) visit(child);
  }

  for (let p = root.parent; p; p = p.parent)
    if (!p.enabled || (!options.includeHidden && !p.visible)) return 0;
  visit(root);
  return count;
}

type Line = (
  x: number,
  y: number,
  z: number,
  u: number,
  v: number,
  w: number,
) => void;
type Point = { readonly x: number; readonly y: number; readonly z: number };

function drawShape(
  shape: CollisionShape,
  dimension: PhysicsDimension,
  line: Line,
): void {
  function edge(a: Point, b: Point): void {
    line(a.x, a.y, a.z, b.x, b.y, b.z);
  }
  function face(a: Point, b: Point, c: Point): void {
    edge(a, b);
    edge(b, c);
    edge(c, a);
  }
  function rectangle(x: number, y: number, z: number): void {
    line(-x, -y, z, x, -y, z);
    line(x, -y, z, x, y, z);
    line(x, y, z, -x, y, z);
    line(-x, y, z, -x, -y, z);
  }
  function ring(
    radius: number,
    plane: "xy" | "zy" | "xz",
    height = 0,
    side: 0 | 1 | -1 = 0,
  ): void {
    const steps = side === 0 ? 32 : 16;
    let x = radius,
      y = 0;
    for (let i = 1; i <= steps; i++) {
      const angle = (i * Math.PI) / 16;
      const u =
        i === steps
          ? side === 0
            ? radius
            : -radius
          : Math.cos(angle) * radius;
      const v = i === steps ? 0 : Math.sin(angle) * radius * (side || 1);
      if (plane === "xy") line(x, y + height, 0, u, v + height, 0);
      else if (plane === "zy") line(0, y + height, x, 0, v + height, u);
      else line(x, height, y, u, height, v);
      x = u;
      y = v;
    }
  }
  switch (shape.type) {
    case "circle":
      ring(shape.radius, "xy");
      break;
    case "sphere":
      ring(shape.radius, "xy");
      ring(shape.radius, "zy");
      ring(shape.radius, "xz");
      break;
    case "capsule":
    case "cylinder":
    case "cone": {
      const { radius: r, halfHeight: h } = shape;
      const top = shape.type === "cone" ? 0 : r;
      line(r, -h, 0, top, h, 0);
      line(-r, -h, 0, -top, h, 0);
      if (dimension === "3d") {
        line(0, -h, r, 0, h, top);
        line(0, -h, -r, 0, h, -top);
        ring(r, "xz", -h);
        if (top) ring(r, "xz", h);
      }
      if (shape.type === "capsule") {
        for (const side of [-1, 1] as const) {
          ring(r, "xy", side * h, side);
          if (dimension === "3d") ring(r, "zy", side * h, side);
        }
      }
      break;
    }
    case "rectangle":
      rectangle(shape.halfExtents.x, shape.halfExtents.y, 0);
      break;
    case "box": {
      const { x, y, z } = shape.halfExtents;
      rectangle(x, y, -z);
      rectangle(x, y, z);
      for (const u of [-x, x]) for (const v of [-y, y]) line(u, v, -z, u, v, z);
      break;
    }
    case "polygon":
    case "chain":
    case "polyline": {
      const points = shape.vertices;
      const end = shape.type === "polyline" ? points.length - 1 : points.length;
      for (let i = 0; i < end; i++) {
        const p = points[i],
          q = points[(i + 1) % points.length];
        line(p.x, p.y, 0, q.x, q.y, 0);
      }
      break;
    }
    case "convex-hull":
      for (const f of new ConvexHull(shape.points).faces) face(f.a, f.b, f.c);
      break;
    case "triangle-mesh": {
      const { indices, vertices } = shape;
      for (let i = 0; i < indices.length; i += 3)
        face(
          vertices[indices[i]],
          vertices[indices[i + 1]],
          vertices[indices[i + 2]],
        );
      break;
    }
    case "height-field": {
      const { rows, columns, heights, scale } = shape;
      const dx = scale.x / (columns - 1),
        dz = scale.z / (rows - 1);
      for (let col = 0; col < columns; col++) {
        for (let row = 0; row < rows; row++) {
          const i = row + col * rows,
            x = col * dx - scale.x / 2,
            y = heights[i] * scale.y,
            z = row * dz - scale.z / 2;
          if (row + 1 < rows)
            line(x, y, z, x, heights[i + 1] * scale.y, z + dz);
          if (col + 1 < columns)
            line(x, y, z, x + dx, heights[i + rows] * scale.y, z);
        }
      }
      break;
    }
  }
}
