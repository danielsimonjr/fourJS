import { expect, it } from "vitest";
import { createMaterialXLoader } from "@fourjs/assets";
import {
  beginShaderDrawUpdates,
  Texture,
  withShaderFrame,
} from "@fourjs/render";
import {
  createMaterialXUnlitGraph,
  instantiateMaterialXSurface,
} from "../src/index.js";

async function unlit(nodes, output) {
  const xml = `<materialx version="1.39" colorspace="lin_rec709">${nodes}
    <surface_unlit name="u" type="surfaceshader"><input name="emission_color" type="color3" nodename="${output}"/></surface_unlit>
    <surfacematerial name="m" type="material"><input name="surfaceshader" type="surfaceshader" nodename="u"/></surfacematerial></materialx>`;
  const { materials } = await createMaterialXLoader().load(
    new Response(xml),
    "surface.mtlx",
  );
  return materials[0];
}

it("binds MaterialX clocks and height derivatives through a procedural unlit graph", async () => {
  const surface = await unlit(
    `
    <time name="clock" type="float"/><frame name="frame" type="float"/>
    <add name="sum" type="float"><input name="in1" type="float" nodename="clock"/><input name="in2" type="float" nodename="frame"/></add>
    <heighttonormal name="normal" type="vector3"><input name="in" type="float" nodename="sum"/></heighttonormal>`,
    "normal",
  );
  const material = createMaterialXUnlitGraph(surface);
  try {
    expect(material.graph.nodes).toContainEqual({ kind: "time" });
    for (const op of ["dFdx", "dFdy"])
      expect(material.graph.nodes).toContainEqual(
        expect.objectContaining({ kind: "unary", op }),
      );
    const renderer = {},
      scene = {},
      view = { camera: { projectionDepthRange: "zero-to-one" } };
    const frames = [];
    function draw() {
      const updates = beginShaderDrawUpdates(renderer, scene);
      updates.beforeDraw({ material, worldMatrix: {} }, view, 0);
      frames.push(material.getUniform("materialXFrame")[0]);
    }
    withShaderFrame(renderer, () => {
      draw();
      draw();
    });
    draw();
    expect(frames).toEqual([1, 1, 2]);
  } finally {
    material.dispose();
  }
});

it("applies the file transfer exactly once according to the resolved texture color space", async () => {
  const surface = await unlit(
    '<image name="paint" type="color3"><input name="file" type="filename" colorspace="srgb_texture" value="patch.png"/></image>',
    "paint",
  );
  for (const colorSpace of ["linear", "srgb"]) {
    const texture = new Texture({ width: 1, height: 1, colorSpace });
    try {
      const mat = instantiateMaterialXSurface(surface, () => texture);
      try {
        expect(mat.kind).toBe("node");
        expect(mat.reflection.textures).toHaveLength(1);
        const transfers = mat.graph.nodes.filter(
          (n) => n.kind === "binary" && n.op === "pow",
        );
        expect(transfers).toHaveLength(colorSpace === "srgb" ? 0 : 1);
      } finally {
        mat.dispose();
      }
    } finally {
      texture.dispose();
    }
  }
});
