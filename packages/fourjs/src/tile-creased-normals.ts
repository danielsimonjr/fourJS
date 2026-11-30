import { WorkerPool, type PoolWorker } from "@fourjs/core";
import type { BufferGeometry } from "@fourjs/geometry";
import { Mesh } from "@fourjs/render";
import type { Node } from "@fourjs/scene";

import { tileNormals, type TileNormalRequest } from "./tile-normal-kernel.js";

/** Computes r187 quantized crease normals off-thread before a native tile is displayed. */
export class TileCreasedNormalsPlugin {
  /** Incident faces are averaged when their angular separation is below this angle in radians. */
  creaseAngle: number;
  readonly #pool = new WorkerPool<TileNormalRequest, Float32Array>(() => {
    const code = `onmessage = ({data}) => {const normals = (${tileNormals.toString()})(data); postMessage(normals,[normals.buffer]);};`;
    const url = URL.createObjectURL(
      new Blob([code], { type: "text/javascript" }),
    );
    try {
      const { Worker } = globalThis as typeof globalThis & {
        Worker: new (
          url: string,
        ) => PoolWorker<TileNormalRequest, Float32Array>;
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
