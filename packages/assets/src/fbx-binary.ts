import { isFourError } from "@fourjs/core";
import { fbxLayerFields, type FbxLayer } from "./fbx-layers.js";
import { FbxModelTable } from "./fbx-model.js";
import type { TextDecodeLike } from "./content-hash.js";
import { ModelBudget, modelError } from "./model-package.js";

const magic = "Kaydara FBX Binary  \0\x1a\0";

/** Identifies the binary FBX signature including its control-byte suffix. */
export function isBinaryFbx(bytes: ArrayBuffer): boolean {
  const view = new Uint8Array(bytes);
  if (view.length < magic.length) return false;
  for (let i = 0; i < magic.length; i++)
    if (view[i] !== magic.charCodeAt(i)) return false;
  return true;
}

/** Reports corrupt binary FBX offsets, properties and compressed data. */
function invalid(message: string): never {
  return modelError("fbx", message);
}

/** Inflates a zlib array into exactly its declared byte count. */
async function inflate(bytes: Uint8Array<ArrayBuffer>, size: number) {
  const output = new Uint8Array(size);
  const reader = new Response(bytes)
    .body!.pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  let at = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.length > size - at) {
        await reader.cancel();
        invalid("Oversized FBX array.");
      }
      output.set(value, at);
      at += value.length;
    }
  } catch (error) {
    if (isFourError(error)) throw error;
    await reader.cancel(error).catch(() => {});
    invalid("Invalid FBX deflate data.");
  } finally {
    reader.releaseLock();
  }
  if (at !== size) invalid("Truncated FBX array.");
  return output;
}

