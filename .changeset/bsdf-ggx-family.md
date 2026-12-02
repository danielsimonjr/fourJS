---
"@fourjs/materials": minor
"@fourjs/render": minor
"fourJS": patch
---

Expose r187's BSDF family as graph helpers — `BRDF_GGX` with its isotropic and
anisotropic branches, `BRDF_Lambert`, `BRDF_Sheen`, `D_GGX`,
`D_GGX_Anisotropic`, `F_Schlick`, `Schlick_to_F0`, the two Smith visibility
terms, `DFGLUT`, `getGeometryRoughness` and `getRoughness` — and ship r187's
16×16 RG16F DFG table as `GGX_DFG_LUT_HALVES` / `ggxDfgLutBytes()`.
