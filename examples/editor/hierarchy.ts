import { relinkLayerTargets } from "./clip-layers.js";
import { checkCurves } from "./transform-curves.js";
import { Euler, Matrix4, Quaternion, Vector3 } from "fourJS/math";
import { checkCapacity, newId, object } from "./project.js";
import {
  authoredPose,
  held,
  pose,
  appearanceKey,
  outgoing,
  previousKeyTime,
  rotationQuaternion,
} from "./motion.js";
import type { Item, Session, Vec, Keyframe } from "./types.js";
import { notify } from "./controls.js";

const radians = Math.PI / 180;
type Transform = Pick<Item, "position" | "rotation" | "scale">;
function local(item: Transform) {
  const [x, y, z] = item.rotation;
  return new Matrix4().compose(
    new Vector3(...item.position),
    new Quaternion().setFromEuler({
      x: x * radians,
      y: y * radians,
      z: z * radians,
      order: "XYZ",
    }),
    new Vector3(...item.scale),
  );
}
function ancestry(items: readonly Item[], id?: string) {
  const path: Item[] = [];
  for (let current = items.find((it) => it.id === id); current;) {
    path.unshift(current);
    const parent = current.parentId;
    current = items.find((it) => it.id === parent);
  }
  return path;
}

// Translating the full local track retains its shape and moves descendants only once.
function translated(item: Item, offset: Vec): Item {
  const shift = (position: Vec): Vec =>
    position.map((n, i) => n + offset[i]) as Vec;
  return {
    ...item,
    position: shift(item.position),
    keyframes: item.keyframes?.map((frame) => ({
      ...frame,
      position: shift(frame.position),
    })),
  };
}

// Matrix decomposition drops full turns. Choose the equivalent XYZ Euler angles
// nearest the authored rotation so a 360° animation still makes a complete turn.
function rotationNear(q: Quaternion, reference: Vec): Vec {
  const angles = new Euler().setFromQuaternion(q, "XYZ");
  const [x, y, z] = [
    angles.x / radians,
    angles.y / radians,
    angles.z / radians,
  ];
  const near = (v: number, i: number) =>
    v + 360 * Math.round((reference[i] - v) / 360);
  const distance = (v: number[]) =>
    v.reduce((sum, n, i) => sum + (n - reference[i]) ** 2, 0);
  const first = [x, y, z].map(near) as Vec;
  const other = [x + 180, 180 - y, z + 180].map(near) as Vec;
  return distance(first) <= distance(other) ? first : other;
}

function rebase(
  from: Item[],
  to: Item[],
  value: Transform,
  time?: number,
  holdFrom?: number,
): Transform {
  const expected: Vec = [...value.rotation];
  function matrix(path: Item[], direction: number) {
    const result = new Matrix4();
    for (const node of path) {
      const sample =
        time === undefined ? node : beforeJump(node, time, holdFrom);
      result.multiply(local(sample));
      for (let i = 0; i < 3; i++) expected[i] += direction * sample.rotation[i];
    }
    return result;
  }
  const relative = matrix(to, -1)
    .invert()
    .multiply(matrix(from, 1))
    .multiply(local(value));
  const p = new Vector3(),
    q = new Quaternion(),
    s = new Vector3();
  relative.decompose(p, q, s);
  const next: Transform = {
    position: [p.x, p.y, p.z],
    rotation: rotationNear(q, expected),
    scale: [s.x, s.y, s.z],
  };
  const rebuilt = local(next);
  if (
    next.position.some((n) => !(Math.abs(n) <= 10000)) ||
    next.scale.some((n) => !(n >= 0.001 && n <= 1000)) ||
    next.rotation.some((n) => !(Math.abs(n) <= 36000)) ||
    Array.from(relative.elements).some(
      (n, i) => Math.abs(n - rebuilt.elements[i]) > 0.0001,
    )
  ) {
    throw Error(
      "This parent would distort the transform. Reset the parent scale first.",
    );
  }
  return next;
}

const channels = ["position", "rotation", "scale"] as const;
// The left limit at a key keeps held channels at the preceding value and
// samples continuous channels at the endpoint. This also handles parent turns
// that jump a child from one world position to another.
function beforeJump(item: Item, time: number, holdFrom?: number) {
  const value = pose(item, time);
  if (holdFrom === undefined) return value;
  const modes = outgoing(item, holdFrom).interpolation;
  if (!modes) return value;
  const start = pose(item, holdFrom);
  for (const channel of channels)
    value[channel] = value[channel].map((v, i) =>
      held(modes[channel], i) ? start[channel][i] : v,
    ) as Vec;
  return value;
}

