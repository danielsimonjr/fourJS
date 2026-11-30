import { expect, it } from "vitest";
import { createGraphicsAvailabilityMessage } from "../src/graphics-availability-message.js";
class Element {
  textContent: string | null = null;
  readonly attributes = new Map<string, string>();
  readonly children: (string | this)[] = [];
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  append(...children: (string | this)[]) {
    this.children.push(...children);
  }
}
it("describes the unavailable backend and links to its implementation guide", () => {
  const doc = { createElement: () => new Element() };
  for (const backend of ["webgpu", "webgl2"] as const) {
    const a = createGraphicsAvailabilityMessage(doc, backend);
    const b = createGraphicsAvailabilityMessage(doc, backend, "adapter");
    expect(a.attributes.get("role")).toBe("status");
    expect(a.children[0]).toContain("browser");
    expect(b.children[0]).toContain("adapter");
    const link = a.children[1] as Element;
    expect(link.textContent).toBe(backend === "webgpu" ? "WebGPU" : "WebGL 2");
    expect(link.attributes.get("href")).toMatch(/^https:/);
  }
});
