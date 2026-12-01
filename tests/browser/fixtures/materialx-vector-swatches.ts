import { createMaterialXLoader } from "@fourjs/assets";
import { instantiateMaterialXSurface } from "fourJS";
import * as T from "three/webgpu";
import { MaterialXLoader } from "three/addons/loaders/MaterialXLoader.js";

function input(name: string, type: string, value: string) {
  return (
    '<input name="' + name + '" type="' + type + '" value="' + value + '"/>'
  );
}

/** Compares decoded constant surface colors with pixel readback from real r187 MaterialX node materials. */
export async function vectorSwatches(gpu: boolean) {
  const renderer = new T.WebGPURenderer({ forceWebGL: !gpu });
  await renderer.init();
  const target = new T.RenderTarget(1, 1);
  target.texture.colorSpace = T.NoColorSpace;
  const geometry = new T.PlaneGeometry(2, 2);
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const loader = new MaterialXLoader();
  const rows = [];
  try {
    const cases = [
      ["magnitude", "float", input("in", "vector4", "0.1,0.2,0.3,0.4")],
      [
        "distance",
        "float",
        input("in1", "vector2", "0.1,0.2") + input("in2", "vector2", "0.4,0.6"),
      ],
      [
        "dotproduct",
        "float",
        input("in1", "vector3", "0.5,0.6,0.7") +
          input("in2", "vector3", "0.2,0.4,0.6"),
      ],
      ["normalize", "vector3", input("in", "vector3", "0.2,0.3,0.4")],
      [
        "crossproduct",
        "vector3",
        input("in1", "vector3", "0.8,0,0") +
          input("in2", "vector3", "0,0.4,0.25"),
      ],
      [
        "mix",
        "color3",
        input("fg", "color3", "0.2,0.7,0.9") +
          input("bg", "color3", "0.8,0.3,0.1") +
          input("mix", "color3", "0.1,0.4,0.8"),
      ],
    ];
    const linked = (name: string, node: string, output: string) =>
      `<input name="${name}" type="float" nodename="${node}" output="${output}"/>`;
    cases.push(
      [
        "combine3",
        "color3",
        linked("in1", "split", "outa") +
          linked("in2", "split", "outr") +
          linked("in3", "split", "outb"),
        '<separate4 name="split" type="multioutput">' +
          input("in", "color4", ".15,.25,.45,.85") +
          "</separate4>",
      ],
      [
        "combine3",
        "color3",
        '<input name="in1" type="float" nodegraph="palette" output="green"/>' +
          '<input name="in2" type="float" nodegraph="palette" output="first"/>' +
          '<input name="in3" type="float" nodegraph="palette" output="green"/>',
        '<nodegraph name="palette"><separate3 name="split" type="multioutput">' +
          input("in", "vector3", ".25,.55,.75") +
          '</separate3><output name="green" type="float" nodename="split" output="outy"/>' +
          '<output name="first" type="float" nodename="split"/></nodegraph>',
      ],
      [
        "combine3",
        "color3",
        linked("in1", "column", "outz") +
          linked("in2", "column", "outx") +
          linked("in3", "column", "outy"),
        '<extract name="column" type="vector3">' +
          input("in", "matrix33", ".01,.02,.03,.2,.4,.8,.96,.97,.98") +
          input("index", "integer", "1") +
          "</extract>",
      ],
      [
        "extract",
        "float",
        '<input name="in" type="vector2" nodename="packed"/>' +
          input("index", "integer", "1"),
        '<combine2 name="packed" type="vector2">' +
          input("in1", "float", ".15") +
          input("in2", "float", ".65") +
          "</combine2>",
      ],
    );
    cases.push(
      ["rgbtohsv", "color3", input("in", "color3", "0.8,0.2,0.5")],
      ["hsvtorgb", "color3", input("in", "color3", "-0.25,0.75,0.8")],
    );
    for (const op of ["add", "multiply", "divide"])
      cases.push([op, "color3", input("in1", "color3", "0.25,0.125,0.375")]);
    for (const [op, value] of [
      ["add", "0.25"],
      ["multiply", "0.5"],
      ["divide", "0.5"],
    ])
      cases.push([
        op,
        "color3",
        input("in1", "color3", "0.25,0.125,0.375") +
          input("in2", "float", value),
      ]);
    cases.push(
      [
        "rotate3d",
        "vector3",
        input("in", "vector3", "1,0,0") + input("amount", "float", "90"),
      ],
      [
        "extract",
        "float",
        '<input name="in" type="vector2" nodename="turn"/>' +
          input("index", "integer", "0"),
        '<rotate2d name="turn" type="vector2">' +
          input("in", "vector2", "0,0.25") +
          input("amount", "float", "90") +
          "</rotate2d>",
      ],
      ["subtract", "color3", input("in1", "color3", "0.25,0.5,0.75")],
      [
        "modulo",
        "float",
        input("in1", "float", "-1.25") + input("in2", "float", "0.5"),
      ],
      [
        "power",
        "float",
        input("in1", "float", "0.5") + input("in2", "float", "2"),
      ],
      ["invert", "color3", input("in", "color3", "0.25,0.5,0.75")],
    );
    for (const [kind, type, ports, prefix = ""] of cases) {
      const vector = type === "vector3",
        color = type === "color3";
      const graph =
        prefix +
        "<" +
        kind +
        ' name="v" type="' +
        type +
        '">' +
        ports +
        "</" +
        kind +
        ">" +
        (vector
          ? '<dotproduct name="vDot" type="float"><input name="in1" type="vector3" nodename="v"/>' +
            input("in2", "vector3", "0.2,-0.2,0.8") +
            "</dotproduct>"
          : "");
      const surface =
        '<surface_unlit name="ink" type="surfaceshader"><input name="' +
        (color ? "emission_color" : "emission") +
        '" type="' +
        (color ? "color3" : "float") +
        '" nodename="' +
        (vector ? "vDot" : "v") +
        '"/></surface_unlit>';
      const xml =
        '<materialx version="1.39">' +
        graph +
        surface +
        '<surfacematerial name="swatch" type="material"><input name="surfaceshader" type="surfaceshader" nodename="ink"/></surfacematerial></materialx>';
      const native = await createMaterialXLoader().load(
        new Response(xml),
        "swatch.mtlx",
      );
      const material = instantiateMaterialXSurface(native.materials[0]);
      const ref = loader.parse(xml).materials.swatch;
      const mesh = new T.Mesh(geometry, ref);
      scene.add(mesh);
      try {
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        const pixels = Array.from(
          await renderer.readRenderTargetPixelsAsync(target, 0, 0, 1, 1),
        );
        rows.push({
          kind,
          expected: pixels,
          actual: Array.from(material.baseColor, (v) => Math.round(255 * v)),
        });
      } finally {
        scene.remove(mesh);
        ref.dispose();
        material.dispose();
      }
    }
    return rows;
  } finally {
    loader.dispose();
    geometry.dispose();
    target.dispose();
    await renderer.dispose();
  }
}
