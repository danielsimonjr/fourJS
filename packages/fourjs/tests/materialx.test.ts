import { createMaterialXLoader } from "@fourjs/assets";
import { Texture } from "@fourjs/render";
import { expect, it } from "vitest";
import { instantiateMaterialXSurface } from "../src/materialx.js";
import { createMaterialXUnlitGraph } from "../src/materialx-sampled.js";
it("maps coat tint, partial transmission, film and emission to native physical parameters", () => {
  const inputs = new Map(
    Object.entries({
      base_color: [1, 0.5, 0],
      coat: [1],
      coat_color: [0.5, 1, 1],
      transmission: [0.5],
      transmission_color: [0, 0, 1],
      thin_film_thickness: [425],
      emission: [2],
      emission_color: [0, 0.25, 0.5],
      opacity: [0.6, 0.6, 0.6],
    }),
  );
  const m = instantiateMaterialXSurface({
    name: "paint",
    shader: "standard",
    category: "standard_surface",
    inputs,
  });
  expect([...m.baseColor]).toEqual([0.25, 0.25, 0.5, 1]);
  expect([...m.emissive]).toEqual([0, 0.5, 1]);
  expect(m.transmission).toBe(0.5);
  expect(m.thickness).toBe(1);
  expect(m.transparent).toBe(true);
  expect(m.opacity).toBeCloseTo(0.6);
  expect([...m.iridescenceThicknessRange]).toEqual([425, 425]);
  inputs.set("coat", [1, 2]);
  expect(() =>
    instantiateMaterialXSurface({
      name: "bad",
      shader: "standard",
      category: "standard_surface",
      inputs,
    }),
  ).toThrow(/coat/);
});
it("loads and maps OpenPBR units, thin-walled absorption and dielectric coat reflectance", async () => {
  const xml = `<materialx><open_pbr_surface name="glass">
 <input name="transmission_weight" value=".8"/><input name="transmission_depth" value="2"/>
 <input name="geometry_thin_walled" value="true"/><input name="coat_weight" value=".6"/>
 <input name="coat_ior" value="1.5"/><input name="thin_film_weight" value=".3"/>
 <input name="thin_film_thickness" value=".42"/><input name="fuzz_roughness" value=".25"/>
 <input name="transmission_dispersion_scale" value=".9"/><input name="transmission_dispersion_abbe_number" value="60"/>
 </open_pbr_surface><surfacematerial name="Glass"><input name="surfaceshader" nodename="glass"/></surfacematerial></materialx>`;
  const {
    materials: [surface],
  } = await createMaterialXLoader().load(new Response(xml), "glass.mtlx");
  const m = instantiateMaterialXSurface(surface);
  expect(m.clearcoat).toBeCloseTo(0.6);
  expect(m.sheenRoughness).toBeCloseTo(0.125);
  expect(m.dispersion).toBeCloseTo(0.3);
  expect(m.attenuationDistance).toBe(2);
  expect(m.thickness).toBe(0);
  expect([...m.iridescenceThicknessRange]).toEqual([420, 420]);
});
it("keeps glTF mask, blend and opaque behavior distinct and uses metallic defaults", () => {
  for (const mode of [0, 1, 2]) {
    const inputs = new Map(
      Object.entries({
        alpha_mode: [mode],
        alpha: [0.4],
        alpha_cutoff: [0.3],
        attenuation_color: [0.7, 0.6, 0.5],
        emissive: [0, 0.5, 0.75],
        emissive_strength: [2],
      }),
    );
    const m = instantiateMaterialXSurface({
      name: "paint",
      shader: "gltf",
      category: "gltf_pbr",
      inputs,
    });
    expect(m.metalness).toBe(1);
    expect(m.roughness).toBe(1);
    expect(m.baseColor[3]).toBeCloseTo(mode === 0 ? 1 : 0.4);
    expect(m.alphaCutoff).toBe(mode === 1 ? 0.3 : null);
    expect(m.transparent).toBe(mode === 2);
    expect(m.attenuationDistance).toBe(1);
    expect([...m.emissive]).toEqual([0, 1, 1.5]);
  }
});
it("resolves a named image graph to a native texture, constant tint and secondary UV stream", async () => {
  const xml = `<materialx fileprefix="maps/"><nodegraph name="NG" fileprefix="coat/">
 <texcoord name="uv"><input name="index" value="1"/></texcoord><image name="paint" type="color3" colorspace="srgb_texture">
 <input name="file" type="filename" value="red.png"/><input name="texcoord" nodename="uv"/></image>
 <multiply name="tinted"><input name="in1" nodename="paint"/><input name="in2" value=".2,.4,.6"/></multiply>
 <output name="out" nodename="tinted"/></nodegraph>
 <standard_surface name="shader"><input name="base_color" nodegraph="NG" output="out"/></standard_surface>
 <surfacematerial name="mat"><input name="surfaceshader" nodename="shader"/></surfacematerial></materialx>`;
  const loader = createMaterialXLoader();
  const load = (text: string) =>
    loader.load(new Response(text), "https://example.test/models/surface.mtlx");
  const {
    materials: [surface],
  } = await load(xml);
  const image = surface.images!.get("base_color");
  expect(image).toEqual({
    url: "https://example.test/models/maps/coat/red.png",
    colorSpace: "srgb_texture",
    texCoord: 1,
  });
  const tex = new Texture({ width: 1, height: 1 });
  const material = instantiateMaterialXSurface(surface, (descriptor, slot) => {
    expect(descriptor).toEqual(image);
    expect(slot).toBe("map");
    return tex;
  });
  if (material.kind !== "standard")
    throw new Error("Expected a standard material for a simple image tint.");
  expect(material.map).toBe(tex);
  expect([...material.baseColor].slice(0, 3)).toEqual([0.2, 0.4, 0.6]);
  expect(material.textureTransformRows?.[3]).toBe(1);
  for (const bad of [
    xml.replace('value="1"', 'value="2"'),
    xml.replace('value="red.png"', 'value=""'),
  ])
    await expect(load(bad)).rejects.toThrow();
  const arithmetic = (
    await load(xml.replace("<multiply", "<add").replace("</multiply", "</add"))
  ).materials[0];
  expect(() => instantiateMaterialXSurface(arithmetic, () => tex)).toThrow(
    /unlit/,
  );
  material.dispose();
  tex.dispose();
});
it("premultiplies MaterialX unlit emission independently from transmitted background alpha", async () => {
  const doc = `<materialx><surface_unlit name="u"><input name="opacity" value=".5"/><input name="emission" value="2"/><input name="emission_color" value=".25,.5,.75"/><input name="transmission" value=".75"/><input name="transmission_color" value="1,0,0"/></surface_unlit><surfacematerial name="m"><input name="surfaceshader" nodename="u"/></surfacematerial></materialx>`;
  const {
    materials: [surface],
  } = await createMaterialXLoader().load(new Response(doc), "m.mtlx");
  const material = instantiateMaterialXSurface(surface);
  expect(material.unlit).toBe(true);
  expect(material.transparent).toBe(true);
  expect(material.blendMode).toBe("premultiplied");
  expect(material.baseColor).toEqual([0.25, 0.5, 0.75, 0.375]);
});

