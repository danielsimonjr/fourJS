import { createMaterialXLoader } from "@fourjs/assets";
import {
  NodeMaterialBuilder,
  StandardMaterial,
  type NodeMaterial,
} from "@fourjs/materials";
import {
  Texture,
  ShaderMaterialProperties,
  setShaderDrawHooks,
} from "@fourjs/render";
import { instantiateMaterialXSurface } from "fourJS";
import * as T from "three/webgpu";
import { vec4 } from "three/tsl";
import { MaterialXLoader } from "three/addons/loaders/MaterialXLoader.js";

function png(data: Uint8ClampedArray<ArrayBuffer>) {
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 1;
  canvas.getContext("2d")!.putImageData(new ImageData(data, 2, 1), 0, 0);
  return canvas.toDataURL("image/png");
}

/** Compares two image inputs on opposing UV sets through the native and r187 unlit material paths. */
export async function sampledSwatch(
  gpu: boolean,
  renderNative: (
    material: StandardMaterial | NodeMaterial,
  ) => Promise<number[]>,
  packed: boolean | "separate" = false,
) {
  const a = new Uint8ClampedArray([204, 51, 102, 255, 51, 153, 230, 255]);
  const b = new Uint8ClampedArray([64, 192, 32, 255, 128, 64, 192, 255]);
  if (packed === "separate") {
    a[1] = 48;
    a[5] = 152;
  }
  const xml = packed
    ? `<materialx version="1.39"><nodegraph name="G">
    <texcoord name="uvB" type="vector2"><input name="index" type="integer" value="1"/></texcoord>
    <image name="b" type="vector3"><input name="file" type="filename" value="b.png"/><input name="texcoord" type="vector2" nodename="uvB"/></image>
    <separate3 name="split" type="multioutput"><input name="in" type="vector3" nodename="b"/></separate3>
    ${packed === "separate" ? '<image name="a" type="vector3"><input name="file" type="filename" value="a.png"/></image><separate3 name="roughChannels" type="multioutput"><input name="in" type="vector3" nodename="a"/></separate3>' : ""}
    <multiply name="rough" type="float"><input name="in1" type="float" nodename="${packed === "separate" ? "roughChannels" : "split"}" output="outy"/><input name="in2" type="float" value=".5"/></multiply>
    <multiply name="metal" type="float"><input name="in1" type="float" value=".75"/><input name="in2" type="float" nodename="split" output="outz"/></multiply>
    <output name="r" type="float" nodename="rough"/><output name="m" type="float" nodename="metal"/></nodegraph>
    <gltf_pbr name="ink" type="surfaceshader"><input name="roughness" type="float" nodegraph="G" output="r"/><input name="metallic" type="float" nodegraph="G" output="m"/></gltf_pbr>
    <surfacematerial name="swatch" type="material"><input name="surfaceshader" type="surfaceshader" nodename="ink"/></surfacematerial></materialx>`
    : `<materialx version="1.39"><nodegraph name="G">
    <texcoord name="uvB" type="vector2"><input name="index" type="integer" value="1"/></texcoord>
    <image name="a" type="color3"><input name="file" type="filename" value="a.png"/></image>
    <place2d name="swatchUv" type="vector2"><input name="texcoord" type="vector2" nodename="uvB"/><input name="scale" type="vector2" value="-1,1"/><input name="offset" type="vector2" value="-1,0"/></place2d>
    <image name="b" type="color3"><input name="file" type="filename" value="b.png"/><input name="texcoord" type="vector2" nodename="swatchUv"/></image>
    <multiply name="tint" type="color3"><input name="in1" type="color3" nodename="a"/><input name="in2" type="color3" value=".5,.25,.75"/></multiply>
    <add name="sum" type="color3"><input name="in1" type="color3" nodename="tint"/><input name="in2" type="color3" nodename="b"/></add>
    <mix name="blend" type="color3"><input name="bg" type="color3" nodename="a"/><input name="fg" type="color3" nodename="sum"/><input name="mix" type="float" value=".4"/></mix>
    <rgbtohsv name="hsv" type="color3"><input name="in" type="color3" nodename="blend"/></rgbtohsv>
    <hsvtorgb name="rgb" type="color3"><input name="in" type="color3" nodename="hsv"/></hsvtorgb>
    <divide name="identity" type="color3"><input name="in1" type="color3" nodename="rgb"/></divide>
    <modulo name="wrapped" type="color3"><input name="in1" type="color3" nodename="identity"/><input name="in2" type="float" value="2"/></modulo>
    <invert name="negative" type="color3"><input name="in" type="color3" nodename="wrapped"/></invert>
    <separate3 name="channels" type="multioutput"><input name="in" type="color3" nodename="a"/></separate3>
    <combine2 name="rg" type="vector2"><input name="in1" type="float" nodename="channels" output="outr"/><input name="in2" type="float" nodename="channels" output="outg"/></combine2>
    <rotate2d name="rotated" type="vector2"><input name="in" type="vector2" nodename="rg"/><input name="amount" type="float" value="90"/></rotate2d>
    <extract name="gain" type="float"><input name="in" type="vector2" nodename="rotated"/><input name="index" type="integer" value="0"/></extract>
    <output name="energy" type="float" nodename="gain"/>
    <output name="out" type="color3" nodename="negative"/></nodegraph>
    <surface_unlit name="ink" type="surfaceshader"><input name="emission" type="float" nodegraph="G" output="energy"/><input name="emission_color" type="color3" nodegraph="G" output="out"/></surface_unlit>
    <surfacematerial name="swatch" type="material"><input name="surfaceshader" type="surfaceshader" nodename="ink"/></surfacematerial></materialx>`;
  const native = await createMaterialXLoader().load(
    new Response(xml),
    "swatch.mtlx",
  );
  const textures = [a, b].map(
    (data) =>
      new Texture({
        width: 2,
        height: 1,
        data: new Uint8Array(data),
        filter: "nearest",
        colorSpace: "linear",
      }),
  );
  const material = instantiateMaterialXSurface(native.materials[0], (image) =>
    image.url === "a.png"
      ? textures[0]
      : image.url === "b.png"
        ? textures[1]
        : null,
  );
  const url = URL.createObjectURL(new Blob([xml], { type: "application/xml" }));
  const resources = new Map([
    ["swatch.mtlx", url],
    ["a.png", png(a)],
    ["b.png", png(b)],
  ]);
  if (packed === true) resources.delete("a.png");
  const requested = new Set<string>();
  const failures: string[] = [];
  const manager = new T.LoadingManager();
  manager.setURLModifier((name) => {
    const resource = resources.get(name);
    if (!resource) throw new Error("Unexpected MaterialX resource " + name);
    requested.add(name);
    return resource;
  });
  manager.onError = (url) => {
    const entry = Array.from(resources).find(([, address]) => address === url);
    failures.push(entry?.[0] ?? url);
  };
  const ref = new MaterialXLoader(manager);
  const renderer = new T.WebGPURenderer({ forceWebGL: !gpu }),
    target = new T.RenderTarget(2, 1);
  target.texture.colorSpace = T.NoColorSpace;
  const geometry = new T.PlaneGeometry(2, 2),
    uv1 = geometry.getAttribute("uv").clone();
  for (let i = 0; i < uv1.count; i++) uv1.setX(i, 1 - uv1.getX(i));
  geometry.setAttribute("uv1", uv1);
  try {
    const loaded = await ref.loadAsync("swatch.mtlx");
    if (failures.length || requested.size !== resources.size)
      throw new Error(
        `MaterialX requested [${[...requested].join(", ")}], failed [${failures.join(", ")}].`,
      );
    const reference = loaded.materials.swatch,
      scene = new T.Scene(),
      camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    let probeMaterial: NodeMaterial | undefined;
    camera.position.z = 2;
    scene.add(new T.Mesh(geometry, reference));
    try {
      if (packed) {
        if (
          !(material instanceof StandardMaterial) ||
          !(reference instanceof T.MeshPhysicalNodeMaterial) ||
          !reference.roughnessNode ||
          !reference.metalnessNode
        )
          throw new Error("Expected two physical MaterialX inputs");
        const builder = new NodeMaterialBuilder();
        const input = new ShaderMaterialProperties(builder, material);
        builder.output.color = builder.vec4(
          input.read("roughness"),
          input.read("metalness"),
          0,
          1,
        );
        probeMaterial = builder.build();
        setShaderDrawHooks(probeMaterial, { object: input.update });
        reference.fragmentNode = vec4(
          reference.roughnessNode as T.Node<"float">,
          reference.metalnessNode as T.Node<"float">,
          0,
          1,
        );
      }
      const actual = await renderNative(probeMaterial ?? material);
      await renderer.init();
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      const expected = Array.from(
        await renderer.readRenderTargetPixelsAsync(target, 0, 0, 2, 1),
      );
      return { actual, expected };
    } finally {
      probeMaterial?.dispose();
      reference.dispose();
    }
  } finally {
    URL.revokeObjectURL(url);
    ref.dispose();
    geometry.dispose();
    target.dispose();
    await renderer.dispose();
    material.dispose();
    for (const texture of textures) texture.dispose();
  }
}
