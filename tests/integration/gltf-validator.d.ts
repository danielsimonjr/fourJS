/** Portion of the Khronos glTF Validator report used by the GLB export integration tests. */
declare module "gltf-validator" {
  export function validateBytes(data: Uint8Array): Promise<{
    readonly issues: {
      readonly numErrors: number;
      readonly numWarnings: number;
      readonly messages: readonly unknown[];
    };
  }>;
}
