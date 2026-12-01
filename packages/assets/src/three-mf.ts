import {
  implicitNamespace,
  type ThreeMfImplicitFunction,
  type ThreeMfFunctionElement,
} from "./three-mf-implicit.js";
import type {
  ThreeMfGeometry,
  ThreeMfMetallicDisplay,
  ThreeMfProperties,
  ThreeMfRange,
} from "./three-mf-mesh-types.js";
export type {
  ThreeMfGeometry,
  ThreeMfMetallicDisplay,
  ThreeMfProperties,
  ThreeMfRange,
} from "./three-mf-mesh-types.js";
import {
  extendThreeMfMesh,
  type ThreeMfExtension,
} from "./three-mf-extension.js";
import {
  beamLatticeNamespace,
  ballLatticeNamespace,
  readLatticeTag,
  resolveThreeMfLattice,
  type PendingThreeMfLattice,
  type ThreeMfLattice,
} from "./three-mf-lattice.js";
import { readBoundedBytes } from "./bounded-body.js";
import { multiplyModelMatrices } from "./model-matrix.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  linearMeshChannel,
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import {
  modelDecimal,
  modelError,
  packageReader,
  partPath,
  ModelBudget,
  visitModelXml,
} from "./model-package.js";

function invalid3mf(message: string): never {
  return modelError("3mf", message);
}
const CORE = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02";
const MATERIAL =
  "http://schemas.microsoft.com/3dmanufacturing/material/2015/02";
const PRODUCTION =
  "http://schemas.microsoft.com/3dmanufacturing/production/2015/06";
// Each authored ID is uint32. The bounded OPC directory holds at most 4,096 parts.
const PART_ID_STRIDE = 2 ** 32;
const MODEL_REL =
  "http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const UNIT: Record<string, number> = {
  micron: 1e-6,
  millimeter: 1e-3,
  centimeter: 0.01,
  inch: 0.0254,
  foot: 0.3048,
  meter: 1,
};

/** A reference into the shared object resource table with a column-major affine matrix in metres. */
export interface ThreeMfReference {
  readonly objectId: number;
  readonly transform: Float32Array;
}
/** Mesh or composite object referenced by build items and other objects. */
export interface ThreeMfObject {
  /** Unique lookup key within the decoded build. Root objects retain their authored IDs. */
  readonly id: number;
  /** Authored file and local identifier for an object imported from a production model part. */
  readonly source?: { readonly part: string; readonly id: number };
  readonly name: string;
  readonly geometry?: ThreeMfGeometry;
  readonly lattice?: ThreeMfLattice;
  readonly components: readonly ThreeMfReference[];
}
/** Embedded texture file and its 3MF sampler declarations. */
export interface ThreeMfTexture {
  readonly id: number;
  readonly path: string;
  readonly contentType: string;
  readonly tileStyleU: string;
  readonly tileStyleV: string;
  /** Declared texture sampling mode. Missing and unrecognized modes use automatic filtering. */
  readonly filter?: string;
  readonly data: Uint8Array;
}
/** Converted build and resource graph; instances reference shared native mesh objects by numeric ID. */
export interface ThreeMfAsset {
  readonly unit: string;
  readonly metersPerUnit: number;
  readonly objects: readonly ThreeMfObject[];
  readonly build: readonly ThreeMfReference[];
  readonly instances: readonly ThreeMfReference[];
  readonly properties: readonly ThreeMfProperties[];
  readonly textures: readonly ThreeMfTexture[];
  /** Ordered implicit-function graphs, available even when display uses a fallback triangle mesh. */
  readonly implicitFunctions?: readonly ThreeMfImplicitFunction[];
  readonly ignoredExtensions: readonly string[];
}
/** Encoded archive limit (64 MiB) and cumulative package/model/geometry working budget (256 MiB). */
export interface ThreeMfLoaderOptions extends MeshLoaderOptions {
  /** Initial mesh handlers, applied in registration order for matching namespaces. */
  readonly extensions?: readonly ThreeMfExtension[];
}
interface RawObject {
  id: number;
  source?: ThreeMfObject["source"];
  name: string;
  pid: number;
  pindex: number;
  mesh: boolean;
  lattice?: PendingThreeMfLattice;
  components: ThreeMfReference[];
  positions: number[];
  triangles: number[];
}
interface Properties {
  id: number;
  kind: "base" | "color" | "texture";
  colors: number[][];
  names: string[];
  coords: number[][];
  textureId?: number;
  metallicDisplay?: Map<number, ThreeMfMetallicDisplay>;
}
interface RawTexture {
  id: number;
  path: string;
  contentType: string;
  tileStyleU: string;
  tileStyleV: string;
  filter: string;
}

