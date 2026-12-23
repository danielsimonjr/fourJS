/**
 * Archive header, component tables and object attributes of a Rhino 3DM file.
 *
 * The layout follows openNURBS: `Read3dmStartSection`, `Read3dmTableRecord`,
 * `ON_Layer::Read`, `ON_Material::Read`, `ON_InstanceDefinition::Read` and
 * `ON_3dmObjectAttributes::Read`. See rhino-archive.ts for its notice.
 */
import {
  NIL_UUID,
  RhinoArchiveReader,
  TCODE_ANONYMOUS_CHUNK,
  type RhinoArchiveOptions,
} from "./rhino-archive.js";
import { rhinoError } from "./rhino-error.js";
import { rhinoComponentName } from "./rhino-text.js";

export type RhinoColor = readonly [
  red: number,
  green: number,
  blue: number,
  /** Transparency, where 0 is opaque. */
  alpha: number,
];

const TCODE_COMMENTBLOCK = 0x00000001;
const TCODE_ENDOFFILE = 0x00007fff;
const TCODE_ENDOFTABLE = 0xffffffff;
const TCODE_TABLE = 0x10000000;
const TCODE_MATERIAL_TABLE = 0x10000010;
const TCODE_LAYER_TABLE = 0x10000011;
export const TCODE_LIGHT_TABLE = 0x10000012;
export const TCODE_OBJECT_TABLE = 0x10000013;
const TCODE_PROPERTIES_TABLE = 0x10000014;
const TCODE_INSTANCE_DEFINITION_TABLE = 0x10000021;
const TCODE_MATERIAL_RECORD = 0x20008040;
const TCODE_LAYER_RECORD = 0x20008050;
export const TCODE_LIGHT_RECORD = 0x20008060;
export const TCODE_LIGHT_RECORD_ATTRIBUTES = 0x02008061;
export const TCODE_OBJECT_RECORD = 0x20008070;
export const TCODE_OBJECT_RECORD_ATTRIBUTES = 0x02008072;
const TCODE_INSTANCE_DEFINITION_RECORD = 0x20008076;
const TCODE_PROPERTIES_OPENNURBS_VERSION = 0xa0000026;
const TCODE_MODEL_ATTRIBUTES_CHUNK = 0x40008002;

const CLASS_LAYER = "95809813-e985-11d3-bfe5-0010830122f0";
const CLASS_MATERIAL = "60b5dbbc-e660-11d3-bfe4-0010830122f0";
const CLASS_INSTANCE_DEFINITION = "26f8bff6-2618-417f-a158-153d64a94989";

const HEADER = "3D Geometry File Format ";
/** openNURBS searches this far for a 3DM header behind an OLE wrapper. */
const MAXIMUM_PREFIX = 1 << 25;
/** The newest archive layout this decoder knows. */
const MAXIMUM_ARCHIVE_VERSION = 90;
/** The layer ON_Layer::Default shown for objects on a missing layer. */
const DEFAULT_LAYER_COLOR: RhinoColor = [0, 0, 0, 0];
/** ON_Material::Default diffuse color, used when no material is assigned. */
const DEFAULT_DIFFUSE_COLOR: RhinoColor = [250, 250, 250, 0];

/** Toolkit versions that moved materials and block definitions into chunks. */
const MATERIAL_CHUNK_VERSION = 2348833910;
const DEFINITION_CHUNK_VERSION = 2348834153;

/** Position of one table inside its archive. */
interface RhinoTable {
  readonly start: number;
  readonly end: number;
}

export interface RhinoLayerRecord {
  readonly id: string;
  readonly parentId: string;
  readonly index: number;
  readonly name: string;
  readonly visible: boolean;
}

export interface RhinoAttributes {
  id: string;
  name: string;
  layerIndex: number;
  materialIndex: number;
  materialSource: number;
  color: RhinoColor;
  colorSource: number;
  visible: boolean;
  castsShadows: boolean;
  pageSpace: boolean;
  definitionMember: boolean;
}

