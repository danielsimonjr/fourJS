import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearNodeChildren, Group } from "../src/index.js";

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
