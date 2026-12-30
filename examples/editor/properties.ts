import { geometryResource } from "./resources.ts";
import { morphControls } from "./morph-controls.ts";
import { orthoControls, extraLightControls } from "./lights-controls.ts";
import { geometryTools } from "./geometry-tools.ts";
import { action, byId, input, notify, row, ui } from "./controls.ts";
import { toggle } from "./inspector.ts";
import { descendants, type Hierarchy } from "./hierarchy.ts";
import { readItem, newId, save, checkCapacity } from "./project.ts";
import { geometryFields, validateGeometry } from "./primitives.ts";
import { materialInspector } from "./materials.ts";
import { scriptsPanel } from "./scripts.ts";
import { fold, numeric, options, refreshSections, swatch } from "./widgets.ts";
import { initialSettings, type Item, type Session, type Vec } from "./types.ts";
import type { createViewport } from "./viewport.ts";

type Viewport = Awaited<ReturnType<typeof createViewport>>;

/** Build object-specific sections and keep the inspector in sync with the viewport. */
export function properties(
  session: Session,
  edit: Hierarchy,
  view: () => Viewport | undefined,
  activate: (id: string) => void,
  download: (data: Blob, suffix: string) => void,
  preview: (item: Item) => void,
) {
  const container = ui("div", "extended");
  byId("properties").append(container);
  const flag = (
    label: string,
    value: boolean,
    change: (checked: boolean) => void,
  ) => row(label, toggle(label, value, change));
  let previous: string | undefined;
  let morphs: ReturnType<typeof morphControls> | undefined;
  function refresh() {
    morphs = undefined;
    const it = session.selected;
    if (!it) {
      container.replaceChildren();
      previous = undefined;
      return;
    }
    const item: Item = it;
    const children: HTMLElement[] = [];
    function patch(changes: Partial<Item>, label: string) {
      try {
        const next = { ...item, ...changes };
        if (changes.geometry) validateGeometry(item.kind, changes.geometry);
        readItem(next);
        session.update(next, label);
      } catch (e) {
        notify(String(e));
        refresh();
      }
    }
    const camera = item.kind.endsWith(" Camera");
    const light = item.kind.endsWith(" Light");
    const mesh = !camera && !light && item.kind !== "Group";
    const basic = fold("Object", item.kind === "Group");
    const exclude = descendants(session.items, new Set([item.id]));
    const parents = session.items.filter((entry) => !exclude.has(entry.id));
    function identity(
      label: string,
      id: string | undefined,
      regenerate: () => void,
    ) {
      const box = ui("div", "inline");
      const text = input(label + " UUID", "text", id ?? "", () => {});
      text.readOnly = true;
      text.placeholder = "Unassigned";
      text.onfocus = () => text.select();
      box.append(
        text,
        action("New " + label.toLowerCase() + " UUID", regenerate, "reset"),
      );
      return row("UUID", box);
    }
    basic.append(
      row("Type", ui("span", "", item.kind)),
      identity("Object", item.id, edit.regenerate),
      options(
        "Parent",
        item.parentId ?? "",
        ["", ...parents.map((p) => p.id)],
        (id) => edit.reparent(item, id || undefined),
        (id) => parents.find((p) => p.id === id)?.name ?? "Scene",
      ),
    );
    const sprite = item.kind === "Sprite";
    if ((mesh && !sprite) || light)
      basic.append(
        flag("Cast shadow", !!item.castShadow, (v) =>
          patch({ castShadow: v }, "Cast shadow"),
        ),
      );
    if (mesh && !sprite)
      basic.append(
        flag("Receive shadow", item.receiveShadow ?? true, (v) =>
          patch({ receiveShadow: v }, "Receive shadow"),
        ),
        flag("Frustum culling", item.frustumCulled ?? true, (v) =>
          patch({ frustumCulled: v }, "Frustum culling"),
        ),
      );
    if (mesh)
      basic.append(
        numeric(
          "Render order",
          item.renderOrder ?? 0,
          -10000,
          10000,
          (v) => patch({ renderOrder: v }, "Set render order"),
          1,
        ),
      );
    const data = ui("textarea");
    data.ariaLabel = "User data";
    data.spellcheck = false;
    data.maxLength = 65536;
    data.value = JSON.stringify(item.userData ?? {}, null, 2);
    const update = action("Apply user data", () => {
      try {
        patch(
          { userData: JSON.parse(data.value) as Record<string, unknown> },
          "Set user data",
        );
      } catch {
        notify("Enter a valid JSON object.");
      }
    });
    basic.append(ui("h3", "", "User data"), data, update);
    basic.append(
      action(
        "Export object",
        () => {
          try {
            const items = session.items
              .filter((node) => exclude.has(node.id))
              .map((node) =>
                node === item ? { ...node, parentId: undefined } : node,
              );
            checkCapacity(items);
            const scene = save({
              name: item.name,
              items,
              settings: {
                ...(session.settings ?? initialSettings),
                cameraId: camera ? item.id : null,
              },
            });
            download(
              new Blob([scene], { type: "application/json" }),
              "object.fourjs.json",
            );
          } catch (error) {
            notify(String(error));
          }
        },
        "download",
        true,
      ),
    );
    children.push(basic);
    if (light) {
      const group = fold("Light", true);
      const spec = item.light ?? {};
      const change = (next: Item["light"]) =>
        patch({ light: { ...spec, ...next } }, "Edit light");
      group.append(
        swatch("Light color", item.color, (v) =>
          patch({ color: v }, "Light color"),
        ),
        numeric("Intensity", spec.intensity ?? 1, 0, 10000, (v) =>
          change({ intensity: v }),
        ),
      );
      if (item.kind === "Hemisphere Light")
        group.append(
          swatch("Ground color", spec.groundColor ?? "#606080", (v) =>
            change({ groundColor: v }),
          ),
        );
      if (item.kind === "Spot Light" || item.kind === "Point Light")
        group.append(
          numeric("Distance", spec.distance ?? 0, 0, 10000, (v) =>
            change({ distance: v }),
          ),
          numeric("Decay", spec.decay ?? 2, 0, 10, (v) => change({ decay: v })),
        );
      if (item.kind === "Spot Light")
        group.append(
          numeric("Angle (°)", spec.angle ?? 30, 0.1, 90, (v) =>
            change({ angle: v }),
          ),
          numeric("Penumbra", spec.penumbra ?? 0, 0, 1, (v) =>
            change({ penumbra: v }),
          ),
        );
      group.append(...extraLightControls(session, item));
      children.unshift(group);
    }
    if (camera) {
      const group = fold("Camera", true);
      const spec = item.camera ?? {};
      const change = (next: Item["camera"]) =>
        patch({ camera: { ...spec, ...next } }, "Edit camera");
      group.append(
        ...(item.kind === "Perspective Camera"
          ? [
              numeric("Field of view", spec.fov ?? 50, 1, 179, (v) =>
                change({ fov: v }),
              ),
            ]
          : orthoControls(session, item)),
        numeric("Near", spec.near ?? 0.1, 0.001, 1000, (v) =>
          change({ near: v }),
        ),
        numeric("Far", spec.far ?? 1000, 0.01, 100000, (v) =>
          change({ far: v }),
        ),
        numeric("Zoom", spec.zoom ?? 1, 0.01, 100, (v) => change({ zoom: v })),
        action(
          session.settings?.cameraId === item.id
            ? "Return to editor camera"
            : "Look through camera",
          () => activate(session.settings?.cameraId === item.id ? "" : item.id),
          "camera",
          true,
        ),
      );
      children.unshift(group);
    }
    if (mesh) {
      const group = fold(
        "Geometry",
        !["Wheels", "Body", "Antenna", "Cabin"].includes(item.kind),
      );
      const fields = geometryFields(item.kind);
      group.append(row("Type", ui("span", "", item.kind)));
      for (const field of fields) {
        const { key, label, defaultValue, min, max, step, choices } = field;
        const value = item.geometry?.[key] ?? defaultValue;
        const change = (value: number | string | boolean) =>
          patch(
            { geometry: { ...item.geometry, [key]: value } },
            "Edit " + label,
          );
        if (typeof value === "number")
          group.append(
            numeric(
              label,
              value,
              min ?? -100000,
              max ?? 100000,
              change,
              step === 1 ? 1 : "any",
            ),
          );
        else if (typeof value === "boolean")
          group.append(flag(label, value, change));
        else if (choices) group.append(options(label, value, choices, change));
        else {
          const field = input(label, "text", value, change);
          field.maxLength = max ?? 32;
          group.append(row(label, field));
        }
      }
      if (fields.length)
        group.append(
          action(
            "Reset geometry",
            () => patch({ geometry: undefined }, "Reset geometry"),
            "reset",
            true,
          ),
        );
      const info = view()?.geometryInfo(item.id);
      if (info) {
        const size = (values: Vec) =>
          values.map((n) => Number(n.toFixed(3))).join(" × ");
        group.append(
          row("Bounds", ui("span", "", size(info.size))),
          row("Vertices", ui("span", "", info.vertices.toLocaleString())),
          row("Triangles", ui("span", "", info.triangles.toLocaleString())),
        );
      }
      const source = item.mesh;
      if (source) {
        for (const key of [
          "indices",
          "normals",
          "tangents",
          "uvs",
          "uvs1",
          "colors",
        ] as const) {
          const values = source[key];
          if (values)
            group.append(
              row(key, ui("span", "", values.length.toLocaleString())),
            );
        }
      }
      if (!sprite) group.append(geometryTools(session, item));
      if (item.mesh?.morphs) {
        morphs = morphControls(session, item, preview);
        group.append(morphs.panel);
      }
      const metadata = fold("Geometry details");
      const geometryName = input(
        "Geometry name",
        "text",
        item.geometryName ?? "",
        (v) => patch({ geometryName: v.trim() || undefined }, "Name geometry"),
      );
      geometryName.maxLength = 64;
      const data = ui("textarea");
      data.ariaLabel = "Geometry user data";
      data.spellcheck = false;
      data.maxLength = 65536;
      data.value = JSON.stringify(item.geometryData ?? {}, null, 2);
      metadata.append(
        identity("Geometry", item.geometryId, () =>
          patch({ geometryId: newId() }, "Change geometry UUID"),
        ),
        row("Name", geometryName),
        ui("h3", "", "User data"),
        data,
        action("Apply geometry data", () => {
          try {
            patch(
              {
                geometryData: JSON.parse(data.value) as Record<string, unknown>,
              },
              "Set geometry data",
            );
          } catch {
            notify("Enter a valid JSON object.");
          }
        }),
      );
      group.append(metadata);
      group.append(
        action(
          "Export geometry",
          () => {
            try {
              download(geometryResource(item), "geometry.json");
            } catch (error) {
              notify(String(error));
            }
          },
          "download",
          true,
        ),
      );
      const material = materialInspector(session, item);
      material.append(
        identity("Material", item.materialId, () =>
          patch({ materialId: newId() }, "Change material UUID"),
        ),
      );
      children.push(group, material);
    }
    children.push(scriptsPanel(session, item));
    if (previous !== item.kind) container.replaceChildren();
    previous = item.kind;
    refreshSections(container, children);
  }
  return Object.assign(refresh, {
    sample(item: Item | null) {
      if (item) morphs?.sample(item);
    },
  });
}
