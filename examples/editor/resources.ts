import { newId, object, readItem, checkCapacity, save } from "./project.js";
import { readMaterial } from "./material-options.js";
import { validateGeometry } from "./primitives.js";
import { kinds, type Item, type Session } from "./types.js";

/** Save a geometry resource without transform or paint. A bound rig requires the project. */
export function geometryResource(item: Item) {
  if (item.mesh?.skin)
    throw Error("Export the parent group or project to retain the skeleton.");
  const json = JSON.stringify({
    format: "fourJS.geometry",
    version: 1,
    kind: item.kind,
    id: item.geometryId,
    name: item.geometryName,
    userData: item.geometryData,
    mesh: item.mesh,
    geometry: item.geometry,
  });
  return new Blob([json], { type: "application/json" });
}

/** Recognize only the editor's versioned resource JSON. Other schemas go to the model loaders. */
export function readResource(
  value: unknown,
  session: Session,
): Item | true | undefined {
  if (!value || typeof value !== "object") return;
  const file = value as Record<string, unknown>;
  if (file.format !== "fourJS.geometry" && file.format !== "fourJS.material")
    return;
  if (file.version !== 1) throw Error("Unknown editor resource version.");
  if (file.format === "fourJS.geometry") {
    const kind = kinds.find((k) => k === file.kind);
    if (
      !kind ||
      kind === "Group" ||
      kind.endsWith(" Light") ||
      kind.endsWith(" Camera")
    )
      throw Error("Expected a fourJS geometry resource.");
    const item = readItem({
      ...object(kind, [0, 0, 0]),
      geometryName: file.name,
      geometryData: file.userData,
      mesh: file.mesh,
      geometry: file.geometry,
    });
    if (item.geometry) validateGeometry(item.kind, item.geometry);
    if (item.mesh?.skin)
      throw Error("Load the project that contains the skeleton.");
    item.name = item.geometryName ?? kind;
    return item;
  }
  const current = session.selected;
  if (
    !current ||
    current.kind === "Group" ||
    current.kind.endsWith(" Camera") ||
    current.kind.endsWith(" Light")
  )
    throw Error("Select an object before importing a material.");
  const material = readMaterial(file);
  const next = readItem({
    ...current,
    materialId: newId(),
    color: file.color,
    roughness: file.roughness,
    metalness: file.metalness,
    opacity: undefined,
    material: undefined,
    surface: undefined,
    emissive: undefined,
    texture: undefined,
    side: undefined,
    flatShading: undefined,
    wireframe: undefined,
    ...material,
  });
  const items = session.items.map((it) => (it === current ? next : it));
  checkCapacity(items);
  save({ name: session.name, settings: session.settings, items });
  session.update(next, "Import material");
  return true;
}
