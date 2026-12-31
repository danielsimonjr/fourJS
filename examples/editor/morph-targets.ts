import {
  CpuMorphing,
  type BufferGeometry,
  type BufferGeometryOptions,
  type MorphTargetStreams,
} from "fourJS/geometry";
import type { Mesh } from "fourJS/render";
import { MorphWeights } from "fourJS/scene";
import type { MeshData } from "./types.js";

type Target = NonNullable<MeshData["morphs"]>[number];

/** Copy absolute target streams from bind space, never from the currently posed mesh. */
export function rememberMorphs(
  data: MeshData,
  mesh: Pick<Mesh, "bindGeometry" | "getComponent">,
): void {
  const { positions, positions1, normals1, tangents1, extraMorphTargets } =
    mesh.bindGeometry;
  if (!positions1 && !normals1 && !tangents1 && !extraMorphTargets?.length)
    return;
  const component = mesh.getComponent(MorphWeights);
  const targets: MorphTargetStreams[] = [
    {
      positions: positions1 ?? positions,
      normals: normals1,
      tangents: tangents1,
    },
    ...(extraMorphTargets ?? []),
  ];
  data.morphs = targets.map((target, i) => {
    const name =
      component?.targetNames?.[i]?.trim().slice(0, 64) ||
      "Target " + String(i + 1);
    const weight = component?.weights[i] ?? 0;
    if (!Number.isFinite(weight) || Math.abs(weight) > 10)
      throw Error("Morph weights must be between −10 and 10.");
    return {
      name,
      weight,
      positions: Array.from(target.positions),
      ...(target.normals ? { normals: Array.from(target.normals) } : {}),
      ...(target.tangents ? { tangents: Array.from(target.tangents) } : {}),
    };
  });
}

/** Reconstitute fourJS's first target and the remaining absolute XYZ streams. */
export function morphBuffers(
  data: MeshData,
): Pick<
  BufferGeometryOptions,
  "positions1" | "normals1" | "tangents1" | "extraMorphTargets"
> {
  if (!data.morphs?.length) return {};
  const [first, ...extra] = data.morphs.map((target): MorphTargetStreams => ({
    positions: new Float32Array(target.positions),
    normals: target.normals ? new Float32Array(target.normals) : undefined,
    tangents: target.tangents ? new Float32Array(target.tangents) : undefined,
  }));
  return {
    positions1: first.positions,
    normals1: first.normals,
    tangents1: first.tangents,
    extraMorphTargets: extra.length ? extra : undefined,
  };
}

/** Attach names and authored influences in the same order as the streams. */
export function bindMorphs(
  mesh: Pick<Mesh, "addComponent">,
  data: MeshData,
): void {
  if (!data.morphs?.length) return;
  mesh.addComponent(
    new MorphWeights(
      data.morphs.map((m) => m.weight),
      data.morphs.map((m) => m.name),
    ),
  );
}

/** Maintain one CPU pose per unskinned mesh. Rigs read the same weights during skinning. */
export function morphPlayback(
  mesh: Pick<Mesh, "bindGeometry" | "morphTargetWeights">,
) {
  const weights = mesh.morphTargetWeights;
  if (!weights) return;
  const defaults = weights.slice();
  const bind = mesh.bindGeometry;
  const cpu = bind.joints ? undefined : new CpuMorphing(bind);
  const source = cpu?.update(weights) ?? bind;
  let sampled: number[] | undefined;
  return {
    source,
    update(next?: number[]) {
      sampled = next;
      weights.set(next ?? defaults);
      const version = source.version;
      cpu?.update(weights);
      return source.version !== version;
    },
    // Animated formats store the base weights alongside the animation.
    // Static snapshots need the current pose, including while paused.
    useBindWeights(enabled: boolean) {
      weights.set(enabled ? defaults : (sampled ?? defaults));
    },
    dispose() {
      cpu?.dispose();
    },
  };
}

/** Override one influence without mutating shared target buffers or the undo snapshot. */
export function editMorph(
  data: MeshData,
  index: number,
  patch: Partial<Pick<Target, "weight" | "name">>,
): MeshData {
  const target = data.morphs?.[index];
  if (!target) throw Error("Select an existing morph target.");
  const next = { ...target, ...patch };
  next.name = next.name.trim();
  if (!next.name || next.name.length > 64)
    throw Error("Use 1 to 64 characters for the target name.");
  if (!Number.isFinite(next.weight) || Math.abs(next.weight) > 10)
    throw Error("Morph weights must be between −10 and 10.");
  return {
    ...data,
    morphs: data.morphs?.map((m, i) => (index === i ? next : m)),
  };
}

/** Bake the current morph blend into the bind pose, retaining topology and skinning. */
export function bakeMorphs(data: MeshData, source: BufferGeometry): MeshData {
  if (!data.morphs?.length) throw Error("No morph targets to bake.");
  const blend = new CpuMorphing(source);
  try {
    const pose = blend.update(Float32Array.from(data.morphs, (m) => m.weight));
    const next: MeshData = { ...data, positions: Array.from(pose.positions) };
    if (pose.normals) next.normals = Array.from(pose.normals);
    if (pose.tangents) next.tangents = Array.from(pose.tangents);
    delete next.morphs;
    return next;
  } finally {
    blend.dispose();
  }
}
