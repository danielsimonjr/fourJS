import { describe, expect, it, vi } from "vitest";

import {
  SceneEditorSession,
  type SceneEditorProject,
} from "../src/editor/index.js";

const box = { id: "box", position: [1, 0, 0] };
const ball = { id: "ball", position: [0, 2, 0] };
const cone = { id: "cone", position: [0, 0, 3] };
const project: SceneEditorProject<typeof box> = {
  name: "Shapes",
  items: [box, ball],
};

describe("SceneEditorSession", () => {
  it("owns the list and shares unchanged values between snapshots", () => {
    const input = [...project.items];
    const session = new SceneEditorSession({
      name: project.name,
      items: input,
    });
    input.reverse();
    const original = session.items;
    expect(Object.isFrozen(original)).toBe(true);
    expect(original).toEqual([box, ball]);
    expect(session.selected).toBe(box);
    const moved = { ...box, position: [7, 8, 9] };
    session.update(moved);
    expect(session.items).not.toBe(original);
    expect(session.items[0]).toBe(moved);
    expect(session.items[1]).toBe(ball);
    expect(session.selected).toBe(moved);
    session.update({ ...ball, position: [2, 2, 2] });
    expect(session.selected).toBe(moved);
    session.undo();
    expect(session.items[1]).toBe(ball);
    session.undo();
    expect(session.items).toBe(original);
    expect(session.selected).toBe(box);
    session.redo();
    expect(session.selected).toBe(moved);
  });

  it("restores selections without recording selection edits or discarding redo", () => {
    const session = new SceneEditorSession(project);
    session.select("ball");
    expect(session.canUndo).toBe(false);
    session.add(cone);
    expect(session.items).toEqual([box, ball, cone]);
    expect(session.selected).toBe(cone);
    session.undo();
    expect(session.selected).toBe(ball);
    session.select(null);
    expect(session.selected).toBeNull();
    expect(session.canRedo).toBe(true);
    session.redo();
    expect(session.selected).toBe(cone);
    session.undo();
    expect(session.selected).toBeNull();
    session.rename("Other");
    expect(session.canRedo).toBe(false);
    expect(session.items).toEqual(project.items);
    session.undo();
    expect(session.name).toBe("Shapes");
    session.redo();
    expect(session.name).toBe("Other");
  });

  it("preserves unrelated selections and picks a neighbor when deleting", () => {
    const session = new SceneEditorSession(project);
    session.add(cone);
    session.remove("box");
    expect(session.selected).toBe(cone);
    session.undo();
    session.select("ball");
    session.remove("ball");
    expect(session.selected).toBe(cone);
    session.remove("cone");
    expect(session.selected).toBe(box);
    session.remove("box");
    expect(session.items).toEqual([]);
    expect(session.selected).toBeNull();
    session.undo();
    expect(session.selected).toBe(box);
  });

  it("can undo and redo opening another project, including an empty one", () => {
    const session = new SceneEditorSession(project);
    session.select("ball");
    const items = [cone, box];
    session.replace({ name: "New", items });
    items.pop();
    expect(session.items).toEqual([cone, box]);
    expect(session.selected).toBe(cone);
    session.replace({ name: "Empty", items: [] });
    expect(session.selected).toBeNull();
    session.undo();
    expect(session.name).toBe("New");
    expect(session.selected).toBe(cone);
    session.undo();
    expect(session.name).toBe("Shapes");
    expect(session.selected).toBe(ball);
    session.redo();
    session.redo();
    expect(session.name).toBe("Empty");
    expect(session.items).toEqual([]);
  });

  it("rejects missing, unknown and duplicate IDs atomically", () => {
    const duplicate = { name: "Double", items: [box, { ...box }] };
    expect(() => new SceneEditorSession(duplicate)).toThrow(/Duplicate/);
    const session = new SceneEditorSession(project);
    session.add(cone);
    session.undo();
    const notify = vi.fn();
    session.onDidChange(notify);
    const items = session.items;
    expect(() => session.replace(duplicate)).toThrow(/Duplicate/);
    expect(() =>
      session.replace({ name: "Bad", items: [{ ...box, id: "" }] }),
    ).toThrow(/nonblank/);
    expect(() => session.add({ ...box, id: " " })).toThrow(/nonblank/);
    expect(() => session.add({ ...box })).toThrow(/Duplicate/);
    expect(() => session.update(cone)).toThrow(/Unknown/);
    expect(() => session.remove("cone")).toThrow(/Unknown/);
    expect(() => session.select("cone")).toThrow(/Unknown/);
    expect(session.items).toBe(items);
    expect(session.name).toBe(project.name);
    expect(session.selected).toBe(box);
    expect(session.canUndo).toBe(false);
    expect(notify).not.toHaveBeenCalled();
    session.redo();
    expect(session.selected).toBe(cone);
  });

  it("keeps the latest 100 edits by default and supports smaller or disabled histories", () => {
    for (const limit of [undefined, 2, 0]) {
      const session = new SceneEditorSession(project, limit);
      const count = limit ?? 100;
      for (let n = 1; n <= count + 2; n++) session.rename(String(n));
      for (let n = 0; n < count; n++) session.undo();
      expect(session.canUndo).toBe(false);
      expect(session.name).toBe("2");
      for (let n = 0; n < count; n++) session.redo();
      expect(session.canRedo).toBe(false);
      expect(session.name).toBe(String(count + 2));
    }
    for (const limit of [-1, 0.1, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => new SceneEditorSession(project, limit)).toThrow(RangeError);
    }
  });

  it("notifies once after each change, skipping no-ops and detached listeners", () => {
    const session = new SceneEditorSession(project);
    const seen: unknown[] = [];
    const subscription = session.onDidChange(() => {
      seen.push([session.selected?.id, session.canUndo, session.canRedo]);
    });
    session.undo();
    session.redo();
    session.rename(project.name);
    session.select("box");
    session.update(box);
    session.select("ball");
    session.add(cone);
    session.undo();
    session.redo();
    subscription.dispose();
    session.remove("cone");
    expect(seen).toEqual([
      ["ball", false, false],
      ["cone", true, false],
      ["ball", false, true],
      ["cone", true, false],
    ]);
  });

  it("disposes subscriptions and releases all project history", () => {
    const session = new SceneEditorSession(project);
    session.rename("A");
    session.rename("B");
    session.undo();
    const subscription = session.onDidChange(vi.fn());
    session.dispose();
    session.dispose();
    subscription.dispose();
    expect(session.canUndo).toBe(false);
    expect(session.canRedo).toBe(false);
    expect(() => session.items).toThrow(/disposed/);
    expect(() => session.replace(project)).toThrow(/disposed/);
  });
});

