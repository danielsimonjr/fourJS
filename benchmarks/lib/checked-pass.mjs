import assert from "node:assert/strict";
import { measure } from "../harness.mjs";

/**
 * Check each pass after timing ends, including the final pass. Validation can
 * affect cache warmth, so compare only runs with matching instrumentation.
 */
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

/** Verify both payload size and stream count for one cache acquisition pass. */
export function checkGeometry(
  { uploadedBytes, bufferData },
  expectedBytes,
  streams,
) {
  assert.equal(uploadedBytes, expectedBytes, "unexpected geometry payload");
  assert.equal(bufferData, streams, "unexpected geometry stream count");
}

/** Reject a math batch that allocated objects despite the steady-state contract. */
export function checkAllocation(operation, count) {
  assert.equal(count, 0, operation + " allocated math objects");
}
