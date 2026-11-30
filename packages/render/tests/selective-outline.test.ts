import { expect, it } from "vitest";
import { planeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Scene, Group, PerspectiveCamera } from "@fourjs/scene";
import {
  Mesh,
  SelectiveOutlinePass,
  RenderTarget,
  validateEffectRenderPass,
  type EffectRenderPass,
} from "../src/index.js";
it("captures complementary mesh sets, preserves original state after failure, and owns only its intermediates", () => {
  const pass = new SelectiveOutlinePass(),
    scene = new Scene(),
    group = new Group(),
    camera = new PerspectiveCamera();
  const m = new UnlitMaterial(),
    g = planeGeometry(),
    a = new Mesh(g, m),
    b = new Mesh(g, m);
  a.layers = 3;
  b.layers = 5;
  group.add(a);
  scene.add(group, b);
  const source = new RenderTarget({ width: 32, height: 19 }),
    target = new RenderTarget({ width: 32, height: 19 });
  const effects: EffectRenderPass[] = [],
    states: number[][] = [];
  let fail = true;
  scene.overrideMaterial = m;
  const renderer = {
    render() {
      states.push([a.layers, b.layers]);
      if (fail && states.length === 2) throw Error("failed mask");
    },
    renderEffect(e: EffectRenderPass) {
      validateEffectRenderPass(e);
      effects.push(e);
    },
  };
  const render = () =>
    pass.render(renderer, scene, camera, [group], source, target);
  expect(render).toThrow("failed mask");
  expect([a.layers, b.layers]).toEqual([3, 5]);
  expect(scene.overrideMaterial).toBe(m);
  fail = false;
  render();
  expect(states).toEqual([
    [0, 5],
    [3, 0],
    [0, 5],
    [3, 0],
  ]);
  expect(effects.at(-1)?.target).toBe(target);
  const intermediate = effects.at(-2)!.target!;
  expect(intermediate.width).toBe(16);
  source.resize(42, 20);
  render();
  expect(intermediate.width).toBe(21);
  pass.render(renderer, scene, camera, [], source);
  expect(effects.at(-1)?.effect.kind).toBe("copy");
  pass.edgeStrength = 0;
  render();
  expect(effects.at(-1)?.effect.kind).toBe("copy");
  pass.edgeThickness = -1;
  expect(render).toThrow(RangeError);
  pass.edgeThickness = 1;
  pass.downSampleRatio = 0.5;
  expect(render).toThrow(RangeError);
  expect(() =>
    pass.render(renderer, scene, camera, [], source, source),
  ).toThrow(/distinct/);
  const gone = new RenderTarget({ width: 1, height: 1 });
  gone.dispose();
  expect(() => pass.render(renderer, scene, camera, [], gone)).toThrow(/live/);
  expect(() => pass.render(renderer, scene, camera, [], source, gone)).toThrow(
    /live/,
  );
  pass.dispose();
  pass.dispose();
  expect(intermediate.disposed).toBe(true);
  expect(source.disposed || target.disposed).toBe(false);
  expect(render).toThrow(/live/);
  new SelectiveOutlinePass().dispose();
});
