import { ShaderFragmentScope, ShaderSubBuilds } from "@fourjs/materials";
import { Node, SubBuildNode } from "three/webgpu";
import { Fn, cache, isolate, subBuild, uv, vec4 } from "three/tsl";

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

export function subBuildColor(builder) {
  const builds = new ShaderSubBuilds(builder);
  const coordinate = builder.uv().swizzle("x").multiply(0.25);
  const base = coordinate.add(
    builder.uniform("cutoff", "float").multiply(0.125),
  );
  const sample = builds.fragment(["warm", "bright"], (layer) => {
    if (layer === "warm") return base.add(0.25);
    if (layer === "bright") return base.add(0.5);
    return base;
  });
  return builder.vec4(
    sample(),
    builds.withLayer("warm", sample),
    builds.withLayer("bright", () => builds.withLayer("warm", sample)),
    1,
  );
}

export function referenceSubBuildColor(cutoff) {
  const names = ["warm", "bright"];
  const sample = Fn((builder) => {
    const base = uv().x.mul(0.25).add(cutoff.mul(0.125));
    const layer = builder.getClosestSubBuild(names);
    if (layer === "warm") return base.add(0.25);
    if (layer === "bright") return base.add(0.5);
    return base;
  }).once(names);
  return vec4(
    sample(),
    subBuild(sample(), "warm"),
    new SubBuildNode(subBuild(sample(), "warm"), "bright"),
    1,
  );
}
