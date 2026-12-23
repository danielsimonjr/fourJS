// Shared asymmetric, right-handed Y-up fixture. Times are in seconds.
export const fixture = {
  parent: { name: "Rig", translation: [1, 2, -3], scale: [2, 1, 0.5] },
  targets: ["Arm", "Leg"],
  positions: [-1, -1, 0, 2, -1, 0, 0, 1, 0],
  materials: ["base", "leaf"],
  times: [0, 0.5, 1],
};
