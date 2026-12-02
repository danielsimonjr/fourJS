import { expect, it } from "vitest";
import * as TSL from "three/tsl";
import * as THREE from "three/webgpu";
import { BufferGeometry, planeGeometry } from "@fourjs/geometry";
import {
  ToonMaterial,
  UnlitMaterial,
  createToonShaderMaterial,
} from "@fourjs/materials";
import { Group, PerspectiveCamera, Scene, type Viewport } from "@fourjs/scene";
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
  type RenderInterpolation,
} from "../src/index.js";

it("mirrors the r187 pass scopes, target defaults and factory scopes", () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  expect(PassNode.COLOR).toBe(TSL.PassNode.COLOR);
  expect(PassNode.DEPTH).toBe(TSL.PassNode.DEPTH);
  const reference = new TSL.PassNode(
    TSL.PassNode.COLOR,
    new THREE.Scene(),
    new THREE.Camera(),
  );
  const native = pass(scene, camera);
  expect(native.scope).toBe(reference.scope);
  expect(native.renderTarget.width).toBe(reference.renderTarget.width);
  expect(native.renderTarget.height).toBe(reference.renderTarget.height);
  expect(native.renderTarget.depth).toBe(true);
  const deep = depthPass(scene, camera);
  expect(deep.scope).toBe(TSL.PassNode.DEPTH);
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
  reference.dispose();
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
    passTexture(
      scenePass.getTexture() as unknown as PassNode,
      scenePass.getTexture(),
    ),
  ).toThrow(TypeError);
  expect(() =>
    passTexture(scenePass, {} as RenderTarget["colorTexture"]),
  ).toThrow(TypeError);
  scenePass.dispose();
});

it("matches the r187 toon outline factory defaults and validates its arguments", () => {
  const reference = TSL.toonOutlinePass(new THREE.Scene(), new THREE.Camera());
  // The r187 build converts the default colour to component form or keeps the
  // Color instance depending on the resolved module; read both shapes.
  const value = (
    reference.colorNode as {
      value?: number[] | { r?: number; g?: number; b?: number };
    }
  ).value;
  const channels = Array.isArray(value)
    ? value
    : [value?.r ?? 0, value?.g ?? 0, value?.b ?? 0];
  expect(channels).toEqual([0, 0, 0]);
  expect(reference.thicknessNode.value).toBe(0.003);
  expect(reference.alphaNode.value).toBe(1);

  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const native = toonOutlinePass(scene, camera);
  expect(native.colorNode).toEqual([0, 0, 0]);
  expect(native.thicknessNode).toBe(reference.thicknessNode.value);
  expect(native.alphaNode).toBe(reference.alphaNode.value);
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

interface RenderObservation {
  outlinesWhileRendering: number;
  inksWhileRendering: readonly number[];
  outlinesAfterRender: number;
}

function observeOutlineRender(
  pass: ToonOutlinePassNode,
  scene: Scene,
  subject: Mesh,
): RenderObservation {
  const observation: RenderObservation = {
    outlinesWhileRendering: 0,
    inksWhileRendering: [],
    outlinesAfterRender: 0,
  };
  const renderer = {
    render(
      root: Node,
      _views: readonly Viewport[],
      _interpolation?: RenderInterpolation,
      _target?: RenderTarget | null,
    ): void {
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
  pass.render(renderer);
  observation.outlinesAfterRender = subject.children.filter(
    (child) => child instanceof MeshOutline,
  ).length;
  return observation;
}

it("outlines toon meshes for the duration of the render and restores the scene", () => {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const ink = [0.02, 0.02, 0.02] as const;
  const toon = new Mesh(
    planeGeometry(),
    createToonShaderMaterial({ style: "bands" }),
  );
  const mixed = new Mesh(planeGeometry(), [
    new ToonMaterial(),
    new UnlitMaterial(),
  ] as const);
  const flat = new Mesh(planeGeometry(), new UnlitMaterial());
  scene.add(toon, mixed, flat, camera);

  const pass = new ToonOutlinePassNode(scene, camera, ink, 0.05, 1, {
    width: 4,
    height: 4,
  });
  const toonObservation = observeOutlineRender(pass, scene, toon);
  expect(toonObservation.outlinesWhileRendering).toBe(1);
  expect(toonObservation.outlinesAfterRender).toBe(0);
  const mixedObservation = observeOutlineRender(pass, scene, mixed);
  expect(mixedObservation.inksWhileRendering).toEqual(["1+0"]);
  const flatObservation = observeOutlineRender(pass, scene, flat);
  expect(flatObservation.outlinesWhileRendering).toBe(0);

  // A renderer failure inside the pass still detaches the outline children.
  const failing = {
    render(): void {
      throw Error("boom");
    },
  };
  expect(() => pass.render(failing)).toThrow("boom");
  expect(
    toon.children.filter((child) => child instanceof MeshOutline).length,
  ).toBe(0);

  pass.dispose();
  expect(pass.renderTarget.disposed).toBe(true);
  expect(() => observeOutlineRender(pass, scene, toon)).toThrow(/disposed/);
  flat.material.dispose();
  toon.material.dispose();
  mixed.material.forEach((material) => material.dispose());
  pass.dispose();
});
