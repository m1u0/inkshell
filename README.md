# Inkshell

Inkshell is an app for learning with agents. You write, draw, and point on a shared whiteboard, and a Socratic AI tutor replies in a small chat card and by drawing back.

## Purpose

Inkshell is for learning that benefits from visual back-and-forth, which text chat handles poorly. The board comes first and the tutor stays out of the way. Rather than giving answers, the tutor guides with questions and hints, draws diagrams and equations, and points at the step to look at again. You can reply by typing or dictation.

## Design choices

- **Electron:** Separates the sandboxed Excalidraw interface from the main process that handles the tutor and disk access.
- **Antigravity CLI:** Runs the tutor through the Antigravity CLI on the Mac while the model runs in Google's cloud, with canvas tools and web search enabled, and no shell or local file access.
- **Incremental board updates:** Sends only what changed on the board since the tutor last looked, avoiding resending the whole board on each turn.
- **Local MCP tools:** Routes tutor drawing through local MCP tools to sanitize output and keep student work protected.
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
