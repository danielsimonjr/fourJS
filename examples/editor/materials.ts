import { action, input, notify, row, ui } from "./controls.ts";
import { toggle } from "./inspector.ts";
import {
  blends,
  lineStyles,
  mapSlots,
  materialColors,
  materialNumbers,
  materials,
  pointStyle,
  readMaterial,
  textureSlots,
  type MapSlot,
  type MaterialFields,
  type SurfaceOptions,
} from "./material-options.js";
import { lineWarning } from "./line-display.js";
import { graphEditor } from "./graph-editor.ts";
import { checkCapacity } from "./project.ts";
import type { Item, Session } from "./types.ts";
import { fold, imagePicker, numeric, options, swatch } from "./widgets.ts";

import {
  meshUV,
  filters,
  minFilters,
  wraps,
  uvNumbers,
  type MapSampling,
  type UvSlot,
} from "./texture-uv.js";

type Finish = MaterialFields & Pick<Item, "color" | "roughness" | "metalness">;
let copied: Finish | undefined;
const openSections = new Set<string>();
function section(label: string) {
  const details = fold(label, openSections.has(label));
  details.ontoggle = () => {
    if (!details.isConnected) return;
    if (details.open) openSections.add(label);
    else openSections.delete(label);
  };
  return details;
}
let activeMapping: { id: string; slot: UvSlot } | undefined;
function coordinates(
  item: Item,
  slots: UvSlot[],
  edit: (patch: SurfaceOptions) => void,
) {
  const panel = section("Texture coordinates");
  const fields = ui("div");
  function show(slot: UvSlot) {
    activeMapping = { id: item.id, slot };
    fields.replaceChildren();
    const sampling = item.surface?.sampling;
    const binding = sampling?.[slot] ?? {};
    const update = (patch?: MapSampling) => {
      const next = { ...sampling };
      if (patch) next[slot] = { ...binding, ...patch };
      else delete next[slot];
      edit({ sampling: Object.keys(next).length ? next : undefined });
    };
    if (item.mesh?.uvs1)
      fields.append(
        options(
          "UV set",
          binding.channel ? "UV1" : "UV0",
          ["UV0", "UV1"],
          (v) => update({ channel: v === "UV1" ? 1 : 0 }),
        ),
      );
    if (slot !== "light") {
      for (const key of Object.keys(uvNumbers) as (keyof typeof uvNumbers)[]) {
        const [name, initial] = uvNumbers[key];
        fields.append(
          numeric(name, binding[key] ?? initial, -1e6, 1e6, (v) =>
            update({ [key]: v }),
          ),
        );
      }
      fields.append(
        row(
          "Rotate before scaling",
          toggle(
            "Rotate before scaling",
            !!binding.scaleAfterRotation,
            (scaleAfterRotation) => update({ scaleAfterRotation }),
          ),
        ),
      );
    }
    fields.append(
      options("Wrap U", binding.wrapS ?? "clamp-to-edge", wraps, (wrapS) =>
        update({ wrapS }),
      ),
      options("Wrap V", binding.wrapT ?? "clamp-to-edge", wraps, (wrapT) =>
        update({ wrapT }),
      ),
      options("Magnification", binding.filter ?? "linear", filters, (filter) =>
        update({
          filter,
          minFilter: binding.minFilter ?? binding.filter ?? "linear",
        }),
      ),
      options(
        "Minification",
        binding.minFilter ?? binding.filter ?? "linear",
        minFilters,
        (minFilter) => update({ minFilter }),
      ),
      action("Reset mapping", () => update()),
    );
  }
  const selected =
    activeMapping?.id === item.id && slots.includes(activeMapping.slot)
      ? activeMapping.slot
      : slots[0];
  panel.append(
    options("Mapped texture", selected, slots, show, (slot) =>
      slot === "texture" ? "Color map" : mapSlots[slot],
    ),
    fields,
  );
  show(selected);
  return panel;
}

