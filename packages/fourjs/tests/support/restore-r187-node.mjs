import * as T from "three/webgpu";

// NodeLoader.parse assigns the getter-only r187 node.uuid. Use the same
// node factory and deserialize calls, indexing the dependencies by document
// UUID without mutating the identity of each freshly created node.
export function restore(document, textures = {}) {
  const loader = new T.NodeLoader().setNodes(T);
  const records = [...(document.nodes ?? []), document];
  const nodes = Object.fromEntries(
    records.map(({ uuid, type }) => [uuid, loader.createNodeFromType(type)]),
  );
  const meta = { nodes, textures };
  for (const record of records)
    nodes[record.uuid].deserialize({ ...record, meta });
  return nodes[document.uuid];
}
