import { readBoundedBytes } from "./bounded-body.js";
import type { ColladaMeshDraw } from "./collada-draw.js";
export type { ColladaMeshDraw } from "./collada-draw.js";
import {
  type Element,
  reject,
  integer,
  local,
  children,
  one,
  numbers,
} from "./collada-xml.js";
import { buildVisualScene, type ColladaScene } from "./collada-visual.js";
import { splitMeshPolygon } from "./mesh-polygon.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import { ModelBudget, decodeModelXml, visitModelXml } from "./model-package.js";

function source(el: Element, budget: ModelBudget) {
  const accessor = one(one(el, "technique_common"), "accessor");
  const id = local(accessor.attrs.source);
  const data = children(el, "float_array").find((c) => c.attrs.id === id);
  if (!data) reject("Missing COLLADA float array.");
  const values = numbers(data, budget);
  const count = integer(accessor.attrs.count),
    stride = integer(accessor.attrs.stride ?? "1"),
    offset = integer(accessor.attrs.offset ?? "0");
  const params = children(accessor, "param");
  const components = params.flatMap((p, i) => (p.attrs.name ? [i] : []));
  const declared = integer(data.attrs.count);
  if (
    (values.length !== declared &&
      !(declared === count && values.length === declared * stride)) ||
    !stride ||
    params.length > stride ||
    !components.length ||
    offset > values.length
  )
    reject("Invalid COLLADA accessor.");
  // Some exporters write a scalar count here. Only complete, physically present tuples are addressable.
  const available = Math.max(
    0,
    1 + Math.floor((values.length - offset - params.length) / stride),
  );
  return {
    values,
    count: Math.min(count, available),
    stride,
    offset,
    components,
  };
}
const primitiveNames = new Set([
  "lines",
  "triangles",
  "linestrips",
  "tristrips",
  "trifans",
  "polylist",
  "polygons",
]);

