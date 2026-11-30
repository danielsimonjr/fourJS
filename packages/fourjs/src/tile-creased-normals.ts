import { WorkerPool, type PoolWorker } from "@fourjs/core";
import type { BufferGeometry } from "@fourjs/geometry";
import { Mesh } from "@fourjs/render";
import type { Node } from "@fourjs/scene";

interface Request {
  positions: Float32Array;
  angle: number;
}

// This function runs in an isolated worker. Keep all dependencies local.
function tileNormals({ positions, angle }: Request): Float32Array {
  const faces = new Float64Array(positions.length / 3);
  const buckets = new Map<string, number[]>();
  const corners: number[][] = [];
  const multiplier = (1 + 1e-10) * 100;
  for (let i = 0; i < positions.length; i += 9) {
    const ax = positions[i + 6] - positions[i + 3],
      ay = positions[i + 7] - positions[i + 4],
      az = positions[i + 8] - positions[i + 5],
      bx = positions[i] - positions[i + 3],
      by = positions[i + 1] - positions[i + 4],
      bz = positions[i + 2] - positions[i + 5];
    const x = ay * bz - az * by,
      y = az * bx - ax * bz,
      z = ax * by - ay * bx;
    const inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    faces.set([x * inv, y * inv, z * inv], i / 3);
    for (let j = i; j < i + 9; j += 3) {
      const key = [positions[j], positions[j + 1], positions[j + 2]]
        .map((v) => (v * multiplier) | 0)
        .join(",");
      let bucket = buckets.get(key);
      if (!bucket) buckets.set(key, (bucket = []));
      bucket.push(i / 3);
      corners.push(bucket);
    }
  }
  const result = new Float32Array(positions.length),
    threshold = Math.cos(angle);
  for (let i = 0; i < corners.length; i++) {
    const f = i - (i % 3);
    let x = 0,
      y = 0,
      z = 0;
    for (const j of corners[i]) {
      if (
        faces[f] * faces[j] +
          faces[f + 1] * faces[j + 1] +
          faces[f + 2] * faces[j + 2] >
        threshold
      ) {
        x += faces[j];
        y += faces[j + 1];
        z += faces[j + 2];
      }
    }
    const inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    result.set([x * inv, y * inv, z * inv], 3 * i);
  }
  return result;
}

/** Computes r187 quantized crease normals off-thread before a native tile is displayed. */
export class TileCreasedNormalsPlugin {
  /** Incident faces are averaged when their angular separation is below this angle in radians. */
  creaseAngle: number;
  readonly #pool = new WorkerPool<Request, Float32Array>(() => {
    const code = `onmessage = ({data}) => {const normals = (${tileNormals.toString()})(data); postMessage(normals,[normals.buffer]);};`;
    const url = URL.createObjectURL(
      new Blob([code], { type: "text/javascript" }),
    );
    try {
      const { Worker } = globalThis as typeof globalThis & {
        Worker: new (url: string) => PoolWorker<Request, Float32Array>;
      };
      return new Worker(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }, 1);
  #disposed = false;

  /** Defaults to a sixty-degree crease angle and creates its worker on first use. */
  constructor({ creaseAngle = Math.PI / 3 } = {}) {
    this.creaseAngle = creaseAngle;
  }

  /** Replaces triangle meshes atomically with tile-owned, nonindexed geometries. Original shared assets remain caller-owned. */
  async processTileModel(root: Node): Promise<void> {
    if (this.#disposed) throw new Error("Tile normals plugin disposed.");
    const angle = this.creaseAngle;
    if (!Number.isFinite(angle) || angle < 0 || angle > Math.PI)
      throw new RangeError("Expected crease angle in [0, π].");
    const meshes: Pick<Mesh, "geometry" | "bindGeometry">[] = [];
    root.traverse((node) => {
      if (node instanceof Mesh && node.bindGeometry.mode === "triangles")
        meshes.push(node);
    });
    const sources = meshes.map((mesh) => mesh.bindGeometry);
    const replacements = new Map<BufferGeometry, BufferGeometry>();
    try {
      await Promise.all(
        Array.from(new Set(sources), async (source) => {
          const output = source.indices
            ? source.toNonIndexed()
            : source.clone();
          replacements.set(source, output);
          const positions = output.positions.slice();
          output.normals = await this.#pool.run({ positions, angle }, [
            positions.buffer,
          ]);
        }),
      );
      if (
        this.#disposed ||
        meshes.some((mesh, i) => mesh.bindGeometry !== sources[i])
      )
        throw new Error("Tile changed during normals processing.");
      meshes.forEach((mesh, i) => {
        mesh.geometry = replacements.get(sources[i])!;
      });
    } catch (error) {
      for (const output of replacements.values()) output.dispose();
      throw error;
    }
  }

  /** Terminates the worker and rejects pending tile jobs. Installed tile geometries belong to the caller. */
  dispose(): void {
    this.#disposed = true;
    this.#pool.dispose();
  }
}
