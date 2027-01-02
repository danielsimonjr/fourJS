import type { Page } from "@playwright/test";

/** Retry interrupted local scripts once each, with at most two probe reloads. */
export function navigatePrebuiltProbe(
  page: Page,
  path: string,
  selector: string,
): Promise<void>;