function differs(a: Vec, b: Vec) {
  return a.some((value, i) => Math.abs(value - b[i]) > 1e-8);
}

// All moves in one edit share the allocation limit. Removing a group frees
// its own track, but each child may need a different number of baked keys.
function movement(items: readonly Item[], removed?: Item) {
  let total = items.reduce(
    (count, item) =>
      count + (item === removed ? 0 : (item.keyframes?.length ?? 0)),
    0,
  );
  return (item: Item, parentId?: string) => {
    let count = item.keyframes?.length ?? 0;
    function reserve(n: number) {
      count += n;
      total += n;
      if (count > 2000)
        throw Error(
          "Changing parents would exceed 2,000 keyframes on one object.",
        );
      if (total > 20000)
        throw Error("Changing parents would exceed 20,000 project keyframes.");
    }
    return moved(items, item, parentId, reserve);
  };
}

function distance(a: Vec, b: Vec) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

// A complete orbit can revisit the same point at every probe. Split large
// source rotations before trusting samples of the resulting child trajectory.
function largeTurn(sources: Item[], a: number, b: number) {
  let travel = 0;
  for (const source of sources) {
    if (!source.keyframes?.length) continue;
    const mode = outgoing(source, a).interpolation?.rotation;
    if (mode === "step") continue;
    const start = pose(source, a).rotation;
    const end = pose(source, b).rotation;
    if (mode === "spherical")
      travel += rotationQuaternion(start).angleTo(rotationQuaternion(end));
    else
      for (let i = 0; i < 3; i++)
        if (!held(mode, i)) travel += Math.abs(end[i] - start[i]) * radians;
    if (travel > Math.PI / 2) return true;
  }
  return false;
}

