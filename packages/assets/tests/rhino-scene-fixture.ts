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
    table = doc.objects,
    defs = doc.instanceDefinitions;
  const handles: object[] = [table, defs];
  function own<T extends object>(value: T): T {
    handles.push(value);
    return value;
  }
  function xyz(X: number, Y: number, Z: number) {
    return { X, Y, Z };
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
    const points = [xyz(0, 0, 1), xyz(1, 2, 2), xyz(2, -1, 3), xyz(3, 0, 4)];
    add("Segment", own(new codec.LineCurve(xyz(0, 0, 0), xyz(2, 0, 1))));
    add("Polyline", own(new codec.PolylineCurve(points)));
    const arc = new codec.Arc(xyz(1, 0, 0), xyz(0, 1, 0), xyz(-1, 0, 0));
    add("Arc", own(new codec.ArcCurve(arc)));
    add("Spline", own(codec.Curve.createControlPointCurve(points, 3)));
    add("Degree-one spline", own(codec.NurbsCurve.create(false, 1, points)));
    const composite = own(new codec.PolyCurve());
    const leg = own(new codec.LineCurve(xyz(0, 0, 0), xyz(1, 0, 0)));
    composite.append(leg);
    composite.append(arc);
    add("Composite", composite);
    const diagonal = own(new codec.LineCurve(xyz(0, 0, 0), xyz(1, 1, 0)));
    const members: GeometryBase[] = [diagonal];
    const memberAttributes = [attributes("Block diagonal")];
    if (includeText) {
      const label = own(new codec.TextDot("North 23", xyz(1, 2, 3)));
      label.fontHeight = 18;
      label.fontFace = "monospace";
      const layers = own(doc.layers);
      const style = attributes("Model label");
      style.layerIndex = layers.addLayer("Annotations", {
        r: 0,
        g: 0,
        b: 0,
        a: 255,
      });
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
      xyz(0, 0, 0),
      members,
      memberAttributes,
    );
    const viewed = own(defs.get(index));
    for (const [name, x, z] of [
      ["West", -2, 1],
      ["East", 3, 4],
    ] as const) {
      const xf = codec.Transform.translation(x, 2, z);
      add(name, own(new codec.InstanceReferenceGeometry(viewed.id, xf)));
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
            ? xyz(5, 1, 3)
            : style === styles.WorldPoint
              ? xyz(3, 2, 1)
              : xyz(0, 0, 0);
        light.direction = xyz(0, -1, 0);
        light.diffuse = { r: 128, g: 64, b: 200, a: 255 };
        light.intensity = 2.5;
        if (style === styles.WorldSpot) {
          light.spotAngleRadians = 0.45;
          light.hotSpot = 0.4;
        }
        if (style === styles.WorldRectangular) {
          light.width = xyz(0, 0, -4);
          light.length = xyz(-6, 0, 0);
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
