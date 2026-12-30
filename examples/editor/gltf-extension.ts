const tags = {
  draco: ["KHR_draco_mesh_compression"],
  meshopt: ["EXT_meshopt_compression", "KHR_meshopt_compression"],
  basis: ["KHR_texture_basisu"],
};
const overlap = Math.max(
  ...Object.values(tags)
    .flat()
    .map((tag) => tag.length),
);

/** Scan only the JSON chunk once and load codecs on demand. */
export async function gltfExtensions(file: File) {
  const header = await file.slice(0, 20).arrayBuffer();
  const view = new DataView(header);
  const binary =
    header.byteLength >= 20 && view.getUint32(0, true) === 0x46546c67;
  const end = Math.min(
    64 * 1024 * 1024,
    file.size,
    binary ? 20 + view.getUint32(12, true) : Infinity,
  );
  const step = 128 * 1024;
  const found = { draco: false, meshopt: false, basis: false };
  for (let i = binary ? 20 : 0; i < end; i += step) {
    const part = await file.slice(i, Math.min(end, i + step + overlap)).text();
    for (const key of Object.keys(tags) as (keyof typeof tags)[]) {
      found[key] ||= tags[key].some((tag) => part.includes(tag));
    }
    if (found.draco && found.meshopt && found.basis) break;
  }
  return found;
}

/** Check whether a dropped glTF or GLB declares Draco-compressed primitives. */
export async function usesDraco(file: File) {
  return (await gltfExtensions(file)).draco;
}
