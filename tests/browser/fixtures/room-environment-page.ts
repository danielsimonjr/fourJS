import { DebugEnvironment } from "../../../packages/fourjs/src/debug-environment.js";
import { RoomEnvironment } from "../../../packages/fourjs/src/room-environment.js";
import {
  CubeCamera,
  decodeFloat16,
  createPrefilteredEnvironment,
} from "@fourjs/render";
import { registerStandardPipeline, WebglRenderer } from "@fourjs/render-webgl";
import { WebgpuRenderer } from "@fourjs/render-webgpu";
import { recordedPage } from "../../../tools/reference/recorded-page.mjs";
import recording from "./recorded/room-environment-page.json" with { type: "json" };

const recorded = recordedPage(recording);

async function capture(gpu: boolean, size: number, debug = false) {
  // r187 drew every case with its WebGL renderer, so both backends share it.
  const r187 = recorded.inOrder(`${size} ${debug}`);
  registerStandardPipeline();
  const renderer = gpu ? new WebgpuRenderer() : new WebglRenderer();
  await renderer.initialize({ canvas: document.createElement("canvas") });
  const room = debug ? new DebugEnvironment() : new RoomEnvironment(),
    camera = new CubeCamera({ size, hdr: true });
  try {
    const data = (await camera.update(renderer, room)).data!;
    const words = new Uint16Array(
      data.buffer,
      data.byteOffset,
      data.byteLength / 2,
    );
    const ref = new Uint16Array(size * size * 4);
    const channels = [0, 0, 0],
      referenceChannels = [0, 0, 0];
    const brightPerFace = [0, 0, 0, 0, 0, 0];
    let wallError = 0,
      panelError = 0;
    let nativeBright = 0,
      referenceBright = 0,
      mismatches = 0,
      interiorMismatches = 0,
      highest = 0;
    for (let face = 0; face < 6; face++) {
      ref.set(r187("ref"));
      for (let i = 0; i < size * size; i++) {
        const value = decodeFloat16(words[(face * size * size + i) * 4]);
        const a = value > 8,
          b = decodeFloat16(ref[i * 4]) > 8;
        if (debug && a && b) {
          brightPerFace[face]++;
          for (let k = 0; k < 3; k++) {
            panelError = Math.max(
              panelError,
              Math.abs(
                decodeFloat16(words[(face * size * size + i) * 4 + k]) -
                  decodeFloat16(ref[i * 4 + k]),
              ),
            );
            channels[k] = Math.max(
              channels[k],
              decodeFloat16(words[(face * size * size + i) * 4 + k]),
            );
            referenceChannels[k] = Math.max(
              referenceChannels[k],
              decodeFloat16(ref[i * 4 + k]),
            );
          }
        }
        if (debug && !a && !b)
          wallError = Math.max(
            wallError,
            panelError,
            Math.abs(value - decodeFloat16(ref[i * 4])),
          );
        highest = Math.max(highest, value);
        nativeBright += Number(a);
        referenceBright += Number(b);
        if (a !== b) {
          mismatches++;
          const px = i % size,
            py = Math.floor(i / size);
          let onEdge =
            px === 0 || py === 0 || px === size - 1 || py === size - 1;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const cx = px + dx,
                cy = py + dy;
              if (
                cx >= 0 &&
                cx < size &&
                cy >= 0 &&
                cy < size &&
                decodeFloat16(ref[(cy * size + cx) * 4]) > 8 !== b
              )
                onEdge = true;
            }
          if (!onEdge) interiorMismatches++;
        }
      }
    }
    const filtered = createPrefilteredEnvironment(camera.texture, {
      faceSize: 8,
      samples: 16,
    });
    const levels = filtered.radianceMips!.length;
    filtered.dispose();
    return {
      nativeBright,
      referenceBright,
      mismatches,
      interiorMismatches,
      highest,
      levels,
      brightPerFace,
      channels,
      referenceChannels,
      wallError,
      panelError,
    };
  } finally {
    camera.dispose();
    room.dispose();
    renderer.dispose();
  }
}
declare global {
  interface Window {
    captureRoom: typeof capture;
  }
}
window.captureRoom = capture;
document.body.dataset["studioRoom"] = "ready";
