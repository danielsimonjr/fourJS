import { expect, it } from "vitest";
import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import {
  ToonMaterial,
  UnlitMaterial,
  createToonShaderMaterial,
} from "@fourjs/materials";
import { Group, PerspectiveCamera, Scene } from "@fourjs/scene";
import {
  Mesh,
  MeshOutline,
  PassNode,
  PassTexture,
  RenderTarget,
  ToonOutlinePassNode,
  depthPass,
  isRenderTargetTexture,
  pass,
  passTexture,
  toonOutlineMeshes,
  toonOutlinePass,
} from "../src/index.js";

it("mirrors the r187 pass scopes, target defaults and factory scopes", () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  // Scopes and the 1x1 default target of three r187 PassNode.
  expect(PassNode.COLOR).toBe("color");
  expect(PassNode.DEPTH).toBe("depth");

  const native = pass(scene, camera);
  expect(native.scope).toBe("color");
  expect(native.renderTarget.width).toBe(1);
  expect(native.renderTarget.height).toBe(1);
  expect(native.renderTarget.depth).toBe(true);
  const deep = depthPass(scene, camera);
  expect(deep.scope).toBe("depth");
  expect(deep.renderTarget.depth).toBe(true);
  expect(deep.renderTarget.depthTexture).toBe(true);
  expect(
    new PassNode(PassNode.COLOR, scene, camera, { depthBuffer: false })
      .renderTarget.depth,
  ).toBe(false);
  expect(
    new PassNode(PassNode.COLOR, scene, camera, { depthTexture: true })
      .renderTarget.depthTexture,
  ).toBe(true);
  expect(() => new PassNode("stencil", scene, camera)).toThrow(RangeError);
  native.dispose();
  deep.dispose();
});

it("exposes the pass output and reports the r187 missing-depth condition", () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const native = pass(scene, camera);
  expect(native.getTexture()).toBe(native.renderTarget.colorTexture);
  expect(isRenderTargetTexture(native.getTexture())).toBe(true);
  expect(() => native.getTexture("depth")).toThrow(RangeError);
  native.setSize(4, 5);
  expect(native.renderTarget.width).toBe(4);
  expect(native.renderTarget.height).toBe(5);
  native.dispose();
  expect(native.renderTarget.disposed).toBe(true);
  expect(() => native.render({ render: () => undefined })).toThrow(/disposed/);
  native.dispose();
});

it("selects a pass texture with the r187 (pass, texture) argument order", () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const scenePass = pass(scene, camera);
  const selected = passTexture(scenePass, scenePass.getTexture());
  expect(selected).toBeInstanceOf(PassTexture);
  expect(selected.pass).toBe(scenePass);
  expect(selected.texture).toBe(scenePass.renderTarget.colorTexture);
  // The reversed runtime call — (texture, pass) — must throw, not sample.
  expect(() =>
    passTexture(scenePass.getTexture(), scenePass.getTexture()),
  ).toThrow(TypeError);
  expect(() => passTexture(scenePass, {})).toThrow(TypeError);
  scenePass.dispose();
});

it("matches the r187 toon outline factory defaults and validates its arguments", () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const native = toonOutlinePass(scene, camera);
  // three r187 toonOutlinePass defaults: black, thickness 0.003, alpha 1.
  expect(native.colorNode).toEqual([0, 0, 0]);
  expect(native.thicknessNode).toBe(0.003);
  expect(native.alphaNode).toBe(1);
  expect(native.scope).toBe(PassNode.COLOR);

  const tinted = toonOutlinePass(scene, camera, [0.1, 0.2, 0.3], 0.05, 0.5);
  expect(tinted.colorNode).toEqual([0.1, 0.2, 0.3]);
  expect(tinted.thicknessNode).toBe(0.05);
  expect(tinted.alphaNode).toBe(0.5);
  const direct = new ToonOutlinePassNode(scene, camera, [1, 1, 1], 0.02, 0.75);
  expect(direct.thicknessNode).toBe(0.02);
  expect(direct.alphaNode).toBe(0.75);
  expect(() => toonOutlinePass(scene, camera, [0, 0, 0], -1)).toThrow(
    RangeError,
  );
  expect(() => toonOutlinePass(scene, camera, [0, 0, 0], Number.NaN)).toThrow(
    RangeError,
  );
  expect(() => toonOutlinePass(scene, camera, [0, 0, 0], 0.01, 1.5)).toThrow(
    RangeError,
  );
  native.dispose();
  tinted.dispose();
  direct.dispose();
});

