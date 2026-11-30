import { afterEach, expect, it, vi } from "vitest";
import * as T from "three";
import { SVGObject, SVGRenderer } from "three/addons/renderers/SVGRenderer.js";
import { SvgRenderer } from "../src/index.js";
import { FakeSurface, sceneOf, views, triangle } from "./helpers.js";
import { referenceDocument } from "./reference-document.mjs";

afterEach(() => vi.unstubAllGlobals());

it.each([true, false])(
  "projects and orders authored SVG elements like r187 with sorting %s",
  async (sort) => {
    const doc = referenceDocument();
    vi.stubGlobal("document", doc);
    const ref = new SVGRenderer();
    ref.sortElements = sort;
    ref.setSize(100, 100);
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 10);
    const scene = new T.Scene();
    const geo = new T.BufferGeometry().setAttribute(
      "position",
      new T.Float32BufferAttribute([-1, -1, -4, 1, -1, -4, 0, 1, -4], 3),
    );
    scene.add(new T.Mesh(geo, new T.MeshBasicMaterial()));
    const mesh = triangle();
    mesh.transform.worldMatrix.elements[14] = -4;
    const root = sceneOf(mesh);
    const view = views();
    view[0].camera.projectionMatrix.elements.set(
      camera.projectionMatrix.elements,
    );
    const surface = new FakeSurface();
    const renderer = new SvgRenderer(surface);
    await renderer.initialize();
    renderer.sortElements = sort;
    const nodes = [];
    for (const [tag, z, order] of [
      ["text", -6, 0],
      ["circle", -2, 0],
      ["marker", -9, 1],
      ["hidden", -12, 0],
    ]) {
      const refNode = new SVGObject(doc.createElementNS("", tag));
      refNode.position.set(0.5, -0.25, z);
      refNode.renderOrder = order;
      scene.add(refNode);
      const node = sceneOf();
      root.add(node);
      node.transform.worldMatrix.elements.set([
        1,
        0,
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        0,
        1,
        0,
        0.5,
        -0.25,
        z,
        1,
      ]);
      renderer.setSceneElement(node, (d) => d.createElementNS("", tag), {
        renderOrder: order,
      });
      nodes.push(node);
    }
    ref.render(scene, camera);
    renderer.render(root, view);
    const group = surface.children[1];
    expect(
      group.children.map((el) => (el.tag === "polygon" ? "path" : el.tag)),
    ).toEqual(ref.domElement.children.map((el) => el.tag));
    const text = group.children.find((el) => el.tag === "text");
    expect(
      ref.domElement.children
        .find((el) => el.tag === "text")
        .attrs.get("transform"),
    ).toBe("translate(25,12.5)");
    expect(text.attrs.get("transform")).toBe("translate(75,62.5)");
    const writes = text.writes;
    renderer.render(root, view);
    expect(text.writes).toBe(writes);
    renderer.render(root, [view[0], view[0]]);
    expect(
      surface.children[3].children.find((el) => el.tag === "text"),
    ).not.toBe(text);
    nodes[0].visible = false;
    nodes[1].layers = 0;
    renderer.setSceneElement(nodes[2], null);
    renderer.render(root, view);
    expect(group.children.map((el) => el.tag)).toEqual(["polygon"]);
    nodes[0].visible = true;
    nodes[0].transform.worldMatrix.elements[12] = 0;
    renderer.render(root, view);
    expect(group.children).toContain(text);
    expect(text.attrs.get("transform")).toBe("translate(50,62.5)");
  },
);

it.each(["zero-to-one", "reversed-zero-to-one"])(
  "clips anchors and paints per-view depths with %s",
  async (range) => {
    const surface = new FakeSurface(),
      renderer = new SvgRenderer(surface);
    await renderer.initialize();
    const root = sceneOf(),
      parent = sceneOf(),
      a = sceneOf(),
      b = sceneOf(),
      c = sceneOf();
    root.add(parent);
    parent.add(a, b, c);
    parent.layers = 0;
    const view = views();
    view[0].camera.projectionDepthRange = range;
    for (const [node, z, tag] of [
      [a, 0.2, "a"],
      [b, 0.8, "b"],
      [c, -0.1, "c"],
    ]) {
      node.transform.worldMatrix.elements[14] = z;
      renderer.setSceneElement(node, (d) => d.createElementNS("", tag));
    }
    renderer.render(root, view);
    expect(surface.children[1].children.map((n) => n.tag)).toEqual(
      range === "zero-to-one" ? ["b", "a"] : ["a", "b"],
    );
    parent.enabled = false;
    renderer.render(root, view);
    expect(surface.children[1].children).toHaveLength(0);
  },
);
