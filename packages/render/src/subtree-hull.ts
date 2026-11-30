import { ConvexHull } from "@fourjs/geometry";
import { Vector3 } from "@fourjs/math";
import type { Node } from "@fourjs/scene";
import {
  visitSubtreeGeometry,
  visitWorldVertices,
} from "./subtree-geometry.js";

/** Builds a convex hull from the current world-space vertices of a subtree. Requires four noncoplanar finite points. */
export function createConvexHullFromObject(root: Node): ConvexHull {
  const points: Vector3[] = [];
  const vertex = new Vector3();
  const collect = (point: Vector3) => {
    points.push(point.clone());
  };
  visitSubtreeGeometry(root, (geometry, world) => {
    visitWorldVertices(geometry, world, vertex, collect);
  });
  return new ConvexHull(points);
}
