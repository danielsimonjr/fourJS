import { registerPipelineEventTest } from "../fixtures/pipeline-event-check.js";
import { registerCubeBackgroundTest } from "../fixtures/cube-background-check.js";
import { registerSHLightTest } from "../fixtures/sh-light-check.js";
import { registerPackedShaderTest } from "../fixtures/packed-shader-check.js";
registerCubeBackgroundTest();
registerSHLightTest();
registerPackedShaderTest();
registerPipelineEventTest();
