/**
 * Open a prebuilt probe and reload once if Chromium aborts a local script on a network change.
 * @param {import("@playwright/test").Page} page Playwright page for the probe.
 * @param {string} path Path to the prebuilt probe HTML.
 */
export async function navigatePrebuiltProbe(page, path) {
  const interruptedScripts = [];
  /**
   * Record a script request that Chromium aborted during a network change.
   * @param {import("@playwright/test").Request} request Failed browser request.
   */
  function recordInterruptedScript(request) {
    if (
      request.resourceType() === "script" &&
      request.failure()?.errorText === "net::ERR_NETWORK_CHANGED"
    )
      interruptedScripts.push(request.url());
  }

  page.on("requestfailed", recordInterruptedScript);
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      interruptedScripts.length = 0;
      await page.goto(path);
      const probeRoot = new URL("/__probes/", page.url()).href;
      const interruptedScript = interruptedScripts.find((url) =>
        url.startsWith(probeRoot),
      );
      if (!interruptedScript) return;
      if (attempt === 1)
        throw new Error(
          `net::ERR_NETWORK_CHANGED while loading ${interruptedScript} after one reload`,
        );
      console.warn(
        `Reloading ${path} after net::ERR_NETWORK_CHANGED on ${interruptedScript}`,
      );
    }
  } finally {
    page.off("requestfailed", recordInterruptedScript);
  }
}
