import { row, ui } from "./controls.ts";
import { toggle } from "./inspector.ts";
import type { Item, Session } from "./types.ts";
import { numeric } from "./widgets.ts";

/** Light-specific shadow properties, in native depth, distance and texel units. */
export function extraLightControls(
  session: Session,
  item: Item,
): HTMLElement[] {
  if (!["Directional Light", "Point Light", "Spot Light"].includes(item.kind))
    return [];
  const spec = item.light ?? {};
  const change = (patch: Item["light"]) =>
    session.update({ ...item, light: { ...spec, ...patch } }, "Edit shadow");
  const fields: HTMLElement[] = [
    numeric(
      "Shadow intensity",
      spec.shadowIntensity ?? 1,
      0,
      1,
      (shadowIntensity) => change({ shadowIntensity }),
    ),
    numeric(
      "Bias",
      spec.shadowBias ?? (item.kind === "Directional Light" ? 0.0015 : 0.001),
      -1,
      1,
      (shadowBias) => change({ shadowBias }),
    ),
    numeric(
      "Normal bias",
      spec.shadowNormalBias ?? 0,
      0,
      100,
      (shadowNormalBias) => change({ shadowNormalBias }),
    ),
    numeric("Shadow radius", spec.shadowRadius ?? 1, 0, 64, (shadowRadius) =>
      change({ shadowRadius }),
    ),
  ];
  if (
    !item.castShadow ||
    !session.settings?.shadows ||
    session.settings.shading !== "realistic"
  )
    fields.push(
      ui(
        "p",
        "",
        "Enable Cast shadow and project shadows in Realistic view to see these changes.",
      ),
    );
  return fields;
}

/** Orthographic lenses may follow the viewport aspect ratio or use manual plane bounds. */
export function orthoControls(session: Session, item: Item): HTMLElement[] {
  if (item.kind !== "Orthographic Camera") return [];
  const spec = item.camera ?? {};
  const change = (patch: Item["camera"]) =>
    session.update({ ...item, camera: { ...spec, ...patch } }, "Edit camera");
  const fields = [
    row(
      "Custom frustum",
      toggle("Custom frustum", !!spec.customFrustum, (customFrustum) =>
        change({ customFrustum }),
      ),
    ),
  ];
  if (!spec.customFrustum)
    fields.push(
      numeric("Size", spec.size ?? 6, 0.01, 10000, (size) => change({ size })),
    );
  else {
    const { left = -3, right = 3, top = 3, bottom = -3 } = spec;
    fields.push(
      numeric("Left", left, -10000, right - 0.001, (left) => change({ left })),
      numeric("Right", right, left + 0.001, 10000, (right) =>
        change({ right }),
      ),
      numeric("Top", top, bottom + 0.001, 10000, (top) => change({ top })),
      numeric("Bottom", bottom, -10000, top - 0.001, (bottom) =>
        change({ bottom }),
      ),
    );
  }
  return fields;
}
