import { expect, it, vi } from "vitest";
import {
  Group,
  PerspectiveCamera,
  OrthographicCamera,
  MAXIMUM_SCENE_DEPTH,
} from "@fourjs/scene";
import {
  CSS2DObject,
  CSS2DRenderer,
  CSS3DObject,
  CSS3DSprite,
  CSS3DRenderer,
  type CssElement,
} from "../src/css-renderer.js";

class HostElement implements CssElement {
  style = {} as CssElement["style"];
  parentNode: HostElement | null = null;
  children = new Set<HostElement>();
  ownerDocument = { createElement: () => new HostElement() };
  attributes = new Map<string, string>();
  append(...nodes: HostElement[]) {
    for (const node of nodes) {
      node.remove();
      this.children.add(node);
      node.parentNode = this;
    }
  }
  remove() {
    this.parentNode?.children.delete(this);
    this.parentNode = null;
  }
  setAttribute(k: string, v: string) {
    this.attributes.set(k, v);
  }
}
it("sorts by render order and distance, prunes depth and inherited visibility, and respects child layers", () => {
  const host = new HostElement(),
    renderer = new CSS2DRenderer({ element: host }),
    scene = new Group(),
    group = new Group(),
    camera = new PerspectiveCamera({ near: 1, far: 10 });
  const a = new CSS2DObject(new HostElement()),
    b = new CSS2DObject(new HostElement()),
    c = new CSS2DObject(new HostElement());
  a.position.set(0, 0, -5);
  b.position.set(0, 0, -3);
  c.position.set(0, 0, -8);
  c.renderOrder = 2;
  scene.add(group);
  group.add(a, b, c);
  group.layers = 0;
  renderer.setSize(240, 160);
  expect(renderer.getSize()).toEqual({ width: 240, height: 160 });
  renderer.render(scene, camera);
  const orders = () => [a, b, c].map((n) => n.element.style.zIndex);
  expect(orders()).toEqual(["1", "2", "3"]);
  b.position.set(0, 0, -9);
  renderer.render(scene, camera);
  expect(orders()).toEqual(["2", "1", "3"]);
  renderer.sortObjects = false;
  c.renderOrder = -2;
  b.layers = 0;
  renderer.render(scene, camera);
  expect(orders()).toEqual(["2", "1", "3"]);
  expect(b.element.style.display).toBe("none");
  group.visible = false;
  renderer.render(scene, camera);
  expect(a.element.style.display).toBe("none");
  group.visible = true;
  group.enabled = false;
  renderer.render(scene, camera);
  expect(c.element.style.display).toBe("none");
  group.enabled = true;
  for (const z of [0, -0.5, -20, 3]) {
    a.position.set(0, 0, z);
    renderer.render(scene, camera);
    expect(a.element.style.display).toBe("none");
  }
  a.position.set(50, 10, -2);
  renderer.render(scene, camera);
  expect(a.element.style.display).toBe("");
  scene.remove(group);
  expect(host.children.size).toBe(0);
  scene.add(group);
  renderer.render(scene, camera);
  renderer.render(new Group(), camera);
  expect(host.children.size).toBe(0);
  const other = new HostElement(),
    outside = new HostElement();
  host.append(other);
  renderer.render(scene, camera);
  outside.append(a.element);
  renderer.dispose();
  expect(host.children).toEqual(new Set([other]));
  expect(a.element.parentNode).toBe(outside);
});

