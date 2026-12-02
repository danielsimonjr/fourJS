import { NodeMaterialBuilder, materialXWorley } from "@fourjs/materials";
import { withNoiseTargets } from "./materialx-noise-targets.mjs";
import * as T from "three/webgpu";
import {
  mx_worley_noise_float_2d,
  mx_worley_noise_float_3d,
  mx_worley_noise_float,
  mx_worley_noise_vec2,
  mx_worley_noise_vec3,
  mx_worley_noise_vec3_style,
  uniform,
  vec4,
} from "three/tsl";

import { worleyReference as software } from "./materialx-noise-reference.mjs";

const exportsToCheck = [
  {
    name: "mx_worley_noise_float_2d",
    fn: mx_worley_noise_float_2d,
    width: 1,
    dims: [2],
  },
  {
    name: "mx_worley_noise_float_3d",
    fn: mx_worley_noise_float_3d,
    width: 1,
    dims: [3],
    pad: true,
  },
  {
    name: "mx_worley_noise_float",
    fn: mx_worley_noise_float,
    width: 1,
    dims: [2, 3],
    pad: true,
  },
  {
    name: "mx_worley_noise_vec2",
    fn: mx_worley_noise_vec2,
    width: 2,
    dims: [2, 3],
  },
  {
    name: "mx_worley_noise_vec3",
    fn: mx_worley_noise_vec3,
    width: 3,
    dims: [2, 3],
  },
  {
    name: "mx_worley_noise_vec3_style",
    fn: mx_worley_noise_vec3_style,
    width: 3,
    dims: [2, 3],
    styled: true,
  },
];
const samples = [
  [[0.125, 0.69, 0.25], 1, 0, 0],
  [[-3.7, 5.25, -2.6], 1, 1, 0],
  [[2.47, -0.02, 6.99], 1.6, 0, 1],
  [[-2.87, -4.81, 1.12], 1, 0, 2],
  [[-2.87, -4.81, 1.12], 1, 0, 3],
  [[5.75, -1.8, 3.4], -0.65, 1, 2],
  [[-4, 2, 0], 0, 1, 3],
  [[-1.0001, -0.9999, 0.05], 0, 0, 0],
];
const rgba = (v) =>
  v.length === 1
    ? [v[0], v[0], v[0], 1]
    : v.length === 2
      ? [...v, 0, 1]
      : [...v, 1];

window.materialXWorleyProbe = async (gpu) =>
  withNoiseTargets(gpu, async (render) => {
    const rows = [];
    for (const { name, fn, width, dims, pad, styled } of exportsToCheck)
      for (const dimension of [0, ...dims]) {
        const defaults = dimension === 0,
          planar = (dimension || 2) === 2 && !pad;
        const b = new NodeMaterialBuilder();
        const p = defaults
          ? b.uv()
          : b.uniform("point", dimension === 3 ? "vec3" : "vec2");
        const opts = defaults ? null : b.uniform("options", "vec3");
        const coords = !planar && (dimension || 2) === 2 ? b.vec3(p, 0) : p;
        const selection = { channels: width };
        if (opts) {
          selection.jitter = opts.swizzle("x");
          if (width === 1 || styled) selection.style = opts.swizzle("y");
          if (width === 3) selection.metric = opts.swizzle("z");
        } else if (styled) selection.metric = 0;
        const n = materialXWorley(b, coords, selection);
        b.output.color =
          width === 1
            ? b.vec4(n, n, n, 1)
            : width === 2
              ? b.vec4(n, 0, 1)
              : b.vec4(n, 1);
        const material = b.build(),
          rm = new T.MeshBasicNodeMaterial(),
          rp = uniform(dimension === 3 ? new T.Vector3() : new T.Vector2()),
          controls = uniform(new T.Vector3());
        let result;
        if (defaults) result = fn();
        else if (styled) result = fn(rp, controls.x, controls.y, controls.z);
        else if (width === 3) result = fn(rp, controls.x, controls.z);
        else if (width === 2) result = fn(rp, controls.x);
        else result = fn(rp, controls.x, controls.y);
        rm.fragmentNode =
          width === 1
            ? vec4(result, result, result, 1)
            : width === 2
              ? vec4(result, 0, 1)
              : vec4(result, 1);
        await render(material, rm, async (draw) => {
          for (const [xyz, jitter, style, metric] of defaults
            ? [[[0.5, 0.5, 0], 1, 0, styled || width === 1 ? 0 : 1]]
            : samples) {
            const input = xyz.slice(0, dimension || 2),
              pos = planar ? input : input.length === 2 ? [...input, 0] : input;
            if (!defaults) {
              material.setUniform("point", input);
              material.setUniform("options", [jitter, style, metric]);
              rp.value.fromArray(input);
              controls.value.set(jitter, style, metric);
            }
            const expected = rgba(
              software(
                pos.map(Math.fround),
                jitter,
                width === 1 || styled ? style : 0,
                width === 1 ? 0 : width === 2 ? 1 : metric,
                width,
              ),
            );
            rows.push({
              name,
              dimension,
              xyz,
              jitter,
              style,
              metric,
              expected,
              ...(await draw()),
            });
          }
        });
      }
    return rows;
  });
document.body.dataset.materialxWorley = "ready";