it("builds validated per-fragment graph operations with shared samplers and independent UV sets", async () => {
  const texture = new Texture({ width: 2, height: 1 });
  const images =
    '<texcoord name="uvB" type="vector2"><input name="index" type="integer" value="1"/></texcoord>' +
    '<image name="a" type="color3"><input name="file" value="a.png"/></image><image name="b" type="color3"><input name="file" value="b.png"/><input name="texcoord" nodename="uvB"/></image>';
  const link = (name: string, node: string, output = "") =>
    `<input name="${name}" nodename="${node}"${output ? ' output="' + output + '"' : ""}/>`;
  const scalar = '<input name="in2" value=".5"/>';
  async function surface(nodes: string, input: string) {
    const xml =
      "<materialx>" +
      images +
      nodes +
      '<surface_unlit name="shader">' +
      input +
      '</surface_unlit><surfacematerial name="m"><input name="surfaceshader" nodename="shader"/></surfacematerial></materialx>';
    return (await createMaterialXLoader().load(new Response(xml), "model.mtlx"))
      .materials[0];
  }
  try {
    for (const [name, ports, output] of [
      ...[
        "add",
        "subtract",
        "multiply",
        "divide",
        "min",
        "max",
        "power",
        "modulo",
        "crossproduct",
      ].map((op) => [
        op,
        link("in1", "a") + link("in2", "b"),
        "emission_color",
      ]),
      ["dotproduct", link("in1", "a") + link("in2", "b"), "emission"],
      ["distance", link("in1", "a"), "emission"],
      ["magnitude", link("in", "a"), "emission"],
      ["normalize", link("in", "a"), "emission_color"],
      ["rotate3d", link("in", "a"), "emission_color"],
      ["rotate3d", link("in", "a") + link("axis", "b"), "emission_color"],
      ["invert", link("in", "a") + link("amount", "b"), "emission_color"],
      [
        "mix",
        link("fg", "a") + link("bg", "b") + link("mix", "a"),
        "emission_color",
      ],
      ["add", link("in1", "a") + scalar, "emission_color"],
    ]) {
      const src = await surface(
        `<${name} name="op">${ports}</${name}>`,
        link(output, "op"),
      );
      const binding = src.expressions?.get(output);
      expect(binding).toMatchObject({ kind: "math", operator: name });
      const seen: number[] = [];
      const result = instantiateMaterialXSurface(src, (image) => {
        seen.push(image.texCoord);
        return texture;
      });
      try {
        if (result.kind !== "node")
          throw new Error("Expected a sampled node material");
        expect(
          result.graph.nodes.filter((n) => n.kind === "texture"),
        ).toHaveLength(ports.includes('nodename="b"') ? 2 : 1);
        expect(seen.sort((a, b) => a - b)).toEqual(
          ports.includes('nodename="b"') ? [0, 1] : [0],
        );
      } finally {
        result.dispose();
      }
    }
    const split =
      '<separate3 name="channels" type="multioutput">' +
      link("in", "a") +
      "</separate3>";
    const pack =
      '<combine2 name="pack" type="vector2">' +
      link("in1", "channels", "outb") +
      link("in2", "a", "outg") +
      "</combine2>";
    const index =
      '<extract name="index" type="float">' +
      link("in", "pack") +
      '<input name="index" value="1"/></extract>';
    const src = await surface(split + pack + index, link("opacity", "index"));
    expect(() => instantiateMaterialXSurface(src)).toThrow(/image resolver/);
    expect(() => instantiateMaterialXSurface(src, () => null)).toThrow(
      /Missing MaterialX image/,
    );
    const result = instantiateMaterialXSurface(src, () => texture);
    try {
      if (result.kind !== "node")
        throw new Error("Expected a sampled node material");
      expect(result.transparent).toBe(true);
      expect(
        result.graph.nodes.filter((n) => n.kind === "texture"),
      ).toHaveLength(1);
    } finally {
      result.dispose();
    }
    await expect(
      surface(
        '<extract name="bad">' +
          link("in", "a") +
          link("index", "a", "outr") +
          "</extract>",
        link("opacity", "bad"),
      ),
    ).rejects.toThrow(/constant index/);
  } finally {
    texture.dispose();
  }
});

