import initRhino, { type GeometryBase, type RhinoModule } from "rhino3dm";
export { initRhino };

/** Writes an OpenNURBS model containing each reference curve family and two placements of one block. */
export async function rhinoSceneFixture(
  initialized?: RhinoModule,
  includeLights = false,
  includeText = false,
) {
  const codec = initialized ?? (await initRhino());
  const doc = new codec.File3dm(),
    table = doc.objects(),
    defs = doc.instanceDefinitions();
  const handles: object[] = [table, defs];
  function own<T extends object>(value: T): T {
    handles.push(value);
    return value;
  }
  function attributes(name: string) {
    const a = own(new codec.ObjectAttributes());
    a.name = name;
    return a;
  }
  function add(name: string, geometry: GeometryBase) {
    table.add(geometry, attributes(name));
  }
  try {
    const points = [
      [0, 0, 1],
      [1, 2, 2],
      [2, -1, 3],
      [3, 0, 4],
    ];
    add("Segment", own(new codec.LineCurve([0, 0, 0], [2, 0, 1])));
    add("Polyline", own(new codec.PolylineCurve(points)));
    const arc = own(
      codec.Arc.createFromPoints([1, 0, 0], [0, 1, 0], [-1, 0, 0]),
    );
    add("Arc", own(codec.ArcCurve.createFromArc(arc)));
    add("Spline", own(codec.Curve.createControlPointCurve(points, 3)));
    add("Degree-one spline", own(codec.NurbsCurve.create(false, 1, points)));
    const composite = own(new codec.PolyCurve());
    const leg = own(new codec.LineCurve([0, 0, 0], [1, 0, 0]));
    composite.appendCurve(leg);
    composite.appendArc(arc);
    add("Composite", composite);
    const diagonal = own(new codec.LineCurve([0, 0, 0], [1, 1, 0]));
    const members: GeometryBase[] = [diagonal];
    const memberAttributes = [attributes("Block diagonal")];
    if (includeText) {
      const Dot = codec.TextDot as unknown as new (
        text: string,
        point: number[],
      ) => InstanceType<typeof codec.TextDot>;
      const label = own(new Dot("North 23", [1, 2, 3]));
      label.fontHeight = 18;
      label.fontFace = "monospace";
      const layers = own(doc.layers());
      const layer = own(new codec.Layer());
      layer.name = "Annotations";
      const style = attributes("Model label");
      style.layerIndex = layers.add(layer);
      style.colorSource = codec.ObjectColorSource.ColorFromObject;
      style.objectColor = { r: 24, g: 86, b: 138, a: 128 };
      table.add(label, style);
      members.push(label);
      const member = attributes("Block label");
      member.layerIndex = style.layerIndex;
      member.colorSource = style.colorSource;
      member.objectColor = style.objectColor;
      memberAttributes.push(member);
    }
    const index = defs.add(
      "Symbol",
      "",
      "",
      "",
      [0, 0, 0],
      members,
      memberAttributes,
    );
    const viewed = own(defs.get(index));
    // The codec's constructor overload is missing from its own declaration file.
    const Instance = codec.InstanceReference as unknown as new (
      id: string,
      transform: ReturnType<typeof codec.Transform.translationXYZ>,
    ) => InstanceType<typeof codec.InstanceReference>;
    for (const [name, x, z] of [
      ["West", -2, 1],
      ["East", 3, 4],
    ] as const) {
      const xf = own(codec.Transform.translationXYZ(x, 2, z));
      add(name, own(new Instance(viewed.id, xf)));
    }
    if (includeLights) {
      const styles = codec.LightStyle;
      for (const style of [
        styles.WorldPoint,
        styles.WorldDirectional,
        styles.WorldSpot,
        styles.WorldRectangular,
        styles.WorldLinear,
      ]) {
        const light = own(new codec.Light());
        light.lightStyle = style;
        light.location =
          style === styles.WorldRectangular
            ? [5, 1, 3]
            : style === styles.WorldPoint
              ? [3, 2, 1]
              : [0, 0, 0];
        light.direction = [0, -1, 0];
        light.diffuse = { r: 128, g: 64, b: 200, a: 255 };
        light.intensity = 2.5;
        if (style === styles.WorldSpot) {
          light.spotAngleRadians = 0.45;
          light.hotSpot = 0.4;
        }
        if (style === styles.WorldRectangular) {
          light.width = [0, 0, -4];
          light.length = [-6, 0, 0];
        }
        const a = attributes("Light");
        a.castsShadows = style !== styles.WorldPoint;
        table.add(light, a);
      }
    }
    return { codec, bytes: Uint8Array.from(doc.toByteArray()).buffer };
  } finally {
    const root = doc as unknown as { delete(): void };
    for (const h of handles.reverse()) root.delete.call(h);
    root.delete();
  }
}
