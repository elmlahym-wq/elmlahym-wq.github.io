#!/bin/sh
# Collect the public files into a folder: ./deploy-files.sh <out>
# The runtime and the fonts are the same as Saat's, so they are kept once, in the parent folder.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"
cp -R "$here/index.html" "$here/styles.css" "$here/favicon.svg" "$here/site.js" "$here/js" \
  "$here/_headers" "$here"/*.json "$here/.well-known" "$1/"
rm -f "$1/package.json"
cp -R "$here/../runtime" "$here/../fonts" "$1/"
