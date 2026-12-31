import { test } from "@playwright/test";
import { checkComposer } from "./fixtures/compat-composer-check.js";
test("composes a linear frame, smooths edges and applies one display transfer", async ({
  page,
}) => checkComposer(page, false));
