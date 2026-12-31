import type { EnvironmentLight, StandardRenderItem } from "@fourjs/render";

type Surface = StandardRenderItem["material"];

/**
 * Frame-local light block indices. Slot zero always contains scene lighting,
 * including the eye used by non-standard surfaces. Equal material settings
 * share a slot, even when authored on different surfaces.
 */
export class MaterialEnvironments {
  readonly lights: EnvironmentLight[] = [];
  readonly slots = new Map<Surface, number>();
  readonly #byCube = new Map<
    EnvironmentLight["texture"],
    Map<string, number>
  >();

  add(material: Surface, light: EnvironmentLight): void {
    if (this.slots.has(material)) return;
    let group = this.#byCube.get(light.texture);
    if (!group) {
      group = new Map();
      this.#byCube.set(light.texture, group);
    }
    const key =
      light.intensity + "/" + (light.orientation?.join(",") ?? "0,0,0,1");
    let slot = group.get(key);
    if (slot === undefined) {
      slot = this.lights.push(light);
      group.set(key, slot);
    }
    this.slots.set(material, slot);
  }
}
