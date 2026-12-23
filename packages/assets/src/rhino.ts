import { readBoundedBytes } from "./bounded-body.js";
import type { AssetLoader } from "./asset-manager.js";
import {
  linearMeshChannel,
  meshLoaderSettings,
  type MeshLoaderOptions,
} from "./mesh-loader-support.js";
import {
  NIL_UUID,
  TCODE_OPENNURBS_CLASS,
  type RhinoArchiveReader,
} from "./rhino-archive.js";
import { rhinoError } from "./rhino-error.js";
import { readRhinoGeometry, type RhinoGeometry } from "./rhino-geometry.js";
import type { RhinoLight } from "./rhino-light.js";
import type { RhinoPrimitive } from "./rhino-mesh.js";
import {
  readRhinoTables,
  rhinoUniqueId,
  TCODE_LIGHT_RECORD,
  TCODE_LIGHT_RECORD_ATTRIBUTES,
  TCODE_LIGHT_TABLE,
  TCODE_OBJECT_RECORD,
  TCODE_OBJECT_RECORD_ATTRIBUTES,
  TCODE_OBJECT_TABLE,
  type RhinoAttributes,
} from "./rhino-tables.js";
import { rhinoComponentName } from "./rhino-text.js";
export type { RhinoLight } from "./rhino-light.js";
export type { RhinoPrimitive } from "./rhino-mesh.js";

/** Layer membership, display color and geometry for a model-space object. */
export interface RhinoObject {
  readonly id: string;
  readonly name: string;
  readonly layerIndex: number;
  readonly visible: boolean;
  readonly color: readonly [number, number, number, number];
  readonly primitives: readonly RhinoPrimitive[];
  /** Camera-facing annotation in model coordinates with its original display color bytes. */
  readonly textDot?: {
    readonly text: string;
    readonly fontFace: string;
    readonly fontHeight: number;
    readonly point: readonly number[];
    readonly background: readonly [number, number, number, number];
  };
  /** World-space OpenNURBS emitter, positioned relative to its containing block. */
  readonly light?: RhinoLight;
  /** Block definition and column-major affine placement for an instance reference. */
  readonly instance?: {
    readonly definitionId: string;
    readonly transform: readonly number[];
  };
}
/** Native objects, layer hierarchy, and identifiers of records that have no renderable representation. */
export interface RhinoAsset {
  readonly layers: readonly {
    id: string;
    parentId: string;
    index: number;
    name: string;
    visible: boolean;
  }[];
  readonly objects: readonly RhinoObject[];
  readonly skipped: readonly string[];
  /** Remaining decoded-byte budget for deferred rasterization of text dots. */
  readonly textDotRasterBytes?: number;
  /** Model-space objects owned by each block definition, in authored order. */
  readonly definitions?: ReadonlyMap<string, readonly RhinoObject[]>;
}
/** Native display mesh settings for a 3DM document. */
export interface RhinoLoaderOptions extends Pick<
  MeshLoaderOptions,
  "maximumBytes" | "maximumDecodedBytes"
> {
  /** Catmull-Clark steps before creating a SubD display mesh. Zero displays the authored cage. Defaults to three. */
  readonly subdivisionLevel?: number;
}

/**
 * Loads OpenNURBS world lights, curves, meshes, points, subdivided control
 * nets, block placements and stored Brep or extrusion display meshes from 3DM
 * archives of Rhino 2 and later.
 */
export function createRhinoLoader(
  options: RhinoLoaderOptions = {},
): AssetLoader<RhinoAsset> & { parse(buffer: ArrayBuffer): RhinoAsset } {
  const limits = meshLoaderSettings(options, "Rhino");
  const subdivisionLevel = options.subdivisionLevel ?? 3;
  if (!Number.isSafeInteger(subdivisionLevel) || subdivisionLevel < 0)
    throw new RangeError(
      "Rhino subdivisionLevel must be a nonnegative safe integer.",
    );
  const loader = {
    name: "rhino3dm",
    async load(response: Response) {
      return loader.parse(
        await readBoundedBytes(response, limits.maximumBytes, () =>
          rhinoError("3DM exceeds maximumBytes."),
        ),
      );
    },
    parse(buffer: ArrayBuffer): RhinoAsset {
      if (buffer.byteLength > limits.maximumBytes)
        rhinoError("3DM exceeds maximumBytes.");
      return parseRhino(
        new Uint8Array(buffer),
        limits.maximumDecodedBytes,
        subdivisionLevel,
      );
    },
  };
  return loader;
}

