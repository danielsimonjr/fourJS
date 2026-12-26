import { expect, it, vi } from "vitest";

import { SOFT_BODY_SERIALIZER } from "../src/serializers.js";

vi.mock("../src/soft-body.js", () => ({
  SoftBody: class {
    constructor() {
      throw new RangeError("internal allocation details");
    }
  },
}));

it("reports unexpected constructor failures as typed document errors", () => {
  expect(() =>
    SOFT_BODY_SERIALIZER.deserialize(
      { kind: "rope", length: 1, segments: 4 },
      null,
    ),
  ).toThrow(
    expect.objectContaining({
      code: "UNTRUSTED_INPUT_REJECTED",
      message: expect.stringContaining("could not construct the body"),
    }),
  );
});
