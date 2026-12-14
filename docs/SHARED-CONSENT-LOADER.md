# Shared consent loader

The [readable Magento 2 wrapper](../view/frontend/web/js/loaders/consent-boomerang-loader-v1-15.js)
is the source for Basicrum on Magento 2, WordPress and Shopify. Each plugin
ships a local copy. A storefront never fetches code from another plugin or
from GitHub.

The platform adapters read consent and call `OPT_IN_BASICRUM_LOADER_WRAPPER()`
or `OPT_OUT_BASICRUM_LOADER_WRAPPER()`. An initial denial keeps the page
eligible for a later grant. After loading starts, withdrawal clears the
configuration, cancels a pending `WaitAfterOnload.timer`, disables Boomerang
and clears measurement cookies. A new grant then requires a new page.
Magento 2 and WordPress expose the timer when configured. Shopify has no
delay setting.

## Updating the shared code

1. Check out `basicrum-magento-2`, `basicrum-wordpress` and `basicrum-shopify`
   as siblings. Use a full Magento Git checkout so the last commit that
   touched the source can be identified. Run `npm ci` in each repository.
2. Edit the readable wrapper here. Keep the marked standard Boomerang snippet
   intact. Run `npm run build:loaders` and `npm test`. Review and commit the
   source and matching minified file before distributing a new revision.
3. From Magento 2, run `npm run sync:consent-loader`, then
   `npm run check:consent-loader`. Append `-- wordpress` or `-- shopify`
   to either command to target a single sibling.
4. Review the consumer diffs. Run `make js-test` and `make unit` in WordPress
   and `npm test` in Shopify. Commit the generated files and pins with their
   respective plugins.

The sync command copies both variants to WordPress, refreshes the Shopify
vendor file and rebuilds the Shopify bootstrap. It records the source commit
and SHA-256 in WordPress's `tools/consent-loader.json` and Shopify's
`vendor/provenance.json`. The check command reads the same files without
writing them. Regular plugin tests check local assets independently. Run the
cross-repository check to catch a plugin still pinned to an older revision.