function finish(item: Finish): Finish {
  const {
    color,
    roughness,
    metalness,
    opacity,
    side,
    flatShading,
    wireframe,
    emissive,
    texture,
    material,
    surface,
  } = item;
  return {
    color,
    roughness,
    metalness,
    opacity,
    side,
    flatShading,
    wireframe,
    emissive,
    texture,
    material,
    surface,
  };
}
function download(item: Item) {
  const blob = new Blob(
    [
      JSON.stringify(
        { format: "fourJS.material", version: 1, ...finish(item) },
        null,
        2,
      ),
    ],
    { type: "application/json" },
  );
  const link = ui("a");
  link.href = URL.createObjectURL(blob);
  link.download = (item.surface?.name || item.name) + ".material.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** Additional material controls; the main inspector owns the three common PBR inputs. */
export function materialInspector(session: Session, item: Item): HTMLElement {
  const panel = section("Advanced material");
  const points = item.mesh?.mode === "points";
  const lines = item.mesh?.mode === "lines";
  const sprite = item.kind === "Sprite";
  const mesh = !sprite && !lines && !points;
  const model = mesh ? (item.material ?? "standard") : "basic";
  const surface = item.surface ?? {};
  function change(patch: Partial<Finish>) {
    const current = session.items.find((i) => i.id === item.id);
    if (!current) return;
    const next = { ...current, ...patch };
    try {
      readMaterial({ ...next });
      checkCapacity(session.items.map((i) => (i.id === next.id ? next : i)));
      session.update(next, "Edit material");
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : "Could not change this material.",
      );
    }
  }
  function edit(patch: SurfaceOptions) {
    change({ surface: { ...surface, ...patch } });
  }
  const tools = ui("div", "inline");
  const paste = action("Paste", () => {
    if (copied) change(copied);
  });
  paste.disabled = !copied;
  tools.append(
    action("New", () =>
      change(finish({ color: "#ffffff", roughness: 0.5, metalness: 0 })),
    ),
    action("Copy", () => {
      copied = finish(item);
      paste.disabled = false;
      notify("Material copied.");
    }),
    paste,
    action("Export JSON", () => download(item)),
  );
  const name = input("Material name", "text", surface.name ?? "", (name) =>
    edit({ name: name.trim() }),
  );
  name.maxLength = 64;
  panel.append(
    tools,
    row("Name", name),
    ...(lines
      ? [
          options(
            "Type",
            surface.lineStyle ?? "basic",
            lineStyles,
            (lineStyle) => edit({ lineStyle }),
          ),
        ]
      : points || sprite
        ? [row("Type", ui("span", "", sprite ? "Sprite" : "Points"))]
        : [
            options("Type", model, materials, (material) =>
              change({ material }),
            ),
            options(
              "Side",
              item.side ?? "front",
              ["front", "back", "double"] as const,
              (side) => change({ side }),
            ),
          ]),
  );
  if (sprite) {
    const label = "Size attenuation";
    panel.append(
      numeric(
        "Screen rotation (°)",
        surface.spriteRotation ?? 0,
        -36000,
        36000,
        (spriteRotation) => edit({ spriteRotation }),
      ),
      row(
        label,
        toggle(label, surface.sizeAttenuation ?? true, (sizeAttenuation) =>
          edit({ sizeAttenuation }),
        ),
      ),
      row(
        "Alpha hash",
        toggle("Alpha hash", surface.alphaHash ?? false, (alphaHash) =>
          edit({ alphaHash }),
        ),
      ),
    );
  } else
    panel.append(
      swatch("Emissive", item.emissive ?? "#000000", (emissive) =>
        change({ emissive }),
      ),
    );
  if (points) {
    const { size, sizeAttenuation: attenuation } = pointStyle(surface);
    panel.append(
      numeric("Point size", size, 0, 1000, (pointSize) => edit({ pointSize })),
      row(
        "Size attenuation",
        toggle("Size attenuation", attenuation, (sizeAttenuation) =>
          edit({ sizeAttenuation }),
        ),
      ),
      ui(
        "p",
        "",
        "Sizes are in pixels for orthographic cameras or when attenuation is off. Perspective attenuation scales points with distance.",
      ),
    );
  }
  if (model === "node" && !points && !lines) {
    panel.append(
      action("Edit shader graph…", () =>
        graphEditor(surface.graph, (graph) => edit({ graph })),
      ),
      ui(
        "p",
        "",
        "Custom graphs supply their own lighting. Project JSON preserves the graph. Mesh exports use the base material.",
      ),
    );
  }
  const number = (key: keyof typeof materialNumbers) => {
    const [label, initial, min, max] = materialNumbers[key];
    const fallback =
      key === "normalScaleY" ? (surface.normalScale ?? initial) : initial;
    return numeric(label, surface[key] ?? fallback, min, max, (value) =>
      edit({ [key]: value }),
    );
  };
  const color = (key: keyof typeof materialColors) =>
    swatch(materialColors[key], surface[key] ?? "#ffffff", (value) =>
      edit({ [key]: value }),
    );
  if (lines && item.mesh && surface.lineStyle === "dashed") {
    panel.append(number("dashSize"), number("gapSize"), number("dashScale"));
    const warning = lineWarning(item.mesh, surface);
    if (warning) panel.append(ui("p", "", warning));
  }
  if (mesh)
    panel.append(
      number("emissiveIntensity"),
      row(
        "Wireframe",
        toggle("Wireframe", !!item.wireframe, (wireframe) =>
          change({ wireframe }),
        ),
      ),
      row(
        "Flat shading",
        toggle("Flat shading", !!item.flatShading, (flatShading) =>
          change({ flatShading }),
        ),
      ),
    );
  if (model === "phong") panel.append(number("shininess"));
  if (model === "phong" || model === "standard" || model === "physical")
    panel.append(number("specularIntensity"), color("specularColor"));
  if (model === "physical") {
    const optics = section("Physical properties");
    optics.append(
      number("ior"),
      number("clearcoat"),
      number("clearcoatRoughness"),
      number("iridescence"),
      number("iridescenceIOR"),
      number("iridescenceThickness"),
      number("sheen"),
      color("sheenColor"),
      number("sheenRoughness"),
      number("transmission"),
      number("thickness"),
      number("attenuationDistance"),
      color("attenuationColor"),
    );
    panel.append(optics);
  }
  const maps = section("Texture maps");
  function replace(slot: MapSlot | "texture", value?: string) {
    const current = session.items.find((i) => i.id === item.id);
    if (!current) return;
    const images = { ...current.surface?.maps };
    if (slot !== "texture") {
      if (value) images[slot] = value;
      else delete images[slot];
    }
    if (
      Object.keys(images).length +
        Number(!!(slot === "texture" ? value : current.texture)) >
      8
    ) {
      notify(
        "fourJS supports eight texture maps per material. Clear a map before adding another.",
      );
      return;
    }
    const sampling = { ...current.surface?.sampling };
    if (!value && meshUV(slot)) delete sampling[slot];
    change({
      ...(slot === "texture" ? { texture: value } : {}),
      surface: {
        ...current.surface,
        maps: images,
        sampling: Object.keys(sampling).length ? sampling : undefined,
      },
    });
  }
  maps.append(
    imagePicker("Color map", item.texture, (value) =>
      replace("texture", value),
    ),
  );
  const slots = textureSlots(
    item.material,
    sprite ? "sprite" : item.mesh?.mode,
  );
  if (mesh) {
    const active = slots
      .filter(meshUV)
      .filter((k) => (k === "texture" ? item.texture : surface.maps?.[k]));
    if (active.length) maps.append(coordinates(item, active, edit));
  }
  if (mesh)
    for (const slot of Object.keys(mapSlots) as MapSlot[]) {
      const image = surface.maps?.[slot];
      // Keep a previously applied map removable after a material change.
      if (!image && !slots.includes(slot)) continue;
      maps.append(
        imagePicker(mapSlots[slot] + " map", image, (value) =>
          replace(slot, value),
        ),
      );
      if (!image) continue;
      if (slot === "normal")
        maps.append(number("normalScale"), number("normalScaleY"));
      if (slot === "bump") maps.append(number("bumpScale"));
      if (slot === "ao") maps.append(number("aoIntensity"));
      if (slot === "light") maps.append(number("lightIntensity"));
      if (slot === "displacement")
        maps.append(number("displacementScale"), number("displacementBias"));
      if (slot === "environment") maps.append(number("reflectivity"));
    }
  const render = section("Rendering");
  render.append(
    options("Blending", surface.blending ?? "normal", blends, (blending) =>
      edit({ blending }),
    ),
    number("alphaTest"),
  );
  for (const [key, label, initial] of [
    ["vertexColors", "Vertex colors", true],
    ["transparent", "Transparent", sprite || (item.opacity ?? 1) < 1],
    ["forceSinglePass", "Single pass", false],
    ["depthTest", "Depth test", true],
    ["depthWrite", "Depth write", sprite || (item.opacity ?? 1) >= 1],
  ] as const)
    if (!sprite || key !== "vertexColors")
      render.append(
        row(
          label,
          toggle(label, surface[key] ?? initial, (value) =>
            edit({ [key]: value }),
          ),
        ),
      );
  const data = ui("textarea");
  data.ariaLabel = "Material user data";
  data.value = JSON.stringify(surface.userData ?? {}, null, 2);
  data.onchange = () => {
    try {
      const userData: unknown = JSON.parse(data.value);
      if (!userData || typeof userData !== "object" || Array.isArray(userData))
        throw Error();
      edit({ userData: userData as Record<string, unknown> });
    } catch {
      notify("Material user data must be a JSON object.");
    }
  };
  render.append(row("User data", data));
  if (slots.length) panel.append(maps);
  panel.append(render);
  return panel;
}
