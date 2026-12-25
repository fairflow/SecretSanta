# Stir-up Sunday

A family Christmas list and draw, in place of Elfster. Everyone has **one** list. You can't make a second, and you can't
write on anyone else's, so nobody's wishes end up in the wrong place.

Stir-up Sunday is the last Sunday before Advent, when the pudding is made and everyone stirs it and makes a wish. Here,
stirring says "my list is ready", and an empty list can't be stirred. When all have stirred, the administrator draws the
names. Each person also finds a pudding charm (sixpence, thimble, wishbone...) with a small suggestion for the giving.

## What is here

| Path | What it is |
|---|---|
| `site/index.html` | The whole page |
| `site/api.php` | The whole server: the rules, logins, the draw, email. No database: one JSON file |
| `extension/grab.js` | Reads the name, picture and price from a shop's page, for the extension and the bookmark button |
| `extension/` | "Wish for this" for Chrome, Edge, Comet and Brave; the same files convert for Safari |
| `test/demo.js` | Stands in for the server in the demo page, with a made-up family |
| `test/run.mjs`, `test/browser.mjs` | The rules, checked on both server and demo; then the page and extension in a browser |
| `build.sh`, `deploy.py` | Make `dist/`; put it on the web host |

## Who can see what

- Your list: everyone. Only you can change it.
- Whether a wish is taken: everyone except the person who wished for it. If they delete it afterwards, whoever took it still sees it.
- Comments: hidden from the person whose wish it is, unless the writer ticks "let them see it too".
- Who you drew: you. The page never shows the administrator the draw, but they can set anyone's password and could log in as them,
  and whoever runs the web host can read the file.

## The administrator

Adds and removes people, sets passwords, emails people (their login, or a message), keeps pairs apart, draws the names, and has a
summary of who has wished, stirred and visited. Locked out? On the host: `php fairflow.co.uk/stirup/api.php password NAME`.

## Running it

    ./build.sh
    STIRUP_DATA=/tmp/pudding php site/api.php create "Christmas 2027" Robin robin@example.com    # prints a password
    STIRUP_DATA=/tmp/pudding php -S localhost:8000 -t dist/site                                  # email goes to mail.log

    node test/run.mjs && node test/browser.mjs      # the second needs Playwright

To put it on the web, see `deploy.py`. The lists are kept in `~/stirup-data`, outside the public folder, with a dated copy from
before each day's first change.

## The draw

As in `../streamlit_app.py`, a derangement. This one shuffles and retries until nobody has themselves or someone they are kept
apart from, so every permitted draw is equally likely. If the pairs are so tight that 5,000 shuffles fail, it searches for a matching,
which finds a draw whenever one exists.

## Safari

The bookmark button on the page works in Safari with nothing installed. The extension needs packaging first: on a Mac with Xcode,
`xcrun safari-web-extension-converter extension`, and an Apple developer account to give it to anyone else.

## Versions

The number is in `site/index.html` (with the list of changes), `site/api.php`, `extension/manifest.json` and `test/demo.js`;
`test/run.mjs` fails if they differ. The page tells people when a newer one is out.
