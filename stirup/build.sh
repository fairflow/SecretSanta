#!/bin/sh
# Makes dist/site (what goes on the web server, with the extension zipped beside it) and dist/demo.html (one self-contained page).
set -e
cd "$(dirname "$0")"
rm -rf dist && mkdir dist && cp -R site dist/site
(cd extension && zip -qr ../dist/site/stirup-extension.zip .)
python3 - <<'PY'
page, demo, grab = (open(f).read() for f in ('site/index.html', 'test/demo.js', 'extension/grab.js'))
tag = '<script src="../extension/grab.js"></script>'
assert tag in page
page = page.replace(tag, '<script>\n' + grab + '</script>')
open('dist/site/index.html', 'w').write(page)
at = page.index('<script>\n{')
open('dist/demo.html', 'w').write(page[:at] + '<script>\n' + demo + '</script>\n' + page[at:])
PY
echo "built dist/site and dist/demo.html"