/** Reads mesh nodes using absolute record offsets and skips unrelated subtrees. */
export async function binaryFbxMeshes<Mesh>(
  bytes: ArrayBuffer,
  decode: TextDecodeLike,
  budget: ModelBudget,
  build: (
    id: string,
    name: string,
    coords: Float64Array,
    polygons: Int32Array,
    budget: ModelBudget,
    layers: FbxLayer[],
  ) => Mesh,
  table: FbxModelTable,
) {
  const view = new DataView(bytes);
  if (bytes.byteLength < 27) invalid("Truncated FBX header.");
  const version = view.getUint32(23, true);
  if (version < 7000 || version >= 8000)
    invalid("Unsupported binary FBX version.");
  const wide = version >= 7500;
  const width = wide ? 8 : 4;
  const header = 3 * width + 1;
  const integer = (at: number) =>
    wide ? Number(view.getBigUint64(at, true)) : view.getUint32(at, true);
  const string = (at: number, size: number) =>
    decode(bytes.slice(at, at + size));
  function* nodes(start: number, limit: number) {
    let at = start;
    while (at < limit) {
      if (limit - at < header) invalid("Truncated FBX record.");
      const end = integer(at),
        count = integer(at + width),
        length = integer(at + 2 * width),
        keyLength = view.getUint8(at + 3 * width);
      if (end === 0) {
        if (count || length || keyLength) invalid("Invalid FBX null record.");
        return;
      }
      const keyStart = at + header,
        props = keyStart + keyLength,
        children = props + length;
      if (end > limit || children > end) invalid("Invalid FBX record extent.");
      yield { key: string(keyStart, keyLength), count, props, children, end };
      at = end;
    }
  }
  async function numbers(
    at: number,
    end: number,
    positions: boolean,
    ticks = false,
  ) {
    if (end - at < 13) invalid("Truncated FBX numeric property.");
    const type = String.fromCharCode(view.getUint8(at));
    if (
      ticks
        ? type !== "l"
        : positions
          ? type !== "d" && type !== "f"
          : type !== "i"
    )
      invalid("Invalid FBX numeric property.");
    const count = view.getUint32(at + 1, true),
      encoding = view.getUint32(at + 5, true),
      stored = view.getUint32(at + 9, true);
    const stride = type === "d" || ticks ? 8 : 4,
      size = count * stride;
    if (
      at + 13 + stored !== end ||
      encoding > 1 ||
      (!encoding && size !== stored)
    )
      invalid("Invalid FBX array length or encoding.");
    budget.take(count * (positions ? 8 : 4) + (encoding ? size : 0));
    const packed = new Uint8Array(bytes, at + 13, stored);
    const raw = encoding ? await inflate(packed, size) : packed;
    const data = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    if (ticks)
      return Float64Array.from({ length: count }, (_, i) =>
        Number(data.getBigInt64(i * 8, true)),
      );
    if (!positions)
      return Int32Array.from({ length: count }, (_, i) =>
        data.getInt32(i * 4, true),
      );
    return Float64Array.from({ length: count }, (_, i) =>
      type === "d"
        ? data.getFloat64(i * 8, true)
        : data.getFloat32(i * 4, true),
    );
  }
  function scalars(
    n: {
      props: number;
      children: number;
      count: number;
    },
    transformProperty = false,
  ): string[] {
    let at = n.props;
    const out: string[] = [];
    const take = (len: number) => {
      const p = at;
      if (len > n.children - at) invalid("Truncated FBX scalar.");
      at += len;
      return p;
    };
    for (let i = 0; i < n.count; i++) {
      budget.take(24);
      const tag = String.fromCharCode(view.getUint8(take(1)));
      if (tag === "S") {
        const size = view.getUint32(take(4), true);
        budget.take(size * 2);
        const value = string(take(size), size);
        if (transformProperty && i === 0 && !FbxModelTable.usesProperty(value))
          return [];
        out.push(value);
      } else if (tag === "L") out.push(String(view.getBigInt64(take(8), true)));
      else if (tag === "I") out.push(String(view.getInt32(take(4), true)));
      else if (tag === "D") out.push(String(view.getFloat64(take(8), true)));
      else if (tag === "F") out.push(String(view.getFloat32(take(4), true)));
      else if (tag === "Y") out.push(String(view.getInt16(take(2), true)));
      else if (tag === "C") out.push(String(view.getUint8(take(1))));
      else return invalid("Unexpected FBX model scalar.");
    }
    if (at !== n.children) invalid("Trailing FBX model properties.");
    return out;
  }
  const meshes: Mesh[] = [];
  let found = false;
  for (const root of nodes(27, bytes.byteLength)) {
    if (root.key === "Connections")
      for (const c of nodes(root.children, root.end))
        if (c.key === "C") table.connection(scalars(c));
    if (root.key !== "Objects") continue;
    found = true;
    for (const geom of nodes(root.children, root.end)) {
      if (
        [
          "AnimationStack",
          "AnimationLayer",
          "AnimationCurveNode",
          "AnimationCurve",
        ].includes(geom.key)
      ) {
        let times: ArrayLike<number> = [],
          values: ArrayLike<number> = [];
        if (geom.key === "AnimationCurve")
          for (const field of nodes(geom.children, geom.end)) {
            if (field.key === "KeyTime")
              times = await numbers(field.props, field.children, true, true);
            if (field.key === "KeyValueFloat")
              values = await numbers(field.props, field.children, true);
          }
        table.animations.resource(geom.key, scalars(geom), times, values);
        continue;
      }
      if (geom.key === "Pose" && scalars(geom)[2] === "BindPose") {
        for (const pose of nodes(geom.children, geom.end))
          if (pose.key === "PoseNode") {
            let id: string | undefined,
              matrix: Float64Array | Int32Array | undefined;
            for (const f of nodes(pose.children, pose.end)) {
              if (f.key === "Node") id = scalars(f)[0];
              if (f.key === "Matrix")
                matrix = await numbers(f.props, f.children, true);
            }
            if (!id || !matrix)
              invalid("Missing FBX bind pose node or matrix.");
            table.deformations.pose(id, matrix);
          }
      }
      if (geom.key === "Deformer") {
        const [id, , kind] = scalars(geom);
        if (kind === "Skin" || kind === "Cluster") {
          const fields = new Map<string, Float64Array | Int32Array>();
          for (const f of nodes(geom.children, geom.end))
            if (["Indexes", "Weights", "TransformLink"].includes(f.key))
              fields.set(
                f.key,
                await numbers(f.props, f.children, f.key !== "Indexes"),
              );
          table.deformations.deformer(id, kind, fields);
        }
      }
      if (geom.key === "Texture" || geom.key === "Video") {
        const [id] = scalars(geom);
        let relative = "",
          file = "",
          content: Uint8Array | undefined;
        const props: string[][] = [];
        for (const field of nodes(geom.children, geom.end)) {
          if (field.key === "RelativeFilename") relative = scalars(field)[0];
          else if (field.key === "Filename" || field.key === "FileName")
            file = scalars(field)[0];
          else if (field.key === "Properties70")
            for (const item of nodes(field.children, field.end)) {
              if (item.key === "P") props.push(scalars(item, true));
            }
          else if (field.key === "Content" && field.count) {
            const at = field.props;
            if (
              field.children - at < 5 ||
              view.getUint8(at) !== 82 ||
              view.getUint32(at + 1, true) !== field.children - at - 5
            )
              invalid("Invalid embedded FBX video bytes.");
            const n = field.children - at - 5;
            budget.take(n);
            content = new Uint8Array(bytes.slice(at + 5, field.children));
          }
        }
        table.textures.resource(geom.key, id, relative || file, props, content);
      }
      if ((geom.key === "Model" || geom.key === "Material") && geom.count) {
        const props: string[][] = [];
        let shading = "phong";
        for (const p of nodes(geom.children, geom.end)) {
          if (p.key === "ShadingModel") shading = scalars(p)[0] ?? shading;
          if (p.key === "Properties70")
            for (const child of nodes(p.children, p.end))
              if (child.key === "P") props.push(scalars(child, true));
        }
        if (geom.key === "Material")
          table.material(scalars(geom), shading, props);
        else table.model(scalars(geom), props);
      }
      if (geom.key === "Deformer") {
        const h = scalars(geom);
        if (h[2] === "BlendShape" || h[2] === "BlendShapeChannel") {
          let percent = "0",
            full: Float64Array | Int32Array = new Float64Array();
          for (const n of nodes(geom.children, geom.end)) {
            if (n.key === "DeformPercent") percent = scalars(n)[0];
            else if (n.key === "FullWeights")
              full = await numbers(n.props, n.children, true);
          }
          table.shapes.deformer(h, percent, full);
        }
      }
      if (geom.key !== "Geometry") continue;
      let cursor = geom.props;
      if (
        geom.count !== 3 ||
        geom.children - cursor < 9 ||
        view.getUint8(cursor) !== 76
      )
        invalid("Invalid FBX geometry identifier.");
      const id = String(view.getBigInt64(cursor + 1, true));
      cursor += 9;
      function text() {
        if (geom.children - cursor < 5 || view.getUint8(cursor) !== 83)
          invalid("Invalid FBX geometry string.");
        const n = view.getUint32(cursor + 1, true);
        cursor += 5;
        if (n > geom.children - cursor)
          invalid("Truncated FBX geometry string.");
        const value = string(cursor, n);
        cursor += n;
        return value;
      }
      const name = text().split("\0", 1)[0],
        kind = text();
      if (kind === "Shape") {
        let points, indices, normals;
        for (const n of nodes(geom.children, geom.end)) {
          if (n.key === "Vertices")
            points = await numbers(n.props, n.children, true);
          else if (n.key === "Indexes")
            indices = await numbers(n.props, n.children, false);
          else if (n.key === "Normals")
            normals = await numbers(n.props, n.children, true);
        }
        if (!indices || !points) invalid("Missing FBX shape arrays.");
        table.shapes.shape(id, name, indices, points, normals);
      }
      if (kind !== "Mesh") continue;
      let positions: Float64Array | undefined, polygons: Int32Array | undefined;
      const layers: FbxLayer[] = [];
      for (const child of nodes(geom.children, geom.end)) {
        const fields = fbxLayerFields(child.key);
        if (fields) {
          const layer: FbxLayer = {
            kind: child.key,
            number: Number(scalars(child)[0]),
            name: "",
            mapping: "",
            reference: "",
            data: [],
          };
          for (const n of nodes(child.children, child.end)) {
            if (n.key === "MappingInformationType")
              layer.mapping = scalars(n)[0];
            else if (n.key === "ReferenceInformationType")
              layer.reference = scalars(n)[0];
            else if (n.key === "Name") layer.name = scalars(n)[0];
            else if (n.key === fields[0])
              layer.data = await numbers(
                n.props,
                n.children,
                child.key !== "LayerElementMaterial",
              );
            else if (fields.slice(1).some((field) => field === n.key))
              layer.indices = await numbers(n.props, n.children, false);
          }
          layers.push(layer);
        }
        if (child.key === "Vertices")
          positions = (await numbers(
            child.props,
            child.children,
            true,
          )) as Float64Array;
        if (child.key === "PolygonVertexIndex")
          polygons = (await numbers(
            child.props,
            child.children,
            false,
          )) as Int32Array;
      }
      if (!positions || !polygons) invalid("Missing FBX mesh arrays.");
      meshes.push(build(id, name, positions, polygons, budget, layers));
    }
  }
  if (!found) invalid("Missing FBX Objects.");
  return meshes;
}
