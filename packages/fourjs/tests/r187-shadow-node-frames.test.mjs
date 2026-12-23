import { it, expect } from "vitest";
import { Vector3 } from "@fourjs/math";
import {
  Scene,
  SpotLight,
  PointLight,
  DirectionalLight,
  PerspectiveCamera,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  collectSceneLights,
  createSceneLights,
  ShadowView,
  SHADOW_CUBE_FACES,
  setVarianceShadows,
  Mesh,
} from "@fourjs/render";
import {
  WebgpuRenderer,
  SHADOW_LIGHT_UNIFORM_BYTES,
  SHADOW_PARAMS_OFFSET,
  writeShadowUniforms,
} from "@fourjs/render-webgpu";
import { boxGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import {
  createRecordingGpu,
  withHostGpu,
} from "../../../tests/integration/helpers/recording-gpu.js";
import { recorded } from "../../../tools/reference/recorded.mjs";

const reference = recorded(import.meta.url);

function close(a, b) {
  expect(a.length).toBe(b.length);
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 5));
}

it("projects the textured spotlight coordinate through a refreshed shadow matrix and divides by w", () => {
  // r187 SpotLightNode.getLightCoord multiplies the world position by the
  // shadow matrix and divides xyz by w.
  const scene = new Scene();
  const light = new SpotLight({
    castShadow: true,
    outerConeAngle: 0.6,
    shadow: { near: 0.5, far: 20, mapSize: 64 },
  });
  scene.add(light);
  for (const x of [-1, 2]) {
    light.position.set(x, 1, 4);
    const owners = new Map();
    const packet = collectSceneLights(
      scene,
      createSceneLights(),
      undefined,
      null,
      owners,
    );
    const view = new ShadowView();
    expect(view.read(packet, owners, light)).toBe(true);
    const coordinates = reference(`spot coordinates at ${x}`);
    for (const [i, point] of [
      [0.25, 0.5, 0.4],
      [x, 1, 1],
      [x + 4, 2, 3],
    ].entries()) {
      const native = new Vector3(...point).applyProjection(view.viewProjection);
      close(
        native.toArray().map((v) => 0.5 * v + 0.5),
        coordinates[i],
      );
    }
  }
});

it("compares the point-shadow camera on every face with a native tile", () => {
  const light = new PointLight({
    range: 15,
    castShadow: true,
    shadow: { near: 0.5, far: 15, mapSize: 64 },
  });
  const scene = new Scene();
  scene.add(light);
  light.position.set(1, 2, 3);
  const owners = new Map();
  const packet = collectSceneLights(
    scene,
    createSceneLights(),
    undefined,
    null,
    owners,
  );
  const passes = reference("point shadow faces");
  expect(packet.shadowTileCount).toBe(passes.length);
  // WebGPU cubemaps exchange the X faces, while native atlas tiles use
  // positive X first regardless of backend.
  for (const [i, pass] of passes.entries()) {
    const index = i < 2 ? 1 - i : i,
      face = SHADOW_CUBE_FACES[index];
    close(face.forward, pass.direction);
    close(face.up, pass.up);
    close(light.position.toArray(), pass.position);
    expect(packet.shadowPunctualRange[1]).toBe(pass.far);
    const view = new ShadowView();
    expect(view.read(packet, owners, light, index)).toBe(true);
    expect(view.viewport.width).toBe(pass.width);
    const inside = light.position.clone().add(new Vector3(...pass.direction));
    expect(view.frustum.containsPoint(inside)).toBe(true);
  }
});

// Capture both the native shadow pass and its published atlas. Ignore the
// normal color pass when counting caster submissions.
async function nativeFrame() {
  const gpu = createRecordingGpu();
  const renderer = new WebgpuRenderer();
  await withHostGpu(gpu.gpu, async () =>
    renderer.initialize({ canvas: gpu.canvas }),
  );
  renderer.resize(64, 64, 1);
  const scene = new Scene();
  const mesh = new Mesh(boxGeometry(), new StandardMaterial(), {
    castShadow: true,
    receiveShadow: true,
  });
  const light = new DirectionalLight({
    castShadow: true,
    shadow: { mapSize: 64 },
  });
  const camera = new PerspectiveCamera();
  camera.position.set(0, 0, 4);
  const view = createFullscreenViewport(camera);
  scene.add(mesh, light);
  let target;
  renderer.shadowMapCapture = {
    owners: new Map(),
    publish(t) {
      target = t;
    },
  };
  return {
    light,
    mesh,
    scene,
    renderer,
    draw() {
      gpu.reset();
      renderer.render(scene, [view]);
      const passes = [];
      for (const event of gpu.calls) {
        if (event.name === "encoder.beginRenderPass") passes.push([]);
        if (event.name === "pass.drawIndexed")
          passes.at(-1).push(event.args[0]);
      }
      return {
        target,
        casters: passes.length > 1 ? passes[0] : [],
        updated: passes.length > 1,
      };
    },
    dispose() {
      renderer.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}

it("matches frozen and explicitly refreshed shadows, caster draws, resource reuse and retirement", async () => {
  const native = await nativeFrame();
  // The matching r187 light submits one 64x64 pass with one caster, skips a
  // frozen frame, refreshes on needsUpdate and then clears that flag. Without
  // casters it still submits an empty pass.
  try {
    function draw(casters) {
      const actual = native.draw();
      expect(actual.updated).toBe(casters !== null);
      expect(actual.casters).toHaveLength(casters ?? 0);
      if (casters !== null) {
        expect(actual.target.width).toBe(64);
        expect(actual.target.height).toBe(64);
      }
      return actual;
    }
    const first = draw(1);
    expect(first.casters).toEqual([36]);
    native.light.shadow.autoUpdate = false;
    draw(null);
    native.light.shadow.needsUpdate = true;
    const next = draw(1);
    expect(next.target).toBe(first.target);
    expect(native.light.shadow.needsUpdate).toBe(false);
    native.mesh.castShadow = false;
    native.light.shadow.autoUpdate = true;
    draw(0);
    // r187 releases the shadow map with its light. The atlas in fourJS belongs
    // to the renderer and may be reused by other lights.
    native.renderer.dispose();
    expect(first.target.disposed).toBe(true);
  } finally {
    native.dispose();
  }
});

it("matches r187 variance filter settings and map dimensions on resize", () => {
  const scene = new Scene(),
    light = new DirectionalLight({ castShadow: true });
  scene.add(light);
  // r187 draws depth, VSMVertical and VSMHorizontal targets of this size with
  // this radius. Native variance filtering evaluates both moments at sample
  // time instead of using two separate intermediate targets.
  for (const [size, radius] of [
    [64, 2],
    [128, 4],
  ]) {
    light.shadow.mapSize = size;
    setVarianceShadows(scene, { radius });
    const packet = collectSceneLights(scene, createSceneLights());
    expect(packet.shadowAtlasWidth).toBe(size);
    expect(packet.shadowAtlasHeight).toBe(size);
    const staging = new Float32Array(SHADOW_LIGHT_UNIFORM_BYTES / 4);
    writeShadowUniforms(staging, 0, packet);
    expect(staging[SHADOW_PARAMS_OFFSET / 4 + 3]).toBe(radius);
    setVarianceShadows(scene, null);
    writeShadowUniforms(
      staging,
      0,
      collectSceneLights(scene, createSceneLights()),
    );
    expect(staging[SHADOW_PARAMS_OFFSET / 4 + 3]).toBe(0);
  }
});
