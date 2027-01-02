import { expect, it } from "vitest";
import { recorded } from "../../../tools/reference/recorded.mjs";
import * as F from "../src/compat/three.js";

it("matches r187 level queries on both sides of each hysteresis threshold", () => {
  const reference = recorded(
    new URL("../../scene/tests/lod-query-reference.test.mjs", import.meta.url)
      .href,
  ).inOrder("queries thresholds with independent");
  const views = [22, 12].map((z) => {
    const lod = new F.LOD();
    const levels = [new F.Group(), new F.Group(), new F.Group()];
    lod
      .addLevel(levels[2], -20, 0.25)
      .addLevel(levels[0])
      .addLevel(levels[1], 10, 0.2);
    const camera = new F.PerspectiveCamera();
    camera.position.z = z;
    lod.update(camera);
    return { lod, levels };
  });
  for (const distance of [0, 7.99, 8, 9, 10, 14.99, 15, 16, 20, 25]) {
    for (const { lod, levels } of views) {
      expect(lod.getObjectForDistance(distance)).toBe(
        levels[reference("findIndex")],
      );
    }
  }
  expect(views[0].lod.getCurrentLevel()).toBe(2);
  expect(views[1].lod.getCurrentLevel()).toBe(1);
});

it("uses world distance and zoom, and keeps ordinary children visible", () => {
  const a = new F.Group(),
    b = new F.Group(),
    ordinary = new F.Group();
  const lod = new F.LOD().add(ordinary).addLevel(a).addLevel(b, 20, 0.1);
  const parent = new F.Group().add(lod);
  parent.position.set(0, 0, 10);
  const camera = new F.OrthographicCamera();
  camera.position.z = 50;
  camera.zoom = 4;
  lod.update(camera);
  expect([a.visible, b.visible, ordinary.visible]).toEqual([true, false, true]);
  camera.zoom = 2;
  lod.update(camera);
  expect([a.visible, b.visible, ordinary.visible]).toEqual([false, true, true]);
  camera.position.z = 47;
  lod.update(camera);
  expect(lod.getCurrentLevel()).toBe(1);
  camera.position.z = 45;
  lod.update(camera);
  expect(lod.getCurrentLevel()).toBe(0);
  expect(lod.removeLevel(20)).toBe(true);
  expect(lod.removeLevel(20)).toBe(false);
  expect(b.parent).toBeNull();
  lod.remove(a);
  expect(lod.getObjectForDistance(0)).toBeNull();
  expect(lod.getCurrentLevel()).toBe(0);
});

it("keeps levels synchronized with native children on reparenting, edits and removal events", () => {
  const old = new F.Group();
  const lod = new F.LOD();
  const child = new F.Group();
  old.add(child);
  const events = [];
  for (const [object, type] of [
    [old, "childremoved"],
    [child, "removed"],
    [child, "added"],
    [lod, "childadded"],
  ]) {
    object.addEventListener(type, () => events.push(type));
  }
  lod.addLevel(child, 1).addLevel(child, 2, 0.1);
  expect(events).toEqual(["removed", "childremoved", "added", "childadded"]);
  expect(lod.levels).toEqual([{ object: child, distance: 2, hysteresis: 0.1 }]);
  const other = new F.Group();
  old.add(other);
  expect(() => lod.addLevel(other, Number.NaN)).toThrow();
  expect(() => lod.addLevel(other, 3, 1.5)).toThrow();
  expect(other.parent).toBe(old);
  lod.addLevel(other, 2);
  expect(lod.getObjectForDistance(2)).toBe(other);
  old.add(child, other);
  expect(lod.levels).toEqual([]);
  expect(lod.addLevel(lod)).toBe(lod);
  expect(lod.copy(lod)).toBe(lod);
  lod.update(new F.Camera());
});

it("raycasts only the selected representation, including nested meshes", () => {
  const near = new F.Mesh(new F.BoxGeometry()),
    far = new F.Mesh(new F.BoxGeometry());
  const raycaster = new F.Raycaster(
    new F.Vector3(0.1, 0, 5),
    new F.Vector3(0, 0, -1),
  );
  const lod = new F.LOD();
  expect(raycaster.intersectObject(lod)).toEqual([]);
  lod.addLevel(near).addLevel(new F.Group().add(far), 10);
  expect(raycaster.intersectObject(lod).map((hit) => hit.object)).toEqual([
    near,
  ]);
  raycaster.ray.origin.z = 15;
  expect(raycaster.intersectObject(lod).map((hit) => hit.object)).toEqual([
    far,
  ]);
});

it("copies and restores frozen selections and children by UUID", () => {
  const lod = new F.LOD();
  lod
    .addLevel(new F.Mesh(new F.BoxGeometry()), 5, 0.2)
    .addLevel(new F.Group())
    .add(new F.Group());
  const camera = new F.PerspectiveCamera();
  camera.position.z = 8;
  lod.update(camera);
  lod.autoUpdate = false;
  const json = JSON.parse(JSON.stringify(lod));
  expect(json.object.type).toBe("LOD");
  expect(json.object.autoUpdate).toBe(false);
  expect(json.object.levels[1]).toMatchObject({
    object: lod.children[0].uuid,
    distance: 5,
    hysteresis: 0.2,
  });
  for (const copy of [lod.clone(), new F.ObjectLoader().parse(json)]) {
    expect(copy.isLOD).toBe(true);
    expect(copy.getCurrentLevel()).toBe(1);
    expect(copy.autoUpdate).toBe(false);
    expect(copy.children).toHaveLength(3);
    expect(copy.levels[1].object).toBe(copy.children[0]);
    expect(copy.levels[1].object).not.toBe(lod.children[0]);
    camera.position.z = 0;
    copy.update(camera);
    expect(copy.getCurrentLevel()).toBe(0);
  }
  expect(lod.getCurrentLevel()).toBe(1);
  expect(lod.clone(false).levels).toEqual([]);
});

it("refuses invalid LOD records without reparenting unrelated nodes", () => {
  const source = new F.LOD().addLevel(new F.Group()).addLevel(new F.Group(), 4);
  const doc = source.toJSON();
  const loader = new F.ObjectLoader();
  expect(loader.parse(doc).autoUpdate).toBe(true);
  doc.object.levels[1].object = source.uuid;
  expect(() => loader.parse(doc)).toThrow(/direct children/);
  doc.object.levels[1].object = doc.object.levels[0].object;
  expect(() => loader.parse(doc)).toThrow(/distinct/);
  doc.object.autoUpdate = 1;
  expect(() => loader.parse(doc)).toThrow(/boolean/);
});
