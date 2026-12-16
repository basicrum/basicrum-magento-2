const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const UglifyJS = require("uglify-js");

const root = path.resolve(__dirname, "../..");

function sha256(contents) {
  return crypto.createHash("sha256").update(contents).digest("hex");
}

for (const loader of [
  "boomerang-loader-v16",
  "consent-boomerang-loader-v1-16"
]) {
  const source = fs.readFileSync(
    path.join(root, "view/frontend/web/js/loaders", `${loader}.js`),
    "utf8"
  );
  const actual = fs.readFileSync(
    path.join(root, "view/frontend/web/js/loaders", `${loader}.min.js`),
    "utf8"
  );
  const result = UglifyJS.minify(source, {
    compress: false,
    mangle: true,
    output: { comments: /^!/ }
  });

  if (result.error) {
    throw result.error;
  }

  assert.equal(actual, result.code, `${loader}.min.js must be regenerated from source`);

  if (loader === "boomerang-loader-v16") {
    assert.equal(
      sha256(source),
      "be771d0d7a027d421ec368194d6783a426f4dc40fc3505a4952d1d582e9befb6",
      "readable standard loader must match the reviewed Basicrum v16 source"
    );
    assert.equal(
      sha256(actual),
      "272ecbb5a924a61faa7ece12d6a29402ba1c6d452283a265e035a6a9ec40ec89",
      "minified standard loader must match the reviewed Basicrum v16 build"
    );
  }
}

const standardSource = fs.readFileSync(
  path.join(root, "view/frontend/web/js/loaders/boomerang-loader-v16.js"),
  "utf8"
).trim();
const consentSource = fs.readFileSync(
  path.join(root, "view/frontend/web/js/loaders/consent-boomerang-loader-v1-16.js"),
  "utf8"
);
const embedded = consentSource.match(
  /\/\* BEGIN BASICRUM STANDARD LOADER \*\/\n([\s\S]*?)\n    \/\* END BASICRUM STANDARD LOADER \*\//
);
assert.ok(embedded, "consent wrapper must contain the marked standard loader block");
assert.equal(
  embedded[1].trim(),
  standardSource,
  "consent wrapper standard-loader block must remain byte-identical"
);

const boomerang = fs.readFileSync(
  path.join(root, "view/frontend/web/js/boomr/boomerang-1.850.60.cutting-edge.basicrum.2.min.js")
);
assert.equal(
  sha256(boomerang),
  "1061c268e976bbc353a324d12dbf48f97cde80a56b592cc0e02dc7988f79a736",
  "Boomerang artifact must match the reviewed build"
);

console.log("Minified loader checks passed.");
