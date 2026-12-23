import type { AnimationTrackLike } from "@fourjs/animation";
import { Matrix4, Quaternion, Vector3 } from "@fourjs/math";
import type { Node, Skeleton } from "@fourjs/scene";
import type { BufferGeometry } from "@fourjs/geometry";

const matrixText = (m: Matrix4) =>
  "(" +
  [0, 4, 8, 12]
    .map((i) => "(" + Array.from(m.elements.subarray(i, i + 4)).join(",") + ")")
    .join(",") +
  ")";
function list(values: readonly string[]) {
  return "[" + values.join(",") + "]";
}

/** Builds an ordered UsdSkel topology, skeleton-space binds and sampled local joint poses. */
export function writeUsdRig(
  root: Node,
  skeleton: Skeleton,
  name: string,
  channels:
    ReadonlyMap<Node, ReadonlyMap<string, AnimationTrackLike>> | undefined,
  sampleRate: number,
  blendAnimation: readonly string[] = [],
) {
  const members = new Map<Node, number>(
    skeleton.bones.map((bone, i) => [bone, i]),
  );
  if (members.size !== skeleton.bones.length)
    throw new RangeError("USD skeleton requires distinct native joints.");
  const nodes = new Set<Node>();
  root.traverse((node) => {
    nodes.add(node);
  });
  const names = new Map<Node, string>(),
    sourceNames: string[] = [],
    paths: Node[][] = [],
    indices: number[] = [];
  const siblings = new Set<string>(),
    suffixes = new Map<string, number>();
  function joint(i: number): string {
    const bone = skeleton.bones[i],
      existing = names.get(bone);
    if (existing !== undefined) return existing;
    if (!nodes.has(bone))
      throw new RangeError(
        "USD skeleton joint lies outside the exported subtree.",
      );
    const chain: Node[] = [bone];
    let parent: Node | null = bone === root ? null : bone.parent;
    while (parent && !members.has(parent)) {
      chain.unshift(parent);
      if (parent === root) {
        parent = null;
        break;
      }
      parent = parent.parent;
    }
    const prefix = parent ? joint(members.get(parent)!) + "/" : "";
    const token =
      bone.name.replace(/[^A-Za-z0-9_]/g, "_").replace(/^(?=\d)/, "_") ||
      "Joint";
    // Resume from the last suffix given to this name, so many joints of one
    // name are numbered in linear time.
    const base = prefix + token;
    let path = base,
      counter = suffixes.get(base) ?? 0;
    while (siblings.has(path)) path = base + "_" + ++counter;
    suffixes.set(base, counter);
    siblings.add(path);
    names.set(bone, path);
    paths.push(chain);
    indices.push(i);
    return path;
  }
  for (let i = 0; i < skeleton.bones.length; i++) sourceNames.push(joint(i));
  const joints = list(indices.map((i) => JSON.stringify(sourceNames[i])));
  function local(chain: readonly Node[], time?: number) {
    const result = new Matrix4();
    for (const node of chain) {
      node.transform.updateLocalMatrix();
      const t = node.transform,
        tracks = channels?.get(node);
      if (time === undefined || !tracks) {
        result.multiply(t.localMatrix);
        continue;
      }
      const position =
        tracks.get("position")?.sample(time, new Vector3()) ?? t.position;
      const rotation =
        tracks.get("rotation")?.sample(time, new Quaternion()) ?? t.rotation;
      const scale = tracks.get("scale")?.sample(time, new Vector3()) ?? t.scale;
      if (
        !(position instanceof Vector3) ||
        !(rotation instanceof Quaternion) ||
        !(scale instanceof Vector3)
      )
        throw new RangeError("Invalid USD joint animation sample.");
      result.multiply(
        new Matrix4().compose(position, rotation, scale, t.pivot),
      );
    }
    return result;
  }
  const times = new Set<number>();
  for (const node of new Set(paths.flat()))
    for (const track of channels?.get(node)?.values() ?? []) {
      for (let i = 0; i < track.times.length; i++) {
        const at = track.times[i];
        times.add(at);
        if (i === 0) continue;
        const start = track.times[i - 1];
        if (track.interpolation === "step") {
          const v = new DataView(new ArrayBuffer(8));
          v.setFloat64(0, at);
          v.setBigUint64(0, v.getBigUint64(0) + (at < 0 ? 1n : -1n));
          const prev = at === 0 ? -Number.MIN_VALUE : v.getFloat64(0);
          if (prev > start) times.add(prev);
        } else {
          const steps = Math.ceil((at - start) * sampleRate);
          // Counted with the samples already gathered, so many long
          // segments cannot each add up to the limit.
          if ((times.size + steps) * indices.length > 1_000_000)
            throw new RangeError(
              "USD skeletal animation exceeds its joint sample limit.",
            );
          for (let n = 1; n < steps; n++)
            times.add(start + ((at - start) * n) / steps);
        }
      }
    }
  if (times.size * indices.length > 1_000_000)
    throw new RangeError(
      "USD skeletal animation exceeds its joint sample limit.",
    );
  const bind = indices.map((i) => {
    const m = new Matrix4().fromArray(skeleton.inverseBindMatrices, i * 16);
    if (!m.determinant())
      throw new RangeError("Singular USD skeleton inverse bind.");
    return matrixText(m.invert());
  });
  const lines = [
    'def Skeleton "' + name + '" (prepend apiSchemas = ["SkelBindingAPI"])',
    "{",
    "uniform token[] joints = " + joints,
    "uniform matrix4d[] restTransforms = " +
      list(paths.map((p) => matrixText(local(p)))),
    "uniform matrix4d[] bindTransforms = " + list(bind),
  ];
  const path = "/Scene/" + name;
  if (times.size || blendAnimation.length) {
    lines.push(
      "rel skel:animationSource = <" + path + "/Animation>",
      'def SkelAnimation "Animation"',
      "{",
      "uniform token[] joints = " + joints,
      ...blendAnimation,
    );
    const keys = [
      "float3[] translations",
      "quatf[] rotations",
      "half3[] scales",
    ];
    const samples: string[][] = [[], [], []];
    for (const time of [...times].sort((a, b) => a - b)) {
      const frame: string[][] = [[], [], []];
      for (const chain of paths) {
        const p = new Vector3(),
          q = new Quaternion(),
          s = new Vector3(),
          m = local(chain, time);
        m.decompose(p, q, s);
        const rebuilt = new Matrix4().compose(p, q, s);
        if (
          !m.elements.every(
            (v, i) =>
              Number.isFinite(v) &&
              Math.abs(v - rebuilt.elements[i]) <=
                1e-4 * Math.max(1, Math.abs(v)),
          )
        )
          throw new RangeError(
            "USD animated joints require a decomposable TRS pose.",
          );
        frame[0].push("(" + [p.x, p.y, p.z].join(",") + ")");
        frame[1].push("(" + [q.w, q.x, q.y, q.z].join(",") + ")");
        frame[2].push("(" + [s.x, s.y, s.z].join(",") + ")");
      }
      frame.forEach((v, i) => samples[i].push(time + ": " + list(v)));
    }
    if (times.size)
      keys.forEach((k, i) =>
        lines.push(k + ".timeSamples = {" + samples[i].join(", ") + "}"),
      );
    lines.push("}");
  }
  lines.push("}");
  return { lines, path, sourceNames };
}

/** Writes vertex influences in the geometry draw's point order and the original joint-index order. */
export function usdSkinBindings(
  g: BufferGeometry,
  order: readonly number[],
  rig: ReturnType<typeof writeUsdRig>,
) {
  if (!g.joints || !g.weights)
    throw new RangeError(
      "USD skinned geometry requires joint indices and weights.",
    );
  const indices: number[] = [],
    weights: number[] = [];
  for (const vertex of order)
    for (let c = 0; c < 4; c++) {
      const index = g.joints[vertex * 4 + c],
        weight = g.weights[vertex * 4 + c];
      if (
        index >= rig.sourceNames.length ||
        !Number.isFinite(weight) ||
        weight < 0
      )
        throw new RangeError("Invalid USD skin influence.");
      indices.push(index);
      weights.push(weight);
    }
  const meta = ' (elementSize = 4\ninterpolation = "vertex")';
  return [
    "rel skel:skeleton = <" + rig.path + ">",
    "uniform token[] skel:joints = " +
      list(rig.sourceNames.map((n) => JSON.stringify(n))),
    "int[] primvars:skel:jointIndices = [" + indices.join(",") + "]" + meta,
    "float[] primvars:skel:jointWeights = [" + weights.join(",") + "]" + meta,
  ];
}
