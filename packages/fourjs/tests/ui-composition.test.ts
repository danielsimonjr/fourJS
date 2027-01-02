import { expect, it } from "vitest";
import * as controls from "@fourjs/ui";
import { ui } from "../src/index.js";
import * as entry from "../src/ui.js";

it("exposes the same native controls from both umbrella entries", () => {
  const controlExports = new Map(Object.entries(controls));
  const entryExports = new Map(Object.entries(entry));
  const uiExports = new Map(Object.entries(ui));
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
    expect(typeof controlExports.get(name)).toBe("function");
    expect(entryExports.get(name)).toBe(controlExports.get(name));
    expect(uiExports.get(name)).toBe(controlExports.get(name));
  }
});
