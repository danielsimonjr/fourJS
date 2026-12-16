import { planeGeometry } from "@fourjs/geometry";
import { LitMaterial, SpriteMaterial, UnlitMaterial } from "@fourjs/materials";
import {
  Scene,
  Group,
  OrthographicCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import { expect, it } from "vitest";
import {
  RenderBatcher,
  compileStaticBatch,
  Mesh,
  Rectangle,
  Sprite,
  Texture,
} from "../src/index.js";

it("captures every quad in world space without changing the source hierarchy", () => {
  const scene = new Scene();
  const material = new UnlitMaterial();
  const a = new Rectangle({ width: 2, height: 2, material });
  const b = new Rectangle({ width: 2, height: 2, material });
  scene.add(a);
  scene.add(b);
  b.position.x = 4;
  const result = compileStaticBatch(scene);
  const batch = result.staticDraw.batch!;
  expect(batch.indexCount).toBe(12);
  expect(batch.vertices[12] - batch.vertices[0]).toBe(4);
  b.position.setX(10);
  const next = compileStaticBatch(scene).staticDraw.batch!;
  expect(next.contentVersion).not.toBe(batch.contentVersion);
  expect(new RenderBatcher().next(result.staticDraw.items, 0)).toBe(batch);
  expect(
    result.resolveStaticDraw(
      [
        createFullscreenViewport(
          new OrthographicCamera({
            left: -1,
            right: 1,
            bottom: -1,
            top: 1,
            near: 0.1,
            far: 10,
          }),
        ),
      ],
      undefined,
      {},
    ),
  ).toBe(result.staticDraw);
  expect(() => result.resolveStaticDraw([], undefined, null)).toThrow();
  result.visible = false;
  expect(result.resolveStaticDraw([], undefined, {}).items).toHaveLength(0);
  result.add(new Group());
  expect(() => result.resolveStaticDraw([], undefined, {})).toThrow();
  expect(next.vertices[12] - next.vertices[0]).toBe(10);
  expect(batch.vertices[12] - batch.vertices[0]).toBe(4);
  expect(scene.children).toEqual([a, b]);
  expect(result.staticDraw.items[0].frustumCulled).toBe(false);
});
it("retains the sprite texture and UVs", () => {
  const scene = new Scene();
  const texture = new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  const material = new SpriteMaterial({ texture });
  scene.add(new Sprite(material));
  scene.add(new Sprite(material));
  const { batch } = compileStaticBatch(scene).staticDraw;
  expect(batch?.texture).toBe(texture);
  expect(batch?.hasUvs).toBe(true);
});
it("retains the lit instance stream and ambient light", () => {
  const scene = new Scene();
  scene.ambientLight.fill(1);
  const geo = planeGeometry({ width: 1, height: 1 });
  const mat = new LitMaterial();
  scene.add(new Mesh(geo, mat));
  const m = new Mesh(geo, mat);
  m.position.y = 3;
  scene.add(m);
  const result = compileStaticBatch(scene);
  expect(new RenderBatcher().nextInstanced(result.staticDraw.items, 0)).toBe(
    result.staticDraw.instances,
  );
  expect(() =>
    result.staticDraw.checkInstances(result.staticDraw.instances),
  ).not.toThrow();
  expect(() => result.staticDraw.checkInstances(null)).toThrow();
  expect(result.ambientLight).toEqual([1, 1, 1]);
  expect(result.staticDraw.instances?.items).toBe(2);
  expect(result.staticDraw.instances?.instances[25 + 13]).toBe(3);
});
it("rejects incompatible draws instead of losing them", () => {
  const scene = new Scene();
  expect(() => compileStaticBatch(scene)).toThrow();
  for (let i = 0; i < 2; i++)
    scene.add(
      new Rectangle({ width: 1, height: 1, material: new UnlitMaterial() }),
    );
  expect(() => compileStaticBatch(scene)).toThrow();
  scene.add(new Group());
  expect(() => compileStaticBatch(scene)).toThrow();
});