/** Returns `id`, or a stable replacement when it is nil or already taken. */
export function rhinoUniqueId(id: string, used: Set<string>): string {
  let unique = id;
  for (let n = used.size; unique === NIL_UUID || used.has(unique); n++)
    unique = `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
  used.add(unique);
  return unique;
}

/** Returns the first byte of the 32-byte 3DM header and its version number. */
function readHeader(bytes: Uint8Array): { start: number; version: number } {
  const limit = Math.min(bytes.length - 32, MAXIMUM_PREFIX);
  for (let start = 0; start <= limit; start++) {
    let i = 0;
    while (i < HEADER.length && bytes[start + i] === HEADER.charCodeAt(i)) i++;
    if (i < HEADER.length) continue;
    const text = String.fromCharCode(...bytes.subarray(start + i, start + 32))
      // openNURBS reads an experimental "X" in the last place as version 2.
      .replace(/X$/, "2")
      .trimStart();
    if (!/^\d+$/.test(text) || Number(text) === 0) break;
    return { start, version: Number(text) };
  }
  return rhinoError("Invalid 3DM archive.");
}

/** ON::object_color_source, where a parent color falls back to the layer. */
const COLOR_FROM_LAYER = 0,
  COLOR_FROM_OBJECT = 1,
  COLOR_FROM_MATERIAL = 2;
/** ON::object_material_source, where a parent material falls back to the object. */
const MATERIAL_FROM_LAYER = 0,
  MATERIAL_FROM_OBJECT = 1,
  MATERIAL_FROM_PARENT = 3;

/** Material and layer colors, blocks and record tables of one archive. */
export interface RhinoTables {
  readonly layers: readonly RhinoLayerRecord[];
  /** Object identifiers of each block definition in table order. */
  readonly definitions: ReadonlyMap<string, readonly string[]>;
  /** Reads object attributes, or returns the defaults, and maps their layer to its position in `layers`. */
  attributes(reader?: RhinoArchiveReader): RhinoAttributes;
  /** Visits every record of the light or object table, if the archive has one. */
  records(
    table: number,
    record: number,
    read: (reader: RhinoArchiveReader) => void,
  ): void;
  /** Resolves the color an object draws with, like BND_3dmObjectAttributes::GetDrawColor. */
  drawColor(attributes: RhinoAttributes): RhinoColor;
}

/** Reads the archive header and every table that later records refer to. */
export function readRhinoTables(
  bytes: Uint8Array,
  budget: Pick<RhinoArchiveOptions, "reserve" | "remaining">,
): RhinoTables {
  const header = readHeader(bytes);
  let archiveVersion = header.version;
  if (
    archiveVersion > MAXIMUM_ARCHIVE_VERSION ||
    (archiveVersion > 5 && archiveVersion % 10 !== 0)
  )
    rhinoError(`3DM archive version ${archiveVersion} is not supported.`);
  let openNurbsVersion = 0;
  const open = ({ start, end }: RhinoTable) =>
    new RhinoArchiveReader(bytes, {
      ...budget,
      archiveVersion,
      openNurbsVersion,
      start,
      end,
    });

  const tables = new Map<number, RhinoTable>();
  const root = open({ start: header.start + 32, end: bytes.length });
  root.chunk(TCODE_COMMENTBLOCK, () => undefined);
  for (let start = root.offset; root.available > 0; start = root.offset) {
    const { typecode } = root.skipChunk();
    if (typecode === TCODE_ENDOFFILE) break;
    if ((typecode & 0xffff0000) >>> 0 !== TCODE_TABLE) {
      // Version 1 archives have no tables. Chunks of that version can precede
      // the tables of a version 2 archive which kept the old header.
      if (tables.size > 0) rhinoError("3DM tables are corrupt.");
    } else if (!tables.has(typecode))
      tables.set(typecode, { start, end: root.offset });
  }
  if (archiveVersion === 1) {
    if (tables.size === 0)
      rhinoError("Rhino 1 3DM archives are not supported.");
    archiveVersion = 2;
  }

  const properties = tables.get(TCODE_PROPERTIES_TABLE);
  if (properties) {
    const reader = open(properties);
    reader.chunk(TCODE_PROPERTIES_TABLE, () => {
      while (reader.available > 0) {
        const { typecode, value } = reader.skipChunk();
        if (typecode === TCODE_ENDOFTABLE) break;
        // The value is unsigned, and 32-bit archives read short chunks as signed.
        if (typecode === TCODE_PROPERTIES_OPENNURBS_VERSION)
          openNurbsVersion = value >>> 0;
      }
    });
  }

  /** Visits the records of one table up to its end mark. */
  function records(
    table: number,
    record: number,
    read: (reader: RhinoArchiveReader) => void,
  ) {
    const range = tables.get(table);
    if (!range) return;
    const reader = open(range);
    reader.chunk(table, () => {
      for (;;) {
        const next = reader.peekChunk();
        if (!next) rhinoError("3DM table is truncated.");
        if (next.typecode === TCODE_ENDOFTABLE) return;
        reader.chunk(record, () => read(reader));
      }
    });
  }

  const materials = new Map<number, RhinoColor>();
  records(TCODE_MATERIAL_TABLE, TCODE_MATERIAL_RECORD, (reader) => {
    const material = readRecord(reader, CLASS_MATERIAL, readMaterial);
    if (material) materials.set(material.index, material.diffuse);
  });

  const layers: RhinoLayerRecord[] = [],
    layerColors: RhinoColor[] = [],
    layerMaterials: number[] = [],
    layerIndices = new Map<number, number>(),
    layerIds = new Set<string>();
  records(TCODE_LAYER_TABLE, TCODE_LAYER_RECORD, (reader) => {
    const layer = readRecord(reader, CLASS_LAYER, readLayer);
    if (!layer) return;
    // ONX_Model numbers layers in table order, and drops references to a
    // parent that the table has not defined yet.
    const index = layers.length;
    if (!layerIndices.has(layer.index)) layerIndices.set(layer.index, index);
    layers.push({
      parentId: layerIds.has(layer.parentId) ? layer.parentId : NIL_UUID,
      id: rhinoUniqueId(layer.id, layerIds),
      index,
      name: layer.name,
      visible: layer.visible,
    });
    layerColors.push(layer.color);
    layerMaterials.push(layer.materialIndex);
  });

  const definitions = new Map<string, readonly string[]>(),
    definitionIds = new Set<string>();
  records(
    TCODE_INSTANCE_DEFINITION_TABLE,
    TCODE_INSTANCE_DEFINITION_RECORD,
    (reader) => {
      const definition = readRecord(
        reader,
        CLASS_INSTANCE_DEFINITION,
        readDefinition,
      );
      if (definition)
        definitions.set(
          rhinoUniqueId(definition.id, definitionIds),
          definition.members,
        );
    },
  );

  return {
    layers,
    definitions,
    records,
    attributes(reader) {
      const attributes = defaultAttributes();
      if (reader) readAttributes(reader, attributes);
      if (attributes.layerIndex >= 0)
        attributes.layerIndex = layerIndices.get(attributes.layerIndex) ?? 0;
      return attributes;
    },
    drawColor(attributes) {
      const { color, colorSource, layerIndex, materialSource } = attributes;
      if (colorSource === COLOR_FROM_OBJECT) return color;
      if (colorSource === COLOR_FROM_MATERIAL) {
        const index =
          materialSource === MATERIAL_FROM_OBJECT ||
          materialSource === MATERIAL_FROM_PARENT
            ? attributes.materialIndex
            : (layerMaterials[layerIndex] ?? -1);
        return materials.get(index) ?? DEFAULT_DIFFUSE_COLOR;
      }
      return layerColors[layerIndex] ?? DEFAULT_LAYER_COLOR;
    },
  };
}

/** Reads one class record and leaves a class other than `expected` unread. */
function readRecord<T>(
  reader: RhinoArchiveReader,
  expected: string,
  read: (reader: RhinoArchiveReader) => T,
): T | undefined {
  return reader.object((classId) =>
    classId === expected ? read(reader) : undefined,
  );
}

/** ON_BinaryArchive::ReadModelComponentAttributes(), reduced to the identifier. */
function readComponentId(reader: RhinoArchiveReader): string {
  return reader.versionedChunk(TCODE_MODEL_ATTRIBUTES_CHUNK, ({ major }) => {
    if (major !== 1) rhinoError("Unsupported 3DM component attributes.");
    // Each attribute follows a byte that is 1 when a value was stored.
    if (reader.u8() === 1) reader.skip(12);
    const id = reader.u8() === 1 ? reader.uuid() : NIL_UUID;
    // Parent, index, name and status do not affect the decoded model.
    return id;
  });
}

function readMaterial(reader: RhinoArchiveReader): {
  index: number;
  diffuse: RhinoColor;
} {
  // The plug-in identifier and the ambient color come before the diffuse one.
  if (
    reader.archiveVersion >= 60 &&
    reader.openNurbsVersion >= MATERIAL_CHUNK_VERSION
  )
    return reader.anonymousChunk(({ major }) => {
      if (major !== 1) rhinoError("Unsupported 3DM material.");
      // ON_ModelComponent::ReadModelComponentAttributes(): a bit field tells
      // which of the identifier, parent, index and name follow.
      const index = reader.anonymousChunk((version) => {
        if (version.major !== 1)
          rhinoError("Unsupported 3DM component attributes.");
        const present = reader.u32();
        if (present & 1) reader.skip(16);
        if (present & 2) reader.skip(16);
        return present & 4 ? reader.i32() : -1;
      });
      reader.skip(16 + 4);
      const [red, green, blue] = reader.color();
      return { index, diffuse: [red, green, blue, 0] };
    });
  const { major } = reader.packedVersion();
  if (major === 2)
    return reader.anonymousChunk(() => {
      reader.skip(16);
      const index = reader.i32();
      reader.string();
      reader.skip(16 + 4);
      return { index, diffuse: reader.color() };
    });
  if (major !== 1) rhinoError("Unsupported 3DM material.");
  // ON_Material::Internal_ReadV3()
  reader.skip(4);
  const diffuse = reader.color();
  // Emission and specular colors, shine, transparency, four flags, the wire
  // color and its line style.
  reader.skip(4 + 4 + 8 + 8 + 4 + 4 + 20);
  // Texture, bump and environment bitmaps with their mode and index. The bump
  // map also has a scale.
  for (const extra of [0, 8, 0]) {
    reader.string();
    reader.skip(8 + extra);
  }
  return { index: reader.i32(), diffuse };
}

function readLayer(reader: RhinoArchiveReader): RhinoLayerRecord & {
  color: RhinoColor;
  materialIndex: number;
} {
  const { major, minor } = reader.packedVersion();
  if (major !== 1) rhinoError("Unsupported 3DM layer.");
  let visible = reader.i32() !== 1;
  const index = reader.i32();
  // IGES level.
  reader.skip(4);
  const materialIndex = reader.i32();
  // One obsolete number.
  reader.skip(4);
  let color: RhinoColor = reader.color();
  // Archives before version 70 stored meaningless full transparency.
  if (
    reader.archiveVersion < 70 &&
    color[3] === 255 &&
    color.some((c) => c !== 255)
  )
    color = [color[0], color[1], color[2], 0];
  // Obsolete line style.
  reader.skip(20);
  const name = rhinoComponentName(reader.string(), false);
  let id = NIL_UUID,
    parentId = NIL_UUID;
  if (minor >= 1 && !reader.bool()) visible = false;
  if (minor >= 5) {
    // Line pattern, plot color and weight, and the lock.
    reader.skip(4 + 4 + 8);
    reader.bool();
    id = reader.uuid();
    // Version 200505110 wrote unusable parent identifiers.
    if (minor >= 6 && reader.openNurbsVersion > 200505110)
      parentId = reader.uuid();
  }
  return { id, parentId, index, name, visible, color, materialIndex };
}

function readUuids(reader: RhinoArchiveReader): string[] {
  return Array.from({ length: reader.count(16) }, () => reader.uuid());
}

/** ON_InstanceDefinition::Read() */
function readDefinition(reader: RhinoArchiveReader): {
  id: string;
  members: string[];
} {
  const chunked =
    reader.archiveVersion > 60 ||
    (reader.archiveVersion === 60 &&
      reader.openNurbsVersion > DEFINITION_CHUNK_VERSION &&
      reader.peekChunk()?.typecode === TCODE_ANONYMOUS_CHUNK);
  if (!chunked) {
    if (reader.packedVersion().major !== 1)
      rhinoError("Unsupported 3DM block definition.");
    return { id: reader.uuid(), members: readUuids(reader) };
  }
  return reader.anonymousChunk(({ major }) => {
    if (major !== 1) rhinoError("Unsupported 3DM block definition.");
    const id = readComponentId(reader);
    // Update type, unit system, description, link and its tag, bounding box.
    reader.skip(4);
    reader.chunk(TCODE_ANONYMOUS_CHUNK, () => undefined);
    for (let i = 0; i < 3; i++) reader.string();
    reader.skip(48);
    return { id, members: reader.bool() ? readUuids(reader) : [] };
  });
}

const CONTENT_HIDDEN = 1;
/** ON::idef_object: the object belongs to a block definition. */
const CONTENT_DEFINITION_MEMBER = 3;
const PAGE_SPACE = 2;
/** Archives from this toolkit version store attributes as numbered items. */
const NUMBERED_ATTRIBUTES_VERSION = 200712190;

function defaultAttributes(): RhinoAttributes {
  return {
    id: NIL_UUID,
    name: "",
    layerIndex: 0,
    materialIndex: -1,
    materialSource: MATERIAL_FROM_LAYER,
    color: [0, 0, 0, 0],
    colorSource: COLOR_FROM_LAYER,
    visible: true,
    castsShadows: true,
    pageSpace: false,
    definitionMember: false,
  };
}

/** ON_3dmObjectAttributes::Read(), positioned at the start of its chunk payload. */
function readAttributes(
  reader: RhinoArchiveReader,
  attributes: RhinoAttributes,
): void {
  const { major, minor } = reader.packedVersion();
  const numbered =
    reader.archiveVersion >= 5 &&
    reader.openNurbsVersion >= NUMBERED_ATTRIBUTES_VERSION;
  if (major !== (numbered ? 2 : 1))
    rhinoError("Unsupported 3DM object attributes.");
  if (numbered) readNumberedAttributes(reader, attributes);
  else readFixedAttributes(reader, attributes, minor);
}

function setMode(attributes: RhinoAttributes, mode: number): void {
  attributes.definitionMember = mode % 16 === CONTENT_DEFINITION_MEMBER;
}

/**
 * ON_3dmObjectAttributes::Internal_ReadV5(): items that differ from their
 * defaults, each behind an ascending item number, and zero at the end.
 */
function readNumberedAttributes(
  reader: RhinoArchiveReader,
  attributes: RhinoAttributes,
): void {
  attributes.id = reader.uuid();
  attributes.layerIndex = reader.i32();
  for (let item = reader.u8(), previous = 0; ; item = reader.u8()) {
    // Items above 19 hold page layout, clipping and section settings.
    if (item === 0 || item > 19) return;
    if (item <= previous) rhinoError("3DM object attributes are corrupt.");
    previous = item;
    switch (item) {
      case 1:
        attributes.name = rhinoComponentName(reader.string(), true);
        break;
      case 2:
        reader.string();
        break;
      case 4:
        attributes.materialIndex = reader.i32();
        break;
      case 5:
        attributes.castsShadows = readCastsShadows(reader);
        break;
      case 6:
        attributes.color = reader.color();
        break;
      case 3:
      case 7:
      case 10:
        reader.skip(4);
        break;
      case 8:
        reader.skip(8);
        break;
      case 11:
        attributes.visible = reader.bool();
        break;
      case 12:
        setMode(attributes, reader.u8());
        break;
      case 13:
        attributes.colorSource = reader.u8();
        break;
      case 16:
        attributes.materialSource = reader.u8();
        break;
      case 18:
        reader.skip(4 * reader.count(4));
        break;
      case 19:
        attributes.pageSpace = reader.u8() === PAGE_SPACE;
        break;
      default:
        reader.skip(1);
    }
  }
}

/** The versioned fields used by archives older than NUMBERED_ATTRIBUTES_VERSION. */
function readFixedAttributes(
  reader: RhinoArchiveReader,
  attributes: RhinoAttributes,
  minor: number,
): void {
  attributes.id = reader.uuid();
  attributes.layerIndex = reader.i32();
  attributes.materialIndex = reader.i32();
  attributes.color = reader.color();
  // Obsolete line style and the wire density.
  reader.skip(20 + 4);
  const mode = reader.u8();
  setMode(attributes, mode);
  attributes.visible = mode % 16 !== CONTENT_HIDDEN;
  attributes.colorSource = reader.u8();
  // Line type source.
  reader.skip(1);
  attributes.materialSource = reader.u8();
  attributes.name = rhinoComponentName(reader.string(), true);
  reader.string();
  if (minor >= 1) reader.skip(4 * reader.count(4));
  if (minor >= 2) attributes.visible = reader.bool();
  if (minor >= 3) reader.skip(32 * reader.count(32));
  // Decoration, plot color source, plot color, plot weight source and weight.
  if (minor >= 4) reader.skip(4 + 1 + 4 + 1 + 8);
  if (minor >= 5) reader.skip(4);
  if (minor >= 6) {
    attributes.pageSpace = reader.u8() === 1;
    reader.skip(32 * reader.count(32));
  }
  if (minor >= 7) attributes.castsShadows = readCastsShadows(reader);
}

/** ON_ObjectRenderingAttributes::Read(), reduced to the shadow switch. */
function readCastsShadows(reader: RhinoArchiveReader): boolean {
  return reader.anonymousChunk(({ major, minor }) => {
    if (major !== 1 || minor < 1)
      rhinoError("Unsupported 3DM rendering attributes.");
    // Material references and texture mapping references.
    for (let i = 0; i < 2; i++)
      for (let n = reader.count(12); n > 0; n--)
        reader.chunk(TCODE_ANONYMOUS_CHUNK, () => undefined);
    return minor < 2 || reader.bool();
  });
}
