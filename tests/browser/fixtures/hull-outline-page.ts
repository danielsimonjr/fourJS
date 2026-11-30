import {
  sphereGeometry,
  planeGeometry,
  type BufferGeometry,
} from "@fourjs/geometry";
import { HullOutlineMaterial, UnlitMaterial } from "@fourjs/materials";
import { Mesh, MeshOutline, RenderTarget } from "@fourjs/render";
import {
  WebglRenderer,
  registerNodeMaterialPipeline,
} from "@fourjs/render-webgl";
import {
  WebgpuRenderer,
  registerWebgpuNodeMaterialPipeline,
} from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  PerspectiveCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";
import * as THREE from "three";
import { OutlineEffect } from "three/addons/effects/OutlineEffect.js";

function referenceGeometry(g: BufferGeometry) {
  const copy = new THREE.BufferGeometry();
  copy.setAttribute("position", new THREE.BufferAttribute(g.positions, 3));
  if (g.normals)
    copy.setAttribute("normal", new THREE.BufferAttribute(g.normals, 3));
  if (g.indices) copy.setIndex(new THREE.BufferAttribute(g.indices, 1));
  return copy;
}

/** Compares inverse-hull ink, base fill and nearer occluder against the r187 two-pass effect. */
export async function hullOutlineProbe(backend: "webgl" | "webgpu") {
  registerNodeMaterialPipeline();
  registerWebgpuNodeMaterialPipeline();
  const native =
    backend === "webgl" ? new WebglRenderer() : new WebgpuRenderer();
  await native.initialize({ canvas: document.createElement("canvas") });
  native.resize(64, 64);
  const ref = new THREE.WebGLRenderer({
    canvas: document.createElement("canvas"),
    antialias: false,
  });
  const target = new RenderTarget({ width: 64, height: 64 }),
    rt = new THREE.WebGLRenderTarget(64, 64);
  const sphere = sphereGeometry({
      radius: 0.5,
      widthSegments: 40,
      heightSegments: 32,
    }),
    plate = planeGeometry({ width: 0.2, height: 1.6 });
  const red = new UnlitMaterial({ color: [1, 0, 0, 1] }),
    blue = new UnlitMaterial({ color: [0, 0, 1, 1] }),
    ink = new HullOutlineMaterial({ thickness: 0.1 });
  const mesh = new Mesh(sphere, red),
    occluder = new Mesh(plate, blue),
    scene = new Scene();
  new MeshOutline(mesh, ink);
  occluder.position.set(0.5, 0, 0.7);
  scene.add(mesh, occluder);
  const rs = new THREE.Scene();
  rs.background = new THREE.Color(0xffffff);
  const rm = new THREE.Mesh(
    referenceGeometry(sphere),
    new THREE.MeshBasicMaterial({ color: 0xff0000 }),
  );
  const ro = new THREE.Mesh(
    referenceGeometry(plate),
    new THREE.MeshBasicMaterial({ color: 0x0000ff }),
  );
  ro.material.userData.outlineParameters = { visible: false };
  ro.position.set(0.5, 0, 0.7);
  rs.add(rm, ro);
  const effect = new OutlineEffect(ref, { defaultThickness: 0.1 }),
    rb = new Uint8Array(64 * 64 * 4);
  try {
    const evidence = [];
    for (const perspective of [false, true]) {
      const cam = perspective
        ? new PerspectiveCamera({
            fieldOfView: Math.PI / 3,
            aspect: 1,
            near: 0.1,
            far: 10,
          })
        : new OrthographicCamera({
            left: -1,
            right: 1,
            top: 1,
            bottom: -1,
            near: 0.1,
            far: 10,
          });
      const rc = perspective
        ? new THREE.PerspectiveCamera(60, 1, 0.1, 10)
        : new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
      for (const [thickness, alpha] of [
        [0, 1],
        [0.1, 1],
        [0.1, 0.5],
      ]) {
        ink.thickness = thickness;
        const color: [number, number, number] =
          alpha === 1 ? [0, 0, 0] : [0, 1, 0];
        ink.opacity = alpha;
        ink.transparent = alpha < 1;
        ink.setColor(color);
        rm.material.userData.outlineParameters = { thickness, alpha, color };
        cam.position.z = 2.5;
        rc.position.z = 2.5;
        mesh.scale.x = -1;
        rm.scale.x = -1;
        scene.add(cam);
        resolveWorldTransforms(scene);
        native.render(
          scene,
          [{ ...createFullscreenViewport(cam), clearColor: [1, 1, 1, 1] }],
          undefined,
          target,
        );
        const pixels = new Uint8Array(await native.readPixels(target));
        ref.setRenderTarget(rt);
        effect.render(rs, rc);
        ref.readRenderTargetPixels(rt, 0, 0, 64, 64, rb);
        let mismatch = 0,
          inkPixels = 0,
          fillPixels = 0,
          occluded = 0;
        for (let i = 0; i < pixels.length; i += 4) {
          if (
            Math.abs(pixels[i] - rb[i]) > 1 ||
            Math.abs(pixels[i + 1] - rb[i + 1]) > 1 ||
            Math.abs(pixels[i + 2] - rb[i + 2]) > 1
          )
            mismatch++;
          if (
            alpha === 1
              ? pixels[i] + pixels[i + 1] + pixels[i + 2] === 0
              : Math.abs(pixels[i] - 128) <= 1 &&
                pixels[i + 1] === 255 &&
                Math.abs(pixels[i + 2] - 128) <= 1
          )
            inkPixels++;
          if (pixels[i] === 255 && pixels[i + 1] === 0) fillPixels++;
          if (pixels[i] === 0 && pixels[i + 2] === 255) occluded++;
        }
        evidence.push({ mismatch, inkPixels, fillPixels, occluded });
        scene.remove(cam);
      }
    }
    return evidence;
  } finally {
    red.dispose();
    blue.dispose();
    ink.dispose();
    sphere.dispose();
    plate.dispose();
    target.dispose();
    native.dispose();
    rm.geometry.dispose();
    rm.material.dispose();
    ro.geometry.dispose();
    ro.material.dispose();
    rt.dispose();
    ref.dispose();
  }
}
