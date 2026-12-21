# Inkshell

Inkshell is an app for learning with agents. You write, draw, and point on a shared whiteboard, and a Socratic AI tutor replies in a small chat card and by drawing back.

## Purpose

Inkshell is for learning that benefits from visual back-and-forth, which text chat handles poorly. The board comes first and the tutor stays out of the way. Rather than giving answers, the tutor guides with questions and hints, draws diagrams and equations, and points at the step to look at again. You can reply by typing or dictation.

## Design choices

- **Electron:** Separates the sandboxed Excalidraw interface from the main process that handles the tutor and disk access.
- **Antigravity or Claude Code:** Runs the tutor through an agent you already use, over the [Agent Client Protocol](https://agentclientprotocol.com). It gets the canvas tools and web search, and no shell or local file access.
- **Incremental board updates:** Sends only what changed on the board since the tutor last looked, avoiding resending the whole board on each turn.
- **Local MCP tools:** Routes tutor drawing through local MCP tools to sanitize output and keep student work protected.
- **Plain local files:** Stores notebooks as plain local files written to survive crashes, keeping storage simple instead of using a database.

## Setup

1. **Install Inkshell.** Download the [latest release](https://github.com/m1u0/inkshell/releases/latest) for Macs with Apple silicon and drag it to Applications. It isn't notarized, so the first time, open it, then choose **Open Anyway** in System Settings → Privacy & Security.
2. **Connect a tutor.** If you already use Antigravity or Claude Code in Terminal, just open Inkshell. It finds them, asks which one you want if you have both, and uses the account you signed in with. Otherwise, run one of these in Terminal first:
   - **Antigravity:** `curl -fsSL https://antigravity.google/cli/install.sh | bash`
   - **Claude Code:** `curl -fsSL https://claude.ai/install.sh | bash`

Switch between them, or change the model, in the **Tutor** menu. A pen tablet and a dictation tool are optional.

**To uninstall,** also delete `~/Library/Application Support/Inkshell`, which holds your notebooks.

## Development

Requires macOS and Node.js.

```sh
npm install          # install dependencies
npm run dev          # launch the app
npm run dev:mock     # run the interface in a browser with a mock tutor
npm test             # run unit tests
npm run test:e2e     # run end-to-end tests
npm run build        # typecheck and build
npm run package      # build the macOS app and disk image
```
