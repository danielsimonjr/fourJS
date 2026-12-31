import { ColorManagement } from "../../color-management.js";

export const DisplayP3ColorSpace = "display-p3";
export const LinearDisplayP3ColorSpace = "display-p3-linear";
export const ExtendedSRGBColorSpace = "extended-srgb";
export const LinearRec2020ColorSpace = "rec2020-linear";

// Retain independent matrices. Calling define() with these descriptors is optional.
const spaces = /* @__PURE__ */ (() => ColorManagement.spaces)();
export const DisplayP3ColorSpaceImpl = spaces[DisplayP3ColorSpace];
export const LinearDisplayP3ColorSpaceImpl = spaces[LinearDisplayP3ColorSpace];
export const ExtendedSRGBColorSpaceImpl = spaces[ExtendedSRGBColorSpace];
export const LinearRec2020ColorSpaceImpl = spaces[LinearRec2020ColorSpace];
