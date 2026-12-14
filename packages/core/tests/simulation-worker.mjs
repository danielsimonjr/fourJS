import { parentPort } from "node:worker_threads";
let x = 0;
parentPort.on("message", ({ input, state }) => {
  if (input === "fail") throw new Error("worker stopped");
  if (input === "invalid") {
    parentPort.postMessage(new Float64Array(1));
    return;
  }
  x += input;
  state[0] = x;
  state[1] = state.buffer instanceof ArrayBuffer ? 0 : 1;
  parentPort.postMessage(
    state,
    state.buffer instanceof ArrayBuffer ? [state.buffer] : [],
  );
});
