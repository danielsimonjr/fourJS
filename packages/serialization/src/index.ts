/**
 * `@fourjs/serialization` — the §79 scene document, its §80 migrations, and the
 * `.four` binary package's declared layout.
 *
 * Four modules: `format.ts` is the document (types, canonical validation, JSON
 * text), `serializer.ts` turns a live scene graph into one and back through a
 * per-type component-serializer registry, `migration.ts` upgrades older
 * documents, and `binary.ts` declares the binary container's constants while
 * `four-binary-writer.ts` writes one and `four-binary-reader.ts` reads one
 * back (#1407b, #1407c).
 *
 * ```ts
 * const registry = createDefaultComponentSerializers();
 * const text = encodeSceneDocument(serializeScene(scene, registry));
 * // … later, possibly from an older build:
 * const document = migrateSceneDocument(JSON.parse(text), migrations);
 * const reloaded = instantiateScene(document, registry);
 * ```
 *
 * That sample is enough for a `Scene` of `Group`s. A graph that holds a
 * `Renderable`, `Text`, camera, or light needs `registerSceneNodeTypes()` from
 * the umbrella — this package cannot name those classes (§3.1). Without that
 * pair, `serializeScene` throws rather than dropping the node.
 */

export const PACKAGE_NAME = "@fourjs/serialization";

// §81's serialization-side capability tokens (RFC 0002), declared by the
// package that owns the §79/§80 registries; `@fourjs/four`'s `plugins.ts`
// re-exports the same objects, so both import paths hand out one identity.
// Declaring a token does not reach the §96 plugin host — `capabilities.ts`
// states the boundary argument.
export { COMPONENT_SERIALIZERS, SCENE_MIGRATIONS } from "./capabilities.js";

// The `.four` binary package (§79): its declared layout (`binary.ts`), the
// writer (#1407b) and the bounded reader (#1407c). See
// `docs/guides/four-binary.md` for the contract both implement.
export type {
  FourBinaryFormatStatus,
  FourBinaryPreservedChunk,
  FourBinarySectionId,
} from "./binary.js";
export {
  FOUR_BINARY_CHUNK_HEADER_BYTES,
  FOUR_BINARY_FORMAT_VERSION,
  FOUR_BINARY_HEADER_BYTES,
  FOUR_BINARY_MAGIC,
  FOUR_BINARY_MAGIC_BYTES,
  FOUR_BINARY_MAXIMUM_BLOB_KEY_BYTES,
  FOUR_BINARY_MAXIMUM_BYTES,
  FOUR_BINARY_MAXIMUM_CHUNKS,
  FOUR_BINARY_RESERVED_SECTION_IDS,
  FOUR_BINARY_RULES,
  FOUR_BINARY_SECTION_IDS,
  FOUR_BINARY_SECTION_ORDER,
  FOUR_BINARY_STATUS,
  isFourBinarySectionId,
} from "./binary.js";

export type {
  FourBinaryAssetEntry,
  FourBinaryAssetManifest,
  FourBinaryBlob,
  FourBinaryPackageInput,
} from "./four-binary-writer.js";
export { encodeFourBinaryPackage } from "./four-binary-writer.js";

export type { FourBinaryDecodedPackage } from "./four-binary-reader.js";
export { decodeFourBinaryPackage } from "./four-binary-reader.js";

export type {
  ComponentDocument,
  JsonObject,
  JsonValue,
  QuaternionDocument,
  SceneDocument,
  SceneNodeDocument,
  TransformDocument,
  UntrustedJsonLimits,
  Vector3Document,
} from "./format.js";
export {
  SCENE_DOCUMENT_MAXIMUM_JSON_DEPTH,
  SCENE_FORMAT_VERSION,
  asJsonObject,
  cloneJsonValue,
  decodeSceneDocument,
  encodeSceneDocument,
  isJsonArray,
  isJsonObject,
  validateQuaternionDocument,
  validateSceneDocument,
  validateVector3Document,
} from "./format.js";

export type {
  MigrateSceneDocumentOptions,
  SceneMigration,
  SceneMigrationContext,
  SceneMigrationWarning,
} from "./migration.js";
export {
  SceneMigrationRegistry,
  migrateSceneDocument,
  runSceneMigrations,
} from "./migration.js";

export type {
  ComponentSerializer,
  InstantiateSceneOptions,
  SerializeSceneOptions,
  UnknownComponentPolicy,
} from "./serializer.js";
export {
  ComponentSerializerRegistry,
  GROUP_NODE_TYPE,
  LOD_NODE_TYPE,
  POSE_TARGET_SERIALIZER,
  SCENE_NODE_TYPE,
  applyTransformDocument,
  createDefaultComponentSerializers,
  instantiateScene,
  instantiateSceneNodes,
  serializeScene,
} from "./serializer.js";