describe("Scene editor revisions", () => {
  it("stores settings and labelled, atomic multi-object edits with selection", () => {
    const scene = new SceneEditorSession({
      ...project,
      settings: { exposure: 1 },
    });
    const initial = scene.settings!;
    scene.configure(initial);
    expect(scene.historyIndex).toBe(0);
    scene.configure({ exposure: 2 }, "Lighting");
    scene.add(cone, "Add cone");
    scene.update({ ...ball, position: [2, 2, 2] });
    scene.remove("box");
    expect(scene.settings?.exposure).toBe(2);
    scene.replace({ ...project, settings: initial }, "ball", "Group");
    expect(scene.selected).toBe(ball);
    expect(scene.history.map((s) => s.label)).toEqual([
      "Initial state",
      "Lighting",
      "Add cone",
      "Edit object",
      "Remove object",
      "Group",
    ]);
    const notify = vi.fn();
    scene.onDidChange(notify);
    scene.goTo(1);
    scene.goTo(1);
    expect(scene.settings?.exposure).toBe(2);
    expect(scene.canRedo).toBe(true);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(() => scene.goTo(-1)).toThrow(RangeError);
    expect(() => scene.goTo(2.4)).toThrow(RangeError);
    expect(() =>
      scene.replace({ ...project, settings: initial }, "unknown"),
    ).toThrow(/selection/);
    expect(scene.historyIndex).toBe(1);
    scene.clearHistory();
    expect(scene.settings?.exposure).toBe(2);
    expect(scene.canUndo || scene.canRedo).toBe(false);
    expect(scene.history).toHaveLength(1);
  });
  it("rebinds selected objects, bounds restored history and rejects invalid revisions atomically", () => {
    const source = new SceneEditorSession(project);
    source.select(null);
    source.add(cone);
    source.replace(project, null);
    const scene = new SceneEditorSession(project, 2);
    const copy = source.history;
    scene.restoreHistory(copy, 1);
    expect(scene.selected).toBe(cone);
    scene.goTo(0);
    expect(scene.selected).toBeNull();
    scene.goTo(2);
    expect(scene.selected).toBeNull();
    for (const index of [-1, 3, 0.1])
      expect(() => scene.restoreHistory(copy, index)).toThrow(RangeError);
    expect(() => scene.restoreHistory([...copy, ...copy], 0)).toThrow(
      RangeError,
    );
    expect(() =>
      scene.restoreHistory([{ ...copy[0], items: [box, box] }], 0),
    ).toThrow(/Duplicate/);
    const sparse = [...copy];
    Reflect.deleteProperty(sparse, 1);
    expect(() => scene.restoreHistory(sparse, 1)).toThrow();
    expect(scene.history).toEqual(copy);
    expect(scene.historyIndex).toBe(2);
    scene.dispose();
    expect(() => scene.restoreHistory(copy, 0)).toThrow(/disposed/);
  });
});
