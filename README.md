# Inkshell

Inkshell is a macOS study app with a shared whiteboard. You write, draw, and point on the board, and a Socratic AI tutor replies in a small chat card and by drawing on the board.

## Purpose

Inkshell is for learning that benefits from visual back-and-forth, which text chat handles poorly. The board comes first and the tutor stays out of the way. The tutor guides with questions and hints and points at the step to look at again. You can reply by typing or dictation. The tutor can search the web and draw on the board.

To ask it to erase handwriting, use Select to pick the strokes and send your request. A simple pointing circle does not enable erasure. Press `⌘Z` to undo.

## Moving around the board

New notebooks start at 100%. Pinch on the trackpad, scroll while holding Command, or use the top-right − and + buttons to zoom from 25% to 400%. The View menu offers the same controls with `⌘−` and `⌘+`. Click the percentage or press `⌘0` for actual size. Each notebook remembers its zoom and position.

Scroll with two fingers or hold Space and drag to pan. There’s space above the starting view for a heading and on either side for working out a step. Keep writing down the page to extend it.

## Design choices

- **Electron:** Separates the sandboxed Excalidraw interface from the main process that handles the tutor and disk access.
- **Antigravity CLI:** Runs the tutor through the Antigravity CLI on the Mac while the model runs in Google's cloud, with canvas tools and web search enabled. Search queries leave the device. The tutor has no shell or local file tools.
- **Incremental board updates:** Sends changes and close-ups of recent work, with occasional overviews for context.
- **Local MCP tools:** Routes tutor drawing through local MCP tools to sanitize output and limit student-ink removal to the unchanged selection sent with the current turn.
- **Plain local files:** Stores notebooks as plain local files written to survive crashes, keeping storage simple instead of using a database.

## Setup

Requires macOS, Node.js, and a signed-in Antigravity CLI. A pen tablet and a dictation tool are optional.

```sh
npm install          # install dependencies
npm run dev          # launch the app
npm run dev:mock     # run the interface in a browser with a mock tutor
npm test             # run unit tests
npm run test:e2e     # run end-to-end tests
npm run build        # typecheck and build
npm run package      # build the macOS app
```
