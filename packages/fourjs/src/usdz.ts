import { Mesh } from "@fourjs/render";
import { StandardMaterial, UnlitMaterial } from "@fourjs/materials";
import type { Node } from "@fourjs/scene";

function tuples(values: ArrayLike<number>, width: number): string {
  const out: string[] = [];
  for (let i = 0; i < values.length; i += width) {
    const parts: number[] = [];
    for (let j = 0; j < width; j++) parts.push(values[i + j]);
    out.push("(" + parts.join(", ") + ")");
  }
  return out.join(", ");
}

// USDZ uses stored ZIP entries with file contents beginning at 64-byte boundaries.
function packageLayer(layer: string): Uint8Array<ArrayBuffer> {
  const utf8 = new TextEncoder(),
    data = utf8.encode(layer),
    name = utf8.encode("scene.usda");
  const central = 64 + data.length,
    end = central + 46 + name.length;
  if (end > 0xffffffff)
    throw new RangeError("USDZ layer exceeds ZIP32 limits.");
  const out = new Uint8Array(end + 22),
    v = new DataView(out.buffer);
  const u16 = (at: number, n: number) => v.setUint16(at, n, true),
    u32 = (at: number, n: number) => v.setUint32(at, n, true);
  const table = Uint32Array.from({ length: 256 }, (_, i) => {
    let n = i;
    for (let j = 0; j < 8; j++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
    return n;
  });
  let crc = 0xffffffff;
  for (const byte of data) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
  crc = (crc ^ 0xffffffff) >>> 0;
  u32(0, 0x04034b50);
  u16(4, 20);
  u16(12, 33); // DOS date: January 1, 1980.
  u32(14, crc);
  u32(18, data.length);
  u32(22, data.length);
  u16(26, name.length);
  const extra = 64 - 30 - name.length;
  u16(28, extra);
  out.set(name, 30);
  u16(30 + name.length, 0x1986);
  u16(32 + name.length, extra - 4);
  out.set(data, 64);
  u32(central, 0x02014b50);
  u16(central + 4, 20);
  u16(central + 6, 20);
  u16(central + 14, 33);
  u32(central + 16, crc);
  u32(central + 20, data.length);
  u32(central + 24, data.length);
  u16(central + 28, name.length);
  out.set(name, central + 46);
  u32(end, 0x06054b50);
  u16(end + 8, 1);
  u16(end + 10, 1);
  u32(end + 12, end - central);
  u32(end + 16, central);
  return out;
}

/** Exports an authored triangle mesh subtree as a Y-up USDZ scene with local transforms and uniform preview materials. */
export function exportMeshSceneUsdz(root: Node): Uint8Array<ArrayBuffer> {
  const lines = [
    "#usda 1.0",
    "(",
    '    defaultPrim = "Scene"',
    "    metersPerUnit = 1",
    '    upAxis = "Y"',
    ")",
    'def Xform "Scene"',
    "{",
  ];
  let next = 0;
  function visit(node: Node, parent: string) {
    const name = "N" + next++ + "_" + node.name.replace(/[^A-Za-z0-9_]/g, "_"),
      path = parent + "/" + name;
    node.transform.updateLocalMatrix();
    lines.push(
      'def Xform "' + name + '"',
      "{",
      "matrix4d xformOp:transform = (" +
        tuples(node.transform.localMatrix.elements, 4) +
        ")",
      'uniform token[] xformOpOrder = ["xformOp:transform"]',
    );
    if (!node.visible) lines.push('token visibility = "invisible"');
    if (node instanceof Mesh) {
      const g = node.bindGeometry;
      if (g.disposed || g.mode !== "triangles" || g.drawCount % 3)
        throw new RangeError(
          "USD mesh export requires live triangle geometry.",
        );
      const mat: unknown = node.material;
      lines.push(
        'def Mesh "Geometry" (prepend apiSchemas = ["MaterialBindingAPI"])',
        "{",
        'uniform token subdivisionScheme = "none"',
        "point3f[] points = [" + tuples(g.positions, 3) + "]",
        "int[] faceVertexCounts = [" +
          Array(g.drawCount / 3)
            .fill(3)
            .join(",") +
          "]",
        "int[] faceVertexIndices = [" +
          (g.indices?.join(",") ??
            Array.from({ length: g.vertexCount }, (_, i) => i).join(",")) +
          "]",
      );
      if (g.normals)
        lines.push(
          "normal3f[] normals = [" +
            tuples(g.normals, 3) +
            '] (interpolation = "vertex")',
        );
      if (g.uvs)
        lines.push(
          "texCoord2f[] primvars:st = [" +
            tuples(g.uvs, 2) +
            '] (interpolation = "vertex")',
        );
      const basic =
        mat instanceof StandardMaterial || mat instanceof UnlitMaterial;
      if (basic) lines.push("rel material:binding = <" + path + "/Material>");
      lines.push("}");
      if (basic) {
        const standard = mat instanceof StandardMaterial,
          color = standard ? mat.baseColor : mat.color;
        const rgb = "(" + color.slice(0, 3).join(", ") + ")",
          black = "(0, 0, 0)";
        lines.push(
          'def Material "Material"',
          "{",
          "token outputs:surface.connect = <" +
            path +
            "/Material/Shader.outputs:surface>",
          'def Shader "Shader"',
          "{",
          'uniform token info:id = "UsdPreviewSurface"',
          "color3f inputs:diffuseColor = " + (standard ? rgb : black),
          "color3f inputs:emissiveColor = " +
            (standard ? "(" + mat.emissive.join(", ") + ")" : rgb),
          "float inputs:opacity = " + color[3] * mat.opacity,
          "float inputs:roughness = " + (standard ? mat.roughness : 1),
          "float inputs:metallic = " + (standard ? mat.metalness : 0),
          "token outputs:surface",
          "}",
          "}",
        );
      }
    }
    for (const child of node.children) visit(child, path);
    lines.push("}");
  }
  visit(root, "/Scene");
  lines.push("}", "");
  return packageLayer(lines.join("\n"));
}
