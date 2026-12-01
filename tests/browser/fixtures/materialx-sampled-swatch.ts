import { createMaterialXLoader } from "@fourjs/assets";
import type { NodeMaterial, StandardMaterial } from "@fourjs/materials";
import { Texture } from "@fourjs/render";
import { instantiateMaterialXSurface } from "fourJS";
import * as T from "three/webgpu";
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
) {
  const a = new Uint8ClampedArray([204, 51, 102, 255, 51, 153, 230, 255]);
  const b = new Uint8ClampedArray([64, 192, 32, 255, 128, 64, 192, 255]);
  const xml = `<materialx version="1.39"><nodegraph name="G">
    <texcoord name="uvB" type="vector2"><input name="index" type="integer" value="1"/></texcoord>
    <image name="a" type="color3"><input name="file" type="filename" value="a.png"/></image>
    <image name="b" type="color3"><input name="file" type="filename" value="b.png"/><input name="texcoord" type="vector2" nodename="uvB"/></image>
    <multiply name="tint" type="color3"><input name="in1" type="color3" nodename="a"/><input name="in2" type="color3" value=".5,.25,.75"/></multiply>
    <add name="sum" type="color3"><input name="in1" type="color3" nodename="tint"/><input name="in2" type="color3" nodename="b"/></add>
    <mix name="blend" type="color3"><input name="bg" type="color3" nodename="a"/><input name="fg" type="color3" nodename="sum"/><input name="mix" type="float" value=".4"/></mix>
    <output name="out" type="color3" nodename="blend"/></nodegraph>
    <surface_unlit name="ink" type="surfaceshader"><input name="emission_color" type="color3" nodegraph="G" output="out"/></surface_unlit>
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
    const actual = await renderNative(material),
      loaded = await ref.loadAsync("swatch.mtlx");
    if (failures.length || requested.size !== resources.size)
      throw new Error(
        `MaterialX requested [${[...requested].join(", ")}], failed [${failures.join(", ")}].`,
      );
    const reference = loaded.materials.swatch,
      scene = new T.Scene(),
      camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
    camera.position.z = 2;
    scene.add(new T.Mesh(geometry, reference));
    try {
      await renderer.init();
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      const expected = Array.from(
        await renderer.readRenderTargetPixelsAsync(target, 0, 0, 2, 1),
      );
      return { actual, expected };
    } finally {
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
