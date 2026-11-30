import type { UsdValue } from "./usda.js";

/** Native Sdf list-op buckets in their authored order. */
export interface UsdListEdit {
  readonly explicit?: readonly UsdValue[];
  readonly added?: readonly UsdValue[];
  readonly prepended?: readonly UsdValue[];
  readonly appended?: readonly UsdValue[];
  readonly deleted?: readonly UsdValue[];
  readonly ordered?: readonly UsdValue[];
}
function identity(value: UsdValue | bigint): string {
  if (Array.isArray(value))
    return "array:" + JSON.stringify(value.map(identity));
  if (value !== null && typeof value === "object") {
    const entries = Array.from(value, ([key, item]) => [
      key,
      identity(item),
    ]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return "dictionary:" + JSON.stringify(entries);
  }
  return typeof value + ":" + String(value);
}
/** Applies an authored Sdf list operation to the weaker resolved item sequence. */
export function applyUsdListEdit(
  weaker: readonly UsdValue[],
  op: UsdListEdit,
): UsdValue[] {
  if (op.explicit !== undefined) return [...op.explicit];
  const ordered = new Map(weaker.map((v) => [identity(v), v]));
  for (const v of op.deleted ?? []) ordered.delete(identity(v));
  for (const v of op.added ?? []) ordered.set(identity(v), v);
  const prep = new Map((op.prepended ?? []).map((v) => [identity(v), v]));
  for (const k of prep.keys()) ordered.delete(k);
  const values = new Map([...prep, ...ordered]);
  for (const v of op.appended ?? []) {
    const k = identity(v);
    values.delete(k);
    values.set(k, v);
  }
  if (!op.ordered?.length) return [...values.values()];
  const groups = new Map(
    op.ordered.map((v) => [identity(v), [] as UsdValue[]]),
  );
  const result: UsdValue[] = [];
  let group = result;
  for (const [key, value] of values) {
    group = groups.get(key) ?? group;
    group.push(value);
  }
  for (const items of groups.values()) for (const v of items) result.push(v);
  return result;
}
