import { readBoundedBytes } from "./bounded-body.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import {
  modelError,
  ModelBudget,
  packageReader,
  visitModelXml,
} from "./model-package.js";

/** Linear RGB channels and linear opacity, each in the unit range. */
export type AmfColor = readonly [number, number, number, number];
/** One material definition in an AMF file. */
export interface AmfMaterial {
  readonly id: number;
  readonly name: string;
  readonly color: AmfColor;
}
/** Native triangle geometry and the volume that owns its material binding. */
export interface AmfVolume {
  readonly name: string;
  readonly materialId?: number;
  readonly color: AmfColor;
  readonly mode: "triangles";
  readonly positions: Float32Array;
  readonly normals?: Float32Array;
  readonly indices: Uint32Array;
  readonly colors?: Float32Array;
}
/** Named print object and its renderable mesh volumes. */
export interface AmfObject {
  readonly id: number;
  readonly name: string;
  readonly volumes: readonly AmfVolume[];
}
/** AMF resource groups and mesh surfaces, with positions in metres. */
export interface AmfAsset {
  readonly name: string;
  readonly unit: string;
  readonly metersPerUnit: number;
  readonly objects: readonly AmfObject[];
  readonly materials: readonly AmfMaterial[];
}
/** Independent bounds for the file and cumulative decoded working storage. */
export type AmfLoaderOptions = MeshLoaderOptions;
type Rgba = [number, number, number, number];
interface RawVolume {
  name: string;
  materialId?: number;
  color?: AmfColor;
  indices: number[];
  colors: Map<number, AmfColor>;
}
interface RawMesh {
  positions: number[];
  normals: number[];
  colors: Map<number, AmfColor>;
  volumes: RawVolume[];
}
interface RawObject {
  id: number;
  name: string;
  color?: AmfColor;
  meshes: RawMesh[];
}
const scaleTable: Record<string, number> = {
  millimeter: 0.001,
  meter: 1,
  inch: 0.0254,
  foot: 0.3048,
  feet: 0.3048,
  micron: 1e-6,
};
const white: Rgba = [1, 1, 1, 1];
// Match r187's unpainted AMF tint (#aaaaff supplied as an sRGB color).
const defaultColor: Rgba = [0.4019777798, 0.4019777798, 1, 1];
function reject(message: string): never {
  return modelError("amf", message);
}
function integer(value: string | undefined): number {
  if (!value || !/^\d+$/.test(value) || Number(value) > 0xffffffff)
    reject("Invalid AMF resource or triangle index.");
  return Number(value);
}
function scalar(value: string): number {
  if (
    !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ||
    !Number.isFinite(Math.fround(Number(value)))
  )
    reject("Expected a finite AMF scalar.");
  return Number(value);
}

function finishMesh(
  mesh: RawMesh,
  object: RawObject,
  materials: Map<number, AmfMaterial>,
  budget: ModelBudget,
): AmfVolume[] {
  if (!mesh.positions.length || !mesh.volumes.length)
    reject("AMF mesh requires vertices and volumes.");
  if (mesh.normals.length && mesh.normals.length !== mesh.positions.length)
    reject("AMF vertex normals must be complete.");
  budget.take(4 * (mesh.positions.length + mesh.normals.length));
  const source = Float32Array.from(mesh.positions),
    sourceNormals = mesh.normals.length
      ? Float32Array.from(mesh.normals)
      : undefined;
  return mesh.volumes.map((volume) => {
    const material =
      volume.materialId === undefined
        ? undefined
        : materials.get(volume.materialId);
    // The upstream rook references material 1 without defining it. Keep the ID and use its object tint.
    const color =
      volume.color ?? material?.color ?? object.color ?? defaultColor;
    const painted = mesh.colors.size > 0 || volume.colors.size > 0;
    if (!volume.indices.length) reject("AMF volume requires triangles.");
    budget.take(4 * volume.indices.length);
    const indices = new Uint32Array(volume.indices.length);
    const keys = new Map<string, number>(),
      positions: number[] = [],
      normals: number[] = [],
      colors: number[] = [];
    for (let i = 0; i < indices.length; i++) {
      const v = volume.indices[i];
      if (v >= source.length / 3)
        reject("AMF vertex index exceeds vertex count.");
      if (!painted) {
        indices[i] = v;
        continue;
      }
      const rgba =
        volume.colors.get(Math.floor(i / 3)) ?? mesh.colors.get(v) ?? color;
      const key = v + "/" + rgba.join("/");
      let j = keys.get(key);
      if (j === undefined) {
        budget.take(64 + 12 * (7 + (sourceNormals ? 3 : 0)));
        j = keys.size;
        keys.set(key, j);
        positions.push(source[3 * v], source[3 * v + 1], source[3 * v + 2]);
        if (sourceNormals)
          normals.push(
            sourceNormals[3 * v],
            sourceNormals[3 * v + 1],
            sourceNormals[3 * v + 2],
          );
        colors.push(...rgba);
      }
      indices[i] = j;
    }
    return {
      name: volume.name,
      materialId: volume.materialId,
      color,
      mode: "triangles",
      positions: painted ? Float32Array.from(positions) : source,
      normals:
        painted && sourceNormals ? Float32Array.from(normals) : sourceNormals,
      colors: painted ? Float32Array.from(colors) : undefined,
      indices,
    };
  });
}

