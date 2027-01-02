import { action, notify, row, ui } from "./controls.js";
import {
  mapSlots,
  readMaterial,
  textureSlots,
  type MapSlot,
} from "./material-options.js";
import { checkCapacity } from "./project.js";
import type { Item, Session } from "./types.js";
import { options } from "./widgets.js";

/** Browse unique local material images. Decode only the chosen preview. */
export function textureLibrary(session: Session, target?: Item) {
  const images = new Map<string, string>();
  for (const item of session.items) {
    if (item.texture && !images.has(item.texture))
      images.set(item.texture, item.name + " · Color");
    for (const [role, image] of Object.entries(item.surface?.maps ?? {}))
      if (image && !images.has(image))
        images.set(image, item.name + " · " + mapSlots[role as MapSlot]);
  }
  const group = ui("div");
  const values = [...images.keys()];
  group.append(
    ui("h3", "", "Textures"),
    ui("p", "", String(values.length) + " unique images"),
  );
  if (!values.length) return group;

  const preview = ui("img");
  preview.alt = "Texture preview";
  preview.loading = "lazy";
  const detail = ui("span");
  const source = ui("div", "inline");
  source.append(preview, detail);
  let chosen = values[0];
  const show = (index: string) => {
    chosen = values[Number(index)];
    detail.textContent = "";
    preview.src = chosen;
  };
  preview.onload = () => {
    detail.textContent = preview.naturalWidth + " × " + preview.naturalHeight;
  };
  show("0");
  group.append(
    options(
      "Texture source",
      "0",
      values.map((_, i) => String(i)),
      show,
      (index) => images.get(values[Number(index)])!,
    ),
    row("Image", source),
  );
  const roles = textureSlots(
    target?.material,
    target?.kind === "Sprite" ? "sprite" : target?.mesh?.mode,
  );
  if (target && roles.length) {
    let slot: (typeof roles)[number] = "texture";
    group.append(
      options(
        "Destination",
        slot,
        roles,
        (value) => {
          slot = value;
        },
        (key) => (key === "texture" ? "Color map" : mapSlots[key]),
      ),
      action("Assign texture", () => {
        const next =
          slot === "texture"
            ? { ...target, texture: chosen }
            : {
                ...target,
                surface: {
                  ...target.surface,
                  maps: { ...target.surface?.maps, [slot]: chosen },
                },
              };
        try {
          if (
            Object.keys(next.surface?.maps ?? {}).length +
              Number(!!next.texture) >
            8
          )
            throw Error("Clear a texture map before adding a ninth.");
          readMaterial(next);
          checkCapacity(
            session.items.map((existing) =>
              existing === target ? next : existing,
            ),
          );
          session.update(next, "Assign texture");
        } catch (error) {
          notify(error instanceof Error ? error.message : String(error));
        }
      }),
    );
  }
  return group;
}
