import { expect, it } from "vitest";
import { NodeMaterialBuilder, shaderLineDashMask } from "../src/index.js";

it("builds scalar surface coverage from UV distance or an explicit path coordinate", () => {
  for (const distance of [undefined, 2]) {
    const b = new NodeMaterialBuilder();
    const coverage = shaderLineDashMask(b, {
      length: b.uniform("dashLength", "float"),
      gap: 0.25,
      ...(distance === undefined ? {} : { distance }),
    });
    expect(b.typeOf(coverage)).toBe("float");
    b.output.color = b.vec4(1, 1, 1, 1);
    b.output.coverage = coverage;
    expect(JSON.parse(JSON.stringify(b.graph()))).toEqual(b.graph());
  }
});
