import {
  invalidVtk,
  VtkBudget,
  vtkCount,
  vtkFloat,
  vtkSurface,
  type VtkAsset,
  type VtkPiece,
} from "./vtk-data.js";

interface Element {
  name: string;
  attrs: Record<string, string>;
  children: Element[];
  text: string;
}

/** Parses the structural XML subset used by VTP, with no DTD, external entities, or DOM dependency. */
function xml(text: string): Element {
  const root: Element = { name: "", attrs: {}, children: [], text: "" };
  const stack = [root];
  let at = 0,
    elements = 0;
  while (at < text.length) {
    const tag = text.indexOf("<", at);
    const content = text.slice(at, tag < 0 ? text.length : tag);
    const parent = stack[stack.length - 1];
    if (parent.name === "DataArray" || parent.name === "AppendedData")
      parent.text += content;
    else if (content.trim() && parent === root)
      invalidVtk("Invalid VTP XML content.");
    if (tag < 0) break;
    if (text.startsWith("<!--", tag)) {
      const end = text.indexOf("-->", tag + 4);
      if (end < 0) invalidVtk("Unterminated VTP comment.");
      at = end + 3;
      continue;
    }
    const end = text.indexOf(">", tag + 1);
    if (end < 0 || end - tag > 8192) invalidVtk("Invalid VTP XML tag.");
    const body = text.slice(tag + 1, end).trim();
    at = end + 1;
    if (
      body.startsWith("?xml ") &&
      body.endsWith("?") &&
      stack.length === 1 &&
      !root.children.length
    )
      continue;
    if (body[0] === "/") {
      if (stack.length < 2 || stack.pop()!.name !== body.slice(1))
        invalidVtk("Mismatched VTP XML element.");
      continue;
    }
    const match = /^([A-Za-z_][\w:.-]*)/.exec(body);
    if (!match || ++elements > 8192 || stack.length > 16)
      invalidVtk("Unsupported or oversized VTP XML structure.");
    const node: Element = {
      name: match[1],
      attrs: Object.create(null) as Record<string, string>,
      children: [],
      text: "",
    };
    const single = body.endsWith("/");
    const fields = body.slice(match[0].length, single ? -1 : undefined);
    const attr = /\s+([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gy;
    let pos = 0;
    while (pos < fields.trimEnd().length) {
      attr.lastIndex = pos;
      const pair = attr.exec(fields);
      if (!pair || Object.hasOwn(node.attrs, pair[1]))
        invalidVtk("Invalid or duplicate VTP XML attribute.");
      node.attrs[pair[1]] = pair[2] ?? pair[3];
      pos = attr.lastIndex;
    }
    parent.children.push(node);
    if (!single) stack.push(node);
  }
  if (stack.length !== 1 || root.children.length !== 1)
    invalidVtk("Incomplete VTP XML.");
  return root.children[0];
}

/** Decodes base64 in independent quartets so VTK's separately padded header and blocks concatenate correctly. */
function base64(text: string, budget: VtkBudget): Uint8Array<ArrayBuffer> {
  const input = text.replace(/\s/g, "");
  if (input.length % 4) invalidVtk("Invalid VTP base64 length.");
  budget.reserve((input.length / 4) * 3);
  const output = new Uint8Array((input.length / 4) * 3);
  let at = 0;
  const digits =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < input.length; i += 4) {
    const a = digits.indexOf(input[i]),
      b = digits.indexOf(input[i + 1]);
    const c = input[i + 2] === "=" ? -2 : digits.indexOf(input[i + 2]),
      d = input[i + 3] === "=" ? -2 : digits.indexOf(input[i + 3]);
    if (a < 0 || b < 0 || c === -1 || d === -1 || (c === -2 && d !== -2))
      invalidVtk("Invalid VTP base64 quartet.");
    output[at++] = (a << 2) | (b >> 4);
    if (c >= 0) output[at++] = (b << 4) | (c >> 2);
    if (d >= 0) output[at++] = (c << 6) | d;
  }
  return output.subarray(0, at);
}

/** Inflates exactly one VTK zlib block into its pre-budgeted destination, checking every chunk. */
async function inflate(
  block: Uint8Array<ArrayBuffer>,
  out: Uint8Array,
): Promise<void> {
  if (
    typeof DecompressionStream === "undefined" ||
    typeof Response === "undefined"
  )
    invalidVtk("Compressed VTP requires the host deflate DecompressionStream.");
  const reader = new Response(block)
    .body!.pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  let at = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      if (next.value.length > out.length - at)
        invalidVtk("VTP inflated block exceeds its declared size.");
      out.set(next.value, at);
      at += next.value.length;
    }
  } catch (error) {
    await reader.cancel(error).catch(() => {});
    invalidVtk("Invalid or oversized VTP zlib block.");
  } finally {
    reader.releaseLock();
  }
  if (at !== out.length) invalidVtk("Truncated VTP inflated block.");
}