it("binds scaled green roughness and blue metalness to the authored physical texture", async () => {
  const texture = new Texture({ width: 2, height: 1 });
  async function read(
    category: string,
    split = "split",
    channel = "outz",
    metalOp = "multiply",
  ) {
    const rough = category === "gltf_pbr" ? "roughness" : "specular_roughness";
    const metal =
      category === "gltf_pbr"
        ? "metallic"
        : category === "standard_surface"
          ? "metalness"
          : "base_metalness";
    const xml = `<materialx><texcoord name="uv" type="vector2"><input name="index" value="1"/></texcoord>
      <image name="image" type="vector3"><input name="file" value="mr.png"/><input name="texcoord" nodename="uv"/></image>
      <image name="other" type="vector3"><input name="file" value="other.png"/></image>
      <separate3 name="split" type="multioutput"><input name="in" type="vector3" nodename="image"/></separate3>
      <separate3 name="second" type="multioutput"><input name="in" type="vector3" nodename="other"/></separate3>
      <multiply name="rough" type="float"><input name="in1" value=".5"/><input name="in2" nodename="split" output="outy"/></multiply>
      <${metalOp} name="metal" type="float"><input name="in1" nodename="${split}" output="${channel}"/><input name="in2" value=".75"/></${metalOp}>
      <${category} name="p"><input name="${rough}" nodename="rough"/><input name="${metal}" nodename="metal"/></${category}>
      <surfacematerial name="m"><input name="surfaceshader" nodename="p"/></surfacematerial></materialx>`;
    return (
      await createMaterialXLoader().load(new Response(xml), "swatch.mtlx")
    ).materials[0];
  }
  try {
    for (const category of [
      "gltf_pbr",
      "standard_surface",
      "open_pbr_surface",
    ]) {
      const surface = await read(category);
      const resolved: string[] = [];
      const material = instantiateMaterialXSurface(surface, (image, slot) => {
        resolved.push(image.url, slot);
        return texture;
      });
      try {
        if (material.kind !== "standard")
          throw new Error("Expected physical shading");
        expect(resolved).toEqual(["mr.png", "metalRoughnessMap"]);
        expect(material.metalRoughnessMap).toBe(texture);
        expect(material.roughness).toBe(0.5);
        expect(material.metalness).toBe(0.75);
        expect(() => instantiateMaterialXSurface(surface)).toThrow(
          /Missing MaterialX image/,
        );
      } finally {
        material.dispose();
      }
    }
    const separate = await read("gltf_pbr", "second");
    const slots: string[] = [];
    const split = instantiateMaterialXSurface(separate, (_, slot) => {
      slots.push(slot);
      return texture;
    });
    try {
      expect(slots).toEqual(["roughnessMap", "metalnessMap"]);
      if (split.kind !== "standard")
        throw new Error("Expected physical shading");
      expect(split.roughnessMap).toBe(texture);
      expect(split.metalnessMap).toBe(texture);
      expect(split.textureTransformRows?.[11]).toBe(1);
      expect(split.textureTransformRows?.[163]).toBe(0);
    } finally {
      split.dispose();
    }
    for (const surface of [
      await read("gltf_pbr", "split", "outx"),
      await read("gltf_pbr", "split", "outz", "add"),
    ])
      expect(() => instantiateMaterialXSurface(surface, () => texture)).toThrow(
        /Unsupported sampled/,
      );
  } finally {
    texture.dispose();
  }
});

