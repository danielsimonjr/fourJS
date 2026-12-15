// Mesh editing, assembly and scene queries.
export { Sculptor, type SculptTool, type SculptSurface } from "../sculptor.js";
export { TileCreasedNormalsPlugin } from "../tile-creased-normals.js";
export { unwrapMeshUVs, type SceneUvAtlas } from "../unwrap-mesh-uvs.js";
export { collectVertexDirections } from "../vertex-directions.js";
export { reduceSceneVertices } from "../reduce-scene-vertices.js";
export { createMeshesFromInstances } from "../instance-mesh-group.js";
export {
  createMeshesFromMaterialGroups,
  createMultiMaterialObject,
} from "../material-mesh-groups.js";
export {
  SceneCollisionIndex,
  type SceneTriangleSource,
} from "../scene-collision.js";
export {
  SceneRaycaster,
  type SceneRayHit,
  type SceneRaycastObject,
} from "../scene-raycaster.js";
export { StaticBoxContact } from "@fourjs/input";
