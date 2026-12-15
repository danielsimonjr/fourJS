import { expect, it } from "vitest";
import {
  Color,
  MeshBasicMaterial,
  DoubleSide,
  type MeshBasicMaterialParameters,
} from "../src/compat/basic.js";

it("applies typed unlit options and keeps live color channels across updates", () => {
  const options: MeshBasicMaterialParameters = {
    color: 0x0080ff,
    side: DoubleSide,
    opacity: 0.7,
    transparent: true,
  };
  const material = new MeshBasicMaterial(options);
  const live: Color = material.color;
  material.setValues({ color: new Color(0x336699) });
  expect(material.color).toBe(live);
  expect(live.getHex()).toBe(0x336699);
  expect(material.side).toBe(DoubleSide);
  expect(material.native.opacity).toBeCloseTo(0.7);
  material.dispose();
});
