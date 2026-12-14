const { test, expect } = require("@playwright/test");
const { execFileSync, spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const { join } = require("node:path");

test.afterEach(({}, info) => {
  fs.rmSync(info.outputPath("plugins"), { recursive: true, force: true });
});

test("sync pins both plugins and the read-only check rejects drift", ({}, info) => {
  // Use disposable siblings so CI needs only this repository.
  const root = info.outputPath("plugins", "basicrum-magento-2");
  const wp = info.outputPath("plugins", "basicrum-wordpress");
  const shop = info.outputPath("plugins", "basicrum-shopify");
  const scripts = join(root, "tests/js");
  const assets = "view/frontend/web/js";
  const name = "consent-boomerang-loader-v1-15";
  const original = `${assets}/loaders/${name}.js`;
  const wpLoaders = join(wp, "plugins/basicrum/assets/js/loaders");
  for (const dir of [scripts, wpLoaders, join(wp, "tools"), join(shop, "tools"), join(shop, "vendor")]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.cpSync(join(__dirname, "../..", assets), join(root, assets), { recursive: true });
  for (const file of ["sync-consent-loader.js", "check-minified.js"]) {
    fs.copyFileSync(join(__dirname, file), join(scripts, file));
  }
  for (const peer of [wp, shop]) fs.writeFileSync(join(peer, "package.json"), "{}");
  const shopPin = join(shop, "vendor/provenance.json");
  fs.writeFileSync(shopPin, JSON.stringify({ boomerangVersion: "keep" }));
  fs.writeFileSync(join(shop, "tools/build.js"), 'console.log("build " + process.argv.slice(2).join(" "));');

  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "--quiet", "--template=");
  git("add", original);
  git("-c", "user.name=Basicrum", "-c", "user.email=test@example.test", "-c", "core.hooksPath=/dev/null",
    "commit", "--quiet", "--no-gpg-sign", "-m", "fixture");
  const sync = (...args) => spawnSync(process.execPath, [join(scripts, "sync-consent-loader.js"), ...args], {
    cwd: root, encoding: "utf8"
  });
  const write = sync("--write");
  expect(write.status, write.stderr).toBe(0);
  const loader = fs.readFileSync(join(root, original));
  const pin = {
    source: `https://github.com/basicrum/basicrum-magento-2/blob/${git("rev-parse", "HEAD")}/${original}`,
    consentLoaderSha256: createHash("sha256").update(loader).digest("hex")
  };
  expect(JSON.parse(fs.readFileSync(join(wp, "tools/consent-loader.json")))).toEqual(pin);
  expect(JSON.parse(fs.readFileSync(shopPin))).toEqual({ boomerangVersion: "keep", ...pin });
  expect(fs.readFileSync(join(shop, "vendor", name + ".js"))).toEqual(loader);
  expect(fs.readFileSync(join(wpLoaders, name + ".js"))).toEqual(loader);
  const minified = join(wpLoaders, name + ".min.js");
  fs.writeFileSync(minified, "stale");
  expect(sync("--check").stderr).toContain("Out of sync");
  expect(fs.readFileSync(minified, "utf8")).toBe("stale");
  expect(sync("--check", "shopify").stdout).toContain("build --check");
  expect(sync("--write", "wordpress").status).toBe(0);
  fs.writeFileSync(shopPin, JSON.stringify({ ...pin, source: "wrong-consent-loader" }, null, 2) + "\n");
  expect(sync("--check", "shopify").stderr).toContain("Out of sync");
  expect(sync("--write", "shopify").status).toBe(0);
  const check = sync("--check");
  expect(check.status, check.stderr).toBe(0);
});
