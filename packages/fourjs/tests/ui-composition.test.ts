import { expect, it } from "vitest";
import * as controls from "@fourjs/ui";
import { ui } from "../src/index.js";
import * as entry from "../src/ui.js";

it("exposes the same native controls from both umbrella entries", () => {
  for (const name of [
    "Await",
    "Banner",
    "ChoiceDialog",
    "FloatingWindow",
    "MessageBoard",
    "Modal",
    "OptionGroup",
    "Tabs",
    "Toggle",
    "Tooltip",
    "WindowStack",
    "choose",
    "topMostZIndex",
  ] as const) {
    expect(typeof controls[name]).toBe("function");
    expect(entry[name]).toBe(controls[name]);
    expect(ui[name]).toBe(controls[name]);
  }
});
