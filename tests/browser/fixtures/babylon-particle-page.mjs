import { Engine } from "@babylonjs/core/Engines/engine.js";
import "@babylonjs/core/Engines/Extensions/engine.rawTexture.js";
import "@babylonjs/core/Engines/Extensions/engine.transformFeedback.js";
import "@babylonjs/core/Particles/webgl2ParticleSystem.js";
import { GPUParticleSystem } from "@babylonjs/core/Particles/gpuParticleSystem.js";
import { Scene } from "@babylonjs/core/scene.js";
import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture.js";

window.particleProbe = async () => {
  const canvas = document.createElement("canvas");
  const engine = new Engine(canvas);
  try {
    const gl = canvas.getContext("webgl2");
    const scene = new Scene(engine);
    const system = new GPUParticleSystem(
      "test",
      { capacity: 8, randomTextureSize: 8 },
      scene,
    );
    system.particleTexture = RawTexture.CreateRGBATexture(
      new Uint8Array([255, 255, 255, 255]),
      1,
      1,
      scene,
      false,
      false,
    );
    system.emitter = Vector3.Zero();
    system.createPointEmitter(Vector3.Up(), Vector3.Up());
    system.minLifeTime = system.maxLifeTime = 1;
    system.minEmitPower = system.maxEmitPower = 2;
    system.updateSpeed = 0.125;
    system.emitRate = 0;
    const runs = [];
    for (let run = 0; run < 2; run++) {
      system.manualEmitCount = 4;
      system.start();
      while (!system.isReady()) await new Promise(requestAnimationFrame);
      const states = [];
      for (let step = 0; step <= 8; step++) {
        system.animate(true);
        system.render(true, true);
        const position = system.vertexBuffers.position;
        const point = new Float32Array(3);
        const positions = [];
        gl.bindBuffer(
          gl.COPY_READ_BUFFER,
          position.getBuffer().underlyingResource,
        );
        for (let index = 0; index < system.getActiveCount(); index++) {
          gl.getBufferSubData(
            gl.COPY_READ_BUFFER,
            position.byteOffset + index * position.byteStride,
            point,
          );
          positions.push(...point);
        }
        gl.bindBuffer(gl.COPY_READ_BUFFER, null);
        states.push([system.getActiveCount(), ...positions]);
      }
      system.reset();
      runs.push({
        states,
        reset: system.getActiveCount(),
        error: gl.getError(),
      });
    }
    system.dispose();
    return runs;
  } finally {
    engine.dispose();
  }
};