interface Stream {
  source: ReturnType<typeof source>;
  offset: number;
}
function primitiveIndices(
  p: Element,
  width: number,
  budget: ModelBudget,
  position: Stream,
): number[] {
  if (!width) reject("Missing COLLADA primitive inputs.");
  const count = integer(p.attrs.count);
  if (p.name === "lines" || p.name === "triangles") {
    const indices = numbers(one(p, "p"), budget, true);
    if (indices.length !== count * width * (p.name === "lines" ? 2 : 3))
      reject("Invalid COLLADA index count.");
    return indices;
  }
  const expanded: number[] = [];
  function corner(indices: number[], idx: number) {
    budget.take(width * 8);
    for (let j = 0; j < width; j++) expanded.push(indices[idx * width + j]);
  }
  function polygon(indices: number[], base: number, size: number) {
    if (!Number.isInteger(size) || size < 3)
      reject("Invalid COLLADA polygon size.");
    if (size === 3) {
      for (const i of [0, 1, 2]) corner(indices, base + i);
      return;
    }
    const s = position.source;
    if (s.components.length < 3)
      reject("Expected 3D COLLADA polygon positions.");
    budget.take(size * 20);
    const xyz = new Float32Array(size * 3),
      ids = Array.from({ length: size }, (_, i) => i);
    for (const i of ids) {
      const index = indices[(base + i) * width + position.offset];
      if (index >= s.count) reject("COLLADA position index out of range.");
      for (let j = 0; j < 3; j++)
        xyz[i * 3 + j] =
          s.values[s.offset + index * s.stride + s.components[j]];
    }
    splitMeshPolygon(
      ids,
      xyz,
      (face) => {
        // Preserve the established corner order for convex authored quads.
        // Concave faces arrive as individual, consistently wound triangles.
        if (face.length === 4) {
          for (const i of [0, 1, 3, 1, 2, 3]) corner(indices, base + face[i]);
          return;
        }
        for (let j = 1; j + 1 < face.length; j++) {
          corner(indices, base + face[0]);
          corner(indices, base + face[j]);
          corner(indices, base + face[j + 1]);
        }
      },
      (bytes) => budget.take(bytes),
      reject,
    );
  }
  if (p.name === "polylist") {
    const sizes = numbers(one(p, "vcount"), budget, true),
      indices = numbers(one(p, "p"), budget, true);
    if (
      sizes.length !== count ||
      sizes.reduce((a, b) => a + b, 0) * width !== indices.length
    )
      reject("Invalid COLLADA polygon counts.");
    let base = 0;
    for (const size of sizes) {
      polygon(indices, base, size);
      base += size;
    }
    return expanded;
  }
  const groups = children(p, "p");
  if (groups.length !== count) reject("Invalid COLLADA strip or fan count.");
  for (const group of groups) {
    const indices = numbers(group, budget, true),
      length = indices.length / width;
    if (p.name === "polygons") {
      polygon(indices, 0, length);
      continue;
    }
    const lines = p.name === "linestrips",
      minimum = lines ? 2 : 3;
    if (!Number.isInteger(length) || length < minimum)
      reject("Invalid COLLADA strip or fan length.");
    for (let i = minimum - 1; i < length; i++) {
      if (lines) corner(indices, i - 1);
      else if (p.name === "trifans") {
        corner(indices, 0);
        corner(indices, i - 1);
      } else {
        corner(indices, i % 2 ? i - 1 : i - 2);
        corner(indices, i % 2 ? i - 2 : i - 1);
      }
      corner(indices, i);
    }
  }
  return expanded;
}
function build(
  geometry: Element,
  budget: ModelBudget,
  positions?: Map<string, Float32Array>,
): ColladaMeshDraw[] {
  const mesh = one(geometry, "mesh");
  const vertices = children(mesh, "vertices");
  const sources = new Map<string, ReturnType<typeof source>>();
  // First declaration wins, as a linear search for the ID would find it.
  const sourceElements = new Map<string, Element>(),
    vertexGroups = new Map<string, Element>();
  for (const c of mesh.children)
    if (
      c.name === "source" &&
      c.attrs.id !== undefined &&
      !sourceElements.has(c.attrs.id)
    )
      sourceElements.set(c.attrs.id, c);
  for (const v of vertices)
    for (const id of [v.attrs.id, geometry.attrs.id + "/" + v.attrs.id])
      if (id !== undefined && !vertexGroups.has(id)) vertexGroups.set(id, v);
  function resolve(id: string) {
    let entry = sources.get(id);
    if (!entry) {
      const el = sourceElements.get(id);
      if (!el) reject("Missing COLLADA source.");
      entry = source(el, budget);
      sources.set(id, entry);
    }
    return entry;
  }
  if (positions) {
    const binding = vertices
      .flatMap((v) => children(v, "input"))
      .find((input) => input.attrs.semantic === "POSITION");
    if (binding) {
      const pos = resolve(local(binding.attrs.source));
      if (pos.components.length === 3) {
        budget.take(pos.count * 12);
        const xyz = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++)
          for (let j = 0; j < 3; j++)
            xyz[3 * i + j] =
              pos.values[pos.offset + i * pos.stride + pos.components[j]];
        positions.set(geometry.attrs.id, xyz);
      }
    }
  }
  return mesh.children
    .filter((p) => primitiveNames.has(p.name))
    .map((p) => {
      const bindings = children(p, "input");
      const attributes: ColladaMeshDraw["attributes"] = new Map();
      const width = bindings.reduce(
        (n, b) => Math.max(n, integer(b.attrs.offset) + 1),
        0,
      );
      const streams = new Map<string, Stream>();
      for (const binding of bindings) {
        const id = local(binding.attrs.source),
          offset = integer(binding.attrs.offset);
        const vertex = binding.attrs.semantic === "VERTEX";
        const group = vertexGroups.get(id);
        if (vertex && !group) reject("Missing COLLADA vertices.");
        for (const input of vertex && group
          ? children(group, "input")
          : [binding]) {
          const semantic = input.attrs.semantic;
          const key = ["TEXCOORD", "COLOR"].includes(semantic)
            ? semantic + "_" + integer(input.attrs.set ?? "0")
            : semantic;
          if (!key || streams.has(key))
            reject("Duplicate or missing COLLADA input semantic.");
          streams.set(key, {
            source: resolve(local(input.attrs.source)),
            offset,
          });
        }
      }
      const pos = streams.get("POSITION");
      if (!pos) reject("Missing COLLADA positions.");
      const indices = primitiveIndices(p, width, budget, pos),
        count = indices.length / width;
      for (const [key, { source: s, offset }] of streams) {
        const size = s.components.length;
        budget.take(count * size * 4);
        const array = new Float32Array(count * size);
        for (let i = 0; i < count; i++) {
          const idx = indices[i * width + offset];
          if (idx >= s.count) reject("COLLADA attribute index out of range.");
          for (let j = 0; j < size; j++)
            array[i * size + j] =
              s.values[s.offset + idx * s.stride + s.components[j]];
        }
        attributes.set(key, { width: size, array });
      }
      let positionIndices: Uint32Array | undefined;
      if (positions) {
        budget.take(count * 4);
        positionIndices = Uint32Array.from(
          { length: count },
          (_, i) => indices[i * width + pos.offset],
        );
      }
      return {
        positionIndices,
        geometry: geometry.attrs.id,
        material: p.attrs.material,
        mode: p.name.startsWith("line") ? "lines" : "triangles",
        attributes,
      };
    });
}

/** Reads bounded COLLADA geometry or scene data from either a response or decoded XML. */
export interface ColladaDocumentLoader<T> extends AssetLoader<T> {
  /** Parses decoded XML with the same allocation limits as response loading. */
  parse(xml: string): T;
}

/** Loads triangle and line draws from the COLLADA geometry library in document order. */
export function createColladaMeshLoader(
  options: MeshLoaderOptions = {},
): ColladaDocumentLoader<ColladaMeshDraw[]> {
  return documentLoader(options, false, (_root, draws) => draws);
}

