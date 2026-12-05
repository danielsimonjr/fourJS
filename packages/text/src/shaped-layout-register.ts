/** Side-effect entry: wires shaped {@link layoutText} without loading HarfBuzz. */
import { registerShapedLayout } from "./text-layout.js";
import { layoutShaped } from "./text-layout-shaped.js";

registerShapedLayout(layoutShaped);
