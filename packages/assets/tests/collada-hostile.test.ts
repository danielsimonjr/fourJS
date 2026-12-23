import { expect, it } from "vitest";
import {
  createColladaMeshLoader,
  createColladaSceneLoader,
} from "../src/collada-mesh.js";

/** COLLADA documents a few megabytes long that once took minutes to read. */
/** Each case is refused or read in well under this; the old code needed far longer. */
const SOON = 8000;

it(
  "follows a long chain of COLLADA kinematic parameters once for many bindings",
  () => {
    const chain = 30_000,
      bindings = 15_000;
    let xml =
      '<COLLADA xmlns="c"><library_kinematics_models><kinematics_model id="m"><technique_common>' +
      '<joint sid="j"><revolute sid="a"><axis>1 0 0</axis></revolute></joint>' +
      "</technique_common></kinematics_model></library_kinematics_models>" +
      '<library_kinematics_scenes><kinematics_scene id="s">';
    for (let i = 0; i < chain; i++)
      xml += `<newparam sid="p${i}"><SIDREF>s/p${i + 1}</SIDREF></newparam>`;
    xml +=
      `<newparam sid="p${chain}"><SIDREF>m/j/a</SIDREF></newparam>` +
      "</kinematics_scene></library_kinematics_scenes>" +
      '<library_visual_scenes><visual_scene id="v"/></library_visual_scenes>' +
      '<scene><instance_visual_scene url="#v"/><instance_kinematics_scene url="#s">' +
      '<bind_joint_axis target="t"><axis><param>p0</param></axis></bind_joint_axis>'.repeat(
        bindings,
      ) +
      "</instance_kinematics_scene></scene></COLLADA>";
    const { kinematics } = createColladaSceneLoader().parse(xml);
    expect(kinematics!.bindings).toHaveLength(bindings);
    expect(kinematics!.bindings[bindings - 1].joint.id).toBe("m/j/a");
  },
  SOON,
);

it("still refuses a cyclic COLLADA kinematic parameter", () => {
  const xml =
    '<COLLADA xmlns="c"><library_kinematics_scenes><kinematics_scene id="s">' +
    '<newparam sid="a"><SIDREF>s/b</SIDREF></newparam><newparam sid="b"><SIDREF>s/a</SIDREF></newparam>' +
    "</kinematics_scene></library_kinematics_scenes>" +
    '<library_visual_scenes><visual_scene id="v"/></library_visual_scenes>' +
    '<scene><instance_visual_scene url="#v"/><instance_kinematics_scene url="#s">' +
    '<bind_joint_axis target="t"><axis><param>a</param></axis></bind_joint_axis>' +
    "</instance_kinematics_scene></scene></COLLADA>";
  expect(() => createColladaSceneLoader().parse(xml)).toThrow(
    "Cyclic COLLADA kinematic parameter.",
  );
});

it(
  "finds COLLADA sources and vertex groups by ID without searching the mesh",
  () => {
    const n = 20_000;
    const source = (i: number) =>
      `<source id="s${i}"><float_array id="a${i}" count="3">${i} 0 0</float_array><technique_common>` +
      `<accessor source="#a${i}" count="1" stride="3"><param name="X"/><param name="Y"/><param name="Z"/></accessor>` +
      "</technique_common></source>";
    let many = '<COLLADA xmlns="c"><library_geometries><geometry id="g"><mesh>';
    for (let i = 0; i < n; i++) many += source(i);
    many +=
      '<vertices id="v"><input semantic="POSITION" source="#s0"/></vertices>' +
      '<triangles count="1"><input semantic="VERTEX" source="#v" offset="0"/>';
    for (let i = 1; i < n; i++)
      many += `<input semantic="TEXCOORD" set="${i}" source="#s${i}" offset="0"/>`;
    many +=
      "<p>0 0 0</p></triangles></mesh></geometry></library_geometries></COLLADA>";
    const [draw] = createColladaMeshLoader().parse(many);
    expect(draw.attributes.size).toBe(n);
    expect([
      ...draw.attributes.get(`TEXCOORD_${n - 1}`)!.array.subarray(0, 3),
    ]).toEqual([n - 1, 0, 0]);

    let groups =
      '<COLLADA xmlns="c"><library_geometries><geometry id="g"><mesh>' +
      source(7);
    for (let i = 0; i < n; i++)
      groups += `<vertices id="v${i}"><input semantic="POSITION" source="#s7"/></vertices>`;
    groups +=
      `<triangles count="1"><input semantic="VERTEX" source="#g/v${n - 1}" offset="0"/><p>0 0 0</p></triangles>`.repeat(
        n,
      ) + "</mesh></geometry></library_geometries></COLLADA>";
    const draws = createColladaMeshLoader().parse(groups);
    expect(draws).toHaveLength(n);
    expect([...draws[n - 1].attributes.get("POSITION")!.array]).toEqual([
      7, 0, 0, 7, 0, 0, 7, 0, 0,
    ]);
  },
  SOON,
);

it("prefers the first COLLADA source and vertex group that carry an ID", () => {
  const source = (x: number) =>
    `<source id="s"><float_array id="a${x}" count="3">${x} 0 0</float_array><technique_common>` +
    `<accessor source="#a${x}" count="1" stride="3"><param name="X"/><param name="Y"/><param name="Z"/></accessor>` +
    "</technique_common></source>";
  const [draw] = createColladaMeshLoader().parse(
    '<COLLADA xmlns="c"><library_geometries><geometry id="g"><mesh>' +
      source(1) +
      source(2) +
      '<vertices id="v"><input semantic="POSITION" source="#s"/></vertices>' +
      '<vertices id="v"><input semantic="NORMAL" source="#s"/></vertices>' +
      '<triangles count="1"><input semantic="VERTEX" source="#v" offset="0"/><p>0 0 0</p></triangles>' +
      "</mesh></geometry></library_geometries></COLLADA>",
  );
  expect([...draw.attributes.keys()]).toEqual(["POSITION"]);
  expect(draw.attributes.get("POSITION")!.array[0]).toBe(1);
});
