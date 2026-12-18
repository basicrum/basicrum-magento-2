const fs = require("node:fs");
const path = require("node:path");
const { test, expect } = require("@playwright/test");

const root = path.resolve(__dirname, "../..");
const shopUrl = "https://shop.example.test/";
const boomerangFile = "boomerang-1.850.60.cutting-edge.basicrum.3.min.js";
const boomerangUrl = `https://shop.test/static/version123/Basicrum_Analytics/js/boomr/${boomerangFile}`;
const standardLoaders = ["boomerang-loader-v16.js", "boomerang-loader-v16.min.js"];
const consentLoaders = ["consent-boomerang-loader-v1-16.js", "consent-boomerang-loader-v1-16.min.js"];
const beaconUrl = "https://collector.example.test/beacon";
const siteId = "550e8400-e29b-41d4-a716-446655440000";
const realBoomerang = fs.readFileSync(
  path.join(root, "view/frontend/web/js/boomr", boomerangFile),
  "utf8"
);

function loaderPath(file) {
  return path.join(root, "view/frontend/web/js/loaders", file);
}

function requestParameters(request) {
  const parameters = new URL(request.url).searchParams;
  if (request.postData) {
    for (const [key, value] of new URLSearchParams(request.postData)) {
      parameters.set(key, value);
    }
  }
  return parameters;
}

