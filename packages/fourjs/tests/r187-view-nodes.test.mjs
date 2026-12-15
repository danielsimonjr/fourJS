import * as T from "three/webgpu";
import * as L from "three/tsl";
import { expect, it, vi } from "vitest";
import { planeGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  ToonMaterial,
  UnlitMaterial,
  shaderMaxMipLevelNode,
  shaderSampleNode,
  shaderViewportDepth,
} from "@fourjs/materials";
import { Group, PerspectiveCamera, Scene } from "@fourjs/scene";
import {
  Mesh,
  MotionVectorPass,
  MeshOutline,
  ToonOutlinePassNode,
  PassNode,
  RenderTarget,
  ShaderReflector,
  shaderReflectorSample,
  Texture,
  resolveFramebufferCopy,
  writeEffectViewport,
} from "@fourjs/render";
import { emitShaderGraphGlsl } from "@fourjs/render-webgl";
import { withObservedMethods } from "./support/observe-r187-methods.mjs";

// Exercise real offline GLSL builders. Render and framebuffer submissions
// stop at command recording, so this suite makes no pixel-level assertion.
function host() {
  const renderer = new T.WebGPURenderer({
    canvas: { width: 64, height: 48, style: {} },
    forceWebGL: true,
  });
  renderer.hasCompatibility = renderer.hasFeature = () => false;
  renderer._bindings = { getSharedBindGroup: (group) => group };
  return renderer;
}
function compile(
  color,
  { points = false, depth = null, camera = new T.PerspectiveCamera() } = {},
) {
  const renderer = host();
  const material = points
    ? new T.PointsNodeMaterial()
    : new T.MeshBasicNodeMaterial();
  material.colorNode = color;
  material.depthNode = depth;
  const object = points
    ? new T.Points(new T.BoxGeometry(), material)
    : new T.Mesh(new T.BoxGeometry(), material);
  const builder = new T.GLSLNodeBuilder(object, renderer);
  builder.camera = camera;
  builder.scene = new T.Scene();
  builder.lightsNode = new T.LightsNode();
  builder.build();
  return builder;
}
// Inline the native emitter's scalar temporaries so the two GLSL expression
// trees can be compared independently of variable numbering or whitespace.
function expanded(b, expr) {
  b.output.color = b.vec4(expr, 0, 0, 1);
  const { fragment } = emitShaderGraphGlsl(b.graph());
  const values = new Map();
  for (const [, name, rhs] of fragment.matchAll(
    /(?:float|vec2) (n\d+) = ([^;]+);/g,
  )) {
    values.set(
      name,
      rhs.replace(/\bn\d+\b/g, (key) => values.get(key)),
    );
  }
  return values.get("n" + expr.nodeId).replaceAll(" ", "");
}

