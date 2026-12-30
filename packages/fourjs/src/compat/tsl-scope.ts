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
interface Frame {
  readonly builder: ShaderGraphBuilder;
  readonly owner: object;
  readonly changes?: Map<Local, Change>;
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

/** A toVar binding, tracked only while an Fn branch is being authored. */
export class Local {
  readonly #owner = active?.owner;
  constructor(readonly replace: (read: Build) => void) {}
  write(initial: Build, latest: Build) {
    // Top-level variables have no owner. Each Fn invocation owns a fresh set
    // of locals, shared by its branches but never by nested or later calls.
    if (this.#owner !== active?.owner)
      throw new TypeError(
        "A TSL variable must be written in its declaring scope. Check the active Fn.",
      );
    if (active?.changes) {
      const entry = active.changes.get(this);
      if (entry) entry.latest = latest;
      else active.changes.set(this, { initial, latest });
    }
    this.replace(latest);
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

/** Evaluate one branch with ordinary local reads, then select its final writes
 * against their entry values. Nested branches feed the enclosing transaction. */
export function branch(
  test: ShaderExpression,
  body: () => ShaderExpression | undefined,
) {
  const parent = current(),
    { builder, owner, depth } = parent;
  if (depth >= 64) throw new RangeError("Excessive TSL branch nesting.");
  const changes = new Map<Local, Change>();
  active = { builder, owner, depth: depth + 1, changes };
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
    local.write(initial, latest);
  return value;
}
