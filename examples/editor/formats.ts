import {
  exportMeshSceneGlb,
  exportMeshSceneGltf,
  exportMeshSceneObj,
  exportMeshScenePly,
  exportMeshSceneStl,
  exportMeshSceneUsdz,
} from "fourJS";
import { sceneJson } from "./model-json.js";
import type { Group, Node } from "fourJS/scene";
import { sceneAnimation } from "./model-animation.js";
import type { Item } from "./types.js";

/** Primary model files. Supply their local buffers, images and material libraries alongside them. */
export const modelExtensions: string[] = [
  "drc",
  "js",
  "glb",
  "gltf",
  "obj",
  "ply",
  "stl",
  "json",
  "dae",
  "fbx",
  "usd",
  "usda",
  "usdc",
  "usdz",
  "3dm",
  "3ds",
  "3mf",
  "amf",
  "kmz",
  "ldr",
  "mpd",
  "md2",
  "pcd",
  "svg",
  "vox",
  "wrl",
  "xyz",
  "zip",
];

/** Scene export choices. A binary suffix selects the alternate encoding of that format. */
export const exportExtensions: string[] = [
  "glb",
  "gltf",
  "obj",
  "ply",
  "ply-binary",
  "stl",
  "stl-binary",
  "usdz",
  "json",
];

/** Load all selected models as editable snapshots with no remote resource access. */
export async function importModels(files: File[]): Promise<Item[]> {
  const { readModels } = await import("./model-readers.js");
  return readModels(files, modelExtensions);
}

/** Serialize the native scene while the viewport exposes its original materials. */
export function exportModel(
  scene: Group,
  extension: string,
  items: readonly Item[] = [],
  selectedId?: string,
): Blob {
  const format = extension.toLowerCase().replace(/^\./, "");
  const animation = ["glb", "gltf", "usdz"].includes(format)
    ? sceneAnimation(scene, items)
    : undefined;
  const options = {
    animations: animation ? [animation] : undefined,
    materials: true,
    onlyVisible: true,
    trs: true,
    lights: true,
    cameras: true,
  };
  const binary = "application/octet-stream";
  switch (format) {
    case "glb":
      return new Blob([exportMeshSceneGlb(scene, options)], {
        type: "model/gltf-binary",
      });
    case "gltf":
      return new Blob([exportMeshSceneGltf(scene, options)], {
        type: "model/gltf+json",
      });
    case "obj": {
      let selected: Node | undefined = selectedId ? undefined : scene;
      if (selectedId)
        scene.traverse((node) => {
          if (node.metadata.editorId === selectedId) selected = node;
        });
      if (!selected) throw new Error("Select an object to export.");
      const obj = exportMeshSceneObj(selected);
      if (!/^(?:p|l|f) /m.test(obj))
        throw new Error("Choose an object with geometry to export.");
      return new Blob([obj], { type: "model/obj" });
    }
    case "ply":
      return new Blob([exportMeshScenePly(scene)], { type: "text/plain" });
    case "ply-binary":
      return new Blob([exportMeshScenePly(scene, "binary_little_endian")], {
        type: binary,
      });
    case "stl":
      return new Blob([exportMeshSceneStl(scene)], { type: "model/stl" });
    case "stl-binary":
      return new Blob([exportMeshSceneStl(scene, "binary")], {
        type: "model/stl",
      });
    case "usdz":
      return new Blob(
        [exportMeshSceneUsdz(scene, { onlyVisible: true, animation })],
        {
          type: "model/vnd.usdz+zip",
        },
      );
    case "json":
      return new Blob(
        [
          JSON.stringify(
            sceneJson(scene, sceneAnimation(scene, items, true)?.clip, items),
          ),
        ],
        {
          type: "application/json",
        },
      );
    default:
      throw new Error("Unsupported model export format.");
  }
}
