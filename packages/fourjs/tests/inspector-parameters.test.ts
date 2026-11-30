import { expect, it, vi } from "vitest";
import { ParameterInspector } from "../src/diagnostics.js";

class Element extends EventTarget {
  children: Element[] = [];
  ownerDocument = { createElement: () => new Element() };
  textContent: string | null = null;
  attrs = new Map<string, string>();
  value = "";
  checked = false;
  removed = false;
  append(...els: Element[]) {
    this.children.push(...els);
  }
  remove() {
    this.removed = true;
  }
  setAttribute(name: string, value: string) {
    this.attrs.set(name, value);
  }
}
it("refreshes bound controls, normalizes numeric input and disconnects retained elements", () => {
  const host = new Element(),
    panel = new ParameterInspector(host, "Lights");
  let n = 2,
    visible = true,
    mode = 5;
  const changed = vi.fn((v: number) => {
    n = v;
  });
  const modes = new Map([
    ["One", 1],
    ["Five", 5],
  ]);
  panel
    .addNumber("Power", () => n, changed, { min: 0, max: 4, step: 0.5 })
    .addNumber("Free", () => n, changed)
    .addBoolean(
      "Visible",
      () => visible,
      (v) => {
        visible = v;
      },
    )
    .addChoice(
      "Mode",
      modes,
      () => mode,
      (v) => {
        mode = v;
      },
    )
    .addAction("Reset", () => {
      n = 1;
    });
  const [header, num, free, check, select, action] = host.children[0].children;
  expect(header.textContent).toBe("Lights");
  const box = num.children[0].children[0],
    slider = num.children[1],
    toggle = check.children[0].children[0],
    choice = select.children[0].children[0];
  box.value = "77";
  box.dispatchEvent(new Event("change"));
  expect(n).toBe(4);
  expect(slider.value).toBe("4");
  slider.value = "2.5";
  slider.dispatchEvent(new Event("input"));
  expect(n).toBe(2.5);
  expect(box.value).toBe("2.5");
  box.value = "";
  box.dispatchEvent(new Event("change"));
  box.value = "bogus";
  box.dispatchEvent(new Event("change"));
  expect(changed).toHaveBeenCalledTimes(2);
  const text = free.children[0].children[0];
  text.value = "-26";
  text.dispatchEvent(new Event("change"));
  expect(n).toBe(-26);
  toggle.checked = false;
  toggle.dispatchEvent(new Event("change"));
  expect(visible).toBe(false);
  choice.value = "0";
  choice.dispatchEvent(new Event("change"));
  expect(mode).toBe(1);
  choice.value = "20";
  choice.dispatchEvent(new Event("change"));
  expect(choice.value).toBe("0");
  mode = 5;
  panel.refresh();
  expect(choice.value).toBe("1");
  action.dispatchEvent(new Event("click"));
  expect(slider.value).toBe("1");
  for (const range of [
    { min: NaN, max: 2 },
    { min: 0, max: NaN },
    { min: 3, max: 2 },
    { min: 0, max: 2, step: 0 },
    { min: 0, max: 2, step: NaN },
  ])
    expect(() => panel.addNumber("invalid", () => n, changed, range)).toThrow();
  panel.addNumber("Default step", () => n, changed, { min: 0, max: 3 });
  panel.dispose();
  panel.dispose();
  action.dispatchEvent(new Event("click"));
  box.value = "3";
  box.dispatchEvent(new Event("change"));
  expect(n).toBe(1);
  expect(host.children[0].removed).toBe(true);
  expect(() => panel.addAction("Gone", () => {})).toThrow(/disposed/);
});
