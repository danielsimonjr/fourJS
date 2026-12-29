// USDZ requires the root layer first and 64-byte alignment for each stored part.
export {
  writeModelArchive as packageUsdz,
  type ModelArchiveEntry as UsdzEntry,
} from "@fourjs/assets";