function moved(
  items: readonly Item[],
  item: Item,
  parentId: string | undefined,
  reserve: (n: number) => void,
): Item {
  if (item.parentId === parentId) return item;
  const from = ancestry(items, item.parentId),
    to = ancestry(items, parentId);
  // The common ancestor's transform cancels out, including its animation.
  while (from.length && from[0] === to[0]) {
    from.shift();
    to.shift();
  }
  const next: Item = { ...item, parentId, ...rebase(from, to, item) };
  // A static translation only moves the keys. Keep slopes intact when
  // grouping or ungrouping beneath a stationary, unrotated origin.
  const curved = item.keyframes?.some((key) => key.tangents);
  if (
    curved &&
    item.keyframes &&
    [...from, ...to].every(
      (node) =>
        !node.keyframes?.length &&
        node.rotation.every((v) => v === 0) &&
        node.scale.every((v) => v === 1),
    )
  ) {
    next.keyframes = item.keyframes.map((frame) => ({
      ...frame,
      ...rebase(from, to, frame),
    }));
    checkCurves(next.keyframes);
    return next;
  }
  const times = new Set(item.keyframes?.map((k) => k.time));
  // Keep motion inherited from a parent which is being removed, even if the
  // child had no local animation. The new parent can still animate its children.
  for (const ancestor of from)
    for (const frame of ancestor.keyframes ?? []) times.add(frame.time);
  reserve(times.size - (item.keyframes?.length ?? 0));
  if (times.size) {
    // Reparenting changes tangent coordinates. Bake curved local motion through
    // the same bounded world-space refinement used for animated ancestors.
    const inherited =
      from.some((ancestor) => ancestor.keyframes?.length) || curved;
    // Reverse the new parent's motion over the inherited interval. Include
    // its cuts so a jump is never mistaken for a very steep continuous arc.
    // Outside this interval, children continue to follow the new parent.
    if (inherited && to.length && times.size > 1) {
      const start = Math.min(...times);
      const stop = Math.max(...times);
      for (const ancestor of to)
        for (const { time } of ancestor.keyframes ?? [])
          if (time > start && time < stop && !times.has(time)) {
            reserve(1);
            times.add(time);
          }
    }
    function frame(time: number): Keyframe {
      const sample = pose(item, time);
      return {
        time,
        ...rebase(from, to, sample, time),
        ...outgoing(item, time),
        ...appearanceKey(sample),
        ...(sample.sampledWeights && { weights: sample.sampledWeights }),
      };
    }
    const keys = Array.from(times)
      .sort((a, b) => a - b)
      .map(frame);
    const sources = inherited ? [...from, ...to, item] : [...from, item];
    const baked: Keyframe[] = [];
    function interval(key: Keyframe, end: Keyframe, depth: number) {
      let extra: Keyframe | undefined;
      const modes = sources.map((s) => outgoing(s, key.time).interpolation);
      const settings = { ...key.interpolation };
      if (
        modes.some((m) => m?.rotation === "spherical") &&
        !settings.rotation &&
        key.rotation.every(
          (angle, axis) => Math.abs(end.rotation[axis] - angle) <= 180,
        )
      )
        settings.rotation = "spherical";
      if (
        modes.some((m) =>
          channels.some((k) => m?.[k] === "step" || Array.isArray(m?.[k])),
        )
      ) {
        const before = rebase(
          from,
          to,
          beforeJump(item, end.time, key.time),
          end.time,
          key.time,
        );
        // A channel can have both continuous motion and an instantaneous
        // jump after composition. Split the final instant in that case.
        let split = false;
        for (const k of channels) {
          if (settings[k] !== "spherical") delete settings[k];
          if (!differs(before[k], end[k])) continue;
          if (!differs(before[k], key[k])) settings[k] = "step";
          else {
            // A rotated parent can turn one local jump into several child
            // axes. Keep each independent hold if it has no continuous part.
            const axes = [0, 1, 2].filter(
              (axis) => Math.abs(before[k][axis] - end[k][axis]) > 1e-8,
            );
            if (
              settings[k] !== "spherical" &&
              axes.every(
                (axis) => Math.abs(before[k][axis] - key[k][axis]) <= 1e-8,
              )
            )
              settings[k] = axes;
            else split = true;
          }
        }
        if (split) {
          const t = previousKeyTime(key.time, end.time);
          if (t === undefined)
            throw Error(
              "The animated parent changes too close to the next key.",
            );
          extra = frame(t);
          const hold = { ...settings };
          for (const k of channels)
            if (differs(before[k], end[k])) hold[k] = "step";
          extra.interpolation = hold;
        }
      }
      if (inherited) {
        const stop = extra ?? end;
        const span = stop.time - key.time;
        const candidate = {
          ...item,
          keyframes: [{ ...key, interpolation: settings }, stop],
        };
        // Check the interpolation the editor will actually use, including
        // holds. The final tick of a combined jump has no interior sample.
        function deviates() {
          if (largeTurn(sources, key.time, stop.time)) return true;
          for (const u of [0.25, 0.5, 0.75]) {
            const at = key.time + span * u;
            const sample = frame(at);
            const predicted = pose(candidate, at);
            if (
              distance(predicted.position, sample.position) > 0.001 ||
              distance(predicted.scale, sample.scale) > 0.001 ||
              rotationQuaternion(predicted.rotation).angleTo(
                rotationQuaternion(sample.rotation),
              ) > 0.001
            )
              return true;
          }
          return false;
        }
        if (deviates()) {
          const time = key.time + span / 2;
          if (
            depth >= 16 ||
            Math.fround(time) <= Math.fround(key.time) ||
            Math.fround(time) >= Math.fround(stop.time)
          )
            throw Error(
              "Inherited motion is too sharp for the timeline precision.",
            );
          reserve(1);
          const middle = frame(time);
          interval(key, middle, depth + 1);
          interval(middle, end, depth + 1);
          return;
        }
      }
      if (Object.keys(settings).length) key.interpolation = settings;
      else delete key.interpolation;
      baked.push(key);
      if (extra) {
        reserve(1);
        baked.push(extra);
      }
    }
    for (let i = 1; i < keys.length; i++) interval(keys[i - 1], keys[i], 0);
    baked.push(keys.at(-1)!);
    next.keyframes = baked;
  }
  return next;
}

/** Expand selected roots to include each nested child once. */
export function descendants(
  items: readonly Item[],
  rootIds: Set<string>,
): Set<string> {
  const ids = new Set(rootIds);
  let previous = 0;
  while (ids.size !== previous) {
    previous = ids.size;
    for (const item of items)
      if (item.parentId && ids.has(item.parentId)) ids.add(item.id);
  }
  return ids;
}

/** Keep unique display names for generated or duplicated nodes. */
export function uniqueName(base: string, names: Set<string>) {
  let value = base;
  for (let i = 2; names.has(value); i++) value = base.slice(0, 60) + " " + i;
  names.add(value);
  return value;
}