it("uses the r187 point coordinate orientation in a point-sprite shader", () => {
  withObservedMethods({ PointUVNode: "isCacheable generate" }, () => {
    const source = compile(L.vec4(new T.PointUVNode(), 0, 1), {
      points: true,
    }).fragmentShader;
    const b = new NodeMaterialBuilder();
    b.output.color = b.vec4(b.pointUV(), 0, 1);
    const native = emitShaderGraphGlsl(b.graph()).fragment;
    const point = source
      .match(/vec2\( gl_PointCoord[^)]+\)/)[0]
      .replaceAll(" ", "");
    expect(native.replaceAll(" ", "")).toContain(point);
  });
});
it("evaluates callback samples with geometry UVs and supplied coordinates", () => {
  withObservedMethods({ SampleNode: "isCacheable setup sample" }, () => {
    const calls = [];
    const sample = new T.SampleNode((uv) => {
      calls.push(uv);
      return uv.mul(2);
    });
    const ref = compile(L.vec4(sample, 0, 1));
    expect(ref.fragmentShader).toMatch(/nodeVarying\d+ \* vec2\( 2.0 \)/);
    expect(calls[0].getAttributeName()).toBe("uv");
    const explicit = L.vec2(0.25, 0.5);
    sample.sample(explicit);
    expect(calls.at(-1)).toBe(explicit);
    const b = new NodeMaterialBuilder(),
      coords = [];
    const callback = (uv) => {
      coords.push(uv);
      return uv.multiply(2);
    };
    const result = shaderSampleNode(b, callback);
    const authored = b.vec2(0.25, 0.5);
    const second = shaderSampleNode(b, callback, authored);
    b.output.color = b.vec4(result, second);
    expect(coords[1].nodeId).toBe(authored.nodeId);
    const graph = b.graph();
    expect(graph.nodes[coords[0].nodeId]).toMatchObject({
      kind: "attribute",
      name: calls[0].getAttributeName(),
    });
    for (const [index, value] of [result, second].entries()) {
      const mul = graph.nodes[value.nodeId];
      expect(mul).toMatchObject({
        kind: "binary",
        op: "multiply",
        left: coords[index].nodeId,
      });
      expect(graph.nodes[mul.right]).toMatchObject({
        kind: "constant",
        value: [2],
      });
    }
  });
});
it("matches the fragment depth expression in both r187 camera projections", () => {
  withObservedMethods(
    { ViewportDepthNode: "isCacheable setup generate" },
    () => {
      for (const camera of [
        new T.PerspectiveCamera(),
        new T.OrthographicCamera(),
      ]) {
        const depth = new T.ViewportDepthNode(T.ViewportDepthNode.DEPTH);
        const { fragmentShader } = compile(L.vec4(1), { camera, depth });
        const expected = fragmentShader
          .match(/gl_FragDepth = ([^;]+);/)[1]
          .replaceAll(" ", "");
        const b = new NodeMaterialBuilder();
        const output = shaderViewportDepth(b, "depth", {
          near: b.uniform("near", "float"),
          far: b.uniform("far", "float"),
          perspective: camera.isPerspectiveCamera === true,
        });
        const expression = expanded(b, output)
          .replaceAll("u_viewZ", "v_positionView.z")
          .replaceAll("u_near", "cameraNear")
          .replaceAll("u_far", "cameraFar");
        expect(expression).toBe(expected);
      }
    },
  );
});
it("updates fractional mip level after a live image change and validates the native sampling expression", () => {
  withObservedMethods({ MaxMipLevelNode: "update" }, () => {
    const texture = new T.Texture();
    const mip = new T.MaxMipLevelNode(L.texture(texture));
    const b = new NodeMaterialBuilder();
    const expr = expanded(b, shaderMaxMipLevelNode(b, "image"));
    const dimension = "vec2(textureSize(s_image,int(0.0)).xy)";
    expect(expr).toBe("log2(max(" + dimension + ".x," + dimension + ".y))");
    const target = new RenderTarget({ width: 1, height: 1 });
    for (const [width, height] of [
      [3, 5],
      [32, 16],
      [12, 9],
    ]) {
      target.resize(width, height);
      texture.image = { width, height };
      mip.update();
      const { width: x, height: y } = target.colorTexture;
      expect(Math.log2(Math.max(x, y))).toBeCloseTo(mip.value, 8);
    }
    target.dispose();
    texture.dispose();
  });
});
it("tracks resized target dimensions, asymmetric viewports and full framebuffer copy commands", () => {
  withObservedMethods(
    { ScreenNode: "update", ViewportTextureNode: "updateBefore" },
    () => {
      const renderer = host();
      const target = new T.RenderTarget(12, 8),
        native = new RenderTarget({ width: 12, height: 8 });
      renderer.setRenderTarget(target);
      renderer._currentRenderContext = { renderTarget: target };
      renderer._textures = { updateTexture: vi.fn() };
      const copies = [];
      renderer.backend.copyFramebufferToTexture = (texture, context, rect) => {
        copies.push({
          target: context.renderTarget,
          mipmaps: texture.generateMipmaps,
          rect: rect.toArray(),
        });
      };
      const copy = new T.ViewportTextureNode();
      const size = new T.ScreenNode(T.ScreenNode.SIZE),
        viewport = new T.ScreenNode(T.ScreenNode.VIEWPORT);
      const sizeValue = size.setup().value,
        rectValue = viewport.setup().value;
      const framebuffer = copy.updateReference({ renderer });
      copy.generateMipmaps = true;
      for (const [width, height] of [
        [12, 8],
        [32, 24],
      ]) {
        target.setSize(width, height);
        native.resize(width, height);
        target.viewport.set(1, height - 3, 4, 2);
        size.update({ renderer });
        viewport.update({ renderer });
        expect(sizeValue.toArray()).toEqual([native.width, native.height]);
        const rect = new Float32Array(4);
        writeEffectViewport(rect, 0, native.width, native.height, {
          x: 1,
          y: 1,
          width: 4,
          height: 2,
        });
        expect([...rect]).toEqual(rectValue.toArray());
        const original = framebuffer.generateMipmaps;
        copy.updateBefore({ renderer });
        expect(copy.value).toBe(framebuffer);
        expect(framebuffer.generateMipmaps).toBe(original);
        const destination = new Texture({ width, height, mipmaps: true });
        const region = resolveFramebufferCopy(destination, {}, native);
        expect(copies.at(-1)).toEqual({
          target,
          mipmaps: destination.mipmaps,
          rect: [region.x, region.y, region.width, region.height],
        });
        destination.dispose();
      }
      expect(copies).toHaveLength(2);
      framebuffer.dispose();
      native.dispose();
      target.dispose();
    },
  );
});

