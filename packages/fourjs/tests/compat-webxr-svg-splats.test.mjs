import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BoxGeometry,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector3,
} from "../src/compat/three.js";
import { VRButton } from "../src/compat/addons/webxr/VRButton.js";
import { ARButton } from "../src/compat/addons/webxr/ARButton.js";
import { XRButton } from "../src/compat/addons/webxr/XRButton.js";
import { createText } from "../src/compat/addons/webxr/Text2D.js";
import {
  Projector,
  RenderableFace,
  RenderableLine,
  RenderableObject,
  RenderableSprite,
  RenderableVertex,
} from "../src/compat/addons/renderers/Projector.js";
import {
  SVGObject,
  SVGRenderer,
} from "../src/compat/addons/renderers/SVGRenderer.js";
import { GaussianSplat } from "../src/compat/addons/objects/GaussianSplat.js";
import {
  SH_BAND_COMPONENTS,
  SH_BAND_WORDS,
  SH_C0,
  createGaussianSplatGeometry,
  createPackedSphericalHarmonicsBand,
  getSphericalHarmonicsDegree,
  linearToSH0,
  sh0ToLinear,
  sigmoid,
  writeColorBytes,
  writeColorBytesFromSH0,
  writeCovariance,
} from "../src/compat/addons/utils/GaussianSplatUtils.js";
import { TTFLoader } from "../src/compat/addons/loaders/TTFLoader.js";