function parseRhino(
  bytes: Uint8Array,
  maximumDecodedBytes: number,
  subdivisionLevel: number,
): RhinoAsset {
  let remaining = maximumDecodedBytes;
  const tables = readRhinoTables(bytes, {
    reserve(count) {
      if (!Number.isSafeInteger(count) || count < 0 || count > remaining)
        rhinoError("3DM exceeds maximumDecodedBytes.");
      remaining -= count;
    },
    remaining: () => remaining,
  });
  const memberObjects = new Map<string, RhinoObject>();
  const objects: RhinoObject[] = [],
    skipped: string[] = [],
    ids = new Set<string>();

  function addObject(attributes: RhinoAttributes, geometry: RhinoGeometry) {
    const { primitives, instance, light, textDot } = geometry;
    if (!primitives.length && !instance && !light && !textDot) {
      skipped.push(attributes.id);
      return;
    }
    const [r, g, b, transparency] = tables.drawColor(attributes);
    const alpha = 255 - transparency;
    const object: RhinoObject = {
      id: attributes.id,
      name: attributes.name,
      layerIndex: attributes.layerIndex,
      visible: attributes.visible,
      color: [
        linearMeshChannel(r / 255),
        linearMeshChannel(g / 255),
        linearMeshChannel(b / 255),
        alpha / 255,
      ],
      primitives,
      ...(instance && { instance }),
      ...(textDot && {
        textDot: { ...textDot, background: [r, g, b, alpha] as const },
      }),
      ...(light && { light }),
    };
    if (attributes.definitionMember) memberObjects.set(object.id, object);
    else objects.push(object);
  }

  /** Reads one record: its geometry in front of the attributes that describe it. */
  function readRecord(reader: RhinoArchiveReader, attributesTypecode: number) {
    while (reader.peekChunk()?.typecode !== TCODE_OPENNURBS_CLASS)
      reader.skipChunk();
    const attributes = reader.lookAhead(() => {
      reader.skipChunk();
      while (reader.available > 0) {
        if (reader.peekChunk()?.typecode === attributesTypecode)
          return reader.chunk(attributesTypecode, () =>
            tables.attributes(reader),
          );
        reader.skipChunk();
      }
      return tables.attributes();
    });
    const geometry: RhinoGeometry = attributes.pageSpace
      ? { primitives: [] }
      : readRhinoGeometry(reader, {
          subdivisionLevel,
          castsShadows: attributes.castsShadows,
          isDefinition: (id) => tables.definitions.has(id),
        });
    return { attributes, geometry };
  }

  tables.records(TCODE_OBJECT_TABLE, TCODE_OBJECT_RECORD, (reader) => {
    const { attributes, geometry } = readRecord(
      reader,
      TCODE_OBJECT_RECORD_ATTRIBUTES,
    );
    attributes.id = rhinoUniqueId(attributes.id, ids);
    addObject(attributes, geometry);
  });
  tables.records(TCODE_LIGHT_TABLE, TCODE_LIGHT_RECORD, (reader) => {
    const { attributes, geometry } = readRecord(
      reader,
      TCODE_LIGHT_RECORD_ATTRIBUTES,
    );
    // Records of this table are identified by the light they contain.
    const { lightId = NIL_UUID, lightName = "" } = geometry;
    if (lightId !== NIL_UUID) attributes.id = lightId;
    attributes.id = rhinoUniqueId(attributes.id, ids);
    attributes.name = rhinoComponentName(lightName, false);
    addObject(attributes, geometry);
  });

  const definitions = new Map<string, readonly RhinoObject[]>();
  for (const [id, members] of tables.definitions)
    definitions.set(
      id,
      members.flatMap((member) => memberObjects.get(member) ?? []),
    );
  return {
    layers: tables.layers,
    objects,
    skipped,
    definitions,
    textDotRasterBytes: remaining,
  };
}
