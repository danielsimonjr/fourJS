---
"fourJS": patch
---

Record USDZ tangent blend-shape offsets as a documented non-goal (#1386). The
pinned three@0.187.0 sources show r187 `examples/jsm/exporters/USDZExporter.js`
writes no blend shapes at all (mesh properties are faceVertexCounts,
faceVertexIndices, normals and points) and `examples/jsm/loaders/usd` defines
no blend-shape tangent token, so no USD attribute is invented: native export
keeps rejecting tangent offsets with its RangeError while position-only and
normal-only targets still export. The decision is recorded in
docs/R187-EXPORTERS.md and the docs/R187-PARITY-STATUS.md asset-interchange
bullet, TODO.md drops the open "tangent morph streams remain unsupported"
wording, and the blend-shape test file gains a source pin on the installed
USDZExporter.js plus the two explicit export round-trips. glTF import and GLB
export already handle morph TANGENT streams and are untouched. Docs and test
coverage only — no package behaviour changed, ledger delta 0.
