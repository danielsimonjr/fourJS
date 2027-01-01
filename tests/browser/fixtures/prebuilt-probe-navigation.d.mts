import type { Page } from "@playwright/test";

/** Wait for a prebuilt probe. Retry once if a network change aborts a local script. */
export function navigatePrebuiltProbe(
  page: Page,
  path: string,
  selector: string,
): Promise<void>;
