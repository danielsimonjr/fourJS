import { exportMeshSceneObj } from "fourJS";
import { writeModelArchive } from "fourJS/assets";
import { Material, StandardMaterial, UnlitMaterial } from "fourJS/materials";
import { linearToSrgb } from "fourJS/math";
import { Mesh, Texture } from "fourJS/render";
import type { Node } from "fourJS/scene";
import { textureImage } from "./model-json.js";

function sanitizeFileBase(name: string | undefined): string {
  const clean = (name ?? "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "")
    .slice(0, 64);
  return clean || "scene";
}

function sanitizeMaterialName(
  raw: string | undefined,
  used: Set<string>,
  fallbackIndex: number,
): string {
  const base =
    (raw ?? "")
      .replace(/[^a-zA-Z0-9._-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || `Material_${fallbackIndex}`;
  let name = base;
  for (let suffix = 2; used.has(name); suffix++) name = `${base}_${suffix}`;
  used.add(name);
  return name;
}

function fmt(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(value * 100000) / 100000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

function srgbTriplet(rgb: readonly number[]): string {
  return rgb
    .slice(0, 3)
    .map((c) => fmt(linearToSrgb(Math.max(0, c))))
    .join(" ");
}

function writeMtlEntry(name: string, material: Material): string {
  const lines = [`newmtl ${name}`];
  if (material instanceof StandardMaterial) {
    const [r, g, b, a] = material.baseColor;
    const opacity = Math.max(0, Math.min(1, a * material.opacity));
    const roughness = Math.max(0, Math.min(1, material.roughness));
    const metalness = Math.max(0, Math.min(1, material.metalness));
    const shininess = Math.round(Math.pow(1 - roughness, 2) * 1000);
    lines.push(`Kd ${srgbTriplet([r, g, b])}`);
    lines.push(
      `Ks ${fmt(0.04 + 0.96 * metalness)} ${fmt(0.04 + 0.96 * metalness)} ${fmt(0.04 + 0.96 * metalness)}`,
    );
    lines.push(`Ns ${shininess}`);
    lines.push(`Pr ${fmt(roughness)}`);
    lines.push(`Pm ${fmt(metalness)}`);
    const emissive = material.emissive;
    if (emissive && (emissive[0] > 0 || emissive[1] > 0 || emissive[2] > 0))
      lines.push(`Ke ${srgbTriplet(emissive)}`);
    lines.push(`d ${fmt(opacity)}`);
    lines.push("illum 2");
  } else if (material instanceof UnlitMaterial) {
    const [r, g, b, a] = material.color;
    const opacity = Math.max(0, Math.min(1, a * material.opacity));
    lines.push(`Kd ${srgbTriplet([r, g, b])}`);
    lines.push(`d ${fmt(opacity)}`);
    lines.push("illum 0");
  } else {
    lines.push("Kd 1 1 1");
    lines.push(`d ${fmt(Math.max(0, Math.min(1, material.opacity)))}`);
    lines.push("illum 2");
  }
  return lines.join("\n");
}

/**
 * Export the selected subtree as a Wavefront OBJ paired with a generated MTL
 * library packaged in a single local ZIP archive.
 */
export function exportObjMtlArchive(selected: Node, sceneName?: string): Blob {
  const base = sanitizeFileBase(sceneName || selected.name);
  const objName = `${base}.obj`;
  const mtlName = `${base}.mtl`;
  const materialNames = new Map<Material, string>();
  const usedNames = new Set<string>();
  const ordered: [string, Material][] = [];

  selected.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const mat: unknown = node.material;
    if (!(mat instanceof Material) || materialNames.has(mat)) return;
    const name = sanitizeMaterialName(
      node.name ? `${node.name}_mat` : undefined,
      usedNames,
      ordered.length + 1,
    );
    materialNames.set(mat, name);
    ordered.push([name, mat]);
  });

  const obj = exportMeshSceneObj(
    selected,
    (mat) => materialNames.get(mat) ?? "Material_1",
    [mtlName],
  );
  if (!/^(?:p|l|f) /m.test(obj))
    throw new Error("Choose an object with geometry to export.");

  const mtlHeader = "# fourJS editor Wavefront MTL\n";
  const encoder = new TextEncoder();
  const images = new Map<Texture, string | undefined>();
  const files: { name: string; data: Uint8Array }[] = [];
  /** Add the color map to the archive once. Return its file name, or undefined without pixels. */
  function colorMap(map: Texture) {
    if (images.has(map)) return images.get(map);
    const url = textureImage(map);
    const name = url && `${base}_${files.length + 1}.png`;
    if (url && name)
      files.push({
        name,
        data: Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) =>
          c.charCodeAt(0),
        ),
      });
    images.set(map, name);
    return name;
  }
  const mtlBody = ordered
    .map(([name, mat]) => {
      const entry = writeMtlEntry(name, mat);
      if (
        !(mat instanceof StandardMaterial || mat instanceof UnlitMaterial) ||
        !(mat.map instanceof Texture)
      )
        return entry;
      const image = colorMap(mat.map);
      return `${entry}\n${image ? `map_Kd ${image}` : "# The color map has no pixels to export."}`;
    })
    .join("\n\n");
  const mtl = mtlHeader + (mtlBody ? mtlBody + "\n" : "");
  const archive = writeModelArchive([
    { name: objName, data: encoder.encode(obj) },
    { name: mtlName, data: encoder.encode(mtl) },
    ...files,
  ]);
  return new Blob([archive], { type: "application/zip" });
}
