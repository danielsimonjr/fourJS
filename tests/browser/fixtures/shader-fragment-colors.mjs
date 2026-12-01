import { ShaderFragmentScope } from "@fourjs/materials";
import { Node } from "three/webgpu";
import { cache, isolate, uv, vec4 } from "three/tsl";

export function scopedColor(builder) {
  let constructions = 0;
  const channel = ({ builder: graph }) =>
    graph
      .uv()
      .swizzle("x")
      .multiply(0.5)
      .add(graph.uniform("cutoff", "float").multiply(0.25))
      .add(constructions++ * 0.25);
  const root = new ShaderFragmentScope(builder);
  return builder.vec4(
    root.resolve(channel),
    root.isolate().resolve(channel),
    root.isolate(false).resolve(channel),
    1,
  );
}

export function referenceScopedColor(cutoff) {
  let constructions = 0;
  class Sample extends Node {
    setup() {
      return uv()
        .x.mul(0.5)
        .add(cutoff.mul(0.25))
        .add(constructions++ * 0.25);
    }
  }
  const sample = new Sample("float");
  return vec4(sample, isolate(sample), cache(sample, false), 1);
}
