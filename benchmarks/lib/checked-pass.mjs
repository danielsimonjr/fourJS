import assert from "node:assert/strict";
import { measure } from "../harness.mjs";

// Check every pass after the timer stops, including the last pass. The checks
// themselves may affect cache warmth, so compare only like-for-like runs.
export function checkedPass(iteration, options, check) {
  const times = measure(iteration, {
    ...options,
    prepare(index) {
      if (index > 0) check();
      options.prepare?.(index);
    },
  });
  check();
  return times;
}

export function checkGeometry(
  { uploadedBytes, bufferData },
  expectedBytes,
  streams,
) {
  assert.equal(uploadedBytes, expectedBytes, "unexpected geometry payload");
  assert.equal(bufferData, streams, "unexpected geometry stream count");
}

export function checkAllocation(operation, count) {
  assert.equal(count, 0, operation + " allocated math objects");
}