it("shares a reflector capture across samples and releases its depth attachment", () => {
  withObservedMethods(
    { ReflectorNode: "getDepthNode setup clone dispose" },
    () => {
      const noDepth = new T.ReflectorNode();
      expect(() => noDepth.getDepthNode()).toThrow(/depth/i);
      noDepth.dispose();
      const plain = new ShaderReflector();
      expect(plain.capture.depthTexture).toBe(false);
      plain.dispose();
      expect(() => new ShaderReflector({ depth: true, samples: 4 })).toThrow(
        /attachment-only depth/,
      );
      const options = { depth: true, bounces: false, resolutionScale: 0.5 };
      const node = new T.ReflectorNode(options),
        clone = node.clone(),
        depth = node.getDepthNode();
      expect(depth.reflector).toBe(node.reflector);
      expect(clone.reflector).toBe(node.reflector);
      expect(node.getDepthNode()).toBe(depth);
      const builder = compile(node);
      expect(builder.updateBeforeNodes).toContain(node.reflector);
      const { camera, scene, renderer } = builder;
      camera.position.set(0, 0, 4);
      camera.updateMatrixWorld();
      const captures = [];
      renderer.render = (scene, reflected) =>
        captures.push({
          target: renderer.getRenderTarget(),
          eye: reflected.position.toArray(),
        });
      node.reflector.updateBefore({
        scene,
        camera,
        renderer,
        material: builder.object.material,
      });
      expect(captures).toHaveLength(1);
      const [ref] = captures;
      expect(depth.value).toBe(ref.target.depthTexture);
      expect(node.value).toBe(ref.target.texture);
      const released = vi.fn();
      ref.target.addEventListener("dispose", released);
      const root = new Group(),
        mirror = new Group();
      root.add(mirror);
      const eye = new PerspectiveCamera({
        aspect: 64 / 48,
        autoAspect: false,
        near: 0.1,
        far: 2000,
      });
      eye.position.set(0, 0, 4);
      eye.updateViewMatrix();
      const native = new ShaderReflector({ ...options, target: mirror });
      const draws = [];
      const recorder = {
        capabilities: { backend: "webgl2" },
        render: (_root, views, _interpolation, target) => {
          expect(mirror.visible).toBe(false);
          draws.push({
            target,
            eye: views[0].camera.transform.worldMatrix.elements.slice(12, 15),
          });
        },
      };
      expect(
        native.update(recorder, root, eye, { width: 64, height: 48 }),
      ).toBe(true);
      expect(mirror.visible).toBe(true);
      expect([...draws[0].eye]).toEqual(ref.eye);
      expect(draws[0].target).toBe(native.capture);
      expect(native.capture.depthTexture).toBe(
        ref.target.depthTexture.isDepthTexture,
      );
      expect([native.capture.width, native.capture.height]).toEqual([
        ref.target.width,
        ref.target.height,
      ]);
      const b = new NodeMaterialBuilder();
      const color = shaderReflectorSample(b, native.capture.colorTexture);
      const alternate = shaderReflectorSample(b, native.capture.colorTexture);
      b.output.color = color.mix(alternate, 0.5);
      const material = b.build();
      expect(material.getTexture("texture0")).toBe(native.capture.colorTexture);
      expect(material.getTexture("texture1")).toBe(
        material.getTexture("texture0"),
      );
      material.dispose();
      expect(native.capture.disposed).toBe(false);
      expect(emitShaderGraphGlsl(b.graph()).fragment).toContain("texture(");
      expect(builder.fragmentShader).toContain("texture(");
      node.dispose();
      native.dispose();
      expect(released).toHaveBeenCalledOnce();
      expect(native.capture.disposed).toBe(true);
    },
  );
});

