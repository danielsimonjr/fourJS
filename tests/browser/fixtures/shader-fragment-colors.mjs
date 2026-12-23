import { ShaderFragmentScope, ShaderSubBuilds } from "@fourjs/materials";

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
