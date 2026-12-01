import initRhino, { type GeometryBase, type RhinoModule } from "rhino3dm";

/** Writes an OpenNURBS model containing each reference curve family and two placements of one block. */
export async function rhinoSceneFixture(initialized?: RhinoModule) {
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
    const index = defs.add(
      "Symbol",
      "",
      "",
      "",
      [0, 0, 0],
      [diagonal],
      [attributes("Block diagonal")],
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
    return { codec, bytes: Uint8Array.from(doc.toByteArray()).buffer };
  } finally {
    const root = doc as unknown as { delete(): void };
    for (const h of handles.reverse()) root.delete.call(h);
    root.delete();
  }
}