function integer(value: string | undefined): number {
  if (
    !value ||
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(Number(value)) ||
    Number(value) > 0xffffffff
  )
    invalid3mf("Invalid 3MF resource or property index.");
  return Number(value);
}
function number(value: string | undefined): number {
  const result = modelDecimal(value);
  if (!Number.isFinite(Math.fround(result)))
    invalid3mf("Invalid 3MF numeric value.");
  return result;
}
function factor(value: string | undefined): number {
  const result = number(value);
  if (result < 0 || result > 1)
    invalid3mf("3MF metallic display factors must be in [0, 1].");
  return result;
}
function color(s: string): number[] {
  if (!/^#[\da-f]{6}(?:[\da-f]{2})?$/i.test(s))
    invalid3mf("Invalid 3MF display color.");
  const n = (i: number) => parseInt(s.slice(i, i + 2), 16) / 255;
  return [
    linearMeshChannel(n(1)),
    linearMeshChannel(n(3)),
    linearMeshChannel(n(5)),
    s.length === 9 ? n(7) : 1,
  ];
}
function matrix(s: string | undefined, scale: number): Float32Array {
  const values = s
    ? s.trim().split(/\s+/).map(number)
    : [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  if (values.length !== 12)
    invalid3mf("Expected twelve 3MF affine coefficients.");
  const m = new Float32Array(16);
  m[15] = 1;
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 3; r++) {
      m[4 * c + r] = values[3 * c + r] * (c === 3 ? scale : 1);
      if (!Number.isFinite(m[4 * c + r]))
        invalid3mf("3MF transform exceeds float32 range.");
    }
  return m;
}
function makeGeometry(
  raw: RawObject,
  tables: Map<number, Properties>,
  budget: ModelBudget,
): ThreeMfGeometry {
  const { positions, triangles } = raw,
    vertexCount = positions.length / 3,
    corners = (triangles.length / 7) * 3;
  budget.take(corners * 4);
  const indices = new Uint32Array(corners);
  const ranges: ThreeMfRange[] = [];
  let hasColors = false,
    hasUvs = false;
  for (let t = 0; t < triangles.length; t += 7) {
    const pid = triangles[t + 3];
    if (pid === -1) continue;
    const table = tables.get(pid);
    if (!table) invalid3mf("Unknown 3MF triangle property group.");
    if (table.kind === "texture") hasUvs = true;
    else hasColors = true;
  }
  const split = hasColors || hasUvs,
    mapped = new Map<string, number>(),
    xyz: number[] = [],
    rgba: number[] = [],
    uv: number[] = [];
  let at = 0;
  for (let t = 0; t < triangles.length; t += 7) {
    const pid = triangles[t + 3],
      table = tables.get(pid),
      first = triangles[t + 4];
    const material = table?.kind === "base" ? first : undefined;
    const prior = ranges.at(-1),
      propertyId = pid === -1 ? undefined : pid;
    if (
      prior &&
      prior.propertyId === propertyId &&
      prior.materialIndex === material
    )
      prior.indexCount += 3;
    else {
      budget.take(64);
      ranges.push({
        firstIndex: at,
        indexCount: 3,
        propertyId,
        materialIndex: material,
      });
    }
    for (let c = 0; c < 3; c++) {
      const vertex = triangles[t + c],
        property = triangles[t + 4 + c];
      if (vertex >= vertexCount)
        invalid3mf("3MF triangle vertex index out of range.");
      if (!split) {
        indices[at++] = vertex;
        continue;
      }
      const key = vertex + "/" + pid + "/" + property;
      let index = mapped.get(key);
      if (index === undefined) {
        const channels = hasColors ? 4 : 0,
          coords = hasUvs ? 2 : 0;
        budget.take(64 + 12 * (3 + channels + coords));
        index = mapped.size;
        mapped.set(key, index);
        xyz.push(
          positions[3 * vertex],
          positions[3 * vertex + 1],
          positions[3 * vertex + 2],
        );
        if (hasColors) {
          const v =
            table && table.kind !== "texture"
              ? table.colors[property]
              : [1, 1, 1, 1];
          if (!v) invalid3mf("3MF color property index out of range.");
          rgba.push(v[0], v[1], v[2], v[3]);
        }
        if (hasUvs) {
          const v = table?.kind === "texture" ? table.coords[property] : [0, 0];
          if (!v) invalid3mf("3MF texture coordinate index out of range.");
          uv.push(v[0], v[1]);
        }
      }
      indices[at++] = index;
    }
  }
  if (!split) budget.take(4 * positions.length);
  return {
    mode: "triangles",
    positions: Float32Array.from(split ? xyz : positions),
    indices,
    colors: hasColors ? Float32Array.from(rgba) : undefined,
    uvs: hasUvs ? Float32Array.from(uv) : undefined,
    ranges,
  };
}

/** Imports the primary 3MF build, applying declared units to coordinates and affine translations. */
export function createThreeMfLoader(
  options: ThreeMfLoaderOptions = {},
): AssetLoader<ThreeMfAsset> & {
  /** Register a mesh hook for subsequent parses and loads. */
  addExtension(extension: ThreeMfExtension): void;
  /** Parse a stored or deflated 3MF archive already held in memory. */
  parse(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<ThreeMfAsset>;
} {
  const { maximumBytes, maximumDecodedBytes, decode } = meshLoaderSettings(
    {
      ...options,
      maximumDecodedBytes: options.maximumDecodedBytes ?? 256 * 1024 * 1024,
    },
    "3MF",
  );
  const registered: ThreeMfExtension[] = [];
  function addExtension(extension: ThreeMfExtension) {
    if (
      typeof extension.namespace !== "string" ||
      !extension.namespace ||
      typeof extension.apply !== "function"
    )
      throw new TypeError(
        "A 3MF extension requires a namespace and apply function.",
      );
    registered.push(extension);
  }
  for (const extension of options.extensions ?? []) addExtension(extension);
  // Bind the registry before any response or model part is read asynchronously.
  function decoderForLoad() {
    const extensions = registered.slice();
    return async (
      bytes: ArrayBuffer | Uint8Array<ArrayBuffer>,
    ): Promise<ThreeMfAsset> => {
      if (bytes.byteLength > maximumBytes)
        invalid3mf("3MF exceeds maximumBytes.");
      if (!decode) invalid3mf("3MF requires a UTF-8 decoder.");
      const budget = new ModelBudget(maximumDecodedBytes, "3mf"),
        { read } = packageReader(
          ArrayBuffer.isView(bytes) ? bytes : new Uint8Array(bytes),
          decode,
          budget,
        );
      async function xmlPart(path: string): Promise<string> {
        const contents = await read(path);
        budget.take(2 * contents.length);
        return decode!(
          contents.byteOffset === 0 &&
            contents.byteLength === contents.buffer.byteLength
            ? contents.buffer
            : contents.slice().buffer,
        );
      }
      let modelPath = "";
      visitModelXml(
        await xmlPart("_rels/.rels"),
        invalid3mf,
        ({ name, ns, attrs }) => {
          if (
            ns === REL &&
            name === "Relationship" &&
            attrs.Type === MODEL_REL
          ) {
            if (modelPath || attrs.TargetMode === "External")
              invalid3mf("Expected one internal 3MF start part.");
            modelPath = partPath(attrs.Target, "", invalid3mf);
          }
        },
      );
      if (!modelPath) invalid3mf("Missing 3MF model relationship.");
      let unit = "millimeter";
      const partIndices = new Map([[modelPath, 0]]);
      const extensionParts = new Map<
        string,
        {
          xml: string;
          hooks: { extension: ThreeMfExtension; prefix: string }[];
        }
      >();

      const rawObjects = new Map<number, RawObject>(),
        tables = new Map<number, Properties>(),
        textureDefs = new Map<number, RawTexture>();
      const implicitFunctions: ThreeMfImplicitFunction[] = [];
      const displays = new Map<number, ThreeMfMetallicDisplay[]>();
      const displayRefs: { table: Properties; index: number; id: number }[] =
        [];
      const ids = new Set<number>(),
        ignored = new Set<string>(),
        build: ThreeMfReference[] = [];
      async function parsePart(path: string, partIndex: number) {
        let partUnit = "millimeter",
          scale = 0.001,
          seenModel = false,
          latticeOpen = false,
          ignoredDepth = 0,
          current: RawObject | undefined,
          properties: Properties | undefined,
          display: ThreeMfMetallicDisplay[] | undefined,
          baseDisplayId: string | undefined;
        function localId(input: string): number {
          return partIndex * PART_ID_STRIDE + integer(input);
        }
        function id(input: string): number {
          const raw = integer(input);
          const n = partIndex * PART_ID_STRIDE + raw;
          if (raw === 0 || ids.has(n))
            invalid3mf("Duplicate or zero 3MF resource ID.");
          ids.add(n);
          return n;
        }
        const implicitStack: ThreeMfFunctionElement[][] = [];
        const xml = await xmlPart(path);
        const handled = new Set<string>();
        visitModelXml(
          xml,
          invalid3mf,
          (tag) => {
            const { name, ns, namespaces, attrs: a, parent } = tag;
            if (ignoredDepth) {
              ignoredDepth++;
              return;
            }
            if (
              implicitStack.length ||
              (ns === implicitNamespace &&
                name === "implicitfunction" &&
                parent === "resources")
            ) {
              const children: ThreeMfFunctionElement[] = [];
              const element = { namespace: ns, name, attributes: a, children };
              budget.take(128 + 40 * Object.keys(a).length);
              const siblings = implicitStack.at(-1);
              if (siblings) siblings.push(element);
              else
                implicitFunctions.push({
                  id: id(a.id),
                  source: { part: path, id: integer(a.id) },
                  declaration: element,
                });
              implicitStack.push(children);
              return;
            }
            if (ns === beamLatticeNamespace || ns === ballLatticeNamespace) {
              const opens =
                ns === beamLatticeNamespace &&
                name === "beamlattice" &&
                parent === "mesh";
              if (current?.mesh && (opens || latticeOpen)) {
                if (opens) latticeOpen = true;
                current.lattice = readLatticeTag(
                  tag,
                  current.lattice,
                  scale,
                  budget,
                );
                if (
                  name === "beamlattice" &&
                  (a.clippingmode ?? a.clipping ?? "none") !== "none"
                )
                  ignored.add(beamLatticeNamespace + "#clipping");
              }
              return;
            }
            if (ns !== CORE && ns !== MATERIAL) {
              ignoredDepth = 1;
              if (ns && !handled.has(ns)) ignored.add(ns);
              return;
            }
            if (name === "model" && ns === CORE && parent === "") {
              seenModel = true;
              const prefixes = new Map(
                Object.entries(namespaces).map(([prefix, uri]) => [
                  uri,
                  prefix,
                ]),
              );
              const hooks = extensions.flatMap((extension) => {
                const prefix = prefixes.get(extension.namespace);
                if (prefix === undefined) return [];
                handled.add(extension.namespace);
                return [{ extension, prefix }];
              });
              if (hooks.length) extensionParts.set(path, { xml, hooks });
              partUnit = a.unit ?? partUnit;
              if (partIndex === 0) unit = partUnit;
              if (!Object.hasOwn(UNIT, partUnit))
                invalid3mf("Unknown 3MF model unit.");
              scale = UNIT[partUnit];
              for (const prefix of (a.requiredextensions ?? "")
                .trim()
                .split(/\s+/)
                .filter(Boolean))
                if (
                  namespaces[prefix] !== implicitNamespace &&
                  namespaces[prefix] !== MATERIAL &&
                  namespaces[prefix] !== PRODUCTION &&
                  namespaces[prefix] !== beamLatticeNamespace &&
                  namespaces[prefix] !== ballLatticeNamespace &&
                  !handled.has(namespaces[prefix])
                )
                  invalid3mf("Unsupported required 3MF extension: " + prefix);
            } else if (
              name === "object" &&
              parent === "resources" &&
              ns === CORE
            ) {
              budget.take(224);
              current = {
                id: id(a.id),
                source: partIndex
                  ? { part: path, id: integer(a.id) }
                  : undefined,
                name: a.name ?? "",
                pid: a.pid === undefined ? -1 : localId(a.pid),
                pindex: integer(a.pindex ?? "0"),
                mesh: false,
                components: [],
                positions: [],
                triangles: [],
              };
              rawObjects.set(current.id, current);
            } else if (name === "mesh" && parent === "object" && current) {
              if (current.mesh) invalid3mf("Duplicate 3MF object mesh.");
              current.mesh = true;
            } else if (
              name === "vertex" &&
              parent === "vertices" &&
              current?.mesh
            ) {
              budget.take(24);
              for (const axis of ["x", "y", "z"]) {
                const v = Math.fround(number(a[axis]) * scale);
                if (!Number.isFinite(v))
                  invalid3mf("3MF vertex exceeds float32 range.");
                current.positions.push(v);
              }
            } else if (
              name === "triangle" &&
              parent === "triangles" &&
              current?.mesh
            ) {
              budget.take(56);
              const pid = a.pid === undefined ? current.pid : localId(a.pid),
                p1 = a.p1 === undefined ? current.pindex : integer(a.p1);
              current.triangles.push(
                integer(a.v1),
                integer(a.v2),
                integer(a.v3),
                pid,
                p1,
                a.p2 === undefined ? p1 : integer(a.p2),
                a.p3 === undefined ? p1 : integer(a.p3),
              );
            } else if (
              (name === "component" && parent === "components" && current) ||
              (name === "item" && parent === "build")
            ) {
              if (name === "item" && partIndex !== 0) return;
              let targetIndex = partIndex;
              for (const key of Object.keys(a)) {
                if (!key.endsWith(":path")) continue;
                const target = a[key];
                if (
                  namespaces[key.slice(0, -5)] !== PRODUCTION ||
                  partIndex !== 0 ||
                  !target.startsWith("/") ||
                  target.startsWith("//")
                )
                  invalid3mf("Invalid 3MF production component path.");
                const resolved = partPath(target, path, invalid3mf);
                if (resolved === modelPath)
                  invalid3mf("A 3MF production path must select a child part.");
                targetIndex = partIndices.get(resolved) ?? partIndices.size;
                partIndices.set(resolved, targetIndex);
              }
              budget.take(128);
              const ref = {
                objectId: targetIndex * PART_ID_STRIDE + integer(a.objectid),
                transform: matrix(a.transform, scale),
              };
              if (name === "item") build.push(ref);
              else current!.components.push(ref);
            } else if (
              parent === "resources" &&
              ["basematerials", "colorgroup", "texture2dgroup"].includes(name)
            ) {
              budget.take(128);
              properties = {
                id: id(a.id),
                kind:
                  name === "basematerials"
                    ? "base"
                    : name === "colorgroup"
                      ? "color"
                      : "texture",
                colors: [],
                names: [],
                coords: [],
                textureId:
                  name === "texture2dgroup" ? localId(a.texid) : undefined,
              };
              tables.set(properties.id, properties);
              baseDisplayId =
                name === "basematerials" ? a.displaypropertiesid : undefined;
            } else if (
              (name === "base" && parent === "basematerials") ||
              (name === "color" && parent === "colorgroup")
            ) {
              if (!properties) invalid3mf("Missing 3MF property table.");
              budget.take(80);
              const displayId = a.displaypropertiesid ?? baseDisplayId;
              if (name === "base" && displayId !== undefined) {
                budget.take(40);
                displayRefs.push({
                  table: properties,
                  index: properties.colors.length,
                  id: localId(displayId),
                });
              }
              properties.colors.push(color(a.displaycolor ?? a.color));
              properties.names.push(a.name ?? "");
            } else if (
              name === "tex2coord" &&
              parent === "texture2dgroup" &&
              properties
            ) {
              budget.take(40);
              properties.coords.push([number(a.u), number(a.v)]);
            } else if (name === "texture2d" && parent === "resources") {
              const i = id(a.id);
              if (!["image/png", "image/jpeg"].includes(a.contenttype))
                invalid3mf("Unsupported 3MF texture content type.");
              textureDefs.set(i, {
                id: i,
                path: partPath(a.path, path, invalid3mf),
                contentType: a.contenttype,
                tileStyleU: a.tilestyleu ?? "wrap",
                tileStyleV: a.tilestylev ?? "wrap",
                filter: a.filter ?? "auto",
              });
            } else if (
              ns === MATERIAL &&
              name === "pbmetallicdisplayproperties" &&
              parent === "resources"
            ) {
              budget.take(64);
              display = [];
              displays.set(id(a.id), display);
            } else if (
              ns === MATERIAL &&
              name === "pbmetallic" &&
              parent === "pbmetallicdisplayproperties" &&
              display
            ) {
              budget.take(64);
              display.push({
                name: a.name ?? "",
                metalness: factor(a.metallicness),
                roughness: factor(a.roughness),
              });
            } else if (
              ns === MATERIAL &&
              ![
                "colorgroup",
                "texture2d",
                "texture2dgroup",
                "color",
                "tex2coord",
              ].includes(name)
            ) {
              ignored.add(ns + "#" + name);
            }
          },
          ({ name, ns }) => {
            if (ignoredDepth) {
              ignoredDepth--;
              return;
            }
            if (implicitStack.length) {
              implicitStack.pop();
              return;
            }
            if (ns === MATERIAL && name === "pbmetallicdisplayproperties")
              display = undefined;
            if (ns === beamLatticeNamespace && name === "beamlattice")
              latticeOpen = false;
            if (ns === CORE && name === "object") current = undefined;
            if (
              (ns === CORE || ns === MATERIAL) &&
              ["basematerials", "colorgroup", "texture2dgroup"].includes(name)
            )
              properties = undefined;
          },
        );
        if (!seenModel) invalid3mf("Missing 3MF model.");
      }
      await parsePart(modelPath, 0);
      if (partIndices.size > 1) {
        const slash = modelPath.lastIndexOf("/") + 1;
        const rels =
          modelPath.slice(0, slash) +
          "_rels/" +
          modelPath.slice(slash) +
          ".rels";
        const allowed = new Set<string>();
        visitModelXml(
          await xmlPart(rels),
          invalid3mf,
          ({ name, ns, attrs }) => {
            if (
              ns === REL &&
              name === "Relationship" &&
              attrs.Type === MODEL_REL
            ) {
              if (attrs.TargetMode === "External")
                invalid3mf(
                  "3MF model relationships must stay inside the package.",
                );
              allowed.add(partPath(attrs.Target, modelPath, invalid3mf));
            }
          },
        );
        for (const [path, index] of partIndices) {
          if (index === 0) continue;
          if (!allowed.has(path))
            invalid3mf("Missing 3MF model part relationship.");
          await parsePart(path, index);
        }
      }
      for (const ref of displayRefs) {
        const entries = displays.get(ref.id);
        // A base may reference a different optional display model.
        if (!entries) continue;
        const entry = entries[ref.index];
        if (!entry)
          invalid3mf("Missing indexed 3MF metallic display property.");
        (ref.table.metallicDisplay ??= new Map()).set(ref.index, entry);
      }
      if (!build.length) invalid3mf("Missing 3MF model or build items.");
      const objects: ThreeMfObject[] = [],
        lookup = new Map<number, ThreeMfObject>();
      for (const raw of rawObjects.values()) {
        if (raw.mesh === !!raw.components.length)
          invalid3mf("Expected a mesh or component assembly per 3MF object.");
        for (const ref of raw.components)
          if (!rawObjects.has(ref.objectId))
            invalid3mf("Unknown 3MF component object.");
        const part = raw.source?.part ?? modelPath;
        const declared = extensionParts.get(part);
        let geometry = raw.mesh ? makeGeometry(raw, tables, budget) : undefined;
        const sourceVertexOrder = !geometry?.colors && !geometry?.uvs;
        if (geometry && declared)
          geometry = extendThreeMfMesh(
            geometry,
            declared.hooks,
            declared.xml,
            part,
            raw.source?.id ?? raw.id,
            tables,
            budget,
          );
        const object = {
          id: raw.id,
          source: raw.source,
          name: raw.name,
          components: raw.components,
          lattice: raw.lattice
            ? resolveThreeMfLattice(
                raw.lattice,
                sourceVertexOrder &&
                  geometry?.positions.length === raw.positions.length
                  ? geometry.positions
                  : raw.positions,
                budget,
              )
            : undefined,
          geometry,
        };
        objects.push(object);
        lookup.set(object.id, object);
      }
      const active = new Set<number>(),
        depths = new Map<number, number>();
      function depth(object: ThreeMfObject): number {
        const known = depths.get(object.id);
        if (known !== undefined) return known;
        if (active.has(object.id) || active.size >= 128)
          invalid3mf("Cyclic or too-deep 3MF component graph.");
        active.add(object.id);
        let n = 1;
        for (const child of object.components)
          n = Math.max(n, 1 + depth(lookup.get(child.objectId)!));
        active.delete(object.id);
        if (n > 128) invalid3mf("Too-deep 3MF component graph.");
        depths.set(object.id, n);
        return n;
      }
      for (const object of objects) depth(object);
      const instances: ThreeMfReference[] = [];
      function instance(ref: ThreeMfReference, parent?: Float32Array): void {
        const object = lookup.get(ref.objectId);
        if (!object) invalid3mf("Unknown 3MF build object.");
        budget.take(128);
        const transform = parent
          ? multiplyModelMatrices(parent, ref.transform, () =>
              invalid3mf("Composed 3MF transform exceeds float32 range."),
            )
          : ref.transform;
        if (object.geometry) {
          instances.push({ objectId: object.id, transform });
          return;
        }
        for (const child of object.components) instance(child, transform);
      }
      for (const ref of build) instance(ref);
      for (const table of tables.values())
        if (table.textureId !== undefined && !textureDefs.has(table.textureId))
          invalid3mf("Unknown 3MF texture resource.");
      const textures: ThreeMfTexture[] = [],
        textureCache = new Map<string, Uint8Array>();
      for (const t of textureDefs.values()) {
        let data = textureCache.get(t.path);
        if (!data) {
          data = await read(t.path);
          textureCache.set(t.path, data);
        }
        textures.push({ ...t, data });
      }
      return {
        unit,
        metersPerUnit: UNIT[unit],
        objects,
        build,
        instances,
        properties: [...tables.values()],
        implicitFunctions,
        textures,
        ignoredExtensions: [...ignored],
      };
    };
  }
  return {
    name: "3mf",
    addExtension,
    parse(bytes) {
      return decoderForLoad()(bytes);
    },
    async load(response) {
      const parse = decoderForLoad();
      const bytes = await readBoundedBytes(response, maximumBytes, () =>
        invalid3mf("3MF exceeds maximumBytes."),
      );
      return parse(bytes);
    },
  };
}
