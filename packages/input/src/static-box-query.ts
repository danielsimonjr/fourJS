import type { PickableTriangles } from "./triangle-data.js";
import { Box3, Triangle, Vector3, boxIntersectsTriangle } from "@fourjs/math";

/** A box contact with an oriented scene triangle and the deepest box corner projected onto its plane. */
export class StaticBoxContact {
  readonly normal = new Vector3();
  readonly point = new Vector3();
  depth = 0;
  triangleIndex = -1;
}

interface Cell {
  box: Box3;
  indices: number[];
}

/** Queries the packed scene snapshot in r187 Octree candidate order. */
export class StaticBoxQuery {
  lastTriangleTests = 0;
  #root?: Cell;
  readonly #topCells: (Cell | undefined)[] = [];
  readonly #triangle = new Triangle();
  readonly #normal = new Vector3();
  readonly #corner = new Vector3();
  constructor(private readonly source: PickableTriangles) {}
  #read(index: number): Triangle {
    const i = index * 3,
      t = this.#triangle;
    t.a.fromArray(this.source.positions, (this.source.indices?.[i] ?? i) * 3);
    t.b.fromArray(
      this.source.positions,
      (this.source.indices?.[i + 1] ?? i + 1) * 3,
    );
    t.c.fromArray(
      this.source.positions,
      (this.source.indices?.[i + 2] ?? i + 2) * 3,
    );
    return t;
  }
  #candidates(query: Box3): Set<number> {
    const found = new Set<number>();
    const corners =
      this.source.indices?.length ?? this.source.positions.length / 3;
    if (query.isEmpty() || !corners) return found;
    if (!this.#root) {
      const box = new Box3(),
        indices = Array.from({ length: corners / 3 }, (_, i) => i);
      for (const i of indices) {
        const t = this.#read(i);
        box.expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c);
      }
      box.min.sub(new Vector3(0.01, 0.01, 0.01));
      this.#root = { box, indices };
    }
    // Only descend through cells touched by the original box. Reversing insertion
    // order on each split matches r187's pop-based build, including shared faces.
    const visit = (cell: Cell, level: number) => {
      const half = cell.box.getSize(new Vector3()).scale(0.5);
      for (let octant = 0; octant < 8; octant++) {
        if (cell.indices.every((i) => found.has(i))) break;
        let child = level === 0 ? this.#topCells[octant] : undefined;
        if (!child) {
          const min = cell.box.min.clone();
          if (octant & 4) min.x += half.x;
          if (octant & 2) min.y += half.y;
          if (octant & 1) min.z += half.z;
          const box = new Box3(min, min.clone().add(half));
          if (!box.intersectsBox(query)) continue;
          const indices: number[] = [];
          for (let j = cell.indices.length - 1; j >= 0; j--) {
            const i = cell.indices[j];
            if (boxIntersectsTriangle(box, this.#read(i))) indices.push(i);
          }
          child = { box, indices };
          // Bound retained triangle references to eight per face even for coincident meshes.
          if (level === 0) this.#topCells[octant] = child;
        } else if (!child.box.intersectsBox(query)) continue;
        if (child.indices.length > 8 && level < 16) visit(child, level + 1);
        else for (const i of child.indices) found.add(i);
      }
    };
    if (this.#root.box.intersectsBox(query)) visit(this.#root, 0);
    return found;
  }
  /** Evaluate individual contacts or accumulate sequential corrections against an unchanged candidate set. */
  query(box: Box3, out: StaticBoxContact | Vector3): boolean {
    const cumulative = out instanceof Vector3;
    if (cumulative) out.set(0, 0, 0);
    let best = -1;
    this.lastTriangleTests = 0;
    for (const i of this.#candidates(box)) {
      this.lastTriangleTests++;
      const t = this.#read(i);
      if (!boxIntersectsTriangle(box, t)) continue;
      const n = t.getNormal(this.#normal);
      const p = this.#corner.set(
        n.x > 0 ? box.min.x : box.max.x,
        n.y > 0 ? box.min.y : box.max.y,
        n.z > 0 ? box.min.z : box.max.z,
      );
      const depth = Math.max(0, n.dot(t.a) - n.dot(p));
      if (cumulative) {
        n.scale(depth);
        box.translate(n);
        out.add(n);
      } else if (depth > best || (depth === best && i < out.triangleIndex)) {
        out.depth = depth;
        out.triangleIndex = i;
        out.normal.copy(n);
        out.point.copy(p).addScaled(n, depth);
      }
      best = Math.max(best, depth);
    }
    return best >= 0;
  }
}
