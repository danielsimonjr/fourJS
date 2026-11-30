import { expect, it } from "vitest";
import * as T from "three";
import { Sculptor as Reference } from "three/addons/misc/Sculptor.js";
import { BufferGeometry } from "@fourjs/geometry";
import { Ray, Vector3 } from "@fourjs/math";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { OrthographicCamera } from "@fourjs/scene";
import { Sculptor } from "../src/sculptor.js";

class Surface extends EventTarget {
  getBoundingClientRect() {
    return { left: 10, top: 5, width: 200, height: 200 };
  }
  captures = [];
  setPointerCapture(id) {
    this.captures.push(id);
  }
  releasePointerCapture(id) {
    this.captures.push(-id);
  }
  send(type, x, y, id = 3, extra = {}) {
    this.dispatchEvent(
      Object.assign(new Event(type), {
        clientX: x,
        clientY: y,
        pointerId: id,
        button: 0,
        isPrimary: true,
        ...extra,
      }),
    );
  }
}
function rig(curved = false) {
  const p = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0, 0, 0, 0]),
    i = new Uint16Array([0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4]);
  if (curved) {
    p[2] = 0.3;
    p[5] = -0.1;
    p[8] = 0.8;
    p[6] = 1.3;
  }
  const source = new BufferGeometry({ positions: p, indices: i }),
    mat = new UnlitMaterial(),
    mesh = new Mesh(source, mat),
    cam = new OrthographicCamera({
      left: -2,
      right: 2,
      bottom: -2,
      top: 2,
      near: 0.1,
      far: 30,
    });
  const original = new T.BufferGeometry()
      .setAttribute("position", new T.BufferAttribute(p.slice(), 3))
      .setIndex(new T.BufferAttribute(i.slice(), 1)),
    refMesh = new T.Mesh(original),
    refCam = new T.OrthographicCamera(-2, 2, 2, -2, 0.1, 30);
  cam.position.set(0, 0, 4);
  refCam.position.set(0, 0, 4);
  cam.updateViewMatrix();
  refCam.updateMatrixWorld();
  const native = new Sculptor(mesh, cam),
    ref = new Reference(refMesh, refCam),
    surface = new Surface(),
    refSurface = new Surface();
  native.connect(surface);
  ref.connect(refSurface);
  native.detail = 0;
  ref.setDetail(0);
  function compare() {
    const a = mesh.bindGeometry,
      b = ref.getGeometry();
    try {
      const coords = (pos, ind) =>
        Array.from(ind).flatMap((k) => Array.from(pos.slice(3 * k, 3 * k + 3)));
      const actual = coords(a.positions, a.indices),
        expected = coords(b.attributes.position.array, b.index.array);
      expect(actual.length).toBe(expected.length);
      actual.forEach((v, k) => expect(v).toBeCloseTo(expected[k], 5));
    } finally {
      b.dispose();
    }
  }
  function dispose() {
    native.dispose();
    ref.dispose();
    mesh.bindGeometry.dispose();
    source.dispose();
    mat.dispose();
    refMesh.geometry.dispose();
    original.dispose();
    refMesh.material.dispose();
  }
  return {
    native,
    ref,
    mesh,
    refMesh,
    source,
    surface,
    refSurface,
    dispose,
    compare,
  };
}
it.each(["brush", "clay", "flatten", "inflate", "crease", "smooth", "pinch"])(
  "matches the r187 world-ray %s stamp and stroke lifecycle",
  (tool) => {
    const { native, ref, mesh, refMesh, source, dispose, compare } = rig(true);
    try {
      mesh.position.set(0.4, -0.2, 1);
      refMesh.position.set(0.4, -0.2, 1);
      mesh.scale.set(2, 2, 2);
      refMesh.scale.setScalar(2);
      native.tool = tool;
      ref.setTool(tool);
      const ray = new Ray(new Vector3(0.45, -0.15, 5), new Vector3(0, 0, -4)),
        tr = new T.Ray(new T.Vector3(0.45, -0.15, 5), new T.Vector3(0, 0, -4));
      const events = [];
      for (const e of ["start", "change", "end"])
        native.on(e, () => events.push(e));
      expect(native.pickFromRay(ray, 1.8)).toBe(ref.pickFromRay(tr, 1.8));
      expect(native.hit.point.toArray()).toEqual(
        ref
          .getHitPoint(new T.Vector3())
          .toArray()
          .map((v) => expect.closeTo(v, 6)),
      );
      expect(native.hit.normal.toArray()).toEqual(
        ref
          .getHitNormal(new T.Vector3())
          .toArray()
          .map((v) => expect.closeTo(v, 5)),
      );
      expect(native.strokeFromRay(ray, 1.8)).toBe(ref.strokeFromRay(tr, 1.8));
      native.endStroke();
      ref.endStroke();
      compare();
      expect(events[0]).toBe("start");
      expect(events.at(-1)).toBe("end");
      expect(source.disposed).toBe(false);
    } finally {
      dispose();
    }
  },
);