/** Loads the selected visual scene, geometry bindings and document coordinate conventions. */
export function createColladaSceneLoader(
  options: MeshLoaderOptions = {},
): ColladaDocumentLoader<ColladaScene> {
  return documentLoader(options, true, buildVisualScene);
}
/** Parses a KMZ model whose decoded text is already charged to the package budget. */
export function parsePackagedCollada(
  xml: string,
  budget: ModelBudget,
): ColladaScene {
  return readCollada(xml, budget, true, buildVisualScene);
}

type FinishDocument<T> = (
  root: Element,
  draws: ColladaMeshDraw[],
  budget: ModelBudget,
  positions: Map<string, Float32Array>,
) => T;
function readCollada<T>(
  xml: string,
  budget: ModelBudget,
  scene: boolean,
  finish: FinishDocument<T>,
): T {
  const stack: (Element | undefined)[] = [],
    draws: ColladaMeshDraw[] = [];
  const positions = new Map<string, Float32Array>();
  let namespace = "";
  let root: Element | undefined;
  visitModelXml(
    xml,
    reject,
    (tag) => {
      const parent = stack.at(-1);
      if (!stack.length) {
        if (tag.name !== "COLLADA") reject("Expected a COLLADA document.");
        namespace = tag.ns;
      }
      const keep =
        tag.ns === namespace &&
        (!stack.length ||
          (parent &&
            (parent.name === "COLLADA"
              ? tag.name === "library_geometries" ||
                (scene &&
                  [
                    "asset",
                    "library_visual_scenes",
                    "library_kinematics_models",
                    "library_articulated_systems",
                    "library_kinematics_scenes",
                    "library_cameras",
                    "library_controllers",
                    "library_materials",
                    "library_effects",
                    "library_images",
                    "library_animations",
                    "library_animation_clips",
                    "library_lights",
                    "library_nodes",
                    "scene",
                  ].includes(tag.name))
              : parent.name === "library_geometries"
                ? tag.name === "geometry"
                : true)));
      if (!keep) {
        stack.push(undefined);
        return;
      }
      budget.take(96);
      const node: Element = {
        name: tag.name,
        attrs: tag.attrs,
        children: [],
        text: "",
      };
      if (!stack.length) root = node;
      if (parent && parent.name !== "library_geometries")
        parent.children.push(node);
      stack.push(node);
    },
    () => {
      const node = stack.pop();
      if (
        node?.name === "geometry" &&
        stack.at(-1)?.name === "library_geometries" &&
        children(node, "mesh").length
      )
        for (const draw of build(node, budget, scene ? positions : undefined))
          draws.push(draw);
    },
    (_, value) => {
      const node = stack.at(-1);
      if (
        node &&
        (node.name === "float_array" ||
          node.name === "p" ||
          node.name === "vcount" ||
          (scene && node.name === "source" && node.attrs.id === undefined) ||
          (scene &&
            [
              "matrix",
              "rotate",
              "scale",
              "translate",
              "lookat",
              "skew",
              "v",
              "bind_shape_matrix",
              "skeleton",
              "up_axis",
              "axis",
              "min",
              "max",
              "SIDREF",
              "param",
              "init_from",
              "ref",
              "float",
              "float4",
              "float3",
              "wrapU",
              "wrapV",
              "repeatU",
              "repeatV",
              "offsetU",
              "offsetV",
              "double_sided",
              "wrap_s",
              "wrap_t",
              "minfilter",
              "magfilter",
              "IDREF_array",
              "Name_array",
              "color",
              "xfov",
              "yfov",
              "xmag",
              "ymag",
              "aspect_ratio",
              "znear",
              "zfar",
              "constant_attenuation",
              "linear_attenuation",
              "quadratic_attenuation",
              "falloff_angle",
              "falloff_exponent",
            ].includes(node.name)))
      )
        node.text += value;
    },
  );
  return finish(root!, draws, budget, positions);
}
function documentLoader<T>(
  options: MeshLoaderOptions,
  scene: boolean,
  finish: FinishDocument<T>,
): ColladaDocumentLoader<T> {
  const { decode, maximumBytes, maximumDecodedBytes } = meshLoaderSettings(
    options,
    "COLLADA",
  );
  return {
    name: scene ? "collada-scene" : "collada-mesh",
    parse(xml) {
      const budget = new ModelBudget(maximumDecodedBytes, "collada");
      budget.take(xml.length * 2);
      return readCollada(xml, budget, scene, finish);
    },
    async load(response) {
      const buffer = await readBoundedBytes(response, maximumBytes, () =>
        reject("COLLADA input exceeds size limit or lacks a text decoder."),
      );
      if (!decode)
        reject("COLLADA input exceeds size limit or lacks a text decoder.");
      const budget = new ModelBudget(maximumDecodedBytes, "collada");
      const xml = decodeModelXml(buffer, decode, budget);
      return readCollada(xml, budget, scene, finish);
    },
  };
}
