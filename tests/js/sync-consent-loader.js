// Maintainer tool only. Each plugin ships its own local copy.
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const loaderDir = "view/frontend/web/js/loaders";
const basename = "consent-boomerang-loader-v1-15";
const sourcePath = `${loaderDir}/${basename}.js`;
const peers = {
  wordpress: {
    directory: "plugins/basicrum/assets/js/loaders",
    pin: "tools/consent-loader.json"
  },
  shopify: {
    directory: "vendor",
    pin: "vendor/provenance.json"
  }
};
const [mode, ...args] = process.argv.slice(2);
const targets = args.length ? args : Object.keys(peers);
if (!["--write", "--check"].includes(mode) || targets.some((name) => !Object.hasOwn(peers, name))) {
  throw new Error("Usage: node tests/js/sync-consent-loader.js --check|--write [wordpress] [shopify]");
}

// Verify the checked-in minified twin before distributing either file.
require("./check-minified");
const loader = fs.readFileSync(path.join(root, sourcePath));
const digest = createHash("sha256").update(loader).digest("hex");
const revision = execFileSync("git", ["log", "-1", "--format=%H", "--", sourcePath], {
  cwd: root, encoding: "utf8"
}).trim();
if (!loader.equals(execFileSync("git", ["show", `${revision}:${sourcePath}`], { cwd: root }))) {
  throw new Error("The loader differs from its Git revision. Commit the reviewed source before pinning it.");
}
const source = `https://github.com/basicrum/basicrum-magento-2/blob/${revision}/${sourcePath}`;

// Check the selected destinations before writing to either repository.
const destinations = targets.map((name) => {
  const peer = path.resolve(root, "..", "basicrum-" + name);
  const directory = path.join(peer, peers[name].directory);
  const pinFile = path.join(peer, peers[name].pin);
  if (!fs.existsSync(directory) || !fs.existsSync(path.join(peer, "package.json"))) {
    throw new Error(`Missing checkout: ${peer}. Select a single sibling with -- wordpress or -- shopify.`);
  }
  const manifest = name === "shopify" ? JSON.parse(fs.readFileSync(pinFile, "utf8")) : {};
  const updated = { ...manifest, source, consentLoaderSha256: digest };
  return { name, peer, directory, pinFile, pin: Buffer.from(JSON.stringify(updated, null, 2) + "\n") };
});

function sync(filename, expected) {
  if (fs.existsSync(filename) && fs.readFileSync(filename).equals(expected)) return;
  if (mode === "--check") {
    throw new Error(`Out of sync: ${filename}. Run npm run sync:consent-loader in basicrum-magento-2.`);
  }
  fs.writeFileSync(filename, expected);
}

for (const { name, peer, directory, pinFile, pin } of destinations) {
  sync(path.join(directory, `${basename}.js`), loader);
  sync(pinFile, pin);
  if (name === "wordpress") {
    const minified = `${basename}.min.js`;
    sync(path.join(directory, minified), fs.readFileSync(path.join(root, loaderDir, minified)));
  } else {
    const flags = mode === "--check" ? ["--check"] : [];
    execFileSync(process.execPath, ["tools/build.js", ...flags], { cwd: peer, stdio: "inherit" });
  }
  console.log(`${name} matches the Magento consent loader at ${revision} (${digest}).`);
}
