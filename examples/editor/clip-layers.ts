import { addLocalRotation, paintHex, pose, spherical } from "./motion.js";
import type {
  ClipLayer,
  ClipRange,
  EditorSettings,
  Item,
  Vec,
} from "./types.js";

/** Limit each object to three overlays and their optional reference poses. */
export const maxLayers = 3;

/** A selection cannot contain more roots than the editor's object limit. */
export const maxLayerTargets = 256;

type LayerMask = Pick<
  ClipLayer,
  "targetId" | "targetIds" | "includeDescendants"
>;
function validId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    id.length > 0 &&
    id.length <= 64 &&
    id.trim() === id
  );
}

/** Parse only explicit roots. Missing objects stay muted, preserving IDs for undo. */
export function layerMask(
  raw: Partial<Record<keyof LayerMask, unknown>>,
): LayerMask {
  const result: LayerMask = {};
  if ("targetId" in raw) {
    if (!validId(raw.targetId) || "targetIds" in raw)
      throw Error("Choose an object to animate.");
    result.targetId = raw.targetId;
  } else if ("targetIds" in raw) {
    if (
      !Array.isArray(raw.targetIds) ||
      raw.targetIds.length < 2 ||
      raw.targetIds.length > maxLayerTargets
    )
      throw Error("Choose between 2 and 256 layer targets.");
    const ids = Array.from<unknown>(raw.targetIds);
    if (!ids.every(validId) || new Set(ids).size !== ids.length)
      throw Error("Choose distinct layer targets.");
    result.targetIds = ids;
  }
  if ("includeDescendants" in raw) {
    if (
      raw.includeDescendants !== true ||
      (!result.targetId && !result.targetIds)
    )
      throw Error("Choose a root before including descendants.");
    result.includeDescendants = true;
  }
  return result;
}

/** Empty roots mean the whole scene. An absent object never broadens a mask. */
export function layerRoots(layer: ClipLayer): readonly string[] {
  return layer.targetIds ?? (layer.targetId ? [layer.targetId] : []);
}

/** Validate the direct references after all clip names are known. */
export function validateLayers(
  clips: readonly ClipRange[],
  owner: string,
  layers: ClipLayer[],
) {
  const names = new Set([owner]);
  if (!layers.length || layers.length > maxLayers)
    throw Error("A clip can have up to three layers.");
  for (const layer of layers) {
    if (
      names.has(layer.source) ||
      !clips.some((clip) => clip.name === layer.source)
    )
      throw Error("Choose a different named clip for each layer.");
    layerMask(layer);
    if (layer.additive !== undefined && layer.additive !== true)
      throw Error("Invalid additive layer.");
    names.add(layer.source);
    for (const n of [layer.from, layer.to, layer.startWeight, layer.endWeight])
      if (typeof n !== "number" || !(n >= 0 && n <= 1))
        throw Error("Layer times and weights must be between 0 and 1.");
  }
}

/** Keep the distinction between direct track export and a baked mix visible in the layer controls. */
export const layerExportNotice =
  "Model export omits layers unless you choose GLB or GLTF (bake layers). Save the project to keep layers editable.";

function changed(
  clip: ClipRange,
  layers: ClipLayer[],
  muted = false,
): ClipRange {
  const result = { ...clip };
  if (layers.length) result.layers = layers;
  else delete result.layers;
  if (muted && layers.length) result.layersMuted = true;
  else delete result.layersMuted;
  return result;
}

/** Apply a complete layer list to one clip without changing the authored keys. */
export function updateLayers(
  settings: EditorSettings,
  layers: ClipLayer[],
  muted = false,
) {
  const clips = settings.clips ?? [];
  const active = clips.find((clip) => clip.name === settings.activeClip);
  if (!active) throw Error("Select a named clip to edit its layers.");
  if (layers.length) validateLayers(clips, active.name, layers);
  return {
    clips: clips.map((clip) =>
      clip === active ? changed(clip, layers, muted) : clip,
    ),
  };
}

/** Regenerating an object's UUID changes its references in the same history entry. */
export function relinkLayerTargets(
  settings: EditorSettings,
  before: string,
  after: string,
) {
  if (
    !settings.clips?.some((clip) =>
      clip.layers?.some((layer) => layerRoots(layer).includes(before)),
    )
  )
    return settings;
  const clips = settings.clips.map((clip) => {
    if (!clip.layers) return clip;
    const layers = clip.layers.map((layer) => {
      if (layer.targetId === before) return { ...layer, targetId: after };
      if (!layer.targetIds?.includes(before)) return layer;
      return {
        ...layer,
        targetIds: layer.targetIds.map((id) => (id === before ? after : id)),
      };
    });
    return { ...clip, layers };
  });
  return { ...settings, clips };
}

/** Keep direct references valid when renaming a source or deleting it. */
export function relinkLayers(
  clips: ClipRange[],
  before: string,
  after?: string,
) {
  return clips.map((clip) => {
    if (!clip.layers?.some((layer) => layer.source === before)) return clip;
    const layers = clip.layers.flatMap((layer) =>
      layer.source !== before
        ? [layer]
        : after
          ? [{ ...layer, source: after }]
          : [],
    );
    return changed(clip, layers, clip.layersMuted);
  });
}

function mix(a: number, b: number, t: number) {
  return t <= 0 ? a : t >= 1 ? b : a + (b - a) * t;
}