it("preserves previous view, model and projection matrices across moving mesh and camera frames", () => {
  withObservedMethods(
    { VelocityNode: "setProjectionMatrix setup update updateAfter" },
    () => {
      const velocity = new T.VelocityNode();
      const camera = new T.PerspectiveCamera(60, 1.25, 0.5, 30);
      const { object, fragmentShader } = compile(L.vec4(velocity, 0, 1), {
        camera,
      });
      expect(fragmentShader).toMatch(/\.xy \/ vec2\( .*\.w \)/);
      const eye = new PerspectiveCamera({
        fieldOfView: Math.PI / 3,
        aspect: 1.25,
        autoAspect: false,
        near: 0.5,
        far: 30,
      });
      const scene = new Scene(),
        mesh = new Mesh(planeGeometry(), new UnlitMaterial());
      scene.add(mesh, eye);
      const pass = new MotionVectorPass(),
        target = new RenderTarget({
          width: 20,
          height: 16,
          format: "rgba16float",
        });
      const projection = new T.PerspectiveCamera(45, 1.25, 0.5, 30)
        .projectionMatrix;
      const captures = [];
      const recorder = {
        render(capture) {
          const m = capture.children[0].material;
          captures.push(
            ["current", "previous"].map((key) => Array.from(m.getUniform(key))),
          );
        },
      };
      for (const [frameId, modelX, cameraX, override] of [
        [1, 0, 0, false],
        [2, 1, 0.25, true],
        [3, 1.25, -0.5, false],
      ]) {
        object.position.set(modelX, 0.5, 0);
        object.updateMatrixWorld();
        camera.position.set(cameraX, 0, 4);
        camera.updateMatrixWorld();
        mesh.position.set(modelX, 0.5, 0);
        eye.position.set(cameraX, 0, 4);
        velocity.setProjectionMatrix(override ? projection : null);
        eye.fieldOfView = ((override ? 45 : 60) * Math.PI) / 180;
        eye.updateProjectionMatrix();
        const frame = { object, camera, frameId };
        velocity.update(frame);
        const current = velocity.currentProjectionMatrix.value
          .clone()
          .multiply(camera.matrixWorldInverse)
          .multiply(object.matrixWorld);
        const previous = velocity.previousProjectionMatrix.value
          .clone()
          .multiply(velocity.previousCameraViewMatrix.value)
          .multiply(velocity.previousModelWorldMatrix.value);
        pass.render(recorder, scene, eye, target);
        const [a, b] = captures.at(-1);
        for (const [native, reference] of [
          [a, current],
          [b, previous],
        ])
          native.forEach((v, i) =>
            expect(v).toBeCloseTo(reference.elements[i], 5),
          );
        if (frameId === 1) expect(a).toEqual(b);
        else expect(a).not.toEqual(b);
        velocity.updateAfter(frame);
      }
      pass.dispose();
      target.dispose();
      mesh.material.dispose();
      mesh.geometry.dispose();
    },
  );
});

