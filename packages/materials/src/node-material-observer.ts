/**
 * `NodeMaterialObserver` (three@0.187.0
 * {@link https://github.com/mrdoob/three.js/blob/r187/src/materials/nodes/manager/NodeMaterialObserver.js | src/materials/nodes/manager/NodeMaterialObserver.js}).
 *
 * ## Why fourJS has one at all
 *
 * A fourJS backend reads a node material's uniforms per draw and caches nothing
 * against them (see {@link NodeMaterial}'s module header), so nothing here is
 * needed to draw correctly. What a *host* still needs is the other half of
 * r187's class: the answer to "has this material's observed surface changed
 * since I last looked, and which members moved?" — a dirty report a caller can
 * use to re-upload, re-serialize or log. r187 computes that answer inside
 * `equals()`; this class computes it explicitly and names the members, which is
 * what the ledger's comparison asserts.
 *
 * ## What is compared, and what is not
 *
 * The tracked property list is r187's `refreshUniforms`, in r187's order,
 * because a caller diffing two observers' reports across engines must see the
 * same member names for the same edit. Everything r187's `equals()` folds into
 * its boolean that is *not* a material property — world matrices, geometry
 * versions, instance buffers, lights, the output target — belongs to r187's
 * render object and has no fourJS counterpart at this seam; this observer
 * reports on the material alone and says so rather than guessing.
 */

/** The parts of a material an observer reads, structurally — any named member. */
type ObservableMaterial = object;

/**
 * The material members r187's observer diffs, in r187's own order — its
 * `refreshUniforms` array, transcribed. A change to any of them is reported.
 */
export const NODE_MATERIAL_REFRESH_UNIFORMS: readonly string[] = Object.freeze([
  "alphaMap",
  "alphaTest",
  "anisotropy",
  "anisotropyMap",
  "anisotropyRotation",
  "aoMap",
  "aoMapIntensity",
  "attenuationColor",
  "attenuationDistance",
  "bumpMap",
  "bumpScale",
  "clearcoat",
  "clearcoatMap",
  "clearcoatNormalMap",
  "clearcoatNormalScale",
  "clearcoatRoughness",
  "clearcoatRoughnessMap",
  "color",
  "dashOffset",
  "dashSize",
  "diffuseRoughness",
  "diffuseRoughnessMap",
  "dispersion",
  "displacementBias",
  "displacementMap",
  "displacementScale",
  "emissive",
  "emissiveIntensity",
  "emissiveMap",
  "envMap",
  "envMapIntensity",
  "envMapRotation",
  "gapSize",
  "gradientMap",
  "ior",
  "iridescence",
  "iridescenceIOR",
  "iridescenceMap",
  "iridescenceThicknessMap",
  "iridescenceThicknessMaximum",
  "iridescenceThicknessMinimum",
  "lightMap",
  "lightMapIntensity",
  "linewidth",
  "map",
  "matcap",
  "metalness",
  "metalnessMap",
  "normalMap",
  "normalScale",
  "opacity",
  "reflectivity",
  "refractionRatio",
  "retroreflectivity",
  "rotation",
  "roughness",
  "roughnessMap",
  "scale",
  "sheen",
  "sheenColor",
  "sheenColorMap",
  "sheenRoughness",
  "sheenRoughnessMap",
  "shininess",
  "size",
  "specular",
  "specularColor",
  "specularColorMap",
  "specularIntensity",
  "specularIntensityMap",
  "specularMap",
  "steps",
  "thickness",
  "thicknessMap",
  "transmission",
  "transmissionMap",
  "wireframe",
]);

/** One observer pass: whether anything moved, and which members did. */
export interface NodeMaterialObservation {
  /** True when at least one tracked member differs from the previous pass. */
  readonly refresh: boolean;
  /** The tracked member names that changed, in {@link NODE_MATERIAL_REFRESH_UNIFORMS} order. */
  readonly changed: readonly string[];
}