/** Edit selections as atomic, undoable subtree operations. */
export function hierarchy(session: Session, redraw: () => void) {
  const extra = new Set<string>();
  let clipboard: Item[] = [];
  function selected() {
    const ids = new Set(extra);
    if (session.selected) ids.add(session.selected.id);
    return ids;
  }
  function roots() {
    const ids = selected();
    return session.items.filter((it) => {
      if (!ids.has(it.id)) return false;
      let parent = it.parentId;
      while (parent) {
        if (ids.has(parent)) return false;
        const id = parent;
        parent = session.items.find((x) => x.id === id)?.parentId;
      }
      return true;
    });
  }
  function select(id: string | null, extend = false) {
    const prev = session.selected?.id;
    if (!extend || !id) extra.clear();
    else if (prev) {
      if (prev === id) {
        id = Array.from(extra).pop() ?? prev;
      } else if (extra.delete(id)) {
        redraw();
        return;
      } else extra.add(prev);
      extra.delete(id);
    }
    if (id === prev) redraw();
    else session.select(id);
  }
  function all() {
    extra.clear();
    for (const it of session.items) extra.add(it.id);
    selectFirst();
  }
  function selectFirst() {
    const id = extra.values().next().value;
    if (id) {
      extra.delete(id);
      session.select(id);
    }
    redraw();
  }
  function apply(
    items: Item[],
    id: string | null,
    label: string,
    settings = session.settings,
  ) {
    checkCapacity(items);
    const cameraId = settings?.cameraId;
    extra.clear();
    session.replace(
      {
        name: session.name,
        items,
        settings:
          cameraId && !items.some((it) => it.id === cameraId)
            ? { ...settings, cameraId: null }
            : settings,
      },
      id,
      label,
    );
  }
  function reparent(item: Item, parentId?: string) {
    if (item.id === parentId || item.parentId === parentId) return;
    try {
      if (
        parentId &&
        descendants(session.items, new Set([item.id])).has(parentId)
      )
        throw Error("An object cannot be its own ancestor.");
      const next = movement(session.items)(item, parentId);
      apply(
        session.items.map((it) => (it === item ? next : it)),
        item.id,
        "Move " + item.name,
      );
    } catch (e) {
      notify(String(e));
    }
  }
  function regenerate() {
    const item = session.selected;
    if (!item) return;
    const id = newId();
    const items = session.items.map((entry) => {
      let next = entry;
      if (entry === item) next = { ...entry, id };
      if (entry.parentId === item.id) next = { ...next, parentId: id };
      const skin = entry.mesh?.skin;
      if (skin && entry.mesh && skin.bones.includes(item.id))
        next = {
          ...next,
          mesh: {
            ...entry.mesh,
            skin: {
              ...skin,
              bones: skin.bones.map((bone) => (bone === item.id ? id : bone)),
            },
          },
        };
      return next;
    });
    const settings =
      session.settings && relinkLayerTargets(session.settings, item.id, id);
    apply(
      items,
      id,
      "Change object UUID",
      settings?.cameraId === item.id ? { ...settings, cameraId: id } : settings,
    );
  }
  function group() {
    const targets = roots();
    if (!targets.length) return;
    const group = object("Group", [0, 0, 0]);
    group.name = uniqueName(
      "Group",
      new Set(session.items.map((it) => it.name)),
    );
    const items = [...session.items, group];
    const move = movement(items);
    try {
      apply(
        items.map((it) => (targets.includes(it) ? move(it, group.id) : it)),
        group.id,
        "Group objects",
      );
    } catch (e) {
      notify(String(e));
    }
  }
  function ungroup() {
    const group = session.selected;
    if (!group || group.kind !== "Group") return;
    if (group.bone) {
      notify("A bone must stay in its skeleton.");
      return;
    }
    const child = session.items.find((it) => it.parentId === group.id);
    const move = movement(session.items, group);
    try {
      apply(
        session.items
          .filter((it) => it !== group)
          .map((it) =>
            it.parentId === group.id ? move(it, group.parentId) : it,
          ),
        child?.id ?? null,
        "Ungroup " + group.name,
      );
    } catch (e) {
      notify(String(e));
    }
  }
  function collect() {
    const ids = descendants(session.items, selected());
    return session.items.filter((it) => ids.has(it.id));
  }
  function remove() {
    const ids = descendants(session.items, selected());
    if (!ids.size) return;
    const index = session.items.findIndex((it) => ids.has(it.id));
    const kept = session.items.filter((it) => !ids.has(it.id));
    if (kept.some((it) => it.mesh?.skin?.bones.some((id) => ids.has(id)))) {
      notify("Remove the skinned mesh before deleting its bones.");
      return;
    }
    apply(
      kept,
      kept[Math.min(index, kept.length - 1)]?.id ?? null,
      "Delete selection",
    );
  }
  function duplicate(source = collect()) {
    if (!source.length) return;
    const ids = new Map(source.map((it) => [it.id, newId()]));
    const names = new Set(session.items.map((it) => it.name));
    const copies = source.map((it): Item => {
      const nested = it.parentId ? ids.get(it.parentId) : undefined;
      const parentId =
        nested ??
        (session.items.some((i) => i.id === it.parentId)
          ? it.parentId
          : undefined);
      // Apply one offset to the entire root track. Descendants already inherit it.
      const maxX = Math.max(
        it.position[0],
        ...(it.keyframes ?? []).map((frame) => frame.position[0]),
      );
      const offset = Math.min(0.8, 10000 - maxX);
      const skin = it.mesh?.skin;
      const mesh =
        skin && it.mesh
          ? {
              ...it.mesh,
              skin: {
                ...skin,
                bones: skin.bones.map((id) => ids.get(id) ?? id),
              },
            }
          : it.mesh;
      return {
        ...(nested ? it : translated(it, [offset, 0, 0])),
        mesh,
        id: ids.get(it.id)!,
        materialId: it.materialId ? newId() : undefined,
        geometryId: it.geometryId ? newId() : undefined,
        parentId,
        name: uniqueName(it.name.slice(0, 59) + " copy", names),
      };
    });
    try {
      for (const copy of copies)
        if (copy.keyframes) checkCurves(copy.keyframes);
      apply(
        [...session.items, ...copies],
        copies.find(
          (it) => !it.parentId || !copies.some((x) => x.id === it.parentId),
        )!.id,
        "Duplicate selection",
      );
    } catch (e) {
      notify(String(e));
    }
  }
  // Translate the bounds midpoint to world zero. A direction deliberately
  // omits parent translation, retaining its inverse rotation and scale.
  function center(lo: Vec, hi: Vec, time?: number) {
    const item = session.selected;
    if (!item) return;
    try {
      const parent = new Matrix4();
      for (const node of ancestry(session.items, item.parentId)) {
        parent.multiply(local(time === undefined ? node : pose(node, time)));
      }
      const delta = new Vector3(...lo)
        .add(new Vector3(...hi))
        .scale(-0.5)
        .transformDirection(parent.invert());
      if (delta.length() < 1e-10) return;
      const next = translated(item, [delta.x, delta.y, delta.z]);
      const outside = (p: Vec) => p.some((n) => !(Math.abs(n) <= 10000));
      if (
        outside(next.position) ||
        next.keyframes?.some((frame) => outside(frame.position))
      )
        throw Error("Centering would exceed the position limits.");
      if (next.keyframes) checkCurves(next.keyframes);
      session.update(next, "Center object");
    } catch (error) {
      notify(
        error instanceof Error ? error.message : "Unable to center the object.",
      );
    }
  }

  function moveTogether(preview: Item) {
    const next = authoredPose(preview);
    const current = session.selected;
    if (!current || !extra.size) {
      session.update(next, "Transform " + next.name);
      return;
    }
    const set = roots();
    const delta = (vec: Vec, key: "position" | "scale" | "rotation") =>
      vec.map((n, i) => n + next[key][i] - current[key][i]) as Vec;
    const items = session.items.map((it) =>
      set.includes(it)
        ? {
            ...(it === current ? next : it),
            position: delta(it.position, "position"),
            rotation: delta(it.rotation, "rotation"),
            scale: delta(it.scale, "scale"),
          }
        : it,
    );
    if (
      items.some(
        (it) =>
          it.scale.some((n) => n < 0.001 || n > 1000) ||
          it.position.some((n) => Math.abs(n) > 10000) ||
          it.rotation.some((n) => Math.abs(n) > 36000),
      )
    ) {
      notify("Transform would exceed the selection limits.");
      redraw();
      return;
    }
    session.replace(
      { name: session.name, settings: session.settings, items },
      current.id,
      "Transform selection",
    );
  }
  return {
    selected,
    select,
    clear: () => extra.clear(),
    all,
    remove,
    duplicate: () => duplicate(),
    copy: () => {
      clipboard = collect();
    },
    paste: () => duplicate(clipboard),
    canPaste: () => !!clipboard.length,
    group,
    ungroup,
    regenerate,
    reparent,
    apply,
    center,
    moveTogether,
  };
}

/** Scene selection and hierarchy operations supplied to the inspector. */
export type Hierarchy = ReturnType<typeof hierarchy>;