it.each(["drag", "scale", "brush"])(
  "matches connected r187 %s pointer movement, stamp spacing and capture",
  (tool) => {
    const { native, ref, surface, refSurface, dispose, compare } = rig(true);
    try {
      native.tool = tool;
      ref.setTool(tool);
      native.size = 45;
      ref.setSize(45);
      for (const s of [surface, refSurface]) {
        s.send("pointerdown", 110, 105);
        s.send("pointermove", 111, 105, 4);
        s.send("pointermove", 113, 106);
        s.send("pointermove", 128, 110);
        s.send("pointercancel", 128, 110);
      }
      expect(native.isSculpting).toBe(false);
      expect(surface.captures).toEqual(refSurface.captures);
      compare();
      expect(native.worldRadius).toBeCloseTo(ref.getWorldRadius());
      expect(native.hit.normal.toArray()).toEqual(
        ref
          .getHitNormal(new T.Vector3())
          .toArray()
          .map((v) => expect.closeTo(v, 5)),
      );
    } finally {
      dispose();
    }
  },
);

it("restores independent tool settings, rejects invalid inputs, clears misses and handles disabled input", () => {
  const { native, mesh, surface, dispose } = rig();
  try {
    native.tool = "drag";
    native.size = 75;
    native.negative = true;
    native.strength = 0.2;
    native.tool = "scale";
    expect(native.size).toBe(50);
    native.tool = "drag";
    expect([native.size, native.negative, native.strength]).toEqual([
      75,
      true,
      0.2,
    ]);
    const ray = new Ray(new Vector3(0, 0, 2));
    expect(() => native.strokeFromRay(ray, 1)).toThrow("pointer");
    for (const [key, value] of [
      ["tool", "bad"],
      ["strength", 2],
      ["negative", 0],
      ["detail", NaN],
      ["size", 4],
    ])
      expect(() => {
        native[key] = value;
      }).toThrow();
    expect(() => native.pickFromRay(ray, 0)).toThrow();
    expect(() =>
      native.pickFromRay(new Ray(new Vector3(), new Vector3()), 1),
    ).toThrow();
    mesh.scale.set(1, 2, 1);
    expect(() => native.pickFromRay(ray, 1)).toThrow("uniform");
    mesh.scale.set(1, 1, 1);
    native.enabled = false;
    surface.send("pointerdown", 110, 105);
    expect(native.isSculpting).toBe(false);
    expect(native.pickFromPointer(-100, -100)).toBe(false);
    expect(native.hit).toBeNull();
    native.disconnect();
    expect(() => native.pickFromPointer(0, 0)).toThrow("Connect");
  } finally {
    dispose();
  }
});