async function payload(
  text: string,
  root: Element,
  budget: VtkBudget,
): Promise<DataView> {
  const bytes = base64(text, budget);
  const little = root.attrs.byte_order === "LittleEndian";
  const width = root.attrs.header_type === "UInt64" ? 8 : 4;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  function word(i: number): number {
    const at = i * width;
    if (at + width > bytes.length) invalidVtk("Truncated VTP block header.");
    const value =
      width === 8
        ? Number(data.getBigUint64(at, little))
        : data.getUint32(at, little);
    if (!Number.isSafeInteger(value)) invalidVtk("Invalid VTP block size.");
    return value;
  }
  if (!root.attrs.compressor) {
    const length = word(0);
    if (length !== bytes.length - width)
      invalidVtk("VTP binary array length mismatch.");
    return new DataView(bytes.buffer, bytes.byteOffset + width, length);
  }
  const blocks = word(0),
    full = word(1),
    last = word(2);
  let offset = (blocks + 3) * width;
  if (offset > bytes.length || last > full || (blocks > 0 && full === 0))
    invalidVtk("Invalid VTP compressed block table.");
  const length = blocks ? (blocks - 1) * full + (last || full) : 0;
  budget.reserve(length);
  const out = new Uint8Array(length);
  for (let i = 0; i < blocks; i++) {
    const n = word(i + 3);
    if (n === 0 || n > bytes.length - offset)
      invalidVtk("Truncated VTP compressed block.");
    await inflate(
      bytes.subarray(offset, offset + n),
      out.subarray(i * full, Math.min(length, (i + 1) * full)),
    );
    offset += n;
  }
  if (offset !== bytes.length) invalidVtk("Trailing VTP block data.");
  return new DataView(out.buffer);
}

