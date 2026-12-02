import { expect, it } from "vitest";
import * as TSL from "three/tsl";
import * as THREE from "three/webgpu";
import { PerspectiveCamera, Scene } from "@fourjs/scene";
import {
  PassNode,
  PassTexture,
  RenderTarget,
  depthPass,
  isRenderTargetTexture,
  pass,
  passTexture,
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
