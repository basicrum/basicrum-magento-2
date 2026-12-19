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
      "ce8cf0b5d15edb8b51edd854d61090c8491090548f119dc351a495e2cfa3973a",
      "readable standard loader must match the reviewed Basicrum v16 source"
    );
    assert.equal(
      sha256(actual),
      "860aa99d593c4a8e3ee3be6d3ec4d570ce46ca51faec2fc5543b61de7b4d32a3",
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
  path.join(root, "view/frontend/web/js/boomr/boomerang-1.850.60.cutting-edge.basicrum.3.min.js")
);
assert.equal(
  sha256(boomerang),
  "dbe72ee634630302d65c55375bf2b5faf1c3e65e26cd4c5e23f1efeb1f2067bb",
  "Boomerang artifact must match the reviewed build"
);

console.log("Minified loader checks passed.");