describe("compat WebXR, SVG, GaussianSplat, and TTFLoader add-ons", () => {
  it("TTFLoader parses a real TrueType font via native @fourjs/text/opentype", async () => {
    const bytes = readFileSync(
      new URL(
        "../../../tests/fixtures/fonts/noto-geometry.ttf",
        import.meta.url,
      ),
    );
    const loader = new TTFLoader();
    const json = loader.parse(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    );
    expect(json.resolution).toBe(1000);
    expect(json.boundingBox).toBeDefined();
    expect(typeof json.ascender).toBe("number");
    expect(typeof json.underlineThickness).toBe("number");
    expect(Object.keys(json.glyphs).length).toBeGreaterThan(0);
    const glyphA = json.glyphs.A ?? Object.values(json.glyphs)[0];
    expect(typeof glyphA.ha).toBe("number");
    expect(typeof glyphA.o).toBe("string");

    const prevFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(
        bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ),
        { status: 200 },
      );
    try {
      const loaded = await new Promise((resolve, reject) => {
        loader.load(
          "https://example.test/noto.ttf",
          resolve,
          undefined,
          reject,
        );
      });
      expect(loaded.resolution).toBe(1000);

      globalThis.fetch = async () =>
        new Response(new Uint8Array([0, 1, 2, 3]), { status: 200 });
      const err = await new Promise((resolve) => {
        loader.load(
          "https://example.test/bad.ttf",
          undefined,
          undefined,
          resolve,
        );
      });
      expect(err).toBeInstanceOf(Error);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it("GaussianSplatUtils and GaussianSplat pack, bound, sort, and raycast splats via native @fourjs/render", () => {
    expect(SH_C0).toBeCloseTo(0.28209479177387814, 12);
    expect(SH_BAND_COMPONENTS).toEqual([3, 5, 7]);
    expect(SH_BAND_WORDS).toEqual([10, 16, 22]);
    expect(sigmoid(0)).toBeCloseTo(0.5, 6);
    expect(sh0ToLinear(linearToSH0(0.75))).toBeCloseTo(0.75, 5);
    expect(getSphericalHarmonicsDegree(0)).toBe(0);
    expect(getSphericalHarmonicsDegree(9)).toBe(1);
    expect(getSphericalHarmonicsDegree(24)).toBe(2);
    expect(getSphericalHarmonicsDegree(45)).toBe(3);

    const cov = new Float32Array(6);
    writeCovariance(cov, 0, [0, 0, 0, 1], [2, 3, 4]);
    expect(cov[0]).toBeCloseTo(4, 5);
    expect(cov[3]).toBeCloseTo(9, 5);
    expect(cov[5]).toBeCloseTo(16, 5);

    const colors = new Uint8Array(8);
    writeColorBytes(colors, 0, 1, 0.5, 0, 1);
    expect(colors[0]).toBe(255);
    expect(colors[3]).toBe(255);
    writeColorBytesFromSH0(colors, 1, linearToSH0(0.5), 0, 0, 0);
    expect(colors[4]).toBeGreaterThan(100);
    expect(colors[7]).toBe(128);

    const band = createPackedSphericalHarmonicsBand(2, 1);
    expect(band.length).toBe(2 * SH_BAND_WORDS[0]);

    const geom = createGaussianSplatGeometry({
      positions: new Float32Array([0, 0, 0, 2, 0, 0]),
      scales: new Float32Array([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]),
      rotations: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1]),
      colors,
    });
    const splat = new GaussianSplat(geom);
    splat.computeBoundingBox();
    splat.computeBoundingSphere();
    expect(splat.boundingBox).not.toBeNull();
    expect(splat.boundingSphere.radius).toBeGreaterThan(0);

    const camera = new PerspectiveCamera(60, 1, 0.1, 50);
    camera.position.set(0, 0, 5);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();
    splat.updateSort(camera, 128, 128);
    splat.updateSphericalHarmonics(camera);

    const raycaster = new Raycaster(
      new Vector3(0, 0, 5),
      new Vector3(0, 0, -1),
    );
    const hits = [];
    splat.raycast(raycaster, hits);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].object).toBe(splat);
    splat.dispose();
  });

  it("Projector and SVGRenderer project meshes and render SVG scenes cleanly", () => {
    const v1 = new RenderableVertex();
    v1.position.set(1, 2, 3);
    const v2 = new RenderableVertex().copy(v1);
    expect(v2.position.y).toBe(2);
    expect(new RenderableObject()).toBeDefined();
    expect(new RenderableFace()).toBeDefined();
    expect(new RenderableLine()).toBeDefined();
    expect(new RenderableSprite()).toBeDefined();

    const scene = new Scene();
    const box = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    scene.add(box);
    const svgObj = new SVGObject({ tagName: "circle" });
    scene.add(svgObj);

    const camera = new PerspectiveCamera(60, 1, 0.1, 50);
    camera.position.set(0, 0, 4);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    const projector = new Projector();
    const data = projector.projectScene(scene, camera, true, true);
    expect(data.elements.length).toBeGreaterThan(0);

    const svgRenderer = new SVGRenderer();
    svgRenderer.setSize(320, 240);
    expect(svgRenderer.getSize()).toEqual({ width: 320, height: 240 });
    svgRenderer.setQuality("high");
    svgRenderer.setPrecision(3);
    svgRenderer.setClearColor(0x112233, 1);
    svgRenderer.clear();
    svgRenderer.render(scene, camera);
    expect(svgRenderer.domElement.getAttribute("viewBox")).toBe(
      "-160 -120 320 240",
    );
    expect(svgRenderer.info.render.vertices).toBeGreaterThan(0);
    expect(svgRenderer.info.render.faces).toBeGreaterThan(0);
  });

  it("VRButton, ARButton, XRButton, and Text2D work cleanly in headless and DOM environments", async () => {
    const fakeRenderer = {
      xr: {
        enabled: false,
        setReferenceSpaceType() {},
        async setSession() {},
      },
    };
    const vrBtn = VRButton.createButton(fakeRenderer);
    expect(vrBtn.tagName.toUpperCase()).toMatch(/A|BUTTON/);
    const arBtn = ARButton.createButton(fakeRenderer);
    expect(arBtn.tagName.toUpperCase()).toMatch(/A|BUTTON/);
    const xrBtn = XRButton.createButton(fakeRenderer);
    expect(xrBtn.tagName.toUpperCase()).toMatch(/A|BUTTON/);
    expect(() => VRButton.registerSessionGrantedListener()).not.toThrow();

    const labelMesh = createText("Hello XR", 0.25);
    expect(labelMesh.isMesh).toBe(true);
    expect(labelMesh.geometry.getAttribute("position").count).toBeGreaterThan(
      0,
    );

    const prevDoc = globalThis.document;
    const prevNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    const listeners = new Map();
    let supportedModes = new Set(["immersive-vr", "immersive-ar"]);
    const mockXr = {
      async isSessionSupported(mode) {
        return supportedModes.has(mode);
      },
      async requestSession() {
        const endCbs = [];
        return {
          addEventListener(type, cb) {
            if (type === "end") endCbs.push(cb);
          },
          async end() {
            for (const cb of endCbs) cb();
          },
        };
      },
      addEventListener(type, cb) {
        listeners.set(type, cb);
      },
    };
    Object.defineProperty(globalThis, "navigator", {
      value: { xr: mockXr },
      configurable: true,
    });
    let allow2d = true;
    globalThis.document = {
      createElement(tag) {
        if (tag === "canvas") {
          return {
            width: 0,
            height: 0,
            getContext: () =>
              allow2d
                ? {
                    font: "",
                    fillStyle: "",
                    textAlign: "",
                    textBaseline: "",
                    measureText: (t) => ({ width: t.length * 40 }),
                    fillRect() {},
                    clearRect() {},
                    drawImage() {},
                    fillText() {},
                    getImageData(_x, _y, w, h) {
                      return {
                        data: new Uint8ClampedArray(w * h * 4),
                        width: w,
                        height: h,
                      };
                    },
                  }
                : null,
          };
        }
        return {
          tagName: tag.toUpperCase(),
          id: "",
          textContent: "",
          onclick: null,
          style: {},
        };
      },
    };
    try {
      VRButton.registerSessionGrantedListener();
      listeners.get("sessiongranted")?.();

      const vrDom = VRButton.createButton(fakeRenderer);
      const arDom = ARButton.createButton(fakeRenderer);
      const xrDom = XRButton.createButton(fakeRenderer);
      await new Promise((r) => setTimeout(r, 15));
      expect(vrDom.textContent).toBe("EXIT VR");
      vrDom.onclick?.();
      await new Promise((r) => setTimeout(r, 15));
      expect(vrDom.textContent).toBe("ENTER VR");

      arDom.onclick?.();
      await new Promise((r) => setTimeout(r, 15));
      expect(arDom.textContent).toBe("STOP AR");
      arDom.onclick?.();
      await new Promise((r) => setTimeout(r, 15));
      expect(arDom.textContent).toBe("START AR");

      xrDom.onclick?.();
      await new Promise((r) => setTimeout(r, 15));
      expect(xrDom.textContent).toBe("STOP XR");
      xrDom.onclick?.();
      await new Promise((r) => setTimeout(r, 15));
      expect(xrDom.textContent).toBe("START XR");

      supportedModes = new Set();
      const vrUnsup = VRButton.createButton(fakeRenderer);
      const arUnsup = ARButton.createButton(fakeRenderer);
      const xrUnsup = XRButton.createButton(fakeRenderer);
      await new Promise((r) => setTimeout(r, 15));
      expect(vrUnsup.textContent).toBe("VR NOT SUPPORTED");
      expect(arUnsup.textContent).toBe("AR NOT SUPPORTED");
      expect(xrUnsup.textContent).toBe("XR NOT SUPPORTED");

      const domText = createText("DOM XR", 0.5);
      expect(domText.name).toBe("DOM XR");
      allow2d = false;
      const fallbackText = createText("Fallback", 0.5);
      expect(fallbackText.name).toBe("Fallback");
    } finally {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
      if (prevNav) Object.defineProperty(globalThis, "navigator", prevNav);
      else delete globalThis.navigator;
    }
  });
});
