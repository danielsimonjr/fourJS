/**
 * Wait for a prebuilt probe to start. Allow one reload per interrupted local
 * script, up to two reloads when successive loads fail on different chunks.
 * @param {import("@playwright/test").Page} page Playwright page for the probe.
 * @param {string} path Path to the prebuilt probe HTML.
 * @param {string} selector Selector the probe attaches when ready.
 */
export async function navigatePrebuiltProbe(page, path, selector) {
  const retried = new Set();
  for (;;) {
    const interruptedScripts = [];
    const interruption = Promise.withResolvers();
    let probeRoot;

    /**
     * Record a script failure before navigation establishes the probe origin.
     * @param {import("@playwright/test").Request} request Failed browser request.
     */
    function recordInterruptedScript(request) {
      if (
        request.resourceType() !== "script" ||
        request.failure()?.errorText !== "net::ERR_NETWORK_CHANGED"
      )
        return;
      const url = request.url();
      if (probeRoot === undefined) interruptedScripts.push(url);
      else if (url.startsWith(probeRoot)) interruption.resolve(url);
    }

    page.on("requestfailed", recordInterruptedScript);
    try {
      await page.goto(path);
      probeRoot = new URL("/__probes/", page.url()).href;
      const interruptedScript =
        interruptedScripts.find((url) => url.startsWith(probeRoot)) ??
        (await Promise.race([
          interruption.promise,
          page
            .waitForSelector(selector, { state: "attached" })
            .then(() => null),
        ]));
      if (!interruptedScript) return;
      if (retried.has(interruptedScript) || retried.size >= 2)
        throw new Error(
          `net::ERR_NETWORK_CHANGED while loading ${interruptedScript} after ${retried.size} reload(s)`,
        );
      retried.add(interruptedScript);
      console.warn(
        `Reloading ${path} after net::ERR_NETWORK_CHANGED on ${interruptedScript}`,
      );
    } finally {
      page.off("requestfailed", recordInterruptedScript);
    }
  }
}