it("applies the r187 detail thresholds with zero strength and preserves the caller's source", () => {
  const { native, mesh, source, dispose } = rig();
  try {
    native.tool = "brush";
    native.strength = 0;
    native.detail = 0.5;
    const initial = mesh.bindGeometry;
    native.strokeFromRay(new Ray(new Vector3(0, 0, 2)), 1.5);
    expect(mesh.bindGeometry.vertexCount).toBeGreaterThan(initial.vertexCount);
    expect(initial.disposed).toBe(true);
    expect(source.disposed).toBe(false);
  } finally {
    dispose();
  }
});

it("handles reentrant start listeners, idle cursor misses and independent snapshots", () => {
  const { native, mesh, dispose } = rig();
  try {
    const ray = new Ray(new Vector3(0, 0, 3)),
      miss = new Ray(new Vector3(20, 0, 3));
    expect(native.strokeFromRay(miss, 1)).toBe(false);
    const stop = native.on("start", () => native.endStroke());
    expect(native.strokeFromRay(ray, 1)).toBe(false);
    stop();
    const change = native.on("start", () => {
      native.tool = "drag";
    });
    expect(() => native.strokeFromRay(ray, 1)).toThrow("pointer");
    change();
    native.endStroke();
    native.tool = "clay";
    native.negative = true;
    native.beginStroke();
    native.beginStroke();
    native.strokeFromRay(ray, 2);
    const snapshot = native.getGeometry();
    expect(snapshot.positions).toEqual(mesh.bindGeometry.positions);
    expect(snapshot.positions).not.toBe(mesh.bindGeometry.positions);
    native.detail = 0.1;
    native.strokeFromRay(ray, 30);
    expect(snapshot.disposed).toBe(false);
    snapshot.dispose();
    native.detail = 0;
    expect(native.strokeFromRay(new Ray(new Vector3(0.5, 0.5, 2)), 0.01)).toBe(
      true,
    );
    native.endStroke();
    const saved = mesh.bindGeometry,
      replacement = saved.clone();
    mesh.geometry = replacement;
    expect(() => native.strokeFromRay(ray, 1)).toThrow("replaced");
    mesh.geometry = saved;
    replacement.dispose();
  } finally {
    dispose();
  }
});
it("reacquires the cursor after a move misses, excludes concurrent input and releases on disconnect", () => {
  const { native, surface, dispose } = rig();
  try {
    native.tool = "brush";
    native.size = 10;
    surface.send("pointerdown", 110, 105);
    expect(native.strokeFromRay(new Ray(new Vector3(0, 0, 2)), 1)).toBe(false);
    surface.send("pointerup", 110, 105, 100);
    expect(native.isSculpting).toBe(true);
    surface.send("pointermove", 190, 185);
    expect(native.hit).toBeNull();
    native.tool = "scale";
    surface.send("pointermove", 110, 105);
    expect(native.hit).not.toBeNull();
    surface.send("pointermove", 110, 106);
    native.strength = 0;
    native.tool = "brush";
    surface.send("pointermove", 115, 110);
    surface.send("pointermove", 190, 185);
    native.tool = "drag";
    surface.send("pointermove", 110, 105);
    surface.send("pointermove", 110, 105);
    surface.send("pointermove", 160, 150);
    native.disconnect();
    expect(surface.captures).toEqual([3, -3]);
  } finally {
    dispose();
  }
});
it("rejects invalid shapes without replacing or disposing the caller's input", () => {
  const a = new BufferGeometry({ positions: new Float32Array(9) }),
    b = new BufferGeometry({ mode: "points", positions: new Float32Array(3) }),
    m = new UnlitMaterial(),
    camera = new OrthographicCamera();
  try {
    for (const g of [a, b]) {
      const mesh = new Mesh(g, m);
      expect(() => new Sculptor(mesh, camera)).toThrow();
      expect(mesh.bindGeometry).toBe(g);
      expect(g.disposed).toBe(false);
    }
  } finally {
    a.dispose();
    b.dispose();
    m.dispose();
  }
});
