import { expect, it, vi } from "vitest";
import { BufferGeometry } from "@fourjs/geometry";
import { Mesh, HTMLTexture } from "@fourjs/render";
import { UnlitMaterial } from "@fourjs/materials";
import { Group, OrthographicCamera } from "@fourjs/scene";
import { InteractionManager } from "../src/interaction-manager.js";
import { InteractiveGroup } from "../src/interactive-group.js";

function triangle(z, uvs) {
  const geometry = new BufferGeometry({
    positions: [-1, -1, 0, 1, -1, 0, 0, 1, 0],
    uvs,
  });
  const mesh = new Mesh(geometry, new UnlitMaterial());
  mesh.transform.position.z = z;
  return mesh;
}
function camera() {
  return new OrthographicCamera({
    left: -1,
    right: 1,
    bottom: -1,
    top: 1,
    near: 1,
    far: 10,
  });
}
it("forwards only the nearest direct child, suppresses missing UVs and disconnects previous targets", () => {
  const group = new InteractiveGroup(),
    nested = new Group(),
    near = triangle(-2, [0, 0, 1, 0, 0.5, 1]),
    far = triangle(-3, [0, 0, 1, 0, 0.5, 1]);
  nested.add(triangle(-1.5, [0, 0, 1, 0, 0.5, 1]));
  group.add(nested, far, near);
  const hit = vi.fn();
  near.on("surfaceinteraction", hit);
  far.on("surfaceinteraction", () => {
    throw Error("occluded");
  });
  const ray = new Group();
  group.onXRControllerEvent("select", ray);
  expect(hit.mock.lastCall[0].target).toBe(near);
  expect(hit.mock.lastCall[0].data.toArray()).toEqual([0.5, 0.5]);
  const callbacks = new Map();
  let width = 100;
  const surface = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height: 100 }),
    addEventListener: (type, cb) => callbacks.set(type, cb),
    removeEventListener: (type) => callbacks.delete(type),
  };
  group.listenToPointerEvents(surface, camera());
  group.listenToPointerEvents(surface, camera());
  const evt = { clientX: 50, clientY: 50, stopPropagation: vi.fn() };
  callbacks.get("pointerdown")(evt);
  expect(hit.mock.lastCall[0].type).toBe("pointerdown");
  width = 0;
  callbacks.get("click")(evt);
  expect(hit).toHaveBeenCalledTimes(2);
  group.disconnect();
  expect(callbacks.size).toBe(0);
  group.add(triangle(-1.5));
  group.onXRControllerEvent("move", ray);
  expect(hit).toHaveBeenCalledTimes(2);
  ray.transform.position.set(5, 0, 0);
  group.onXRControllerEvent("selectend", ray);
  expect(hit).toHaveBeenCalledTimes(2);
});
it("tracks viewport and texture lifecycle without altering skipped or deregistered elements", () => {
  const mesh = triangle(-2),
    host = {
      requestPaint() {},
      captureElementImage() {},
      getElementImageDefaultSize() {},
      addEventListener() {},
      removeEventListener() {},
    };
  const element = {
    style: {},
    parentElement: host,
    offsetWidth: 60,
    offsetHeight: 20,
  };
  const texture = new HTMLTexture(element);
  const manager = new InteractionManager();
  manager.update();
  manager.add(mesh, mesh);
  manager.connect({ clientWidth: 100, clientHeight: 50 }, camera());
  manager.update();
  expect(element.style.transform).toBeUndefined();
  mesh.material.map = texture;
  manager.update();
  const first = element.style.transform;
  expect(first).toMatch(/^matrix3d/);
  mesh.transform.position.set(1, 0, -2);
  manager.remove(mesh).update();
  expect(element.style.transform).toBe(first);
  manager.add(mesh).update();
  expect(element.style.transform).not.toBe(first);
  element.style.transform = "keep";
  element.offsetWidth = 0;
  manager.update();
  element.offsetWidth = 60;
  element.offsetHeight = 0;
  manager.update();
  expect(element.style.transform).toBe("keep");
  texture.dispose();
  expect(texture.element).toBeNull();
  manager.update();
  manager.disconnect();
  manager.update();
});