/** Reads raw AMF XML or one .amf model from a stored or deflated ZIP/ZIP64 archive. */
export function createAmfLoader(
  options: AmfLoaderOptions = {},
): AssetLoader<AmfAsset> {
  const { maximumBytes, maximumDecodedBytes, decode } = meshLoaderSettings(
    options,
    "AMF",
  );
  return {
    name: "amf",
    async load(response) {
      const buffer = await readBoundedBytes(response, maximumBytes, () =>
        reject("AMF exceeds maximumBytes."),
      );

      if (!decode) reject("AMF requires a UTF-8 decoder.");
      const budget = new ModelBudget(maximumDecodedBytes, "amf");
      let bytes = new Uint8Array(buffer);
      if (bytes[0] === 80 && bytes[1] === 75) {
        const archive = packageReader(bytes, decode, budget);
        const models = archive.names.filter((n) =>
          n.toLowerCase().endsWith(".amf"),
        );
        if (models.length !== 1)
          reject("Expected one .amf document in the archive.");
        bytes = await archive.read(models[0]);
      }
      budget.take(bytes.length * 2);
      const text = decode(
        bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
          ? bytes.buffer
          : bytes.slice().buffer,
      );
      let unit = "millimeter",
        scale = 0.001,
        name = "",
        seen = false,
        ns = "";
      const objects: RawObject[] = [],
        objectIds = new Set<number>(),
        materials = new Map<number, AmfMaterial>();
      let object: RawObject | undefined,
        mesh: RawMesh | undefined,
        volume: RawVolume | undefined,
        material: { id: number; name: string; color: AmfColor } | undefined;
      let vertex:
          { coords: number[]; normal: number[]; color?: AmfColor } | undefined,
        triangle: { indices: number[]; color?: AmfColor } | undefined;
      let rgba: Rgba | undefined,
        colorOwner = "",
        value = "",
        capture = "",
        metadataParent = "",
        meshCount = 0;
      const leaves = [
        "x",
        "y",
        "z",
        "nx",
        "ny",
        "nz",
        "v1",
        "v2",
        "v3",
        "r",
        "g",
        "b",
        "a",
      ];
      visitModelXml(
        text,
        reject,
        (tag) => {
          const { name: el, parent, attrs: a } = tag;
          if (!parent) {
            if (el !== "amf") reject("Expected an AMF root element.");
            seen = true;
            ns = tag.ns;
            unit = (a.unit ?? "millimeter").toLowerCase();
            if (!Object.hasOwn(scaleTable, unit))
              reject("Unsupported AMF length unit.");
            scale = scaleTable[unit];
            return;
          }
          if (tag.ns !== ns) reject("Unsupported AMF extension namespace.");
          if (
            [
              "constellation",
              "texture",
              "texmap",
              "map",
              "composite",
              "edge",
            ].includes(el)
          )
            reject("Unsupported AMF element: " + el);
          if (el === "object" && parent === "amf") {
            const id = integer(a.id);
            if (objectIds.has(id)) reject("Duplicate AMF object ID.");
            objectIds.add(id);
            budget.take(96);
            object = { id, name: "", meshes: [] };
            objects.push(object);
          } else if (el === "material" && parent === "amf") {
            const id = integer(a.id);
            if (materials.has(id)) reject("Duplicate AMF material ID.");
            budget.take(96);
            material = { id, name: "", color: white };
            materials.set(id, material);
          } else if (el === "mesh" && object && parent === "object") {
            budget.take(96);
            mesh = {
              positions: [],
              normals: [],
              colors: new Map(),
              volumes: [],
            };
            object.meshes.push(mesh);
            meshCount++;
          } else if (el === "volume" && mesh && parent === "mesh") {
            budget.take(96);
            volume = {
              name: "",
              materialId:
                a.materialid === undefined ? undefined : integer(a.materialid),
              indices: [],
              colors: new Map(),
            };
            mesh.volumes.push(volume);
          } else if (el === "vertex" && mesh && parent === "vertices") {
            vertex = { coords: [], normal: [] };
          } else if (el === "triangle" && volume && parent === "volume") {
            triangle = { indices: [] };
          } else if (el === "color") {
            if (
              !["vertex", "triangle", "object", "material", "volume"].includes(
                parent,
              )
            )
              reject("Unsupported AMF color binding.");
            budget.take(32);
            rgba = [1, 1, 1, 1];
            colorOwner = parent;
          } else if (el === "metadata" && a.type === "name") {
            capture = el;
            value = "";
            metadataParent = parent;
          } else if (leaves.includes(el)) {
            capture = el;
            value = "";
          }
        },
        (tag) => {
          const { name: el, parent } = tag;
          if (capture === el) {
            const s = value.trim();
            capture = "";
            value = "";
            if (el === "metadata") {
              if (metadataParent === "amf") name = s;
              else if (metadataParent === "object" && object) object.name = s;
              else if (metadataParent === "volume" && volume) volume.name = s;
              else if (metadataParent === "material" && material)
                material.name = s;
            } else if (
              parent === "coordinates" &&
              vertex &&
              ["x", "y", "z"].includes(el)
            ) {
              const v = Math.fround(scalar(s) * scale);
              if (!Number.isFinite(v))
                reject("AMF coordinate exceeds float32 range.");
              vertex.coords["xyz".indexOf(el)] = v;
            } else if (
              parent === "normal" &&
              vertex &&
              ["nx", "ny", "nz"].includes(el)
            )
              vertex.normal["xyz".indexOf(el[1])] = scalar(s);
            else if (
              parent === "triangle" &&
              triangle &&
              ["v1", "v2", "v3"].includes(el)
            )
              triangle.indices[Number(el[1]) - 1] = integer(s);
            else if (
              parent === "color" &&
              rgba &&
              ["r", "g", "b", "a"].includes(el)
            ) {
              const v = scalar(s);
              if (v < 0 || v > 1)
                reject("AMF color channel outside the unit range.");
              rgba["rgba".indexOf(el)] = v;
            } else reject("Invalid AMF scalar placement.");
          }
          if (el === "color" && rgba) {
            if (colorOwner === "vertex" && vertex) vertex.color = rgba;
            else if (colorOwner === "triangle" && triangle)
              triangle.color = rgba;
            else if (colorOwner === "object" && object) object.color = rgba;
            else if (colorOwner === "volume" && volume) volume.color = rgba;
            else if (colorOwner === "material" && material)
              material.color = rgba;
            else reject("Invalid AMF color owner.");
            rgba = undefined;
          } else if (el === "vertex" && mesh && vertex) {
            const { coords, normal, color } = vertex;
            if (
              ![0, 1, 2].every((i) => coords[i] !== undefined) ||
              (normal.length &&
                ![0, 1, 2].every((i) => normal[i] !== undefined))
            )
              reject("Incomplete AMF vertex attributes.");
            budget.take(8 * (3 + normal.length));
            if (color) mesh.colors.set(mesh.positions.length / 3, color);
            mesh.positions.push(...coords);
            mesh.normals.push(...normal);
            vertex = undefined;
          } else if (el === "triangle" && volume && triangle) {
            const { indices } = triangle;
            if (![0, 1, 2].every((i) => indices[i] !== undefined))
              reject("Incomplete AMF triangle indices.");
            budget.take(24);
            if (triangle.color)
              volume.colors.set(volume.indices.length / 3, triangle.color);
            volume.indices.push(...triangle.indices);
            triangle = undefined;
          } else if (el === "mesh") mesh = undefined;
          else if (el === "volume") volume = undefined;
          else if (el === "object") object = undefined;
          else if (el === "material") material = undefined;
        },
        (tag, chunk) => {
          if (capture === tag.name) {
            if (
              value.length + chunk.length >
              (capture === "metadata" ? 8192 : 128)
            )
              reject("Oversized AMF scalar or metadata.");
            value += chunk;
          }
        },
      );
      if (!seen || !objects.length || !meshCount)
        reject("Missing AMF mesh objects.");
      return {
        name,
        unit,
        metersPerUnit: scale,
        materials: [...materials.values()],
        objects: objects.map((o) => {
          if (!o.meshes.length) reject("AMF object requires a mesh.");
          return {
            id: o.id,
            name: o.name,
            volumes: o.meshes.flatMap((m) =>
              finishMesh(m, o, materials, budget),
            ),
          };
        }),
      };
    },
  };
}