/** Reads VTP inline/appended arrays into native attribute or connectivity storage. */
export async function readVtp(
  text: string,
  budget: VtkBudget,
): Promise<VtkAsset> {
  const root = xml(text);
  if (root.name !== "VTKFile" || root.attrs.type !== "PolyData")
    invalidVtk("VTP requires a PolyData dataset.");
  if (
    !["LittleEndian", "BigEndian"].includes(root.attrs.byte_order) ||
    !["UInt32", "UInt64"].includes(root.attrs.header_type ?? "UInt32")
  )
    invalidVtk("Unsupported VTP byte order or header type.");
  if (
    root.attrs.compressor &&
    root.attrs.compressor !== "vtkZLibDataCompressor"
  )
    invalidVtk("Unsupported VTP compression.");
  const pieces = root.children
    .find((c) => c.name === "PolyData")
    ?.children.filter((c) => c.name === "Piece");
  if (pieces?.length !== 1) invalidVtk("Expected one VTP PolyData Piece.");
  const piece = pieces[0],
    points = vtkCount(piece.attrs.NumberOfPoints);
  const appended = root.children.find((c) => c.name === "AppendedData");
  let appendedText = "";
  if (appended) {
    if (
      appended.attrs.encoding !== "base64" ||
      !appended.text.trimStart().startsWith("_")
    )
      invalidVtk("Expected base64 VTP AppendedData.");
    appendedText = appended.text.trim().slice(1).replace(/\s/g, "");
  }
  const offsets = piece.children
    .flatMap((section) =>
      section.children
        .filter((c) => c.attrs.format === "appended")
        .map((c) => vtkCount(c.attrs.offset)),
    )
    .sort((a, b) => a - b);
  const ends = new Map(
    offsets.map((offset, i) => [offset, offsets[i + 1] ?? appendedText.length]),
  );
  async function array(
    node: Element | undefined,
    integer: boolean,
    expected?: number,
  ): Promise<Float32Array | Uint32Array> {
    if (!node || node.name !== "DataArray")
      invalidVtk("Missing VTP DataArray.");
    const type = node.attrs.type;
    if (
      integer
        ? !["Int32", "Int64", "UInt32", "UInt64"].includes(type)
        : !["Float32", "Float64"].includes(type)
    )
      invalidVtk("Unsupported VTP DataArray scalar type.");
    const format = node.attrs.format ?? "ascii";
    let values: DataView | undefined;
    let count: number;
    if (format === "ascii") {
      count = 0;
      for (const _token of node.text.matchAll(/\S+/g)) count++;
    } else {
      let content = node.text;
      if (format === "appended") {
        const offset = vtkCount(node.attrs.offset),
          end = ends.get(offset);
        if (
          !appended ||
          end === undefined ||
          offset > end ||
          end > appendedText.length
        )
          invalidVtk("Invalid VTP appended offset.");
        content = appendedText.slice(offset, end);
      } else if (format !== "binary")
        invalidVtk("Unsupported VTP array format.");
      values = await payload(content, root, budget);
      count = values.byteLength / (type.endsWith("64") ? 8 : 4);
    }
    if (
      !Number.isInteger(count) ||
      (expected !== undefined && count !== expected)
    )
      invalidVtk("VTP DataArray count mismatch.");
    budget.reserve(count * 4);
    const out = integer ? new Uint32Array(count) : new Float32Array(count);
    const put = (i: number, v: number): void => {
      if (integer && (!Number.isInteger(v) || v < 0 || v > 0xffffffff))
        invalidVtk("Invalid VTP cell index or offset.");
      out[i] = integer ? v : vtkFloat(v);
    };
    if (values) {
      const little = root.attrs.byte_order === "LittleEndian";
      for (let i = 0; i < count; i++) {
        let value: number;
        switch (type) {
          case "Int32":
            value = values.getInt32(4 * i, little);
            break;
          case "UInt32":
            value = values.getUint32(4 * i, little);
            break;
          case "Int64":
            value = Number(values.getBigInt64(8 * i, little));
            break;
          case "UInt64":
            value = Number(values.getBigUint64(8 * i, little));
            break;
          case "Float64":
            value = values.getFloat64(8 * i, little);
            break;
          default:
            value = values.getFloat32(4 * i, little);
        }
        put(i, value);
      }
    } else {
      let i = 0;
      for (const [word] of node.text.matchAll(/\S+/g)) {
        if (
          word.length > 128 ||
          !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(word)
        )
          invalidVtk("Invalid VTP numeric value.");
        put(i++, Number(word));
      }
    }
    return out;
  }
  const pointsNode = piece.children.find((c) => c.name === "Points")
    ?.children[0];
  if (pointsNode?.attrs.NumberOfComponents !== "3")
    invalidVtk("Expected three-component VTP positions.");
  const geometry: VtkPiece = {
    positions: (await array(pointsNode, false, points * 3)) as Float32Array,
    cells: [],
  };
  const pointData = piece.children.find((c) => c.name === "PointData");
  for (const [selector, components] of [
    ["Normals", 3],
    ["TCoords", 2],
  ] as const) {
    const name = pointData?.attrs[selector];
    if (!name) continue;
    const node = pointData?.children.find(
      (c) => c.name === "DataArray" && c.attrs.Name === name,
    );
    if (node?.attrs.NumberOfComponents !== String(components))
      invalidVtk("Invalid VTP point attribute components.");
    const values = (await array(
      node,
      false,
      points * components,
    )) as Float32Array;
    if (selector === "Normals") geometry.normals = values;
    else geometry.uvs = values;
  }
  for (const name of ["Strips", "Polys"]) {
    const n = vtkCount(piece.attrs["NumberOf" + name] ?? "0");
    if (n === 0) continue;
    const section = piece.children.find((node) => node.name === name);
    if (!section) invalidVtk("Missing declared VTP cell section.");
    const named = (name: string) =>
      section.children.find((c) => c.attrs.Name === name);
    const offsets = (await array(named("offsets"), true, n)) as Uint32Array;
    const connectivity = (await array(
      named("connectivity"),
      true,
      offsets[n - 1],
    )) as Uint32Array;
    geometry.cells.push({
      connectivity,
      offsets,
      firstCell: 0,
      strips: section.name === "Strips",
    });
  }
  return vtkSurface(geometry, budget);
}