/** Preserve source phases and fades on both sides of a split. */
export function sliceLayers(
  clip: ClipRange,
  start: number,
  end: number,
): Pick<ClipRange, "layers" | "layersMuted"> {
  if (!clip.layers?.length) return {};
  return {
    layers: clip.layers.map((layer) => ({
      ...layer,
      from: mix(layer.from, layer.to, start),
      to: mix(layer.from, layer.to, end),
      startWeight: mix(layer.startWeight, layer.endWeight, start),
      endWeight: mix(layer.startWeight, layer.endWeight, end),
    })),
    ...(clip.layersMuted && { layersMuted: true }),
  };
}

function blend(base: Item, next: Item, weight: number) {
  if (weight >= 1) return next;
  const vector = (a: Vec, b: Vec) =>
    a.map((v, i) => mix(v, b[i], weight)) as Vec;
  const result: Item = {
    ...base,
    position: vector(base.position, next.position),
    // Preserve equal Euler angles verbatim, including turns outside the canonical ranges.
    rotation: base.rotation.every((v, i) => v === next.rotation[i])
      ? base.rotation
      : spherical(base.rotation, next.rotation, weight),
    scale: vector(base.scale, next.scale),
    visible: weight >= 0.5 ? next.visible : base.visible,
  };
  if (base.opacity !== undefined && next.opacity !== undefined)
    result.opacity = mix(base.opacity, next.opacity, weight);
  const first = base.sampledAppearance,
    second = next.sampledAppearance;
  if (first?.rgb && second?.rgb) {
    const rgb = vector(first.rgb, second.rgb);
    result.sampledAppearance = { ...first, rgb };
    result.color = paintHex(rgb);
  }
  if ((base.sampledWeights || next.sampledWeights) && base.mesh?.morphs)
    result.sampledWeights = base.mesh.morphs.map(({ weight: rest }, i) =>
      mix(
        base.sampledWeights?.[i] ?? rest,
        next.sampledWeights?.[i] ?? rest,
        weight,
      ),
    );
  return result;
}

// Use the named source's start, independent of trims and splits. Appearance
// and visibility stay with the lower layers when adding motion.
function addMotion(
  base: Item,
  reference: Item,
  sourceStart: number,
  next: Item,
  weight: number,
): Item {
  const component = (
    a: number,
    b: number,
    c: number,
    min: number,
    max: number,
  ) => Math.max(min, Math.min(max, a + (c - b) * weight));
  const vector = (a: Vec, b: Vec, c: Vec, min: number, max: number) =>
    a.map((value, i) => component(value, b[i], c[i], min, max)) as Vec;
  const result: Item = {
    ...base,
    position: vector(
      base.position,
      reference.position,
      next.position,
      -10000,
      10000,
    ),
    rotation: addLocalRotation(
      base.rotation,
      reference.rotation,
      next.rotation,
      weight,
      reference.keyframes,
      sourceStart,
    ),
    scale: vector(base.scale, reference.scale, next.scale, 0.001, 1000),
  };
  if ((next.sampledWeights || reference.sampledWeights) && base.mesh?.morphs) {
    result.sampledWeights = base.mesh.morphs.map(({ weight: rest }, i) =>
      component(
        base.sampledWeights?.[i] ?? rest,
        reference.sampledWeights?.[i] ?? rest,
        next.sampledWeights?.[i] ?? rest,
        -10,
        10,
      ),
    );
  }
  return result;
}

/** Compile one hierarchy snapshot for both live sampling and export key placement.
 * Read each raw source directly so reciprocal references cannot recurse.
 */
export function clipMix(
  settings: Pick<EditorSettings, "clips" | "activeClip">,
  items: readonly Item[],
) {
  const clips = settings.clips ?? [];
  const base = clips.find((clip) => clip.name === settings.activeClip);
  if (!base?.layers?.length || base.layersMuted) return;
  const children = new Map<string, string[]>();
  if (base.layers.some((l) => l.includeDescendants)) {
    for (const { id, parentId } of items) {
      if (!parentId) continue;
      if (!children.has(parentId)) children.set(parentId, []);
      children.get(parentId)!.push(id);
    }
  }
  const layers = base.layers.map((layer) => {
    const targets = new Set(layerRoots(layer));
    // Set iteration visits newly inserted children and skips overlapping roots.
    if (layer.includeDescendants)
      for (const id of targets)
        for (const child of children.get(id) ?? []) targets.add(child);
    return {
      layer,
      source: clips.find((clip) => clip.name === layer.source)!,
      matches: (id: string) => !targets.size || targets.has(id),
    };
  });
  // At a baked key, inverse time mapping can lose an ulp and land on the
  // opposite side of a step. Preserve exact source keys at those boundaries.
  const sample = (
    item: Item,
    time: number,
    exact?: ReadonlyMap<string, number>,
  ): Item => {
    if (!item.keyframes?.length) return item;
    const phase = Math.max(
      0,
      Math.min(1, (time - base.start) / (base.end - base.start)),
    );
    let result = pose(item, exact?.get(base.name) ?? time);
    for (const { layer, source, matches } of layers) {
      if (!matches(item.id)) continue;
      const weight = mix(layer.startWeight, layer.endWeight, phase);
      if (weight <= 0) continue;
      const progress = mix(layer.from, layer.to, phase);
      const sourceTime =
        exact?.get(source.name) ?? mix(source.start, source.end, progress);
      const next = pose(item, sourceTime);
      result = layer.additive
        ? addMotion(
            result,
            pose(item, source.start),
            source.start,
            next,
            weight,
          )
        : blend(result, next, weight);
    }
    return result;
  };
  return { layers, sample };
}

/** Snapshot all target sets once per scene change and reuse them on each frame. */
export function clipSampler(
  settings: Pick<EditorSettings, "clips" | "activeClip">,
  items: readonly Item[] = [],
) {
  return clipMix(settings, items)?.sample ?? pose;
}