it("retains secondary UV placement and procedural shading in an image-free unlit surface", async () => {
  const document = `<materialx>
    <texcoord name="uvB" type="vector2"><input name="index" type="integer" value="1"/></texcoord>
    <place2d name="placed" type="vector2"><input name="texcoord" nodename="uvB"/></place2d>
    <ramp4 name="tint" type="color3"><input name="texcoord" nodename="placed"/>
      <input name="valuetl" type="color3" value="1,0,0"/>
      <input name="valuebr" type="color3" value="0,0,1"/></ramp4>
    <splittb name="coverage" type="float"><input name="valuet" type="float" value="1"/></splittb>
    <surface_unlit name="ink"><input name="emission_color" nodename="tint"/>
      <input name="opacity" nodename="coverage"/></surface_unlit>
    <surfacematerial name="paint"><input name="surfaceshader" nodename="ink"/></surfacematerial>
    </materialx>`;
  const { materials } = await createMaterialXLoader().load(
    new Response(document),
    "paint.mtlx",
  );
  const material = createMaterialXUnlitGraph(materials[0]);
  try {
    expect(material.kind).toBe("node");
    expect(material.reflection.textures).toHaveLength(0);
    expect(material.graph.nodes).toContainEqual({
      kind: "attribute",
      name: "uv1",
    });
    expect(material.graph.nodes).toContainEqual({
      kind: "attribute",
      name: "uv",
    });
  } finally {
    material.dispose();
  }
});

it("broadcasts a sampled color3FA scalar power into a color surface", async () => {
  const xml = `<materialx version="1.39"><image name="sample" type="color3"><input name="file" type="filename" value="patch.png"/></image><safepower name="gray" type="color3" nodedef="ND_safepower_color3FA"><input name="in1" nodename="sample" type="color3"/><input name="in2" type="float" value=".5"/></safepower><surface_unlit name="ink" type="surfaceshader"><input name="emission_color" nodename="gray" type="color3"/></surface_unlit><surfacematerial name="m" type="material"><input name="surfaceshader" nodename="ink" type="surfaceshader"/></surfacematerial></materialx>`;
  const { materials } = await createMaterialXLoader().load(
    new Response(xml),
    "patch.mtlx",
  );
  const tex = new Texture({
    width: 1,
    height: 1,
    data: new Uint8Array([64, 128, 220, 255]),
  });
  try {
    const material = createMaterialXUnlitGraph(materials[0], () => tex);
    try {
      expect(material.reflection.textures).toHaveLength(1);
    } finally {
      material.dispose();
    }
  } finally {
    tex.dispose();
  }
});

