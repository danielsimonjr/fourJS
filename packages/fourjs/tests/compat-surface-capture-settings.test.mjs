import { expect, it, vi } from "vitest";
import {
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
} from "../src/compat/three.js";
import { ViewHelper } from "../src/compat/addons/helpers/ViewHelper.js";
import { ReflectorForSSRPass } from "../src/compat/addons/objects/ReflectorForSSRPass.js";
import { Refractor } from "../src/compat/addons/objects/Refractor.js";
import { Water } from "../src/compat/addons/objects/Water2.js";
import {
  CSS3DRenderer,
  CSS3DSprite,
} from "../src/compat/addons/renderers/CSS3DRenderer.js";

function element() {
  return {
    style: {},
    ownerDocument: { createElement: element },
    parentNode: null,
    append(...children) {
      for (const child of children) child.parentNode = this;
    },
    remove() {
      this.parentNode = null;
    },
    setAttribute() {},
  };
}

function cameraAt(x, y, z) {
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(x, y, z);
  camera.updateMatrixWorld();
  return camera;
}

it("renders the view gizmo in its corner and orbits around the configured center", () => {
  const camera = cameraAt(2, 3, 9);
  const helper = new ViewHelper(camera, {
    getBoundingClientRect: () => ({
      left: 10,
      top: 20,
      width: 256,
      height: 256,
    }),
  });
  const render = vi.fn();
  try {
    helper.center.set(2, 3, 4);
    helper.setLabels();
    helper.setLabelStyle(undefined, undefined, 7);
    expect(() => helper.setLabelStyle(undefined, undefined, -1)).toThrow(
      RangeError,
    );

    helper.render({ render });
    expect(render).not.toHaveBeenCalled();
    helper.render({ native: { render } });
    expect(render.mock.calls[0][1][0]).toMatchObject({
      x: 0.5,
      y: 0,
      width: 0.5,
      height: 0.5,
      normalized: true,
    });
    expect(helper.handleClick({ clientX: 9, clientY: 9 })).toBe(false);
    expect(helper.handleClick({ clientX: 234, clientY: 212 })).toBe(true);
    expect(helper.animating).toBe(true);
    helper.update(1);
    expect(helper.animating).toBe(false);
    expect(camera.position.x).toBeCloseTo(7, 7);
    expect(camera.position.y).toBeCloseTo(3, 7);
    expect(camera.position.z).toBeCloseTo(4, 7);
  } finally {
    helper.dispose();
    camera.dispose();
  }
});

it("applies a sprite roll to the projected CSS matrix and unmounts the sprite", () => {
  const scene = new Scene();
  const camera = cameraAt(0, 0, 5);
  const root = element();
  const spriteElement = element();
  const sprite = new CSS3DSprite(spriteElement);
  const renderer = new CSS3DRenderer({ element: root });
  try {
    renderer.setSize(320, 180);
    expect(renderer.getSize()).toEqual({ width: 320, height: 180 });
    scene.add(sprite);
    renderer.render(scene, camera);
    const matrix = () =>
      spriteElement.style.transform
        .match(/matrix3d\(([^)]+)\)/)[1]
        .split(",")
        .map(Number);
    const unrotated = matrix();
    expect(unrotated[0]).toBeCloseTo(1, 7);
    sprite.rotation2D = Math.PI / 2;
    renderer.render(scene, camera);
    expect(sprite.rotation2D).toBe(Math.PI / 2);
    expect(matrix()[0]).toBeCloseTo(0, 7);
    expect(Math.abs(matrix()[1])).toBeCloseTo(1, 7);
  } finally {
    renderer.dispose();
    scene.dispose();
    camera.dispose();
  }
  expect(spriteElement.parentNode).toBeNull();
});

it("forwards reflection filtering, target options and water animation time to native captures", () => {
  const scene = new Scene();
  const camera = cameraAt(0, 0, 5);
  const plane = new PlaneGeometry(4, 4);
  const captures = [];
  const effects = [];
  const renderer = {
    native: {
      capabilities: { backend: "webgl", floatRenderTargets: true },
      render: (_scene, _viewports, _extra, target) => captures.push(target),
      renderEffect: (pass) => effects.push(pass),
    },
  };
  const reflector = new ReflectorForSSRPass(plane, {
    color: 0x0080ff,
    textureWidth: 12,
    textureHeight: 8,
    distanceAttenuation: false,
    fresnel: false,
    opacity: 0.25,
  });
  const refractor = new Refractor(plane, {
    color: 0x0080ff,
    textureWidth: 16,
    textureHeight: 8,
    multisample: 4,
  });
  const water = new Water(plane, {
    color: 0x0080ff,
    textureWidth: 10,
    textureHeight: 6,
  });
  try {
    reflector.maxDistance = 20;
    reflector.opacity = 0.75;
    expect([reflector.maxDistance, reflector.opacity]).toEqual([20, 0.75]);
    scene.add(reflector);
    expect(reflector.capture(renderer, scene, camera)).toBe(true);
    expect(captures[0]).toBe(reflector.getRenderTarget());
    expect([captures[0].width, captures[0].height]).toEqual([12, 8]);
    expect(effects[0].effect.uniforms.options).toEqual([20, 0, 0.75, 1]);
    scene.remove(reflector);

    scene.add(refractor);
    expect(refractor.capture(renderer, scene, camera, 2)).toBe(true);
    expect(captures[1]).toBe(refractor.getRenderTarget());
    expect(captures[1].samples).toBe(4);
    expect(refractor.native.time).toBe(2);
    scene.remove(refractor);

    scene.add(water);
    expect(water.capture(renderer, scene, camera)).toBe(true);
    expect(captures.slice(2)).toEqual([
      water.native.reflectionTarget,
      water.native.refractionTarget,
    ]);
    expect(Array.from(water.native.material.getUniform("waterTime"))).toEqual([
      0,
    ]);
    expect(water.capture(renderer, scene, camera, 0.375)).toBe(true);
    expect(Array.from(water.native.material.getUniform("waterTime"))).toEqual([
      0.375,
    ]);
  } finally {
    scene.remove(water, refractor, reflector);
    water.dispose();
    refractor.dispose();
    reflector.dispose();
    plane.dispose();
    camera.dispose();
    scene.dispose();
  }
});