/**
 * A material's observed surface at one instant. Numbers compare by value;
 * arrays, typed arrays and plain objects by their components, so an in-place
 * mutation of a live colour array is seen (r187 clones such values for the
 * same reason); anything else by identity.
 */
function snapshotValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) return (value as readonly unknown[]).slice();
  if (ArrayBuffer.isView(value) && "length" in value)
    return Array.from(value as unknown as ArrayLike<number>, Number);
  const record = value as Record<string, unknown>;
  if (typeof record["x"] === "number")
    return [record["x"], record["y"] ?? 0, record["z"] ?? 0, record["w"] ?? 0];
  return value;
}

/** Whether two snapshots of one member are the same value. */
function sameSnapshot(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return (
      a.length === b.length && a.every((component, i) => component === b[i])
    );
  return false;
}

/**
 * r187's per-material dirty report, over the tracked member list above.
 *
 * ```ts
 * const observer = new NodeMaterialObserver();
 * observer.observe(material).refresh;  // true: first pass seeds the snapshot
 * material.roughness = 0.6;
 * observer.observe(material).changed;  // ["roughness"]
 * ```
 *
 * The first pass always reports `refresh: false` with no changed members: it
 * seeds the snapshot, exactly as r187's first `equals()` call stores data
 * without reporting a change. `renderId` tracks the pass that last observed the
 * material, so a caller sharing one observer across draws can skip a repeat
 * pass, as r187's `equals()` does.
 */
export class NodeMaterialObserver {
  /** The tracked member names — r187's `refreshUniforms`. */
  readonly refreshUniforms: readonly string[] = NODE_MATERIAL_REFRESH_UNIFORMS;

  /** The last pass that observed this material; `-1` before the first. */
  renderId = -1;

  /** Whether the observed material declares node-typed members (r187's `hasNode`). */
  readonly hasNode: boolean;

  /** Whether the observed object is skinned (r187's `hasAnimation`). */
  readonly hasAnimation: boolean;

  readonly #tracked: readonly string[];
  readonly #snapshots = new WeakMap<object, Map<string, unknown>>();

  /**
   * @param options.tracked Member names to observe; defaults to
   * {@link NODE_MATERIAL_REFRESH_UNIFORMS}.
   * @param options.hasNode Whether the material carries node-typed members.
   * @param options.isSkinnedMesh Whether the drawn object is skinned.
   */
  constructor(
    options: {
      readonly tracked?: readonly string[];
      readonly hasNode?: boolean;
      readonly isSkinnedMesh?: boolean;
    } = {},
  ) {
    this.#tracked = options.tracked ?? NODE_MATERIAL_REFRESH_UNIFORMS;
    this.hasNode = options.hasNode ?? false;
    this.hasAnimation = options.isSkinnedMesh ?? false;
  }

  /**
   * Observes `material` and reports which tracked members moved since the
   * previous pass. `renderId`, when given, is recorded as
   * {@link NodeMaterialObserver.renderId}.
   */
  observe(
    material: ObservableMaterial,
    renderId?: number,
  ): NodeMaterialObservation {
    // Read structurally: r187's list names members some materials do not have,
    // and an observer must not need the family's private fields to see them.
    if (renderId !== undefined) this.renderId = renderId;
    let previous = this.#snapshots.get(material);
    const seed = previous === undefined;
    if (previous === undefined) {
      previous = new Map();
      this.#snapshots.set(material, previous);
    }
    const record = material as Record<string, unknown>;
    const changed: string[] = [];
    for (const name of this.#tracked) {
      if (!(name in record)) continue;
      const value = snapshotValue(record[name]);
      const prior = previous.get(name);
      if (seed) {
        previous.set(name, value);
        continue;
      }
      if (!previous.has(name) || !sameSnapshot(prior, value)) {
        previous.set(name, value);
        changed.push(name);
      }
    }
    return { refresh: changed.length > 0, changed };
  }
}
