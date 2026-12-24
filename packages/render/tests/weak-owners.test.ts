import { afterEach, describe, expect, it, vi } from "vitest";

import { CacheSweepSchedule, WeakOwners } from "../src/index.js";

/** A `WeakRef` whose targets a test can declare collected. */
class ControlledWeakRef {
  static readonly collected = new WeakSet<object>();
  static created = 0;
  readonly #target: object;
  constructor(target: object) {
    this.#target = target;
    ControlledWeakRef.created += 1;
  }
  deref(): object | undefined {
    return ControlledWeakRef.collected.has(this.#target)
      ? undefined
      : this.#target;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("WeakOwners", () => {
  it("is live while any owner survives", () => {
    vi.stubGlobal("WeakRef", ControlledWeakRef);
    const owners = new WeakOwners();
    expect(owners.live).toBe(false);
    const first = {};
    const second = {};
    owners.add(first);
    owners.add(second);
    expect(owners.live).toBe(true);
    ControlledWeakRef.collected.add(first);
    expect(owners.live).toBe(true);
    ControlledWeakRef.collected.add(second);
    expect(owners.live).toBe(false);
  });

  it("does not hold its owners strongly", () => {
    const owners = new WeakOwners();
    owners.add({});
    // Real WeakRef: the owner is unreachable, but uncollected within this job.
    expect(owners.live).toBe(true);
  });

  it("compacts collected owners instead of growing without bound", () => {
    vi.stubGlobal("WeakRef", ControlledWeakRef);
    const owners = new WeakOwners();
    const survivor = {};
    owners.add(survivor);
    let derefs = 0;
    // oxlint-disable-next-line typescript/unbound-method -- called with its receiver below
    const original = ControlledWeakRef.prototype.deref;
    const spy = vi
      .spyOn(ControlledWeakRef.prototype, "deref")
      .mockImplementation(function (this: ControlledWeakRef) {
        derefs += 1;
        return original.call(this);
      });
    for (let index = 0; index < 1000; index += 1) {
      const owner = {};
      ControlledWeakRef.collected.add(owner);
      owners.add(owner);
    }
    derefs = 0;
    expect(owners.live).toBe(true);
    // One survivor first in the list answers at once; the point is the list
    // length, read through a query that must visit every entry.
    ControlledWeakRef.collected.add(survivor);
    derefs = 0;
    expect(owners.live).toBe(false);
    expect(derefs).toBeLessThan(32);
    spy.mockRestore();
  });
});

describe("CacheSweepSchedule", () => {
  it("is due once the cache outgrows the last sweep by its slack", () => {
    const schedule = new CacheSweepSchedule(4);
    expect(schedule.due(4)).toBe(false);
    expect(schedule.due(5)).toBe(true);
    schedule.swept(5);
    expect(schedule.due(9)).toBe(false);
    expect(schedule.due(10)).toBe(true);
    schedule.swept(0);
    expect(schedule.due(4)).toBe(false);
    expect(schedule.due(5)).toBe(true);
  });

  it("treats a slack below one as one", () => {
    const schedule = new CacheSweepSchedule(0);
    expect(schedule.due(1)).toBe(false);
    expect(schedule.due(2)).toBe(true);
  });
});