it("refuses malformed sampled factor graphs on every physical family", async () => {
  const texture = new Texture({ width: 2, height: 1 });
  const families = [
    ["gltf_pbr", "roughness", "metallic"],
    ["standard_surface", "specular_roughness", "metalness"],
    ["open_pbr_surface", "specular_roughness", "base_metalness"],
  ] as const;
  const metalNode =
    '<multiply name="metal" type="float"><input name="in1" nodename="sb" output="outz"/><input name="in2" value=".75"/></multiply>';
  const document = (
    category: string,
    rough: string,
    metal: string,
    roughNode: string,
    imageA?: string,
  ) => {
    const image =
      imageA ??
      '<image name="a" type="color3"><input name="file" value="a.png"/></image>';
    return (
      `<materialx>${image}<image name="b" type="color3"><input name="file" value="b.png"/></image>` +
      `<separate3 name="sa" type="multioutput"><input name="in" nodename="a"/></separate3>` +
      `<separate3 name="sb" type="multioutput"><input name="in" nodename="b"/></separate3>` +
      roughNode +
      metalNode +
      `<${category} name="ink" type="surfaceshader"><input name="base_color" value=".8,.7,.6"/><input name="${rough}" nodename="rough"/><input name="${metal}" nodename="metal"/></${category}>` +
      `<surfacematerial name="swatch" type="material"><input name="surfaceshader" nodename="ink"/></surfacematerial></materialx>`
    );
  };
  const wellFormedRough =
    '<multiply name="rough" type="float"><input name="in1" nodename="sa" output="outy"/><input name="in2" value=".5"/></multiply>';
  const malformedRough: Record<string, string> = {
    "reads the red lane":
      '<multiply name="rough" type="float"><input name="in1" nodename="sa" output="outx"/><input name="in2" value=".5"/></multiply>',
    "divides by the factor":
      '<divide name="rough" type="float"><input name="in1" nodename="sa" output="outy"/><input name="in2" value=".5"/></divide>',
    "mixes the texel with a constant":
      '<mix name="rough" type="float"><input name="bg" nodename="sa" output="outy"/><input name="fg" value=".25"/><input name="mix" value=".5"/></mix>',
    "adds a constant":
      '<add name="rough" type="float"><input name="in1" nodename="sa" output="outy"/><input name="in2" value=".1"/></add>',
  };
  try {
    for (const [category, rough, metal] of families) {
      const good = await createMaterialXLoader().load(
        new Response(document(category, rough, metal, wellFormedRough)),
        "good.mtlx",
      );
      const bound = instantiateMaterialXSurface(
        good.materials[0],
        () => texture,
      );
      try {
        expect(bound.kind, `${category} well-formed control`).toBe("standard");
      } finally {
        bound.dispose();
      }
      for (const [name, roughNode] of Object.entries(malformedRough)) {
        const bad = await createMaterialXLoader().load(
          new Response(document(category, rough, metal, roughNode)),
          "bad.mtlx",
        );
        expect(
          () => instantiateMaterialXSurface(bad.materials[0], () => texture),
          `${category} ${name}`,
        ).toThrow(/Unsupported sampled/);
      }
    }
    // A per-fragment transform of the sampled texel is refused, not silently
    // flattened into a factor map.
    const placed = await createMaterialXLoader().load(
      new Response(
        document(
          "gltf_pbr",
          "roughness",
          "metallic",
          wellFormedRough,
          '<texcoord name="t1" type="vector2"><input name="index" value="1"/></texcoord>' +
            '<place2d name="p" type="vector2"><input name="texcoord" nodename="t1"/></place2d>' +
            '<image name="a" type="color3"><input name="file" value="a.png"/><input name="texcoord" nodename="p"/></image>',
        ),
      ),
      "placed.mtlx",
    );
    expect(() =>
      instantiateMaterialXSurface(placed.materials[0], () => texture),
    ).toThrow(/Unsupported sampled/);
  } finally {
    texture.dispose();
  }
});
