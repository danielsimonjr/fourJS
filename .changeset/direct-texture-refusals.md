---
"@fourjs/assets": minor
---

Direct texture, legacy block, KTX2 image and block, PVR and JPEG XL loader calls now report untyped decode failures as `FourError` with code `ASSET_LOAD_FAILED`. Check `error.cause` for the original error. Existing typed failures retain their codes.
