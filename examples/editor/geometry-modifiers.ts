import {
  centerGeometry,
  computeTangents,
  creasedNormalsGeometry,
  mergeVertices,
  simplifyGeometry,
  tessellateMesh,
  unwrapUVs,
  type BufferGeometry,
} from "fourJS/geometry";
import { meshBuffers } from "./imported-mesh.js";
import { primitiveGeometry } from "./primitives.js";
import type { Item, MeshData } from "./types.js";

/** Names shared by the controls and undo history. */
export type GeometryTool =
  | "Convert to mesh"
  | "Center geometry"
  | "Compute vertex normals"
  | "Compute vertex tangents"
  | "Unroll vertices"
  | "Merge vertices"
  | "Creased normals"
  | "Tessellate"
  | "Simplify"
  | "Unwrap UVs"
  | "Unwrap UV1";

function modify(source: BufferGeometry, tool: GeometryTool, value: number) {
  const triangles = source.drawCount / 3;
  // Bound the cost of topology edits before allocating expanded streams.
  function limit(max: number) {
    if (triangles > max)
      throw Error(
        tool + " supports up to " + max.toLocaleString() + " triangles.",
      );
  }
  switch (tool) {
    case "Convert to mesh":
      return source;
    case "Center geometry":
      return centerGeometry(source);
    case "Compute vertex normals":
      source.computeVertexNormals();
      return source;
    case "Compute vertex tangents":
      source.tangents = computeTangents(source);
      return source;
    case "Unroll vertices":
      if (!source.indices) throw Error("This geometry is already unindexed.");
      if (source.drawCount > 1_000_000)
        throw Error("Unrolling would exceed one million vertices.");
      return source.toNonIndexed();
    case "Merge vertices":
      return mergeVertices(source, value);
    case "Creased normals":
      limit(20000);
      return creasedNormalsGeometry(source, (value * Math.PI) / 180);
    case "Tessellate":
      limit(100000);
      return tessellateMesh(source, value, 4, 100000);
    case "Simplify":
      limit(50000);
      return simplifyGeometry(source, value);
    case "Unwrap UV1":
    case "Unwrap UVs": {
      limit(8192);
      const atlas = unwrapUVs(source, {
        attribute: tool === "Unwrap UV1" ? "uvs1" : "uvs",
      });
      if (!atlas) throw Error("Unable to fit the UV charts into an atlas.");
      return atlas.meshes[0].geometry;
    }
  }
}

/** Run an edit on private buffers, retaining the previous item and its attributes for undo. */
export function modifyGeometry(
  item: Item,
  tool: GeometryTool,
  value = 0,
): Item {
  if (item.kind === "Sprite")
    throw Error("Use Object JSON to keep the camera-facing sprite.");
  if (item.mesh?.morphs?.length)
    throw Error("Bake morph targets before editing mesh attributes.");
  const source = item.mesh ? meshBuffers(item.mesh) : primitiveGeometry(item);
  if (!source) throw Error("Select a mesh or primitive.");
  let result: BufferGeometry | undefined;
  try {
    result = modify(source, tool, value);
    if (!result.drawCount)
      throw Error("This operation would remove all vertices.");
    if (tool === "Simplify" && result.drawCount >= source.drawCount)
      throw Error(
        "No triangles can be removed while preserving the mesh boundaries and seams.",
      );
    if (tool === "Tessellate" && result.drawCount === source.drawCount)
      throw Error("Reduce the edge length to split more triangles.");
    if (
      source.tangents &&
      [
        "Compute vertex normals",
        "Creased normals",
        "Tessellate",
        "Unwrap UVs",
      ].includes(tool)
    ) {
      result.tangents = result.uvs ? computeTangents(result) : undefined;
    }
    const mesh: MeshData = {
      mode: result.mode,
      positions: Array.from(result.positions),
    };
    if (item.mesh?.skin) {
      if (!result.joints || !result.weights)
        throw Error("This operation could not preserve the skin weights.");
      mesh.skin = {
        ...item.mesh.skin,
        joints: Array.from(result.joints),
        weights: Array.from(result.weights),
      };
    }
    if (result.indices) mesh.indices = Array.from(result.indices);
    if (result.normals) mesh.normals = Array.from(result.normals);
    if (result.tangents) mesh.tangents = Array.from(result.tangents);
    if (result.colors) mesh.colors = Array.from(result.colors);
    if (result.uvs) mesh.uvs = Array.from(result.uvs);
    if (result.uvs1) mesh.uvs1 = Array.from(result.uvs1);
    else if (item.mesh?.uvs1)
      throw Error("This operation could not preserve UV1.");
    return { ...item, kind: "Mesh", geometry: undefined, mesh };
  } finally {
    if (result !== source) result?.dispose();
    source.dispose();
  }
}
