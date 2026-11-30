import { afterEach, expect, it, vi } from "vitest";
import * as T from "three";
import { SVGRenderer } from "three/addons/renderers/SVGRenderer.js";
import { SvgRenderer } from "../src/index.js";
import {
  FakeSurface,
  sceneOf,
  views,
  triangle,
  TestGeometry,
} from "./helpers.js";
import { referenceDocument } from "./reference-document.mjs";

afterEach(() => vi.unstubAllGlobals());
it.each(["basic", "standard"])(
  "matches r187 closed wireframe paths and %s stroke colors",
  async (kind) => {
    vi.stubGlobal("document", referenceDocument());
    const oracle = new SVGRenderer();
    oracle.setSize(100, 100);
    oracle.overdraw = 0;
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 1, 10);
    const material =
      kind === "standard"
        ? {
            kind: "standard",
            baseColor: [1, 1, 1, 1],
            opacity: 0.4,
            emissive: [0.04, 0.01, 0.02],
            unlit: false,
            vertexColors: true,
          }
        : { color: [1, 1, 1, 1], opacity: 0.4, vertexColors: true };
    const options = {
      color: 0xffffff,
      opacity: 0.4,
      wireframe: true,
      wireframeLinewidth: 2.5,
      wireframeLinecap: "square",
      wireframeLinejoin: "bevel",
      vertexColors: true,
      side: T.DoubleSide,
    };
    const refMat =
      kind === "standard"
        ? new T.MeshStandardMaterial({
            ...options,
            emissive: new T.Color(...material.emissive),
          })
        : new T.MeshBasicMaterial(options);
    const positions = new Float32Array([
        -0.5, -0.6, -2, 0.5, -0.6, -2, 0, 0.7, -2,
      ]),
      colors = new Float32Array([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1]);
    const g = new TestGeometry(positions, new Uint16Array([1, 2, 0]));
    g.colors = colors;
    const root = sceneOf(triangle(material, g));
    root.ambientLight = [0.4, 0.25, 0.1];
    const scene = new T.Scene(),
      refGeo = new T.BufferGeometry()
        .setAttribute("position", new T.BufferAttribute(positions, 3))
        .setAttribute(
          "color",
          new T.BufferAttribute(
            new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
            3,
          ),
        );
    refGeo.setIndex([1, 2, 0]);
    scene.add(
      new T.Mesh(refGeo, refMat),
      new T.AmbientLight(new T.Color(...root.ambientLight)),
    );
    oracle.render(scene, camera);
    const surface = new FakeSurface(),
      native = new SvgRenderer(surface);
    await native.initialize();
    const view = views();
    view[0].camera.projectionMatrix.elements.set(
      camera.projectionMatrix.elements,
    );
    native.setWireframeStyle(material, {
      width: 2.5,
      cap: "square",
      join: "bevel",
    });
    native.render(root, view);
    const path = surface.children[1].children[0],
      ref = oracle.domElement.children[0];
    const relative = ref.attrs
      .get("d")
      .replace(
        /([ML])([^,]+),([^MLz]+)/g,
        (_, cmd, x, y) =>
          cmd +
          Math.round((Number(x) + 50) * 1000) / 1000 +
          "," +
          Math.round((Number(y) + 50) * 1000) / 1000,
      );
    expect(path.attrs.get("d")).toBe(relative);
    expect(path.attrs.get("style")).toBe(ref.attrs.get("style"));
    const writes = path.writes;
    native.render(root, view);
    expect(path.writes).toBe(writes);
    native.setWireframeStyle(material);
    native.render(root, view);
    expect(surface.children[1].children[0]).toBe(path);
    expect(path.attrs.get("style")).toContain(
      "stroke-width:1;stroke-linecap:round;stroke-linejoin:round",
    );
    expect(() =>
      native.setWireframeStyle(material, { join: "invalid" }),
    ).toThrow(RangeError);
    native.setWireframeStyle(material, null);
    native.render(root, view);
    expect(surface.children[1].children[0].tag).toBe("polygon");
  },
);
