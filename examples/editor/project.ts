import { kinds, type Item, type Kind, type Vec } from "./types.ts";

/** Editable project data shared by the scene session and JSON file format. */
export interface Project {
  name: string;
  items: Item[];
}

/** Versioned browser storage key for the most recent autosave. */
export const storageKey = "fourJS.scene-editor.v1";

/** Maximum project file size accepted by the file picker and drop handler. */
export const maxBytes = 256 * 1024;
const format = "fourJS.scene-editor";
const invalid = "Choose a fourJS editor project saved as JSON.";

/** Generate a local ID even on HTTP origins without the secure-context UUID API. */
export function newId(): string {
  return crypto.getRandomValues(new Uint32Array(4)).join("-");
}

/** Create a visible item with a fresh ID, zero rotation and unit scale. */
export function object(
  kind: Kind,
  position: Vec,
  color = "#8054e8",
  roughness = 0.4,
  metalness = 0.15,
): Item {
  return {
    id: newId(),
    kind,
    name: kind,
    position,
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    color,
    roughness,
    metalness,
  };
}

/** Build the Lunar Rover starter project with independently editable assemblies. */
export function sample(): Project {
  return {
    name: "Lunar Rover",
    items: [
      object("Body", [0, 1.25, 0]),
      object("Cabin", [0, 2.25, 0.2], "#faf8f4", 0.35, 0.1),
      object("Wheels", [0, 0.69, 0], "#393847", 0.78, 0.04),
      object("Antenna", [0.55, 1.8, -1.1], "#ff9a18", 0.36, 0.12),
    ],
  };
}

/** Encode project data as versioned JSON for local storage or download. */
export function save(project: {
  name: string;
  items: readonly Item[];
}): string {
  return JSON.stringify({
    format,
    version: 1,
    name: project.name,
    items: project.items,
  });
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error(invalid);
  return value as Record<string, unknown>;
}

function name(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 64)
    throw Error(invalid);
  return value.trim();
}

function numberIn(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !(value >= min && value <= max))
    throw Error(invalid);
  return value;
}

function vector(value: unknown, min: number, max: number): Vec {
  if (!Array.isArray(value) || value.length !== 3) throw Error(invalid);
  return value.map((n) => numberIn(n, min, max)) as Vec;
}

function item(value: unknown): Item {
  const input = record(value);
  const kind = kinds.find((k) => k === input.kind);
  const { visible, color } = input;
  if (
    !kind ||
    typeof visible !== "boolean" ||
    typeof color !== "string" ||
    !/^#[a-f\d]{6}$/i.test(color)
  )
    throw Error(invalid);
  return {
    id: name(input.id),
    kind,
    name: name(input.name),
    visible,
    color,
    position: vector(input.position, -10000, 10000),
    rotation: vector(input.rotation, -36000, 36000),
    scale: vector(input.scale, 0.001, 1000),
    metalness: numberIn(input.metalness, 0, 1),
    roughness: numberIn(input.roughness, 0, 1),
  };
}

/** Limit the number of shapes before expanding rover assemblies into meshes. */
export function checkCapacity(items: readonly Item[]): void {
  const budget = items.reduce(
    (sum, it) =>
      sum + (["Wheels", "Body", "Cabin", "Antenna"].includes(it.kind) ? 16 : 1),
    0,
  );
  if (budget > 256)
    throw Error(
      "This scene exceeds the editor limit of 256 shapes. Each rover assembly counts as 16 shapes.",
    );
}

/** Validate a JSON project and its geometry budget before replacing the scene. */
export function load(source: string): Project {
  if (source.length > maxBytes)
    throw Error("Project files must be 256 KB or smaller.");
  const doc = record(JSON.parse(source));
  if (
    doc.format !== format ||
    doc.version !== 1 ||
    !Array.isArray(doc.items) ||
    doc.items.length > 256
  )
    throw Error(invalid);
  const items = doc.items.map(item);
  if (new Set(items.map((it) => it.id)).size !== items.length)
    throw Error(invalid);
  checkCapacity(items);
  return { name: name(doc.name), items };
}
