import { expect, it } from "vitest";
import { BufferAttribute, planeGeometry } from "@fourjs/geometry";
import { NodeMaterialBuilder, StandardMaterial } from "@fourjs/materials";
import {
  Bone,
  Skeleton,
  PerspectiveCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  Mesh,
  NullRenderer,
  ShaderVelocityBindings,
  beginShaderDrawUpdates,
  buildRenderList,
  resolveShaderAttributeReference,
  setShaderDrawHooks,
} from "../src/index.js";

it("retains shader-local direction magnitudes, authored streams and independent material and spatial-query poses", () => {
  const geo = planeGeometry(),
    b = new NodeMaterialBuilder();
  b.output.color = b.vec4(b.attribute("normal"), 1);
  const material = b.build(),
    standard = new StandardMaterial(),
    mesh = new Mesh(geo, [material, standard]);
  const bone = new Bone();
  mesh.add(bone);
  geo.joints = new Uint16Array(geo.vertexCount * 4);
  geo.weights = Float32Array.from({ length: geo.vertexCount * 4 }, (_, i) =>
    i % 4 === 0 ? 1 : 0,
  );
  geo.tangents = Float32Array.from(
    { length: geo.vertexCount * 4 },
    (_, i) => [1, 0, 0, -1][i % 4],
  );
  const extra = new BufferAttribute(new Float32Array(geo.vertexCount), 1);
  geo.setAttribute("extra", extra);
  mesh.skeleton = new Skeleton([bone]);
  bone.scale.set(2, 3, 4);
  try {
    const nodePose = mesh.updateCpuGeometry(undefined, material),
      litPose = mesh.updateCpuGeometry(undefined, standard);
    expect(nodePose).not.toBe(litPose);
    expect(nodePose.normals?.[2]).toBe(4);
    expect(litPose.normals?.[2]).toBe(1);
    expect(nodePose.tangents?.slice(0, 4)).toEqual(
      new Float32Array([2, 0, 0, -1]),
    );
    expect(nodePose.getAttribute("extra")).toBe(extra);
    expect(mesh.updateCpuGeometry(undefined, material, true)).toBe(litPose);
    geo.deleteAttribute("extra");
    mesh.updateCpuGeometry(undefined, material);
    expect(nodePose.getAttribute("extra")).toBeUndefined();
    expect(mesh.skinningModeForMaterial(material)).toBe("cpu");
    mesh.geometry = planeGeometry();
    expect(nodePose.disposed).toBe(true);
    expect(litPose.disposed).toBe(true);
    mesh.geometry.dispose();
  } finally {
    mesh.dispose();
    geo.dispose();
    material.dispose();
    standard.dispose();
  }
});

it("holds completed vertex history across views and resets it on geometry replacement", () => {
  const geometry = planeGeometry(),
    replacement = planeGeometry(),
    b = new NodeMaterialBuilder(),
    velocity = new ShaderVelocityBindings(b);
  b.output.color = b.vec4(velocity.readSkinned(), 0, 1);
  const material = b.build(),
    scene = new Scene(),
    mesh = new Mesh(geometry, material),
    renderer = new NullRenderer(),
    view = createFullscreenViewport(new PerspectiveCamera());
  scene.add(mesh);
  setShaderDrawHooks(material, velocity.hooks);
  const name = material.reflection.customAttributes![0].name;
  const draw = (x: number, complete = true) => {
    mesh.geometry.positions[0] = x;
    mesh.geometry.markDirty();
    const item = buildRenderList(scene, [])[0];
    if (item.kind !== "node") throw Error("Expected node draw");
    const frame = beginShaderDrawUpdates(renderer, scene)!;
    const after = frame.beforeDraw(item, view, 0);
    if (complete) after?.();
    const previous = () => resolveShaderAttributeReference(item, name)?.getX(0);
    return { frame, item, previous };
  };
  try {
    expect(draw(2).previous()).toBe(2);
    expect(draw(4, false).previous()).toBe(2);
    const { frame, item, previous } = draw(5);
    expect(previous()).toBe(2);
    frame.beforeDraw(item, view, 1)?.();
    expect(previous()).toBe(2);
    expect(draw(9).previous()).toBe(5);
    mesh.geometry = replacement;
    expect(draw(12).previous()).toBe(12);
  } finally {
    setShaderDrawHooks(material, null);
    mesh.dispose();
    geometry.dispose();
    replacement.dispose();
    renderer.dispose();
    material.dispose();
  }
});
