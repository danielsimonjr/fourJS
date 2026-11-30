import { modelError, type ModelBudget } from "./model-package.js";

/** A scalar property curve in FBX seconds and source-space values. */
export interface FbxCurve {
  readonly times: Float64Array;
  readonly values: Float32Array;
}
/** Transform track axes are X/Y/Z. A morph track stores DeformPercent in its first curve. */
export interface FbxAnimationTrack {
  readonly target: string;
  readonly kind: "position" | "rotation" | "scale" | "morph";
  readonly axes: readonly (FbxCurve | undefined)[];
}
/** Named FBX animation stack. Tracks are taken from its first connected layer, as in r187. */
export interface FbxAnimationStack {
  readonly id: string;
  readonly name: string;
  readonly tracks: readonly FbxAnimationTrack[];
}
const ticksPerSecond = 46186158000;
function invalid(message: string): never {
  return modelError("fbx", message);
}
/** Collects animation resources and resolves OO layer membership and OP channel bindings. */
export class FbxAnimationTable {
  private readonly layers = new Set<string>();
  private readonly stacks = new Map<string, string>();
  private readonly nodes = new Set<string>();
  private readonly curves = new Map<string, FbxCurve>();
  private readonly properties = new Map<
    string,
    { from: string; property: string }[]
  >();
  constructor(private readonly budget: ModelBudget) {}
  resource(
    kind: string,
    header: string[],
    times: ArrayLike<number | string> = [],
    values: ArrayLike<number | string> = [],
  ) {
    const [id, label] = header;
    if (
      !/^-?\d+$/.test(id) ||
      label === undefined ||
      this.stacks.has(id) ||
      this.nodes.has(id) ||
      this.curves.has(id) ||
      this.layers.has(id)
    )
      invalid("Invalid or duplicate FBX animation object.");
    this.budget.take(64);
    if (kind === "AnimationStack") {
      this.stacks.set(id, label.replace(/^AnimStack::/, "").split("\0", 1)[0]);
      return;
    }
    if (kind === "AnimationLayer") {
      this.layers.add(id);
      return;
    }
    if (kind === "AnimationCurveNode") {
      this.nodes.add(id);
      return;
    }
    if (times.length !== values.length)
      invalid("FBX animation curve time and value counts differ.");
    this.budget.take(times.length * 12);
    const t = new Float64Array(times.length),
      v = new Float32Array(values.length);
    for (let i = 0; i < t.length; i++) {
      const tick = Number(times[i]);
      t[i] = tick / ticksPerSecond;
      v[i] = Number(values[i]);
      if (
        !Number.isInteger(tick) ||
        !Number.isFinite(v[i]) ||
        (i > 0 && t[i] <= t[i - 1])
      )
        invalid("Invalid FBX animation curve key.");
    }
    this.curves.set(id, { times: t, values: v });
  }
  property(from: string, to: string, property: string) {
    this.budget.take(48);
    const list = this.properties.get(to) ?? [];
    list.push({ from, property });
    this.properties.set(to, list);
  }
  finish(edges: readonly (readonly [string, string])[]): FbxAnimationStack[] {
    const membership = new Map<string, string[]>();
    for (const [child, parent] of edges) {
      if (!this.stacks.has(parent) && !this.layers.has(parent)) continue;
      const items = membership.get(parent) ?? [];
      items.push(child);
      membership.set(parent, items);
    }
    const tracks = new Map<string, FbxAnimationTrack[]>();
    for (const [target, connections] of this.properties) {
      for (const { from, property } of connections) {
        if (!this.nodes.has(from)) continue;
        const kind =
          property === "Lcl Translation"
            ? "position"
            : property === "Lcl Rotation"
              ? "rotation"
              : property === "Lcl Scaling"
                ? "scale"
                : property === "DeformPercent"
                  ? "morph"
                  : undefined;
        if (!kind) continue;
        const axes: (FbxCurve | undefined)[] = [];
        for (const link of this.properties.get(from) ?? []) {
          const index =
            kind === "morph"
              ? link.property === "d|DeformPercent"
                ? 0
                : -1
              : ["d|X", "d|Y", "d|Z"].indexOf(link.property);
          const curve = this.curves.get(link.from);
          if (index >= 0 && curve?.times.length) axes[index] = curve;
        }
        if (!axes.length) continue;
        const entries = tracks.get(from) ?? [];
        entries.push({ target, kind, axes });
        tracks.set(from, entries);
      }
    }
    return [...this.stacks].map(([id, name]) => {
      const layer = membership.get(id)?.find((child) => this.layers.has(child));
      return {
        id,
        name,
        tracks: (layer ? (membership.get(layer) ?? []) : []).flatMap(
          (node) => tracks.get(node) ?? [],
        ),
      };
    });
  }
}
