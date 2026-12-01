import { registerInstancingPropertiesTest } from "./fixtures/instancing-properties-check.js";
import { registerSkinningPropertiesTest } from "./fixtures/skinning-properties-check.js";
import { registerMorphPropertiesTest } from "./fixtures/morph-properties-check.js";
import { registerMaterialPropertiesTest } from "./fixtures/material-properties-check.js";
import { registerTextureUploadTest } from "./fixtures/texture-upload-check.js";
registerTextureUploadTest();

registerMaterialPropertiesTest();

registerInstancingPropertiesTest();
registerSkinningPropertiesTest();
registerMorphPropertiesTest();
