FROM composer:2.10@sha256:a5f59b9fd2faf31218632be4809dc6491761085e8064c31dc3b84378c48c248b AS composer
FROM node:22.19.0-bookworm-slim@sha256:4a4884e8a44826194dff92ba316264f392056cbe243dcc9fd3551e71cea02b90 AS node
FROM markoshust/magento-php:8.5-fpm-2@sha256:9e546bc61836d0b3a44416875a5a9b0bd3b07272dbaa790a2dcfe65ce3f00a1e
USER root
COPY --from=composer /usr/bin/composer /usr/local/bin/composer
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
    && npx --yes playwright@1.62.1 install --with-deps chromium
RUN git config --system --add safe.directory /module

# The 2.4.9 metapackage requires Predis 2.x, which has no security fix.
# Backport only the Predis 3 requirement for this disposable store.
ADD --checksum=sha256:eaf1a1d602d650cd518f8f3678daefddb517ef70951ee08e929ae9dc3407c2a3 \
    https://mirror.mage-os.org/packages/magento/product-community-edition-2.4.9.zip /tmp/magento-product.zip
RUN unzip /tmp/magento-product.zip composer.json -d /opt/magento-product \
    && composer --working-dir=/opt/magento-product require 'predis/predis:^3.8.1' \
        --no-update --no-plugins --no-scripts --no-interaction \
    && rm /tmp/magento-product.zip
USER app
