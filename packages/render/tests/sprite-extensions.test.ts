import { expect, it } from "vitest";
import { SpriteMaterial, StandardMaterial } from "@fourjs/materials";
import {
  PerspectiveCamera,
  OrthographicCamera,
  Scene,
  LOD,
  createFullscreenViewport,
} from "@fourjs/scene";
import { Matrix4, Vector3 } from "@fourjs/math";
import {
  CameraFacingSprite,
  NineSliceSprite,
  NormalMappedSprite,
  Sprite,
  Texture,
  buildRenderList,
  buildViewRenderList,
} from "../src/index.js";

function setup() {
  const texture = new Texture({ width: 64, height: 32 });
  return new SpriteMaterial({ texture, alphaCutoff: 0.5 });
}

it("preserves atlas borders, shared material, positions and UVs across resizes", () => {
  const material = setup();
  const options = {
    frame: { x: 8, y: 4, width: 32, height: 16 },
    left: 2,
    right: 4,
    top: 3,
    bottom: 1,
    unitsPerTexel: 0.5,
  };
  const panel = new NineSliceSprite(material, options);
  const parts = panel.children as readonly Sprite[];
  expect(parts).toHaveLength(9);
  expect(parts.every((part) => part.material === material)).toBe(true);
  expect(parts[4].frame).toEqual({ x: 10, y: 5, width: 26, height: 12 });
  expect(parts[4].width).toBe(13);
  const uv = Array.from(parts[4].geometry.uvs!);
  panel.resize(50, 40);
  expect(parts.map((p) => p.width)).toEqual([1, 47, 2, 1, 47, 2, 1, 47, 2]);
  expect(parts.map((p) => p.height)).toEqual([
    0.5, 0.5, 0.5, 38, 38, 38, 1.5, 1.5, 1.5,
  ]);
  expect(parts[8].position).toMatchObject({ x: 23, y: 18.5 });
  expect(Array.from(parts[4].geometry.uvs!)).toEqual(uv);
  expect(() => panel.resize(3, 5)).toThrow(RangeError);
  expect(parts[4].width).toBe(47);
  expect(
    () => new NineSliceSprite(material, { ...options, right: 30 }),
  ).toThrow(RangeError);
  expect(
    () => new NineSliceSprite(material, { ...options, left: 1.5 }),
  ).toThrow(RangeError);
  panel.dispose();
  expect(parts.every((p) => p.disposed)).toBe(true);
  expect(material.disposed).toBe(false);
});

it("projects a 20 × 10 pixel impostor at both depths and in a second viewport", () => {
  const material = setup();
  const far = new CameraFacingSprite(material, {
    sizeMode: "pixels",
    width: 20,
    height: 10,
  });
  const near = new Sprite(material);
  const scene = new Scene();
  scene.add(new LOD().addLevel(near).addLevel(far, 2));
  const frame = buildRenderList(scene, []);
  for (const camera of [new PerspectiveCamera(), new OrthographicCamera()]) {
    const view = createFullscreenViewport(camera);
    for (const depth of [1, 5, 12]) {
      camera.position.z = depth;
      camera.transform.markDirty();

      const width = depth * 100,
        height = depth * 50;
      const list = buildViewRenderList(frame, view, [], {
        pixels: { width, height },
      });
      expect(list).toHaveLength(1);
      expect(list[0].geometry).toBe(depth === 1 ? near.geometry : far.geometry);
      if (depth === 1) continue;
      const world = list[0].worldMatrix;
      const point = (x: number, y: number) =>
        new Vector3(x, y, 0)
          .applyMatrix4(world)
          .sub(camera.position)
          .applyMatrix4(camera.projectionMatrix)
          .multiplyScalar(camera instanceof PerspectiveCamera ? 1 / depth : 1);
      const span = point(10, 5).sub(point(-10, -5));
      expect((span.x * width) / 2).toBeCloseTo(20);
      expect((span.y * height) / 2).toBeCloseTo(10);
      const copy = world.clone();
      const second = buildViewRenderList(frame, { ...view, id: "second" }, [], {
        pixels: { width: width / 2, height },
      });
      expect(second[0].worldMatrix.elements[0]).toBeCloseTo(
        2 * copy.elements[0],
      );
      expect(world.elements).toEqual(copy.elements);
      expect(
        far.worldMatrixForView(camera, far.transform.worldMatrix).elements,
      ).toEqual(second[0].worldMatrix.elements);
    }
  }
  expect(() =>
    far.worldMatrixForView(new PerspectiveCamera(), new Matrix4()),
  ).toThrow(RangeError);
  expect(() =>
    far.worldMatrixForView(new PerspectiveCamera(), new Matrix4(), {
      width: 0,
      height: 1,
    }),
  ).toThrow(RangeError);
});

it("rotates a standing impostor about world Y, even for elevated viewers", () => {
  const sprite = new CameraFacingSprite(setup(), {
    billboardMode: "cylindrical",
  });
  const camera = new PerspectiveCamera();
  camera.position.set(5, 5, 0);
  const model = sprite.worldMatrixForView(camera, new Matrix4());
  expect(model.elements[8]).toBeCloseTo(1);
  expect(model.elements[5]).toBeCloseTo(1);
  expect(model.elements[10]).toBeCloseTo(0);
  camera.position.set(0, 5, 0);
  camera.transform.markDirty();

  expect(sprite.worldMatrixForView(camera, new Matrix4()).elements[10]).toBe(1);
});

it("uses the standard lit pipeline for the normal-mapped extension and owns just the plane", () => {
  const map = new Texture({ width: 8, height: 8 });
  const normalMap = new Texture({ width: 8, height: 8 });
  expect(() => new NormalMappedSprite(new StandardMaterial({ map }))).toThrow(
    RangeError,
  );
  const material = new StandardMaterial({ map, normalMap });
  const sprite = new NormalMappedSprite(material, 2, 3);
  expect(sprite.geometry.normals?.[2]).toBe(1);
  expect(sprite.geometry.uvs).toHaveLength(8);
  expect(buildRenderList(sprite, [])[0].material).toBe(material);
  sprite.dispose();
  expect(sprite.geometry.disposed).toBe(true);
  expect(material.disposed).toBe(false);
});
