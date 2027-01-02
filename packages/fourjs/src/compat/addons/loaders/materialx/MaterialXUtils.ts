import {
  ClampToEdgeWrapping,
  MirroredRepeatWrapping,
  RepeatWrapping,
} from "../../../texture.js";
import {
  float,
  greaterThan,
  vec3,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

const booleanNodes = /* @__PURE__ */ new WeakSet<object>();

/** Texture wrapping constant supported by MaterialX address modes. */
export type WrappingMode =
  | typeof ClampToEdgeWrapping
  | typeof RepeatWrapping
  | typeof MirroredRepeatWrapping;

/** Maps MaterialX texture address modes to Three.js wrapping constants. */
export const TEXTURE_ADDRESS_MODE_WRAPPING: Readonly<
  Record<string, WrappingMode>
> = Object.freeze({
  constant: ClampToEdgeWrapping,
  clamp: ClampToEdgeWrapping,
  periodic: RepeatWrapping,
  mirror: MirroredRepeatWrapping,
});

const COMPONENT_COUNTS: Readonly<Record<string, number>> = Object.freeze({
  float: 1,
  integer: 1,
  boolean: 1,
  vector2: 2,
  vector3: 3,
  color3: 3,
  vector4: 4,
  color4: 4,
  matrix33: 9,
  matrix44: 16,
});

const SPACE_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  model: "object",
  object: "object",
  world: "world",
  tangent: "tangent",
  view: "view",
  camera: "view",
});

/** Resolves a MaterialX texture address mode string to a wrapping mode constant. */
export function resolveTextureAddressMode(
  mode: string | null | undefined,
  fallback: WrappingMode = RepeatWrapping,
): WrappingMode {
  if (!mode) return fallback;
  const key = mode.trim().toLowerCase();
  return Object.hasOwn(TEXTURE_ADDRESS_MODE_WRAPPING, key)
    ? TEXTURE_ADDRESS_MODE_WRAPPING[key]
    : fallback;
}

/** Returns the numeric component count for a MaterialX data type name. */
export function getComponentCountForType(
  type: string | null | undefined,
): number {
  if (!type) return 0;
  const key = type.trim().toLowerCase();
  return Object.hasOwn(COMPONENT_COUNTS, key) ? COMPONENT_COUNTS[key] : 0;
}

/** Normalizes a MaterialX coordinate space identifier to canonical form. */
export function normalizeSpaceName(space: string | null | undefined): string {
  if (!space) return "object";
  const key = space.trim().toLowerCase();
  return Object.hasOwn(SPACE_ALIASES, key) ? SPACE_ALIASES[key] : "object";
}

function isTslNode(value: unknown): value is TslNode {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { build?: unknown }).build === "function"
  );
}

/** Returns true if the value or TSL node represents a boolean signal. */
export function isBooleanNode(value: unknown): boolean {
  if (typeof value === "boolean") return true;
  if (!isTslNode(value)) return false;
  return booleanNodes.has(value);
}

/** Converts a scalar, boolean, or TSL node into a boolean TSL node. */
export function toBooleanNode(value: TslInput | TslNode): TslNode {
  if (typeof value === "boolean") {
    const node = float(value ? 1 : 0).toBool();
    booleanNodes.add(node);
    return node;
  }
  if (typeof value === "number") {
    const node = float(value !== 0 ? 1 : 0).toBool();
    booleanNodes.add(node);
    return node;
  }
  if (isBooleanNode(value)) return value;
  const cmp = greaterThan(value, float(0));
  booleanNodes.add(cmp);
  return cmp;
}

function isNumberArray(value: unknown): value is readonly number[] {
  return Array.isArray(value);
}

/** Promotes a scalar, vector array, or TSL node into a 3-channel TSL vec3 node. */
export function toVec3Channels(
  value: TslInput | readonly number[] | TslNode,
): TslNode {
  if (typeof value === "number") return vec3(value, value, value);
  if (typeof value === "boolean") {
    const s = value ? 1 : 0;
    return vec3(s, s, s);
  }
  if (isNumberArray(value)) {
    const x = value[0] ?? 0;
    const y = value.length >= 2 ? value[1] : x;
    const z = value.length >= 3 ? value[2] : value.length === 2 ? 0 : x;
    return vec3(x, y, z);
  }
  return vec3(value);
}
