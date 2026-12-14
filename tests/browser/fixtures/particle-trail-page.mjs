import { ParticleEmitter, ParticleRenderable } from "@fourjs/particles";
import { Vector3 } from "@fourjs/math";
import { RenderTarget } from "@fourjs/render";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import {
  Scene,
  OrthographicCamera,
  createFullscreenViewport,
  resolveWorldTransforms,
} from "@fourjs/scene";

window.probeTrails = async () => {
  const renderer = new WebgpuRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const target = new RenderTarget({ width: 128, height: 128 });
  const camera = new OrthographicCamera({
    left: -2,
    right: 2,
    top: 2,
    bottom: -2,
    near: 0.1,
    far: 10,
  });
  camera.position.z = 2;
  const options = {
    maxParticles: 2,
    position: new Vector3(0, -1, 0),
    lifetime: { min: 2.5, max: 2.5 },
    initialSpeed: { min: 1, max: 1 },
    size: { start: 0.05, end: 0.05 },
    trail: { width: 0.5, length: 3, minDistance: 0.375, tailWidthFactor: 0.5 },
  };
  const cpu = new ParticleEmitter(options);
  const gpu = new ParticleEmitter({ ...options, simulation: "gpu" });
  const node = new ParticleRenderable(gpu);
  const simulation = renderer.createParticleSimulation({
    systemId: node.id,
    capacity: 2,
  });
  gpu.bindGpuSimulation(simulation);
  try {
    const scene = new Scene();
    scene.add(camera);
    scene.add(node);
    resolveWorldTransforms(scene);
    // Slot zero expires just before draw. Its successor's history has wrapped twice.
    for (const emitter of [cpu, gpu]) {
      emitter.emit(1);
      emitter.step(0.5);
      emitter.emit(1);
      for (let i = 0; i < 8; i++) emitter.step(0.25);
    }
    renderer.render(
      scene,
      [{ ...createFullscreenViewport(camera), clearColor: [0, 0, 0, 1] }],
      undefined,
      target,
    );
    const pixels = new Uint8Array(await renderer.readPixels(target));
    const red = (x, y) =>
      Math.max(pixels[4 * (128 * y + x)], pixels[4 * (128 * (127 - y) + x)]);
    const expected = cpu.trailStore;
    const ring = new Float32Array(
      await renderer.readComputeBuffer(simulation.trails.history),
    );
    gpu.reset();
    gpu.emit(1);
    const reset = new Float32Array(
      await renderer.readComputeBuffer(simulation.trails.history),
    );
    return {
      cpu: [
        expected.head[0],
        expected.count[0],
        ...expected.positions.slice(0, 9),
      ],
      gpu: [...ring.slice(4, 15)],
      reset: [...reset.slice(4, 9)],
      samples: [
        red(64, 71),
        red(64, 87),
        red(69, 71),
        red(69, 87),
        red(64, 100),
      ],
    };
  } finally {
    simulation.dispose();
    target.dispose();
    renderer.dispose();
  }
};
document.body.dataset.particleTrails = "ready";