it("collects exactly the triangle meshes a toon outline pass recognises", () => {
  const scene = new Scene();
  const shaderToon = new Mesh(
    planeGeometry(),
    createToonShaderMaterial({ style: "bands" }),
  );
  const banded = new Mesh(planeGeometry(), new ToonMaterial());
  const flat = new Mesh(planeGeometry(), new UnlitMaterial());
  const dotted = new Mesh(
    new BufferGeometry({ positions: Float32Array.of(0, 0, 0), mode: "points" }),
    createToonShaderMaterial({ style: "bands" }),
  );
  const nested = new Group();
  nested.add(new Mesh(planeGeometry(), new ToonMaterial()));
  scene.add(shaderToon, banded, flat, dotted, nested);
  const collected = toonOutlineMeshes(scene);
  expect(collected.length).toBe(3);
  expect(collected).toContain(shaderToon);
  expect(collected).toContain(banded);
  expect(collected).not.toContain(flat);
  expect(collected).not.toContain(dotted);
  expect(collected.some((mesh) => mesh.parent === nested)).toBe(true);
});

function observeOutlineRender(toonPass, scene, subject) {
  const observation = {
    outlinesWhileRendering: 0,
    inksWhileRendering: [],
    outlinesAfterRender: 0,
  };
  const renderer = {
    render(root) {
      const outlines = subject.children.filter(
        (child) => child instanceof MeshOutline,
      );
      observation.outlinesWhileRendering = outlines.length;
      observation.inksWhileRendering = outlines.map((outline) => {
        const material = outline.material;
        return Array.isArray(material)
          ? material.map((ink) => ink.opacity).join("+")
          : material.opacity;
      });
      expect(root).toBe(scene);
    },
  };
  toonPass.render(renderer);
  observation.outlinesAfterRender = subject.children.filter(
    (child) => child instanceof MeshOutline,
  ).length;
  return observation;
}

it("outlines toon meshes for the duration of the render and restores the scene", () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const ink = [0.02, 0.02, 0.02];
  const toon = new Mesh(
    planeGeometry(),
    createToonShaderMaterial({ style: "bands" }),
  );
  const mixed = new Mesh(planeGeometry(), [
    new ToonMaterial(),
    new UnlitMaterial(),
  ]);
  const flat = new Mesh(planeGeometry(), new UnlitMaterial());
  scene.add(toon, mixed, flat, camera);

  const outlinePass = new ToonOutlinePassNode(scene, camera, ink, 0.05, 1, {
    width: 4,
    height: 4,
  });
  const toonObservation = observeOutlineRender(outlinePass, scene, toon);
  expect(toonObservation.outlinesWhileRendering).toBe(1);
  expect(toonObservation.outlinesAfterRender).toBe(0);
  const mixedObservation = observeOutlineRender(outlinePass, scene, mixed);
  expect(mixedObservation.inksWhileRendering).toEqual(["1+0"]);
  const flatObservation = observeOutlineRender(outlinePass, scene, flat);
  expect(flatObservation.outlinesWhileRendering).toBe(0);

  // A renderer failure inside the pass still detaches the outline children.
  const failing = {
    render() {
      throw Error("boom");
    },
  };
  expect(() => outlinePass.render(failing)).toThrow("boom");
  expect(
    toon.children.filter((child) => child instanceof MeshOutline).length,
  ).toBe(0);

  outlinePass.dispose();
  expect(outlinePass.renderTarget.disposed).toBe(true);
  expect(() => observeOutlineRender(outlinePass, scene, toon)).toThrow(
    /disposed/,
  );
  flat.material.dispose();
  toon.material.dispose();
  for (const material of mixed.material) material.dispose();
  outlinePass.dispose();
});

it("applies outline options where the positional settings are omitted", () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const options = { color: [1, 0.5, 0], thickness: 0.04, alpha: 0.2 };
  const fromOptions = toonOutlinePass(
    scene,
    camera,
    undefined,
    undefined,
    undefined,
    options,
  );
  const explicit = new ToonOutlinePassNode(
    scene,
    camera,
    [0, 1, 0],
    0,
    0,
    options,
  );
  try {
    expect(fromOptions.colorNode).toEqual(options.color);
    expect(fromOptions.thicknessNode).toBe(options.thickness);
    expect(fromOptions.alphaNode).toBe(options.alpha);
    expect(explicit.colorNode).toEqual([0, 1, 0]);
    expect(explicit.thicknessNode).toBe(0);
    expect(explicit.alphaNode).toBe(0);
  } finally {
    fromOptions.dispose();
    explicit.dispose();
  }
});