async function prepareRealPage(page, options = {}) {
  let releaseDownload;
  let markDownloadStarted;
  let boomerangRequests = 0;
  const beaconRequestData = [];
  const pageUrl = options.pageUrl || shopUrl;
  const resourceUrl = options.resourceUrl;
  const downloadGate = options.holdDownload
    ? new Promise((resolve) => { releaseDownload = resolve; })
    : Promise.resolve();
  const downloadStarted = new Promise((resolve) => { markDownloadStarted = resolve; });

  // Global setup renders the actual Magento footer, including its wait plugin.
  const fixtures = JSON.parse(fs.readFileSync(path.join(root, ".test-results/rendered-footer.json"), "utf8"));
  const fixture = options.fixture || (options.stripQueryString ? "redacted" : "default");
  expect(fixtures[fixture]).toBeTruthy();
  const head = options.beforeBody ? `<script>${fixtures[fixture]}</script>${options.beforeBody}` : "";

  await page.route(`${shopUrl}*`, (route) => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html><head><link rel="icon" href="data:,">${
      resourceUrl ? `<link rel="stylesheet" href="${resourceUrl}">` : ""
    }${head}</head><body></body></html>`
  }));
  if (resourceUrl) {
    await page.route(resourceUrl, (route) => route.fulfill({
      status: 200,
      contentType: "text/css; charset=utf-8",
      body: "body { color: #222; }"
    }));
  }
  await page.route(`${beaconUrl}*`, (route) => {
    beaconRequestData.push({
      url: route.request().url(),
      postData: route.request().postData()
    });
    return route.fulfill({
      status: 204,
      headers: { "access-control-allow-origin": "*" },
      body: ""
    });
  });
  await page.route(boomerangUrl, async (route) => {
    boomerangRequests += 1;
    markDownloadStarted();
    await downloadGate;
    await route.fulfill({
      status: 200,
      contentType: "application/javascript; charset=utf-8",
      body: realBoomerang
    });
  });

  await page.goto(pageUrl, options.referrerUrl ? { referer: options.referrerUrl } : undefined);
  if (!head) {
    await page.addScriptTag({ content: fixtures[fixture] });
  }

  return {
    downloadStarted,
    releaseDownload: () => releaseDownload && releaseDownload(),
    boomerangRequests: () => boomerangRequests,
    beaconRequests: () => beaconRequestData.length,
    beaconRequestData: () => beaconRequestData
  };
}

// Simulate an optimizer moving the scripts to the head on a browser without preload.
function loaderBeforeBody(loader, withdraw = false) {
  const source = fs.readFileSync(loaderPath(loader), "utf8");
  return `<script>Object.defineProperty(HTMLLinkElement.prototype, "relList", { value: null });</script>
    <script>${source}</script>
    <script>
      ${consentLoaders.includes(loader) ? "window.OPT_IN_BASICRUM_LOADER_WRAPPER();" : ""}
      window.earlyLoad = {
        started: window.BOOMR.snippetExecuted,
        hasBody: Boolean(document.body),
        frames: document.querySelectorAll("iframe").length
      };
      ${withdraw ? "window.OPT_OUT_BASICRUM_LOADER_WRAPPER();" : ""}
    </script>`;
}

async function waitForRealBoomerang(page) {
  await expect.poll(
    () => page.evaluate(() => window.BOOMR && window.BOOMR.version)
  ).toBe("1.850.60+basicrum.3");
}

async function pauseWaitClock(page) {
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:00:01Z"));
}

async function waitForRenderedTimer(page) {
  await expect.poll(async () => {
    // Advance deferred Boomerang initialization, without advancing the 1s wait.
    await page.clock.runFor(10);
    return page.evaluate(() => {
      const plugin = window.BOOMR?.plugins?.WaitAfterOnload;
      return Boolean(plugin && plugin.timer !== null && !plugin.complete);
    });
  }).toBe(true);
}

for (const loader of [...standardLoaders, ...consentLoaders]) {
  test(`an early iframe waits for the body without preload: ${loader}`, async ({ page }) => {
    const gate = await prepareRealPage(page, { beforeBody: loaderBeforeBody(loader) });
    expect(await page.evaluate(() => window.earlyLoad)).toEqual({ started: true, hasBody: false, frames: 0 });
    await expect(page.locator("body > iframe#boomr-if")).toHaveCount(1);
    await waitForRealBoomerang(page);
    await expect.poll(() => gate.beaconRequests()).toBe(1);
    expect(gate.boomerangRequests()).toBe(1);
    expect(requestParameters(gate.beaconRequestData()[0]).get("sm")).toBe("i");
  });

  test(`a slow preload falls back to one body iframe after the configured timeout: ${loader}`, async ({ page }) => {
    await pauseWaitClock(page);
    const gate = await prepareRealPage(page, { holdDownload: true });
    await page.evaluate(() => { window.BOOMR_loader_timeout = 50; });
    await page.addScriptTag({ path: loaderPath(loader) });
    if (consentLoaders.includes(loader)) {
      await page.evaluate(() => window.OPT_IN_BASICRUM_LOADER_WRAPPER());
    }
    await gate.downloadStarted;
    await expect(page.locator('head > link[rel="preload"]')).toHaveCount(1);
    await page.clock.runFor(49);
    await expect(page.locator("iframe")).toHaveCount(0);
    await page.clock.runFor(1);
    await expect(page.locator("body > iframe#boomr-if")).toHaveCount(1);
    await page.locator('head > link[rel="preload"]').dispatchEvent("error");
    await expect(page.locator("iframe")).toHaveCount(1);

    gate.releaseDownload();
    await page.clock.resume();
    await waitForRealBoomerang(page);
    await expect.poll(() => gate.beaconRequests()).toBe(1);
    const parameters = requestParameters(gate.beaconRequestData()[0]);
    expect(parameters.get("sv")).toBe("16");
    expect(parameters.get("sm")).toBe("if");
    expect(parameters.get("brum_site_id")).toBe(siteId);
    await expect(page.locator("#boomr-scr-as")).toHaveCount(0);
  });
}

for (const standardLoader of standardLoaders) {
  test(`real Boomerang redacts URLs and emits Magento identity: ${standardLoader}`, async ({ page }) => {
    const secret = "BASICRUM_PRIVATE_QUERY_VALUE_7c0f1e";
    const referrerUrl = `${shopUrl}previous?source=${secret}`;
    const resourceUrl = `https://resource.example.test/private.css?token=${secret}`;
    const gate = await prepareRealPage(page, {
      pageUrl: `${shopUrl}?customer=${secret}&campaign=test`,
      stripQueryString: true,
      referrerUrl,
      resourceUrl
    });

    await page.addScriptTag({ path: loaderPath(standardLoader) });
    await gate.downloadStarted;
    await waitForRealBoomerang(page);
    await expect.poll(() => gate.beaconRequests(), { timeout: 10000 }).toBeGreaterThan(0);

    const request = gate.beaconRequestData()[0];
    const parameters = requestParameters(request);
    expect(parameters.get("v")).toBe("1.850.60+basicrum.3");
    expect(parameters.get("sv")).toBe("16");
    expect(parameters.get("sm")).toBe("p");
    expect(await page.evaluate(() => Object.hasOwn(window, "basicRumInitConfig"))).toBe(false);
    expect(parameters.get("u")).toBe(`${shopUrl}?qs-redacted`);
    expect(parameters.get("p_type")).toBe("Product");
    expect(parameters.get("p_gen")).toBe("mage2");
    expect(parameters.get("brum_site_id")).toBe(siteId);
    expect(parameters.get("r")).toContain("?qs-redacted");
    expect(parameters.get("restiming")).toContain("qs-redacted");
    expect(JSON.stringify(gate.beaconRequestData())).not.toContain(secret);
  });
}

