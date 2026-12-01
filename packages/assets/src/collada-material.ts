import {
  children,
  local,
  one,
  numbers,
  reject,
  type Element,
} from "./collada-xml.js";
import type { ModelBudget } from "./model-package.js";

/** Texture image URI and authored UV semantic. */
export interface ColladaTextureBinding {
  image: string;
  uri: string;
  texcoord?: string;
  /** Authored texture-coordinate placement from a texture extra technique. */
  offset?: readonly [number, number];
  repeat?: readonly [number, number];
  wrapS?: string;
  wrapT?: string;
  minFilter?: string;
  magFilter?: string;
}
/** Common-profile shading parameters, including effective material instance overrides. */
export interface ColladaMaterial {
  id: string;
  name?: string;
  effect: string;
  shading: "constant" | "lambert" | "phong" | "blinn";
  channels: ReadonlyMap<
    string,
    number | readonly number[] | ColladaTextureBinding
  >;
  opaqueMode: string;
  doubleSided?: boolean;
}
function entries(root: Element, library: string, tag: string) {
  const result = new Map<string, Element>();
  for (const el of children(root, library).flatMap((lib) =>
    children(lib, tag),
  )) {
    // OpenRAVE exports can repeat a material ID. As in r187 the later definition wins.
    if (!el.attrs.id || (tag !== "material" && result.has(el.attrs.id)))
      reject("Missing or duplicate COLLADA " + tag + " ID.");
    result.set(el.attrs.id, el);
  }
  return result;
}
function extraFields(el: Element) {
  return children(el, "extra").flatMap((extra) =>
    children(extra, "technique").flatMap((t) => t.children),
  );
}

function texturePlacement(
  tex: Element,
  budget: ModelBudget,
): Pick<ColladaTextureBinding, "offset" | "repeat" | "wrapS" | "wrapT"> {
  const offset: [number, number] = [0, 0],
    repeat: [number, number] = [1, 1];
  let wrapS = "CLAMP",
    wrapT = "CLAMP",
    placed = false;
  for (const field of extraFields(tex)) {
    if (field.name === "wrapU" || field.name === "wrapV") {
      const value = field.text.trim().toLowerCase();
      if (!["true", "false", "0", "1"].includes(value))
        reject("Invalid COLLADA texture wrap switch.");
      const wrap = value === "true" || value === "1" ? "REPEAT" : "CLAMP";
      if (field.name === "wrapU") wrapS = wrap;
      else wrapT = wrap;
    } else if (
      ["offsetU", "offsetV", "repeatU", "repeatV"].includes(field.name)
    ) {
      const values = numbers(field, budget);
      if (values.length !== 1) reject("Invalid COLLADA texture placement.");
      const pair = field.name.startsWith("offset") ? offset : repeat;
      pair[field.name.endsWith("U") ? 0 : 1] = values[0];
    } else continue;
    placed = true;
  }
  return placed ? { offset, repeat, wrapS, wrapT } : {};
}
/** Resolve common-profile material channels and their texture references. */
export function readColladaMaterials(root: Element, budget: ModelBudget) {
  const images = entries(root, "library_images", "image"),
    effects = entries(root, "library_effects", "effect");
  const materials = new Map<string, ColladaMaterial>();
  for (const [id, mat] of entries(root, "library_materials", "material")) {
    const instance = one(mat, "instance_effect"),
      effect = local(instance.attrs.url),
      definition = effects.get(effect);
    if (!definition) reject("Unknown COLLADA effect.");
    const profile = children(definition, "profile_COMMON")[0];
    if (!profile) continue;
    const technique = one(profile, "technique");
    const model = technique.children.find((e) =>
      ["constant", "lambert", "phong", "blinn"].includes(e.name),
    );
    if (!model) reject("Missing COLLADA common shading model.");
    const params = new Map<string, Element>();
    for (const p of [
      ...children(definition, "newparam"),
      ...children(profile, "newparam"),
      ...children(instance, "setparam"),
    ]) {
      const key = p.attrs.sid ?? p.attrs.ref;
      if (key) params.set(key, p);
    }
    const channels = new Map<
      string,
      number | number[] | ColladaTextureBinding
    >();
    for (const ch of model.children) {
      const isScalar = [
        "shininess",
        "reflectivity",
        "transparency",
        "index_of_refraction",
      ].includes(ch.name);
      if (
        !isScalar &&
        ![
          "diffuse",
          "emission",
          "ambient",
          "specular",
          "reflective",
          "transparent",
        ].includes(ch.name)
      )
        continue;
      const ref = children(ch, "param")[0],
        slot = ref ? params.get(ref.attrs.ref) : ch;
      if (!slot) reject("Unknown COLLADA material parameter.");
      const tex = children(slot, "texture")[0];
      if (tex && !isScalar) {
        const token = tex.attrs.texture,
          desc = params.get(token),
          sampler = desc?.children.find((e) => e.name === "sampler2D");
        const sid = sampler?.children
            .find((e) => e.name === "source")
            ?.text.trim(),
          surface =
            sid && params.get(sid)?.children.find((e) => e.name === "surface");
        const image =
          sampler?.children
            .find((e) => e.name === "instance_image")
            ?.attrs.url?.replace(/^#/, "") ||
          (surface && children(surface, "init_from")[0]?.text.trim()) ||
          token;
        const def = images.get(image);
        if (!def) reject("Unknown COLLADA texture image.");
        const init = one(def, "init_from"),
          uri = children(init, "ref")[0]?.text.trim() || init.text.trim();
        if (!uri) reject("Empty COLLADA image URI.");
        const field = (name: string) =>
          sampler?.children.find((e) => e.name === name)?.text.trim();
        channels.set(ch.name, {
          image,
          uri,
          texcoord: tex.attrs.texcoord,
          wrapS: field("wrap_s"),
          wrapT: field("wrap_t"),
          minFilter: field("minfilter"),
          magFilter: field("magfilter"),
          ...texturePlacement(tex, budget),
        });
      } else {
        const val = slot.children.find((e) =>
          isScalar
            ? e.name === "float"
            : ["color", "float4", "float3"].includes(e.name),
        );
        if (!val) reject("Invalid COLLADA material channel.");
        const v = numbers(val, budget);
        if (isScalar ? v.length !== 1 : v.length !== 3 && v.length !== 4)
          reject("Invalid COLLADA material channel width.");
        channels.set(ch.name, isScalar ? v[0] : v);
      }
    }
    materials.set(id, {
      id,
      name: mat.attrs.name,
      effect,
      shading: model.name as ColladaMaterial["shading"],
      channels,
      doubleSided:
        extraFields(technique)
          .reverse()
          .find((field) => field.name === "double_sided")
          ?.text.trim() === "1",
      opaqueMode: children(model, "transparent")[0]?.attrs.opaque ?? "A_ONE",
    });
  }
  return materials;
}
