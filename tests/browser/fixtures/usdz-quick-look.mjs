import * as T from "three";
import { USDZExporter } from "three/addons/exporters/USDZExporter.js";
import { unzipSync } from "three/addons/libs/fflate.module.js";
import { boxGeometry } from "@fourjs/geometry";
import { StandardMaterial } from "@fourjs/materials";
import { Mesh, Texture } from "@fourjs/render";
import { exportMeshSceneUsdz } from "fourJS";

function transform(bytes) {
  const files = unzipSync(bytes);
  const stage = new TextDecoder().decode(
    Object.entries(files).find(([name]) => name.endsWith(".usda"))[1],
  );
  const shader = stage
    .split('uniform token info:id = "UsdTransform2d"')[1]
    .split("}")[0];
  const read = (name) =>
    shader
      .match(new RegExp("inputs:" + name + " = \\(([^)]+)\\)"))[1]
      .split(",")
      .map(Number);
  return [
    ...read("scale"),
    Number(shader.match(/inputs:rotation = ([-\d.e+]+)/)[1]),
    ...read("translation"),
  ];
}

const expected = [],
  actual = [];
for (const { repeat, offset, usdOffset, rotation } of [
  {
    repeat: [2, 3],
    offset: [0.5, 0.25],
    usdOffset: [2.5, 0.75],
    rotation: Math.PI / 2,
  },
  { repeat: [2, -0.5], offset: [0.25, 0.5], usdOffset: [0.25, 1], rotation: 0 },
]) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const map = new T.CanvasTexture(canvas);
  map.repeat.fromArray(repeat);
  map.offset.fromArray(offset);
  map.rotation = rotation;
  const obj = new T.Mesh(
    new T.BoxGeometry(),
    new T.MeshStandardMaterial({ map }),
  );
  const scene = new T.Scene();
  scene.add(obj);
  const texture = new Texture({ width: 1, height: 1, data: new Uint8Array(4) });
  const geo = boxGeometry();
  const mat = new StandardMaterial({
    map: texture,
    textureTransforms: { map: { repeat, offset: usdOffset, rotation } },
  });
  try {
    for (const quickLookCompatible of [false, true]) {
      expected.push(
        transform(
          await new USDZExporter().parseAsync(scene, { quickLookCompatible }),
        ),
      );
      actual.push(
        transform(
          exportMeshSceneUsdz(new Mesh(geo, mat), { quickLookCompatible }),
        ),
      );
    }
  } finally {
    map.dispose();
    obj.geometry.dispose();
    obj.material.dispose();
    texture.dispose();
    mat.dispose();
    geo.dispose();
  }
}
document.body.textContent = JSON.stringify({ expected, actual });
document.body.dataset.quickLook = "ready";
