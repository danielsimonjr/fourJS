import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearNodeChildren, Group, LOD, type Node } from "../src/index.js";

beforeEach(() => {
  // A detach with an active listener intentionally emits the §83 warning.
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function fixture() {
  const parent = new Group();
  const a = new Group(),
    b = new Group(),
    c = new Group();
  a.name = "a";
  b.name = "b";
  c.name = "c";
  parent.add(a, b, c);
  const children = parent.children;
  const events: string[] = [];
  const remaining = () => children.map((child) => child.name).join("");
  for (const child of children) {
    child.on("removed", (event) => {
      expect(event.node).toBe(child);
      expect(event.parent).toBe(parent);
      expect(child.parent).toBeNull();
      for (const sibling of children) expect(sibling.parent).toBe(parent);
      events.push(`removed ${child.name} [${remaining()}]`);
    });
  }
  parent.on("childremoved", (event) => {
    expect(event.parent).toBe(parent);
    events.push(`childremoved ${event.node.name} [${remaining()}]`);
  });
  return { parent, a, b, c, events };
}

it("clears in insertion order with later siblings visible during both callbacks", () => {
  const { parent, events } = fixture();
  expect(clearNodeChildren(parent)).toBe(parent);
  expect(events).toEqual([
    "removed a [bc]",
    "childremoved a [bc]",
    "removed b [c]",
    "childremoved b [c]",
    "removed c []",
    "childremoved c []",
  ]);
});

it("respects reparenting of a later sibling before the outer removal finishes", () => {
  const { parent, a, c, events } = fixture();
  const other = new Group();
  a.on("removed", () => {
    other.add(c);
    parent.add(a);
  });
  clearNodeChildren(parent);
  expect(events).toEqual([
    "removed a [bc]",
    "removed c [b]",
    "childremoved c [b]",
    "childremoved a [ba]",
    "removed b [a]",
    "childremoved b [a]",
  ]);
  expect(c.parent).toBe(other);
  expect(a.parent).toBe(parent);
  expect(parent.children).toEqual([a]);
});

it("defers nested childremoved callbacks until the current dispatch finishes", () => {
  const { parent, events } = fixture();
  const replacement = new Group();
  replacement.name = "d";
  parent.on("childremoved", ({ node }) => {
    if (node.name === "a") {
      clearNodeChildren(parent);
      events.push("nested clear finished");
      parent.add(replacement);
    }
  });
  clearNodeChildren(parent);
  expect(events).toEqual([
    "removed a [bc]",
    "childremoved a [bc]",
    "removed b [c]",
    "removed c []",
    "nested clear finished",
    "childremoved b [d]",
    "childremoved c [d]",
  ]);
  expect(parent.children).toEqual([replacement]);
});

function largeGroup(parent = new Group()) {
  const children = Array.from({ length: 4096 }, () => new Group());
  for (const child of children) parent.add(child);
  return { parent, children };
}

it("clears a large group in place and preserves each detached subtree", () => {
  const { parent, children } = largeGroup();
  const view = parent.children;
  const grandchild = new Group();
  children[0].add(grandchild);
  expect(clearNodeChildren(parent)).toBe(parent);
  expect(parent.children).toBe(view);
  expect(view).toHaveLength(0);
  expect(children.every((child) => child.parent === null)).toBe(true);
  expect(grandchild.parent).toBe(children[0]);
  expect(console.warn).not.toHaveBeenCalled();
  parent.add(children[0]);
  expect(view[0]).toBe(children[0]);
});

it("queues a listener-free clear inside a once handler for subsequent listeners", () => {
  const { parent, children } = largeGroup();
  const trigger = new Group();
  parent.add(trigger);
  const received: Node[] = [];
  parent.once("childremoved", () => {
    expect(parent.listenerCountAll()).toBe(0);
    clearNodeChildren(parent);
    parent.on("childremoved", ({ node }) => received.push(node));
    expect(received).toHaveLength(0);
  });
  parent.remove(trigger);
  expect(received.length).toBe(children.length);
  expect(received.every((child, i) => child === children[i])).toBe(true);
});

it("keeps child removal notifications queued during a nested clear", () => {
  const { parent, children } = largeGroup();
  const trigger = children[0];
  const received: Node[] = [];
  trigger.once("removed", () => {
    parent.add(trigger);
    clearNodeChildren(parent);
    trigger.on("removed", ({ node }) => received.push(node));
  });
  parent.remove(trigger);
  expect(received).toEqual([trigger]);
});

it("retains parent callback timing even when no child has listeners", () => {
  const { parent, children } = largeGroup();
  const replacement = new Group();
  parent.once("childremoved", ({ node }) => {
    expect(node).toBe(children[0]);
    expect(parent.children[0]).toBe(children[1]);
    parent.add(replacement);
  });
  clearNodeChildren(parent);
  expect(parent.children).toEqual([replacement]);
});

it("warns once at the correct detach even for an unrelated listener late in the list", () => {
  const { parent, children } = largeGroup();
  const observed = children[children.length - 2];
  observed.on("added", () => undefined);
  vi.mocked(console.warn).mockImplementation(() => {
    expect(observed.parent).toBeNull();
    expect(parent.children).toHaveLength(1);
    expect(parent.children[0]).toBe(children.at(-1));
  });
  clearNodeChildren(parent);
  parent.add(observed).remove(observed);
  expect(console.warn).toHaveBeenCalledOnce();
  expect(console.warn).toHaveBeenCalledWith(
    expect.stringContaining(observed.id),
  );
});

it("preserves subclass removal order and cleanup hooks", () => {
  class RecordingGroup extends Group {
    first: Node[] = [];
    override remove(...nodes: Node[]): this {
      this.first.push(this.children[0]);
      return super.remove(...nodes);
    }
  }
  const parent = new RecordingGroup();
  const { children } = largeGroup(parent);
  clearNodeChildren(parent);
  expect(parent.first).toHaveLength(children.length);
  expect(parent.first.every((child, i) => child === children[i])).toBe(true);
  const lod = new LOD();
  largeGroup(lod);
  lod.addLevel(new Group());
  clearNodeChildren(lod);
  expect(lod.levels).toHaveLength(0);
});

it("runs a child subclass hook after detaching it and before removing later siblings", () => {
  const parent = new Group();
  let seen = -1;
  class Observed extends Group {
    override listenerCountAll() {
      seen = parent.children.length;
      return super.listenerCountAll();
    }
  }
  parent.add(new Observed());
  const { children } = largeGroup(parent);
  clearNodeChildren(parent);
  expect(seen).toBe(children.length);
});

it("does not evaluate a replacement emit getter before its turn or detach siblings on failure", () => {
  const { parent, children } = largeGroup();
  Object.defineProperty(children[1], "emit", {
    get() {
      throw new Error("child hook");
    },
  });
  expect(() => clearNodeChildren(parent)).toThrow("child hook");
  expect(children[1].parent).toBeNull();
  expect(parent.children[0]).toBe(children[2]);
  expect(parent.children.length).toBe(children.length - 2);
});

it("calls replaced instance and prototype methods with the original sibling state", () => {
  const { parent, children } = largeGroup();
  const remove = vi.spyOn(parent, "remove");
  clearNodeChildren(parent);
  expect(remove).toHaveBeenCalledTimes(children.length);
  remove.mockRestore();
  for (const child of children) parent.add(child);
  const count = vi.spyOn(Group.prototype, "listenerCountAll");
  clearNodeChildren(parent);
  expect(count).toHaveBeenCalledTimes(children.length);
});

it("rechecks observers after a quiet prefix before removing the next siblings", () => {
  const { parent, children } = largeGroup();
  const live = parent.children;
  const events: string[] = [];
  const at = 1200;
  const later = 3400;
  children[at].once("removed", () => {
    expect(live[0]).toBe(children[at + 1]);
    events.push("removed");
    parent.once("childremoved", ({ node }) => {
      expect(node).toBe(children[at]);
      events.push("childremoved");
    });
    children[later].once("removed", () => {
      expect(live[0]).toBe(children[later + 1]);
      events.push("later");
    });
  });
  clearNodeChildren(parent);
  expect(events).toEqual(["removed", "childremoved", "later"]);
  expect(live).toHaveLength(0);
});

it("uses a replacement remove installed during a wide clear and preserves reparented siblings", () => {
  const { parent, children } = largeGroup();
  const other = new Group();
  const at = 1000;
  const tail = children.at(-1)!;
  const replacement = new Group();
  let calls = 0;
  children[at].once("removed", () => {
    const original = parent.remove.bind(parent);
    parent.remove = (...nodes) => {
      calls++;
      return original(...nodes);
    };
    other.add(tail);
    parent.add(replacement);
  });
  clearNodeChildren(parent);
  expect(calls).toBe(children.length - at - 1);
  expect(parent.children).toEqual([replacement]);
  expect(tail.parent).toBe(other);
});
