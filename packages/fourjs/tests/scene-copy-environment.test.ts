import { expect, it } from "vitest";
import { Matrix3, Matrix4 } from "@fourjs/math";
import { Scene } from "@fourjs/scene";
import { BufferGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import {
  Renderable,
  Texture,
  getCubeBackgroundSettings,
  getEnvironmentLight,
  getSceneTextureBackground,
  setCubeBackground,
  setEnvironmentLight,
  setSceneTextureBackground,
} from "@fourjs/render";
import { cloneSceneNode } from "../src/scene-node-copy.js";

it("preserves independently rotated background and environment when cloning a scene", () => {
  const scene = new Scene(),
    cube = new Texture({ width: 1, height: 1, dimension: "cube" });
  try {
    setCubeBackground(scene, cube, {
      intensity: 0.7,
      blurriness: 0.4,
      rotation: { x: 0.3, y: -0.7, z: 0.15 },
    });
    setEnvironmentLight(scene, cube, 2.4, { x: -0.2, y: 0.4, z: 0.9 });
    const copy = cloneSceneNode(scene),
      a = getCubeBackgroundSettings(scene)!,
      b = getCubeBackgroundSettings(copy)!;
    expect(b.texture).toBe(cube);
    expect(b.intensity).toBe(0.7);
    expect(b.blurriness).toBe(0.4);
    const am = a.cameraMatrix(new Matrix4()),
      bm = b.cameraMatrix(new Matrix4());
    for (let i = 0; i < 16; i++)
      expect(bm.elements[i]).toBeCloseTo(am.elements[i], 10);
    const env = getEnvironmentLight(copy)!;
    expect(env.texture).toBe(cube);
    expect(env.intensity).toBe(2.4);
    const expected = getEnvironmentLight(scene)!.orientation!;
    for (let i = 0; i < 4; i++)
      expect(env.orientation![i]).toBeCloseTo(expected[i], 6);
  } finally {
    cube.dispose();
  }
});
it("clones UV background settings and scissor independently while retaining assets", () => {
  const scene = new Scene(),
    map = new Texture({ width: 1, height: 1 }),
    g = new BufferGeometry({ positions: new Float32Array(9) }),
    m = new UnlitMaterial(),
    draw = new Renderable(g, m);
  try {
    setSceneTextureBackground(scene, map, {
      intensity: 0.8,
      matrix: new Matrix3().set(0.3, 0, 0.6, 0, 0.7, 0.2, 0, 0, 1),
    });
    draw.scissor = { x: 2, y: 3, width: 7, height: 9 };
    scene.add(draw);
    const copy = cloneSceneNode(scene),
      d = copy.children[0] as typeof draw,
      a = getSceneTextureBackground(scene)!,
      b = getSceneTextureBackground(copy)!;
    expect(d).toBeInstanceOf(Renderable);
    expect(d.material).toBe(m);
    expect(d.geometry).toBe(g);
    expect(d.scissor).toEqual(draw.scissor);
    expect(d.scissor).not.toBe(draw.scissor);
    expect(b.texture).toBe(map);
    expect(b.intensity).toBe(0.8);
    expect(b.transform.elements).toEqual(a.transform.elements);
    expect(b.transform).not.toBe(a.transform);
  } finally {
    map.dispose();
    g.dispose();
  }
});
