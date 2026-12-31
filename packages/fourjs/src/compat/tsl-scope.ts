import {
  shaderFn,
  type ShaderExpression,
  type ShaderGraphBuilder,
} from "@fourjs/materials";

type Build = (b: ShaderGraphBuilder) => ShaderExpression;
interface Change {
  initial: Build;
  latest: Build;
}
interface LoopState {
  broken?: ShaderExpression;
  continued?: ShaderExpression;
  readonly parent?: LoopState;
}
interface Frame {
  readonly builder: ShaderGraphBuilder;
  readonly owner: object;
  readonly changes?: Map<Local, Change>;
  readonly condition?: ShaderExpression;
  readonly loop?: LoopState;
  readonly depth: number;
}

let active: Frame | undefined;

/** Building the same call on a new graph must not mutate a shared CPU uniform. */
export function checkUniformWrite() {
  if (active)
    throw new TypeError(
      "Update uniform values between draws, outside Fn bodies.",
    );
}

function loopGuard(loop: LoopState | undefined): ShaderExpression | undefined {
  let guard: ShaderExpression | undefined;
  let cursor = loop;
  while (cursor) {
    for (const flag of [cursor.broken, cursor.continued]) {
      if (!flag) continue;
      const alive = flag.not();
      guard = guard ? guard.and(alive) : alive;
    }
    cursor = cursor.parent;
  }
  return guard;
}

/** Combined predicate of enclosing branches and loop break/continue guards. */
export function activeCondition(): ShaderExpression | undefined {
  const frame = active;
  if (!frame) return undefined;
  const guard = loopGuard(frame.loop);
  if (frame.condition && guard) return frame.condition.and(guard);
  return frame.condition ?? guard;
}

/** A toVar binding, tracked only while an Fn branch or loop is being authored. */
export class Local {
  readonly #owner = active?.owner;
  constructor(readonly replace: (read: Build) => void) {}
  write(initial: Build, latest: Build, applyLoopGuard = true) {
    // Top-level variables have no owner. Each Fn invocation owns a fresh set
    // of locals, shared by its branches but never by nested or later calls.
    if (this.#owner !== active?.owner)
      throw new TypeError(
        "A TSL variable must be written in its declaring scope. Check the active Fn.",
      );
    let effective = latest;
    const guard = applyLoopGuard ? loopGuard(active?.loop) : undefined;
    if (guard && active) {
      const b = active.builder;
      const guarded = guard.choose(latest(b), initial(b));
      effective = (target) => target.expression(guarded);
    }
    if (active?.changes) {
      const entry = active.changes.get(this);
      if (entry) entry.latest = effective;
      else active.changes.set(this, { initial, latest: effective });
    }
    this.replace(effective);
  }
}

/** Install an isolated synchronous stack for this particular Fn invocation. */
export function author(
  builder: ShaderGraphBuilder,
  body: () => ShaderExpression,
) {
  const parent = active;
  active = { builder, owner: {}, depth: 0 };
  try {
    return shaderFn(builder, body);
  } finally {
    active = parent;
  }
}

/** Prevent fluent chains from escaping their declaring Fn or branch. */
export function current(): Frame {
  if (!active) throw new Error("TSL control flow requires an active Fn body.");
  return active;
}

/** Run one bounded loop with Break/Continue state layered on the active Fn frame. */
export function enterLoop(run: (nextIteration: () => void) => void) {
  const parent = current();
  if (parent.depth >= 64) throw new RangeError("Excessive TSL branch nesting.");
  const loop: LoopState = { parent: parent.loop };
  active = {
    builder: parent.builder,
    owner: parent.owner,
    changes: parent.changes,
    condition: parent.condition,
    loop,
    depth: parent.depth + 1,
  };
  try {
    run(() => {
      loop.continued = undefined;
    });
  } finally {
    active = parent;
  }
}

/** Record a Break or Continue inside the innermost active Loop. */
export function signalLoop(kind: "break" | "continue") {
  const frame = current();
  const loop = frame.loop;
  if (!loop)
    throw new Error(
      `TSL ${kind === "break" ? "Break" : "Continue"} requires an active Loop.`,
    );
  const trigger = activeCondition() ?? frame.builder.constant(1);
  if (kind === "break")
    loop.broken = loop.broken ? loop.broken.max(trigger) : trigger;
  else loop.continued = loop.continued ? loop.continued.max(trigger) : trigger;
}

/** Evaluate one branch with ordinary local reads, then select its final writes
 * against their entry values. Nested branches feed the enclosing transaction. */
export function branch(
  test: ShaderExpression,
  body: () => ShaderExpression | undefined,
) {
  const parent = current(),
    { builder, owner, depth, loop } = parent;
  if (depth >= 64) throw new RangeError("Excessive TSL branch nesting.");
  const changes = new Map<Local, Change>();
  const condition = parent.condition ? parent.condition.and(test) : test;
  active = { builder, owner, depth: depth + 1, changes, condition, loop };
  let value: ShaderExpression | undefined;
  try {
    value = body();
    for (const change of changes.values()) {
      const selected = test.choose(
        change.latest(builder),
        change.initial(builder),
      );
      change.latest = (b) => b.expression(selected);
    }
  } finally {
    active = parent;
    for (const [local, change] of changes) local.replace(change.initial);
  }
  for (const [local, { initial, latest }] of changes)
    local.write(initial, latest, false);
  return value;
}
