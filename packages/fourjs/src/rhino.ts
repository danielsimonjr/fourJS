import { requireHierarchyDepth } from "./hierarchy-limit.js";
import type { RhinoAsset, RhinoObject } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import { Matrix4 } from "@fourjs/math";
import { CameraFacingSprite, Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";
import { rasterRhinoTextDot } from "./rhino-text-dot.js";
import { instantiateRhinoLight } from "./rhino-light.js";

/** Constructs native layer, object and block groups in Rhino model coordinates. Repeated placements share draw resources. */
export function instantiateRhino(
  asset: RhinoAsset,
  options: { maximumBlockObjects?: number } = {},
) {
  const scene = new Group(),
    meshes: Mesh<StandardMaterial | UnlitMaterial>[] = [];
  const lights: ReturnType<typeof instantiateRhinoLight>[] = [];
  const textDots: CameraFacingSprite[] = [];
  const labels = new Map<RhinoObject, ReturnType<typeof rasterRhinoTextDot>>();
  let remaining = asset.textDotRasterBytes ?? 64 * 1024 * 1024;
  if (!Number.isSafeInteger(remaining) || remaining < 0)
    throw new RangeError(
      "Rhino textDotRasterBytes must be a nonnegative safe integer.",
    );
  const maximum = options.maximumBlockObjects ?? 1_000_000;
  if (!Number.isSafeInteger(maximum) || maximum < 0)
    throw new RangeError(
      "Rhino maximumBlockObjects must be a nonnegative safe integer.",
    );
  const layers = new Map(asset.layers.map((layer) => [layer.id, new Group()]));
  const indices = new Map<number, Group>();
  const resources = new Map<
    RhinoObject,
    { geometry: BufferGeometry; material: StandardMaterial | UnlitMaterial }[]
  >();
  const active = new Set<string>();
  let count = 0;
  function dispose() {
    scene.parent?.remove(scene);
    for (const sprite of textDots) sprite.dispose();
    for (const { texture, material } of labels.values()) {
      material.dispose();
      texture.dispose();
    }
    labels.clear();
    for (const mesh of meshes) mesh.dispose();
    for (const group of resources.values())
      for (const { geometry, material } of group) {
        geometry.dispose();
        material.dispose();
      }
    resources.clear();
  }
  function place(object: RhinoObject, parent: Group, member: boolean): Group {
    if (member && ++count > maximum)
      throw new RangeError(
        "Rhino block expansion exceeds maximumBlockObjects.",
      );
    const group = new Group();
    group.name = object.name;
    group.visible = object.visible;
    if (member) {
      let layer = indices.get(object.layerIndex);
      while (layer) {
        group.visible &&= layer.visible;
        layer = layer.parent instanceof Group ? layer.parent : undefined;
      }
    }
    parent.add(group);
    if (object.instance) {
      group.transform.matrixAutoUpdate = false;
      group.transform.setLocalMatrix(
        new Matrix4().fromArray(object.instance.transform),
      );
    }
    if (object.textDot) {
      let label = labels.get(object);
      if (!label) {
        label = rasterRhinoTextDot(object.textDot, remaining);
        remaining -= label.texture.width * label.texture.height * 4;
        labels.set(object, label);
      }
      const sprite = new CameraFacingSprite(label.material, {
        width: label.width,
        height: label.height,
      });
      sprite.name = object.name;
      sprite.transform.position.fromArray(object.textDot.point);
      group.add(sprite);
      textDots.push(sprite);
    }
    if (object.light) {
      const light = instantiateRhinoLight(object.light);
      light.name = object.name;
      light.visible = object.light.enabled;
      group.add(light);
      lights.push(light);
    }
    if (!object.primitives.length) return group;
    let draws = resources.get(object);
    if (!draws) {
      draws = [];
      resources.set(object, draws);
      for (const p of object.primitives) {
        const geometry = new BufferGeometry(p);
        try {
          if (p.mode === "triangles" && !p.normals)
            geometry.computeVertexNormals();
          const color = p.colors ? ([1, 1, 1, 1] as const) : object.color;
          const material =
            p.mode === "triangles"
              ? new StandardMaterial({
                  baseColor: color,
                  vertexColors: !!p.colors,
                  metalness: 0,
                })
              : new UnlitMaterial({ color, vertexColors: !!p.colors });
          draws.push({ geometry, material });
        } catch (error) {
          geometry.dispose();
          throw error;
        }
      }
    }
    for (const draw of draws) {
      const mesh = new Mesh<StandardMaterial | UnlitMaterial>(
        draw.geometry,
        draw.material,
      );
      mesh.name = object.name;
      group.add(mesh);
      meshes.push(mesh);
    }
    return group;
  }
  try {
    // Measured before linking, so a deep chain is refused before a node is
    // attached. A layer that is its own ancestor is marked and left to the
    // scene graph, which refuses the cycle when the layers are linked.
    const cyclic = -1;
    const parents = new Map(asset.layers.map((l) => [l.id, l.parentId]));
    const depths = new Map<string, number>();
    for (const layer of asset.layers) {
      const chain: string[] = [];
      const walked = new Set<string>();
      let id: string | undefined = layer.id;
      while (
        id !== undefined &&
        parents.has(id) &&
        !depths.has(id) &&
        !walked.has(id)
      ) {
        walked.add(id);
        chain.push(id);
        id = parents.get(id);
      }
      let depth = id === undefined ? 0 : (depths.get(id) ?? 0);
      if (id !== undefined && walked.has(id)) depth = cyclic;
      for (let i = chain.length - 1; i >= 0; i--) {
        if (depth !== cyclic) requireHierarchyDepth(++depth, "Rhino layer");
        depths.set(chain[i], depth);
      }
    }
    const layerDepths = new Map<number, number>();
    for (const layer of asset.layers) {
      const group = layers.get(layer.id)!;
      group.name = layer.name;
      group.visible = layer.visible;
      (layers.get(layer.parentId) ?? scene).add(group);
      indices.set(layer.index, group);
      layerDepths.set(layer.index, depths.get(layer.id) ?? 0);
    }
    const frames: {
      objects: readonly RhinoObject[];
      next: number;
      parent?: Group;
      /** Nesting level of `parent`, counting its layers and enclosing blocks. */
      level?: number;
      definition?: string;
    }[] = [{ objects: asset.objects, next: 0 }];
    while (frames.length) {
      const frame = frames[frames.length - 1];
      if (frame.next === frame.objects.length) {
        if (frame.definition) active.delete(frame.definition);
        frames.pop();
        continue;
      }
      const obj = frame.objects[frame.next++];
      const parent = frame.parent ?? indices.get(obj.layerIndex) ?? scene;
      const group = place(obj, parent, frame.parent !== undefined);
      if (!obj.instance) continue;
      const id = obj.instance.definitionId;
      if (active.has(id)) throw new RangeError("Cyclic Rhino block reference.");
      const children = asset.definitions?.get(id);
      if (children) {
        const level = (frame.level ?? layerDepths.get(obj.layerIndex) ?? 0) + 1;
        requireHierarchyDepth(level + 1, "Rhino block");
        active.add(id);
        frames.push({
          objects: children,
          next: 0,
          parent: group,
          level,
          definition: id,
        });
      }
    }
  } catch (e) {
    dispose();
    throw e;
  }
  return { scene, meshes, lights, textDots, dispose };
}