for (const consentLoader of consentLoaders) {
  test.describe(`real Boomerang consent lifecycle: ${consentLoader}`, () => {
    test("withdrawal while waiting for the body cancels iframe loading", async ({ page }) => {
      const gate = await prepareRealPage(page, { beforeBody: loaderBeforeBody(consentLoader, true) });
      expect(await page.evaluate(() => window.basicRumConsentWithdrawn)).toBe(true);
      await expect(page.locator("iframe")).toHaveCount(0);
      expect(gate.boomerangRequests()).toBe(0);
      expect(gate.beaconRequests()).toBe(0);
    });

    test("the rendered wait plugin delays the beacon, then completes", async ({ page }) => {
      await pauseWaitClock(page);
      const gate = await prepareRealPage(page, { fixture: "delayed" });
      await page.addScriptTag({ path: loaderPath(consentLoader) });
      await page.evaluate(() => window.OPT_IN_BASICRUM_LOADER_WRAPPER());
      await gate.downloadStarted;
      await waitForRealBoomerang(page);
      await waitForRenderedTimer(page);
      await page.clock.runFor(500);
      expect(gate.beaconRequests()).toBe(0);
      expect(await page.evaluate(() => window.BOOMR.plugins.WaitAfterOnload.is_complete())).toBe(false);
      await page.clock.runFor(600);
      await expect.poll(() => gate.beaconRequests()).toBe(1);
      expect(await page.evaluate(() => window.BOOMR.plugins.WaitAfterOnload.is_complete())).toBe(true);
      expect(await page.evaluate(() => window.BOOMR.plugins.WaitAfterOnload.timer)).toBe(null);
      expect(requestParameters(gate.beaconRequestData()[0]).get("brum_site_id")).toBe(siteId);
    });

    for (const fixture of ["default", "disabledWait", "zeroWait"]) {
      test(`rendered ${fixture} configuration omits the wait plugin`, async ({ page }) => {
        const gate = await prepareRealPage(page, { fixture });
        expect(await page.evaluate(() => window.BOOMR.plugins?.WaitAfterOnload)).toBeUndefined();
        await page.addScriptTag({ path: loaderPath(consentLoader) });
        await page.evaluate(() => window.OPT_IN_BASICRUM_LOADER_WRAPPER());
        await expect.poll(() => gate.beaconRequests()).toBeGreaterThan(0);
      });
    }

    test("is silent before allow and loads once after repeated allow", async ({ context, page }) => {
      const gate = await prepareRealPage(page);
      await page.evaluate(() => { window.basicRumInitConfig = "store-owned"; });
      await page.addScriptTag({ path: loaderPath(consentLoader) });
      await page.waitForTimeout(300);
      expect(gate.boomerangRequests()).toBe(0);
      expect(gate.beaconRequests()).toBe(0);
      expect(await context.cookies(shopUrl)).toEqual([]);

      await page.evaluate(() => {
        window.OPT_IN_BASICRUM_LOADER_WRAPPER();
        window.OPT_IN_BASICRUM_LOADER_WRAPPER();
      });
      await gate.downloadStarted;
      await waitForRealBoomerang(page);
      await expect.poll(() => gate.beaconRequests(), { timeout: 10000 }).toBeGreaterThan(0);
      expect(gate.boomerangRequests()).toBe(1);
      expect(await page.evaluate(() => window.basicRumInitConfig)).toBe("store-owned");

      const parameters = requestParameters(gate.beaconRequestData()[0]);
      expect(parameters.get("p_gen")).toBe("mage2");
      expect(parameters.get("brum_site_id")).toBe(siteId);
      expect(await context.cookies(shopUrl)).toEqual([
        expect.objectContaining({ name: "RT", secure: true, sameSite: "Strict" })
      ]);
    });

    test("denial before loading remains eligible for a later allow", async ({ page }) => {
      const gate = await prepareRealPage(page);
      await page.addScriptTag({ path: loaderPath(consentLoader) });
      await page.evaluate(() => window.OPT_OUT_BASICRUM_LOADER_WRAPPER());
      expect(gate.boomerangRequests()).toBe(0);
      expect(gate.beaconRequests()).toBe(0);

      await page.evaluate(() => window.OPT_IN_BASICRUM_LOADER_WRAPPER());
      await gate.downloadStarted;
      await waitForRealBoomerang(page);
      await expect.poll(() => gate.beaconRequests(), { timeout: 10000 }).toBeGreaterThan(0);
    });

    test("withdrawal during download leaves the arrived bundle inert", async ({ context, page }) => {
      const gate = await prepareRealPage(page, { holdDownload: true });
      expect(await page.evaluate(() => window.basicrumBoomerangConfig?.beacon_url)).toBe(beaconUrl);
      await page.addScriptTag({ path: loaderPath(consentLoader) });
      await page.evaluate(() => window.OPT_IN_BASICRUM_LOADER_WRAPPER());
      await gate.downloadStarted;
      await page.evaluate(() => window.OPT_OUT_BASICRUM_LOADER_WRAPPER());
      expect(await page.evaluate(() => window.basicrumBoomerangConfig)).toBeNull();
      gate.releaseDownload();
      await waitForRealBoomerang(page);
      await page.waitForTimeout(1000);

      expect(gate.beaconRequests()).toBe(0);
      expect((await context.cookies(shopUrl)).some((cookie) => ["RT", "BA"].includes(cookie.name))).toBe(false);
      expect(await page.evaluate(() => window.basicrumBoomerangConfig)).toBe(null);
      expect(await page.evaluate(() => Object.hasOwn(window, "basicRumInitConfig"))).toBe(false);
    });

    test("withdrawal after initialization cancels the pending page-load beacon", async ({ context, page }) => {
      await pauseWaitClock(page);
      const gate = await prepareRealPage(page, { fixture: "delayed" });
      await page.addScriptTag({ path: loaderPath(consentLoader) });
      await page.evaluate(() => window.OPT_IN_BASICRUM_LOADER_WRAPPER());
      await gate.downloadStarted;
      await waitForRealBoomerang(page);
      await waitForRenderedTimer(page);
      await page.evaluate(() => window.OPT_OUT_BASICRUM_LOADER_WRAPPER());
      expect(await page.evaluate(() => window.BOOMR.plugins.WaitAfterOnload.timer)).toBe(null);
      await page.evaluate(() => window.OPT_IN_BASICRUM_LOADER_WRAPPER());
      await page.clock.runFor(1500);
      expect(await page.evaluate(() => window.BOOMR.plugins.WaitAfterOnload.is_complete())).toBe(false);

      expect(gate.beaconRequests()).toBe(0);
      expect(gate.boomerangRequests()).toBe(1);
      expect((await context.cookies(shopUrl)).some((cookie) => ["RT", "BA"].includes(cookie.name))).toBe(false);
      expect(await page.evaluate(() => window.basicrumBoomerangConfig)).toBe(null);
    });

    test("withdrawal after a beacon disables further sends and blocks same-page re-grant", async ({ context, page }) => {
      const gate = await prepareRealPage(page);
      await page.addScriptTag({ path: loaderPath(consentLoader) });
      await page.evaluate(() => window.OPT_IN_BASICRUM_LOADER_WRAPPER());
      await gate.downloadStarted;
      await waitForRealBoomerang(page);
      await expect.poll(() => gate.beaconRequests(), { timeout: 10000 }).toBeGreaterThan(0);

      await page.evaluate(() => window.OPT_OUT_BASICRUM_LOADER_WRAPPER());
      const countAfterWithdrawal = gate.beaconRequests();
      await page.evaluate(() => {
        window.OPT_IN_BASICRUM_LOADER_WRAPPER();
        window.BOOMR.sendBeacon();
      });
      await page.waitForTimeout(500);

      expect(gate.beaconRequests()).toBe(countAfterWithdrawal);
      expect(gate.boomerangRequests()).toBe(1);
      expect((await context.cookies(shopUrl)).some((cookie) => ["RT", "BA"].includes(cookie.name))).toBe(false);
    });
  });
}
