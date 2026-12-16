# Inkshell

A whiteboard with a tutor beside you. You write with a pen; the tutor sees the board, answers in one small card, and draws back.

It needs macOS and the Antigravity command line tool (`agy`), signed in. Without it the board still works, and the card explains what to do.

```sh
npm install
npm run dev        # the app, reloading as you edit
npm run dev:mock   # the interface alone in a browser, with a pretend tutor
npm test           # unit tests
npm run test:e2e   # builds the app and drives it, with a stand-in for agy
npm run build      # checks types and builds into out/
npm run package    # builds dist/mac-arm64/Inkshell.app
```

Notebooks are kept in `~/Library/Application Support/Inkshell`. Set `INKSHELL_DATA_DIR` to use another folder, and `INKSHELL_AGY_PATH` to use another `agy`.

[DESIGN.md](DESIGN.md) explains why everything is the way it is. Section 10 is the map of the code.