it("injects back-face ink only for toon draws, restores the render hook, and releases pass resources", () => {
  withObservedMethods({ ToonOutlinePassNode: "updateBefore dispose" }, () => {
    const renderer = host(),
      scene = new T.Scene(),
      camera = new T.PerspectiveCamera();
    const geometry = new T.PlaneGeometry();
    const toon = new T.Mesh(geometry, new T.MeshToonMaterial());
    const flat = new T.Mesh(geometry, new T.MeshBasicMaterial());
    scene.add(toon, flat);
    const ref = L.toonOutlinePass(
      scene,
      camera,
      new T.Color(0.25, 0.5, 0.75),
      0.025,
      0.8,
    );
    const previous = vi.fn(),
      draws = [];
    renderer.setRenderObjectFunction(previous);
    renderer.renderObject = (mesh, _scene, _camera, _geometry, material) =>
      draws.push([mesh, material]);
    renderer.render = (root, view) => {
      for (const mesh of root.children)
        renderer.getRenderObjectFunction()(
          mesh,
          root,
          view,
          mesh.geometry,
          mesh.material,
        );
    };
    ref.updateBefore({ renderer });
    expect(renderer.getRenderObjectFunction()).toBe(previous);
    expect(renderer.getRenderTarget()).toBeNull();
    expect(draws).toHaveLength(3);
    const [[owner, outline], [original, main], [plain, normal]] = draws;
    expect(owner).toBe(toon);
    expect(original).toBe(toon);
    expect(main).toBe(toon.material);
    expect(plain).toBe(flat);
    expect(normal).toBe(flat.material);
    expect(outline.side).toBe(T.BackSide);
    const root = new Scene(),
      g = planeGeometry(),
      paint = new Mesh(g, new ToonMaterial()),
      base = new Mesh(g, new UnlitMaterial());
    root.add(paint, base);
    const pass = new ToonOutlinePassNode(
      root,
      new PerspectiveCamera(),
      [0.25, 0.5, 0.75],
      0.025,
      0.8,
    );
    let ink;
    pass.render({
      render() {
        expect(base.children).toHaveLength(0);
        const [child] = paint.children;
        expect(child).toBeInstanceOf(MeshOutline);
        ink = child.material;
        expect(ink.side).toBe("back");
        expect(ink.opacity).toBeCloseTo(ref.alphaNode.value);
        expect(ink.thickness).toBeCloseTo(ref.thicknessNode.value);
        expect([...ink.getUniform("ink")]).toEqual(
          ref.colorNode.value.toArray(),
        );
      },
    });
    expect(paint.children).toHaveLength(0);
    const release = vi.fn();
    ref.renderTarget.addEventListener("dispose", release);
    outline.addEventListener("dispose", release);
    ref.dispose();
    pass.dispose();
    expect(release).toHaveBeenCalledTimes(2);
    expect(ink.disposed).toBe(true);
    expect(pass.renderTarget.disposed).toBe(true);
    expect(paint.material.disposed).toBe(false);
    geometry.dispose();
    toon.material.dispose();
    flat.material.dispose();
    g.dispose();
    paint.material.dispose();
    base.material.dispose();
  });
});

it("scales and floors pass viewport coordinates with r187 and restores full coverage after a resize", () => {
  withObservedMethods(
    { PassNode: "setViewport setResolution getResolution" },
    () => {
      const ref = new T.PassNode(
        T.PassNode.COLOR,
        new T.Scene(),
        new T.PerspectiveCamera(),
      );
      const pass = new PassNode(
        PassNode.COLOR,
        new Scene(),
        new PerspectiveCamera(),
      );
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        expect(ref.setResolution(0.625)).toBe(ref);
        expect(pass.setResolution(0.625)).toBe(pass);
        expect(pass.getResolution()).toBe(ref.getResolution());
      } finally {
        warn.mockRestore();
      }
      const renderer = host();
      const check = (width, height) => {
        pass.setSize(width, height);
        ref.setSize(width, height);
        const viewportValue = ref.renderTarget.viewport;
        const view = vi.fn();
        renderer.backend.state = { viewport: view };
        renderer.backend.updateViewport({
          viewportValue,
          height: ref.renderTarget.height,
        });
        pass.render({
          render(_root, [viewport], _t, target) {
            const { x, y, width: w, height: h, normalized } = viewport;
            expect([target.width, target.height]).toEqual([
              ref.renderTarget.width,
              ref.renderTarget.height,
            ]);
            const sx = normalized ? target.width : 1,
              sy = normalized ? target.height : 1;
            expect(view).toHaveBeenCalledWith(x * sx, y * sy, w * sx, h * sy);
          },
        });
      };
      check(64, 48);
      const rect = new T.Vector4(3, 7, 29, 19);
      ref.setViewport(rect);
      pass.setViewport(rect);
      rect.set(0, 0, 1, 1);
      check(64, 48);
      pass.setResolutionScale(1);
      // A pending scale only takes effect when setSize resizes the target.
      pass.render({
        render: (_root, [view]) =>
          expect([view.x, view.width]).toEqual([1, 18]),
      });
      pass.setResolutionScale(0.625);
      pass.getPreviousTexture();
      ref.setViewport(2, 1, 18, 20);
      pass.setViewport(2, 1, 18, 20);
      check(80, 60);
      expect(() => pass.setViewport(1, 2, 3, NaN)).toThrow(/viewport/);
      check(80, 60);
      ref.setViewport(null);
      pass.setViewport(null);
      check(32, 24);
      pass.setViewport(0, 0, 1, 1);
      const previous = pass.renderTarget;
      expect(() => pass.render({ render: vi.fn() })).toThrow(/pixel/);
      expect(pass.renderTarget).toBe(previous);
      ref.dispose();
      pass.dispose();
    },
  );
});