it("sizes and releases 3D wrappers and keeps foreign container contents", () => {
  const host = new HostElement(),
    other = new HostElement();
  host.append(other);
  const renderer = new CSS3DRenderer({ element: host }),
    world = new Group(),
    panel = new CSS3DObject(new HostElement()),
    sprite = new CSS3DSprite(new HostElement());
  world.add(panel, sprite);
  renderer.setSize(210, 100);
  const camera = new OrthographicCamera();
  renderer.render(world, camera);
  expect(panel.element.style.transform).toContain("matrix3d(");
  sprite.rotation2D = 1;
  camera.setViewOffset(400, 200, 60, 30, 210, 100);
  renderer.render(world, camera);
  const parent = panel.element.parentNode!;
  expect(parent.parentNode!.style.transform).toContain("scale(");
  panel.layers = 0;
  renderer.render(world, camera);
  expect(panel.element.style.display).toBe("none");
  expect(sprite.element.style.transform).not.toBe(
    panel.element.style.transform,
  );
  const perspective = new PerspectiveCamera();
  renderer.render(world, perspective);
  expect(parent.style.transform).toContain("perspective(");
  renderer.dispose();
  expect(host.children).toEqual(new Set([other]));
  expect(sprite.element.parentNode).toBeNull();
});
it("creates elements lazily from the browser document", () => {
  expect(() => new CSS2DObject()).toThrow(/requires a DOM/);
  vi.stubGlobal("document", { createElement: () => new HostElement() });
  try {
    const a = new CSS2DObject<HostElement>(),
      b = new CSS3DObject<HostElement>();
    expect(a.element.attributes.get("draggable")).toBe("false");
    expect(b.element.style.pointerEvents).toBe("auto");
    expect(new CSS2DRenderer().domElement.style.overflow).toBe("hidden");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("allows a visible label to set its anchor before placement and inspect its parent afterward", () => {
  const host = new HostElement(),
    renderer = new CSS2DRenderer({ element: host }),
    scene = new Group(),
    camera = new PerspectiveCamera(),
    label = new CSS2DObject(new HostElement());
  label.position.set(0, 0, -4);
  scene.add(label);
  renderer.setSize(200, 100);
  const before = vi.fn(() => {
      label.center.set(0, 1);
    }),
    after = vi.fn(() => {
      expect(label.element.parentNode).toBe(host);
      expect(label.element.style.transformOrigin).toBe("0% 100%");
    });
  label.onBeforeRender = before;
  label.onAfterRender = after;
  renderer.render(scene, camera);
  expect(before).toHaveBeenCalledWith(renderer, scene, camera);
  expect(after).toHaveBeenCalledWith(renderer, scene, camera);
  label.position.set(0, 0, 4);
  renderer.render(scene, camera);
  expect(before).toHaveBeenCalledTimes(1);
  expect(after).toHaveBeenCalledTimes(1);
});

it("disposes only the most recent renderer's labels in a shared CSS2D host", () => {
  const element = new HostElement(),
    a = new CSS2DRenderer({ element }),
    b = new CSS2DRenderer({ element });
  const shared = new CSS2DObject(new HostElement()),
    exclusive = new CSS2DObject(new HostElement());
  const scene = new Group(),
    camera = new PerspectiveCamera();
  scene.add(shared, exclusive);
  shared.position.z = exclusive.position.z = -2;
  a.render(scene, camera);
  b.render(shared, camera);
  a.dispose();
  expect(shared.element.parentNode).toBe(element);
  expect(exclusive.element.parentNode).toBeNull();
  b.dispose();
  expect(shared.element.parentNode).toBeNull();
});

it("updates label visibility at the supported scene depth", () => {
  const host = new HostElement();
  const renderer = new CSS2DRenderer({ element: host });
  const camera = new PerspectiveCamera({ near: 1, far: 10 });
  const root = new Group();
  let parent = root;
  for (let level = 2; level < MAXIMUM_SCENE_DEPTH; level++) {
    const child = new Group();
    parent.add(child);
    parent = child;
  }
  const label = new CSS2DObject(new HostElement());
  label.position.z = -5;
  parent.add(label);
  renderer.setSize(240, 160);
  renderer.render(root, camera);
  expect(host.children.has(label.element)).toBe(true);
  parent.visible = false;
  renderer.render(root, camera);
  expect(label.element.style.display).toBe("none");
});
