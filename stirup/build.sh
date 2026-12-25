#!/bin/sh
# Makes dist/site (what goes on the web server, with the extension zipped beside it) and dist/demo.html (one self-contained page).
set -e
cd "$(dirname "$0")"
rm -rf dist && mkdir dist && cp -R site dist/site
(cd extension && zip -qr ../dist/site/stirup-extension.zip .)
python3 - <<'PY'
page, demo = open('site/index.html').read(), open('test/demo.js').read()
at = page.index('<script>\n{')
open('dist/demo.html', 'w').write(page[:at] + '<script>\n' + demo + '</script>\n' + page[at:])
PY
echo "built dist/site and dist/demo.html"
