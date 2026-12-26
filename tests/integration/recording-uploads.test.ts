import { expect, it } from "vitest";
import { createRecordingGl } from "./helpers/recording-gl.js";
import { createRecordingGpu } from "./helpers/recording-gpu.js";

it("retains each GL uniform upload when the renderer reuses its scratch array", () => {
  const recorder = createRecordingGl({ snapshotUploads: true });
  const gl = recorder.gl;
  const location = gl.getUniformLocation(gl.createProgram()!, "color")!;
  const scratch = new Float32Array([1, 0, 0, 1]);
  gl.uniform4fv(location, scratch);
  const first = recorder.transcript();
  scratch.set([0, 1, 0, 1]);
  gl.uniform4fv(location, scratch);
  expect(recorder.callsOf("uniform4fv")[0].args).toEqual([
    location,
    new Float32Array([1, 0, 0, 1]),
  ]);
  expect(recorder.transcript().slice(0, first.length)).toEqual(first);
  expect(recorder.transcript().at(-1)).toContain("[0,1,0,1]");
});

it("records just the uploaded bytes of a WebGPU DataView", () => {
  const recorder = createRecordingGpu();
  const device = recorder.device!;
  const buffer = device.createBuffer({ size: 4, usage: 8 });
  const source = Uint8Array.of(9, 1, 2, 3, 4, 9);
  device.queue.writeBuffer(buffer, 0, new DataView(source.buffer, 1, 4));
  source.fill(0);
  expect(recorder.callsOf("queue.writeBuffer")[0].args[2]).toEqual([
    1, 2, 3, 4,
  ]);
});
