import { expect, it } from "vitest";
import {
  SpriteMaterial,
  NodeMaterialBuilder,
  shaderSpriteNodeClipPosition,
} from "@fourjs/materials";
import { Matrix4, Vector3 } from "@fourjs/math";
import {
  Group,
  PerspectiveCamera,
  OrthographicCamera,
  Scene,
  createFullscreenViewport,
} from "@fourjs/scene";
import {
  CameraFacingSprite,
  Texture,
  buildRenderList,
  buildViewRenderList,
} from "../src/index.js";

it("keeps each view's model separate and rounds out camera-independent picking", () => {
  const texture = new Texture({ width: 1, height: 1 }),
    material = new SpriteMaterial({ texture });
  const sprite = new CameraFacingSprite(material),
    scene = new Scene();
  scene.add(sprite);
  const perspective = new PerspectiveCamera(),
    ortho = new OrthographicCamera();
  perspective.position.z = 4;
  ortho.position.z = 3;
  const draw = (camera: PerspectiveCamera | OrthographicCamera) =>
    buildViewRenderList(
      buildRenderList(scene, []),
      createFullscreenViewport(camera),
      [],
    )[0];
  const a = draw(perspective);
  expect(a.worldMatrix.elements[0]).toBe(1);
  expect(a.sourceWorldMatrix).toBe(sprite.transform.worldMatrix);
  sprite.sizeAttenuation = false;
  expect(draw(perspective).worldMatrix).toBe(a.worldMatrix);
  expect(a.worldMatrix.elements[0]).toBe(4);
  const b = draw(ortho);
  expect(b.worldMatrix).not.toBe(a.worldMatrix);
  expect(b.worldMatrix.elements[0]).toBe(1);
  expect(a.worldMatrix.elements[0]).toBe(4);
  expect(() => {
    sprite.screenRotation = NaN;
  }).toThrow(RangeError);
  sprite.screenRotation = Math.PI / 2;
  const viewer = new Group();
  const matrix = sprite.worldMatrixForView(
    viewer,
    new Matrix4().makeScale(-2, 3, 1),
  );
  expect(new Vector3(1, 0, 0).applyMatrix4(matrix).y).toBeCloseTo(2);
  sprite.dispose();
  expect(material.disposed).toBe(false);
  material.dispose();
  texture.dispose();
});

it("preserves the original world transform when a sprite graph supplies clip positions", () => {
  const b = new NodeMaterialBuilder();
  b.output.clipPosition = shaderSpriteNodeClipPosition(b, [0, 0, 0]);
  b.output.color = b.vec4(1, 0, 0, 1);
  const graph = b.build();
  const sprite = new CameraFacingSprite(graph, { screenRotation: 1.5 });
  const scene = new Scene().add(sprite);
  const camera = new OrthographicCamera();
  const item = buildViewRenderList(
    buildRenderList(scene, []),
    createFullscreenViewport(camera),
    [],
  )[0];
  expect(item.worldMatrix).toBe(sprite.transform.worldMatrix);
  expect(item.sourceWorldMatrix).toBeUndefined();
  sprite.dispose();
  expect(graph.disposed).toBe(false);
  graph.dispose();
});
