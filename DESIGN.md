# Inkshell — v1 Design Document

> **One-line summary:** A refined, native-feeling macOS study studio that pairs an edge-to-edge Excalidraw whiteboard with Gemini 4 Neon (via Antigravity ACP) as a Socratic tutor for electrical engineering, mathematics, and physics.

---

## 1. Product Thesis & Core Loop

Studying EE, math, and physics with an AI tutor breaks down in text-only chat because reasoning happens through handwritten derivations, circuit annotations, free-body diagrams, and graphs.

Inkshell turns a screenless pen tablet + voice dictation (**Wispr Flow**) into a natural tutoring table:

1. **Write & annotate** freely on a full-window Excalidraw canvas with a pen tablet.
2. **Speak** naturally using Wispr Flow (recommended), or type. Both land in the same text box, with no need to click it first.
3. **Inkshell automatically attaches** a crisp snapshot of your active canvas region whenever your board has changed.
4. **Gemini 4 Neon responds** as a strict Socratic tutor—asking one probing question in the glass tutor panel while placing crisp equations, circuit schematics, plots, or visual callouts directly onto open space on your board.

### Design Principles

1. **Paper first, chrome invisible.** The whiteboard fills 100% of the window. Every UI control is a quiet, translucent macOS surface that yields while you write.
2. **Ruthless v1 discipline.** Borrow proven experiential primitives (Excalidraw for ink, Wispr Flow for dictation, Antigravity ACP for Gemini 4 Neon, MathJax/KaTeX for math). Build only the thin, deeply polished seam that unites them.
3. **Respect the pen and viewport.** Never steal focus mid-stroke, never hijack zoom/pan when the tutor draws, and never allow the tutor to alter or delete student ink.
4. **Craft over feature count.** A small app that feels like Apple Freeform meets Linear is vastly better than a sprawling workbench.

---

## 2. Scope Discipline (v1 vs. Deferred)

Every feature must earn its place in v1. Anything that adds packaging fragility, extra runtimes, or maintenance drag without unlocking the core study loop is explicitly cut.

| Area | In Scope for v1 | Explicitly Out of Scope for v1 (Rationale) |
|---|---|---|
| **Whiteboard** | `@excalidraw/excalidraw` with custom macOS styling, Freedraw defaults, dot-grid toggle | Custom Metal canvas, js-draw/Quickdraw comparison, custom stroke engine |
| **Voice Input** | One text box for typing and for third-party dictation such as Wispr Flow, which pastes into it. Text inserted anywhere in the window lands there | Built-in Apple Speech / WhisperKit Swift helper (Wispr Flow already excels here) |
| **AI Backend** | Antigravity CLI (`agy acp --stdio`), defaulting to Gemini 4 Neon (High) with effort/model picker | Separate Codex / Claude Code CLI adapters (Antigravity ACP already exposes Neon + Opus/Sonnet; provider abstraction can follow later) |
| **Tutor Canvas Output** | Typeset LaTeX (`MathJax` SVG), sanitized inline SVG (circuits/plots/diagrams), native editable Excalidraw elements, translucent callout highlights | Bundled Python runtime, Schemdraw, Matplotlib, SymPy, SPICE simulator (massive runtime/packaging bloat; Neon SVG + MathJax covers 95% cleanly) |
| **Pedagogy & State** | Existing `socratic-tutor` prompt discipline + ACP native `session/resume` | Custom SQLite mastery database, separate skill-tree dashboard UI |
| **Storage** | Atomic local files per session (`meta.json`, `scene.excalidraw`, `messages.json`) | SQLite / native addons (`better-sqlite3` rebuild friction), cloud sync, multi-device |
| **Platform & Polish** | macOS Apple Silicon / Intel native-feeling Electron app (vibrancy, hiddenInset titlebar, native menu bar, Light/Dark sync) | Windows/Linux support, PDF import, radial pen menus, custom Wacom/tablet driver hooks, auto-updater |

---

## 3. Native-Like macOS UX & Visual Design

Electron apps feel "webby" when they ship generic SaaS toolbars, harsh opaque panels, web-style menus, and unresponsive focus behavior. Inkshell will feel like a **handcrafted macOS app** (in the lineage of Apple Freeform, Notes, Things, and Craft).

### 3.1 Window & Native macOS Chrome

- **Edge-to-edge frameless title bar:** `titleBarStyle: 'hiddenInset'`, `trafficLightPosition: { x: 14, y: 14 }` (tucked into the corner; the title and tools sit on the same center line, on pills of translucent paper, so writing that scrolls under them shows through softly), the whole top row is `-webkit-app-region: drag` between the title and the tools, so a press there moves the window and never draws. In full screen, where there are no window buttons, the title moves to the left edge.
- **Native materials & depth:** Translucent frosted HUD surfaces (`backdrop-filter: blur(24px) saturate(180%)`) with crisp `0.5px`/`1px` hairline borders, subtle inner top highlights, and layered macOS shadows—paired with `nativeTheme` so switching macOS Light/Dark mode transitions the entire app seamlessly.
- **Native macOS Menu Bar:** Standard `Inkshell`, `File`, `Edit`, `View`, `Canvas`, `Tutor`, and `Window` menus with authentic system shortcuts (`Cmd+N` new session, `Cmd+O` sessions, `Cmd+S` save/export `.excalidraw`, `Cmd+\` toggle tutor panel, `Cmd+L` focus composer, `Cmd+0` reset writing zoom, `Cmd+Shift+0` fit all, `Cmd+,` settings).
- **Typography:** System `SF Pro` (`-apple-system, BlinkMacSystemFont`) for all UI chrome, `SF Mono` for technical labels/shortcuts, and `KaTeX` / `Computer Modern` for mathematics in both the tutor panel and canvas.

### 3.2 Spatial Layout

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│ ● ● ●   [Sessions]  RC Circuits & Laplace  ·  Neon High ▾          [Grid] [Panel]│  ← Minimal translucent top overlay
│                                                                                  │
│                                                                                  │
│                                                  ┌─────────────────────────────┐ │
│                                                  │  Tutor · Socratic ▾      ×  │ │  ← Floating glass card
│                                                  ├─────────────────────────────┤ │    (collapsible Cmd+\,
│                                                  │                             │ │     resizable 340–520px)
│              100% Edge-to-Edge                   │  Look at your KVL loop on   │ │
│              Excalidraw Canvas                   │  the right. If i(t) flows   │ │
│           (Warm Paper / Graphite Slate)          │  clockwise, what sign does  │ │
│                                                  │  v_C(t) take as t → 0⁺?     │ │
│                                                  │                             │ │
│                                                  │  ┌───────────────────────┐  │ │
│                                                  │  │ ◇ Placed RC circuit   │  │ │  ← Inline canvas action
│                                                  │  │   Jump · Undo         │  │ │    chip
│                                                  │  └───────────────────────┘  │ │
│                                                  │                             │ │
│                                                  ├─────────────────────────────┤ │
│                                                  │ [◉ Board changes attached]  │ │  ← Auto-dirty indicator
│                                                  │ Speak with Wispr Flow or    │ │
│                                                  │ type here...           [↑]  │ │  ← Wispr Flow composer
│                                                  └─────────────────────────────┘ │
│                                                                                  │
│              ┌─────────────────────────────────────────┐                         │
│              │  ✎  🖍  ⌫  ⬚  ↗  T   │  ↶  ↷  │  100%   │                         │  ← Minimal macOS tool pill
│              └─────────────────────────────────────────┘                         │
└──────────────────────────────────────────────────────────────────────────────────┘
```

### 3.3 Stripping Excalidraw Web Clutter

Excalidraw's default web UI contains welcome banners, hamburger menus, GitHub links, help dialogs, library browsers, and footer clutter that break native immersion. Inkshell will:

- Disable built-in web chrome via `UIOptions` (`canvasActions: { loadScene: false, saveToActiveFile: false, export: false, toggleTheme: false, changeViewBackgroundColor: false }`, `welcomeScreen: false`).
- Hide Excalidraw's default top-left hamburger menu, bottom-left help button, and redundant overlays via scoped CSS, surfacing only the essential drawing controls in a compact, translucent macOS floating pill.
- Keep Excalidraw's native element-properties inspector compact and tucked neatly to the left edge *only when an object is selected or actively configuring pen stroke/color*.

### 3.4 Color Palettes

| Token | Light Mode ("Warm Paper") | Dark Mode ("Graphite Slate") |
|---|---|---|
| Canvas surface | `#FAF9F6` (soft archival off-white, reduces eye strain) | `#16171A` (deep neutral graphite, never pure black) |
| Subtle dot grid | `rgba(28, 30, 36, 0.11)` at 24px spacing | `rgba(255, 255, 255, 0.08)` at 24px spacing |
| Glass HUD surface | `rgba(252, 252, 250, 0.78)` + `blur(24px)` | `rgba(28, 30, 35, 0.78)` + `blur(24px)` |
| Hairline border | `rgba(15, 23, 42, 0.09)` | `rgba(255, 255, 255, 0.10)` |
| Default pen ink | `#1C1E24` | `#ECEEF2` |
| Tutor highlight accent | `#2563EB` (soft tint `rgba(37, 99, 235, 0.12)`) | `#60A5FA` (soft tint `rgba(96, 165, 250, 0.16)`) |

### 3.5 Screenless Pen Tablet Ergonomics

A screenless tablet depends entirely on spatial predictability and muscle memory:

- **Pen-ready on launch:** Every new session starts in **Freedraw** mode with crisp math-friendly defaults (thin-medium stroke width, minimal roughness, high-contrast ink) and optional subtle dot grid.
- **Auto-quiet HUD while writing:** On active pen/pointer stroke (`pointerdown` on canvas), floating overlays disable hit-testing (`pointer-events: none`) and stay visually calm until `pointerup`, eliminating accidental toolbar clicks or hover flicker mid-equation.
- **Viewport sovereignty:** Tutor insertions **never** pan or zoom the camera automatically. If an insertion lands partially outside the current viewport, the tutor card shows a subtle `Jump` button.
- **Calibrated writing scale:** `Cmd+0` snaps cleanly to **100% writing zoom** (preserving physical hand-to-screen mapping). `Cmd+Shift+0` fits the whole board.
- **Precision nib cursor:** In Freedraw mode, render a crisp minimal dot cursor matching the active ink size/color so hover position is unmistakable before the nib touches down.

### 3.6 Wispr Flow–First Composer Interaction

There is one text box and two ways to fill it: typing, or (recommended) dictation from a third-party tool such as **Wispr Flow**, which pastes into the same box. Inkshell has no voice input of its own, so there are no microphone, recording, or dictation controls.

- **Text always finds the box:** Any text typed, pasted, or dictated anywhere in the window goes into the text box. The student never has to select it first, including right after launch, with a tool or menu active, or in the middle of a pen stroke.
  - The box holds keyboard focus by default. Clicking a control or drawing on the canvas never takes it away.
  - Window-level `keydown` and `paste` handlers catch anything that arrives while focus is elsewhere.
  - Excalidraw must not receive this input: disable its single-letter tool shortcuts and its own paste handling, which would otherwise drop the text onto the board.
  - The one exception is a field the student deliberately opened, such as renaming a notebook.
- **Quiet while composing:** The reply is gray and less prominent than the tutor's last message. No focus ring, heavy border, or progress bar. While the reply is empty it takes no space, so the tile is only as tall as the message. Keep the box full-size and focused but transparent, so dictation tools can still find it.
- **Sending:** Pasted or dictated text sends itself after a 2.6-second pause, and any key cancels that. Typed text waits for `Enter`.
- **Automatic visual context pill:** Above the text box sits a quiet toggle pill:
  - Default when strokes changed since last turn: `Board changes attached` (viewport snapshot, or `Selection attached` if elements are currently selected).
  - Default when board is unchanged: `No new board changes` (click to force-attach full board or viewport).
  - Click pill to cycle: `Auto (Viewport)` → `Selection` → `Full board` → `Text only`.
- **Fast submit:** `Enter` sends (with `Shift+Enter` for newline), and `Cmd+Enter` always sends. While Neon is thinking, you can immediately keep writing on the canvas without a single dropped stroke.
- **Collapsed mode:** When the tutor panel is collapsed (`Cmd+\`), a sleek compact floating pill remains at the bottom-right showing the latest short prompt or a quick-expand click, keeping 98% of the screen pure paper.

---

## 4. System Architecture

Inkshell runs as a standard security-hardened Electron desktop app (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` on renderer).

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                           RENDERER PROCESS (Chromium)                      │
│   React 19 · TypeScript · Tailwind CSS · KaTeX · @excalidraw/excalidraw    │
│                                                                            │
│  ┌──────────────────────────┐  ┌───────────────────┐  ┌─────────────────┐  │
│  │ Excalidraw Canvas Shell  │  │ Floating Tutor    │  │ Session Drawer  │  │
│  │ · Smart Placement Engine │  │   Glass Panel     │  │ & Top Overlay   │  │
│  │ · Snapshot Exporter      │  │ · Markdown+KaTeX  │  │ · Model/Effort  │  │
│  │ · Provenance & Undo      │  │ · Wispr Composer  │  │ · Mode Switcher │  │
│  └────────────┬─────────────┘  └─────────┬─────────┘  └────────┬────────┘  │
└───────────────┼──────────────────────────┼─────────────────────┼───────────┘
                │          Typed Preload IPC Bridge (contextBridge)
┌───────────────┴──────────────────────────┴─────────────────────┴───────────┐
│                            ELECTRON MAIN PROCESS                           │
│                                                                            │
│  ┌──────────────────────────┐  ┌────────────────────────────────────────┐  │
│  │ Antigravity ACP Client   │  │ Localhost Canvas MCP Server            │  │
│  │ · spawns `agy acp`       │  │ · 127.0.0.1:<ephemeral> StreamableHTTP │  │
│  │ · JSON-RPC over stdio    │  │ · Per-launch Bearer token auth         │  │
│  │ · session/new & resume   │  │ · MathJax SVG + SVG sanitizer          │  │
│  │ · strict permission gate │  │ · Bridges tool calls ↔ Renderer IPC    │  │
│  └────────────┬─────────────┘  └───────────────────┬────────────────────┘  │
│               │                                    │                       │
│  ┌────────────┴────────────────────────────────────┴────────────────────┐  │
│  │ Local Session Store (Atomic JSON + .excalidraw files)                │  │
│  │ ~/Library/Application Support/Inkshell/sessions/<session-id>/        │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
└───────────────┬────────────────────────────────────▲───────────────────────┘
                │ stdio JSON-RPC (ACP v1)            │ HTTP MCP (localhost)
                ▼                                    │
       ┌─────────────────────────────────────────────┴────┐
       │            Antigravity CLI (`agy acp`)           │
       │            Gemini 4 Neon (High default)          │
       └──────────────────────────────────────────────────┘
```

### Architectural Boundaries

- **Single source of truth for the scene:** Excalidraw in the renderer owns the live scene. When the MCP server receives a `canvas_*` tool call from Antigravity, the main process validates and preprocesses assets (e.g., LaTeX → SVG, SVG sanitization), forwards a typed command over IPC to the renderer, awaits the renderer's result (element IDs, placed bounding box, or PNG bytes), and returns the MCP tool response.
- **No direct renderer-to-CLI coupling:** All process spawning, ACP JSON-RPC framing, MCP HTTP serving, and atomic disk writes live exclusively in the Electron main process.

---

## 5. Excalidraw Canvas Engine Contract

### 5.1 Element Provenance & Student Ink Protection

Every element created by the tutor carries structured metadata in Excalidraw's built-in `customData` field:

```ts
interface InkshellElementMeta {
  id: string;             // Stable logical object ID returned to the tutor (e.g. "obj_rc_01")
  author: "tutor";        // Absence of author==="tutor" means student-owned ink
  kind: "math" | "svg" | "elements" | "highlight";
  batchId: string;        // Groups all elements from a single tool call for 1-click Undo
  label?: string;         // Human-readable label shown in UI chip ("RC Low-Pass Circuit")
  source?: string;        // Original LaTeX or sanitized SVG string for future inspection
  createdAt: number;
}
```

**Hard safety invariants:**
1. **Student ink is immutable to the tutor.** `canvas_remove` verifies `el.customData?.inkshell?.author === "tutor"` before touching anything and refuses to delete student elements.
2. **Every tutor batch is undoable.** All programmatic updates call `excalidrawAPI.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY })` so `Cmd+Z` (or the inline `Undo` button on the tutor card) cleanly reverts any agent insertion.
3. **Subtle arrival feedback.** Newly placed tutor objects trigger a brief, calm `600ms` soft-border fade pulse (rendered on a lightweight non-blocking overlay) so your eye catches what appeared without jolting your focus.

### 5.2 Smart Collision-Free Placement Engine

When the tutor omits explicit coordinates (or passes a semantic hint), Inkshell computes a clean position in world coordinates:

- Supported hints:
  - `"below_work"` *(default for problems/follow-ups)*: Computes the bounding box of active visible elements inside (or near) the current viewport, then places the new object `48px` below the lowest visible element, left-aligned with the work column, leaving generous blank space below for derivations.
  - `"right_of_work"`: Places `64px` to the right of the rightmost visible element, top-aligned with the viewport work area (great for side-by-side reference equations or Bode sketches).
  - `"center_viewport"`: Centers in the current viewport (used on empty boards).
  - `{ x: number, y: number }`: Exact world coordinates (used when annotating or pointing at a specific part of the student's derivation).
- **Collision sweep:** Before committing any semantic placement, the engine checks intersection against all non-deleted elements (`padding = 28px`). If a collision exists, it steps downward (or rightward for `right_of_work`) in `40px` increments until clear whitespace is found.

### 5.3 Canvas Snapshot Pipeline (Push + Pull)

To give Gemini 4 Neon crystal-clear vision of dense handwritten equations without wasting latency or tokens:

1. **Dirty tracking:** Track `getSceneVersion(elements)` against `lastSceneVersionSent`.
2. **Automatic push on user send:** When `isDirty` (and attachment isn't set to `Text only`):
   - **Selection active** → crop to selected elements + `48px` margin.
   - **No selection** → crop to the **current viewport bounds** (intersected with scene bounds + padding, or the full viewport if sparse) so Neon sees exactly what the student is looking at.
   - Export via Excalidraw's `exportToBlob` with `exportBackground: true`, `exportPadding: 24`, scaled so the longest edge is capped at **`1600px`** (PNG).
   - Send directly as an ACP `image` content block (`mimeType: "image/png"`) in `session/prompt`, accompanied by a compact 5-line spatial header:
     ```text
     [Canvas Context]
     Viewport world rect: x=120, y=80, w=1280, h=760 (zoom 1.0)
     Snapshot scope: viewport (1520x902 px)
     Tutor objects on board: obj_rc_01 ("RC Circuit", x=180, y=120, w=360, h=220)
     ```
3. **On-demand pull:** The tutor can call `canvas_inspect` anytime to zoom into a cramped equation or inspect the full board.

---

## 6. Antigravity ACP & Canvas MCP Specification

### 6.1 Antigravity ACP Integration (Verified against `agy` v1.5.32)

Inkshell spawns the local Antigravity CLI as a managed child process:

```text
agy acp --stdio --sandbox
```

Verified protocol capabilities used in v1:
- **Handshake:** `initialize` (`protocolVersion: 1`) confirms `promptCapabilities.image: true`, `mcpCapabilities.http: true`, `sessionCapabilities.resume`, and `_meta.antigravity.systemPrompt.append: true`.
- **Auth check:** On startup, if ACP reports unauthenticated, Inkshell displays a clean native onboarding sheet prompting the user to sign in (`agy acp --login`) with a live "Retry Connection" button.
- **Session creation:** `session/new` passes:
  - `cwd`: Dedicated isolated scratch folder (`~/Library/Application Support/Inkshell/agent-cwd`).
  - `mcpServers`: Single localhost Streamable HTTP MCP server entry pointing to `http://127.0.0.1:<port>/mcp` with `Authorization: Bearer <ephemeral-token>`.
  - `_meta.antigravity.systemPrompt.append`: The Socratic + Canvas system instruction layer (Section 7).
- **Model & Effort selection:** Defaults to `gemini-4-neon-high` (verified default). Exposes `configOptions` (`model` + `thought_level`: `low | medium | high | xhigh`) in the subtle top-bar pill so the user can drop to `Medium` for faster drills or raise to `XHigh` for hard proofs.
- **Session resumption:** Reopening a saved notebook calls `session/resume` / `session/load` with the persisted `acpSessionId`, keeping full conversational memory intact.
- **Permission gate (`session/request_permission`):**
  - **Auto-approve:** Only the six canvas tools on the active session’s exact MCP server. Each new bearer gets a fresh name (`inkshell-canvas-1`, `inkshell-canvas-2`, …) because `agy` retains names after `session/close` and renames conflicting configurations.
  - **Auto-deny:** Arbitrary shell commands, filesystem writes, or external host modifications. Inkshell is a study studio, not a coding agent runner.

### 6.2 Canvas MCP Server (6 Focused Tools)

Hosted in-process inside Electron Main on `127.0.0.1:<random-port>` using `@modelcontextprotocol/sdk` (Streamable HTTP transport) + `zod` schema validation.

| Tool | Parameters | Behavior & Return Value |
|---|---|---|
| `canvas_inspect` | `scope: "viewport" \| "full" \| "region"`, `region?: { x, y, width, height }` | Captures the requested world area as PNG (≤1600px) and returns the image block + JSON layout manifest (viewport rect, occupied bounding box, tutor object list). |
| `canvas_insert_math` | `latex: string`, `label?: string`, `placement?: Placement`, `scale?: number` | Renders LaTeX → standalone vector SVG via `mathjax-full` (using theme-appropriate ink color), validates syntax, inserts as a high-DPI Excalidraw image element with `customData`. Returns `{ objectId, bounds }`. |
| `canvas_insert_svg` | `svg: string`, `label: string`, `width?: number`, `placement?: Placement` | Sanitizes SVG strictly (strips `<script>`, `on*` handlers, `<foreignObject>`, external `href`/`url()`), enforces explicit `viewBox`, inserts onto Excalidraw at crisp resolution. Ideal for circuits, Bode/function plots, free-body diagrams, waveforms. Returns `{ objectId, bounds }`. |
| `canvas_insert_elements` | `elements: ElementSkeleton[]`, `label?: string`, `placement?: Placement` | Converts a strict subset of skeletons (`rectangle`, `ellipse`, `diamond`, `arrow`, `line`, `text`) via `convertToExcalidrawElements` into real editable Excalidraw shapes. Great for block diagrams, labeled arrows, and annotations. Returns `{ objectId, elementIds, bounds }`. |
| `canvas_highlight` | `target: { x, y, width, height }`, `style?: "box" \| "underline" \| "circle"`, `color?: "blue" \| "amber" \| "rose" \| "green"`, `label?: string` | Places a non-destructive translucent callout shape around a specific derivation step or circuit node so the tutor can refer visually ("look inside the blue box"). Returns `{ objectId, bounds }`. |
| `canvas_remove` | `objectId: string` | Removes a previously placed **tutor-authored** object by `objectId`. Rejects any attempt to remove student elements. |

**Validation & Self-Healing:** If Neon passes malformed LaTeX or invalid SVG (missing `viewBox`, syntax error), the MCP tool returns a crisp `isError: true` message explaining the exact parse issue—allowing Neon to correct and retry cleanly within the same turn without putting broken artifacts on the student's board.

---

## 7. Socratic Pedagogical Layer

Inkshell preserves the rigor of the user's `socratic-tutor` skill while adapting it to a spatial whiteboard workflow.

### 7.1 Session Modes

Two lightweight modes selectable per session (default: **Socratic**):
- **Socratic Tutor (default):** Applies the user's `socratic-tutor` workflow—diagnostic placement (3–5 probing questions), ASCII/markdown skill map (levels 0–5), one question at a time, strict mastery progression, devil's-advocate checks, spaced review, and user commands (`show progress`, `harder`, `easier`, `just tell me`).
- **Study Partner:** Direct collaborative problem-solving mode (still nudging the student first, without forcing a multi-question diagnostic upfront) for quick homework or ad-hoc circuit derivations.

### 7.2 Spatial Teaching Rules (Appended System Prompt)

Concise instructions appended via `_meta.antigravity.systemPrompt.append`:

1. **Separate dialogue from paper:** Put Socratic questions, hints, and conversational responses in chat. Put reference circuits, problem equations, axes/plots, and visual callouts on the canvas. Never paste paragraphs of prose onto the whiteboard.
2. **Leave room to think:** When inserting a problem diagram or starting equation, use `placement: "below_work"` (or `"center_viewport"` on a blank page) and leave open space beneath it for the student's handwriting.
3. **Point, don't overwrite:** When spotting an algebraic slip or sign error in handwriting, use `canvas_highlight` around the exact term and ask a question about it—never silently rewrite the student's work.
4. **Be honest about handwriting ambiguity:** If a handwritten symbol could be `s` vs `5` or `v` vs `ν`, ask briefly rather than assuming.
5. **High-craft technical SVGs:** For EE circuits and physics diagrams, draw clean, uncluttered SVGs with an explicit `viewBox`, consistent `2px` strokes, standard IEEE circuit symbols, generous padding, and legible `14–16px` labels. Prefer dark/neutral ink (`currentColor` or high-contrast ink matching the active canvas theme provided in `[Canvas Context]`).

---

## 8. Data Model & Local Persistence

No database or native binaries needed in v1. Each study notebook is a clean, inspectable folder under `~/Library/Application Support/Inkshell/sessions/<uuid>/`:

```text
~/Library/Application Support/Inkshell/
├── settings.json                      # Theme override, default model/effort, grid toggle
├── agent-cwd/                         # Empty isolated working directory for `agy acp`
└── sessions/
    └── <session-uuid>/
        ├── meta.json                  # Title, timestamps, acpSessionId, mode, model, viewport
        ├── scene.excalidraw           # Standard Excalidraw v2 JSON + binary files map
        └── messages.json              # Local UI transcript + canvas action chips
```

### Persistence Guarantees

- **Atomic writes:** Every save writes to `<file>.tmp` and renames atomically (`fs.rename`) so a crash or power loss can never corrupt a notebook.
- **Debounced auto-save:** Canvas edits debounce at `1.5s` (never during an active pointer stroke); chat turns flush immediately on completion; `before-quit` flushes any dirty state synchronously.
- **Zero lock-in:** `scene.excalidraw` is a genuine standard Excalidraw file—`File → Export .excalidraw` or `File → Export PNG` works natively out of the box.

---

## 9. Resilience, Security & Performance Guardrails

| Risk / Edge Case | Handling in v1 |
|---|---|
| **`agy` missing or signed out** | Startup preflight checks `agy --version` and ACP auth status; displays a calm native setup card with exact remediation (`agy acp --login`) and live re-check. |
| **ACP subprocess crash** | Main process detects unexpected exit, restarts `agy acp --stdio`, and transparently calls `session/resume` on the next turn. Canvas ink is never affected. |
| **Stale/dangling MCP port** | Ephemeral `127.0.0.1` port bound at launch with cryptographically random 32-byte Bearer token; server closes cleanly on app quit. |
| **SVG XSS / malformed markup** | Strict allowlist sanitizer strips `<script>`, event attributes, `<foreignObject>`, and remote resource references; rendered as a rasterized/data-URL image inside Excalidraw (never injected into live React DOM). |
| **Drawing stutter during AI turns** | Zero synchronous work on pointer events; PNG export runs asynchronously only on Send / `canvas_inspect`; streaming tutor Markdown renders in an isolated memoized subtree so Excalidraw never re-renders on text deltas. |
| **Performance targets** | Cold launch to writable pen canvas `< 1.5s`; zero dropped pen strokes while tutor streams; snapshot export `< 150ms` for typical derivations. |

---

## 10. Technology Stack & Repository Layout

*Updated to match what was built.*

### Dependencies

- **Desktop & Build:** `electron`, `electron-vite`, `vite`, `typescript`, `electron-builder`
- **UI:** `react` (18), `react-dom`. Plain CSS with tokens and hand-drawn inline icons; no CSS framework or icon library
- **Canvas:** `@excalidraw/excalidraw` (`0.18.1`)
- **Math:** `katex` (`0.16`, the version `rehype-katex` uses) for the card, through `react-markdown` + `remark-math` + `rehype-katex`; `mathjax-full` for LaTeX → SVG on the board
- **Protocol & Validation:** `@modelcontextprotocol/sdk`, `zod`, `fast-xml-parser` (SVG allowlist)
- **Tests:** `vitest`, `@playwright/test`

### Rules

- `main` and `renderer` never import each other. `shared` is the contract between them: types, channel names and validation schemas, with no logic and no imports from either side.
- Every color, size, radius, shadow and timing is in `styles/tokens.css`. Components never use values of their own. A color close to an existing one is the existing one.
- The board is always stored in light colors. Dark mode only recolors what is shown, so a notebook and the tutor's pictures never depend on the theme.
- A board crosses between the processes as text, never as objects, so a full notebook does not stall the pen.
- `mock` is a pretend backend for working on the interface in a browser. Only `vite.mock.config.ts` reaches it, so it is never in the production build.
- A unit test sits next to the file it tests. End-to-end tests drive the built app from `tests/e2e`.

### Repository Layout

```text
inkshell/
├── DESIGN.md
├── README.md                          # How to run, test and build
├── package.json
├── electron.vite.config.ts            # Builds main, preload and renderer
├── electron-builder.yml               # Packages the .app
├── vite.mock.config.ts                # The interface alone, with the mock backend
├── vitest.config.ts, playwright.config.ts
├── tsconfig.json, tsconfig.node.json, tsconfig.web.json
├── resources/
│   └── icon.icns
├── src/
│   ├── main/
│   │   ├── index.ts                   # Startup, window, security headers, quitting cleanly
│   │   ├── menu.ts                    # Menu bar: tutor mode, model, thinking level, export
│   │   ├── ipc.ts                     # Typed handlers for everything the renderer asks
│   │   ├── turns.ts                   # One turn per notebook, also while another one is open
│   │   ├── shutdown.ts                # Closes only once everything is saved, or the student gives it up
│   │   ├── acp/
│   │   │   ├── client.ts              # The `agy acp` process: sessions, streaming, recovery
│   │   │   ├── prompts.ts             # How the tutor behaves, and when it uses each tool
│   │   │   ├── context.ts             # What goes with a message: changes since last time, not the whole board
│   │   │   ├── vision.ts              # Which parts of the board to picture, and how closely
│   │   │   ├── activity.ts            # What the tutor is doing, without its private thoughts
│   │   │   └── permissions.ts         # Canvas tools only; everything else is refused
│   │   ├── mcp/
│   │   │   ├── server.ts              # Authenticated 127.0.0.1 MCP server
│   │   │   ├── tools.ts               # The six `canvas_*` tools
│   │   │   ├── math.ts, math-worker.ts   # LaTeX → SVG in a worker that can be stopped
│   │   │   └── svg-sanitize.ts        # Strict SVG allowlist
│   │   └── storage/
│   │       ├── sessions.ts            # Notebooks on disk: atomic, recoverable
│   │       └── settings.ts            # Mode, model, thinking level, theme, cursor, card and window position
│   ├── preload/
│   │   └── index.ts                   # `window.inkshell`: the typed bridge, and nothing else
│   ├── shared/
│   │   ├── types.ts                   # What main and renderer say to each other
│   │   ├── schemas.ts                 # Validation for everything that crosses over
│   │   └── channels.ts                # IPC channel names
│   └── renderer/
│       ├── index.html, main.tsx
│       ├── App.tsx                    # One open notebook: wires board, card, menus and tutor
│       ├── conversation.ts            # Messages, the turn in progress, words appearing one by one
│       ├── notebooks.ts               # The notebook list and which one is open
│       ├── settings.ts                # Theme, cursor and the card's place, as the student chose them
│       ├── canvas/
│       │   ├── Whiteboard.tsx         # Excalidraw host: tools, pen, loop
│       │   ├── pen.ts                 # Side button erases; holding still straightens a line
│       │   ├── pan.ts                 # Wheel, or Space and drag; the work never leaves the window
│       │   ├── lasso.ts               # Select tool: draw around, drag to move
│       │   ├── pointing.ts            # Circling while answering means "this", and is never ink
│       │   ├── straighten.ts, history.ts, ink.ts
│       │   ├── snapshot.ts            # The board as facts, and pictures of parts of it
│       │   ├── bridge.ts              # Carries out the tutor's canvas commands, one undo step each
│       │   ├── placement.ts           # Finds clear paper for a drawing
│       │   ├── highlight.ts           # The amber ring and underline
│       │   ├── autosave.ts
│       │   ├── DarkInk.tsx            # The color filter for dark mode
│       │   ├── cursors.ts             # The pointers for the pen and the eraser, drawn by macOS
│       │   └── elements.ts, geometry.ts
│       ├── components/
│       │   ├── TopRow.tsx             # Title, pen, select, eraser, undo, settings
│       │   ├── PenMenu.tsx            # Color and thickness
│       │   ├── SettingsMenu.tsx       # Theme and cursor
│       │   ├── NotebookMenu.tsx       # Open, create, rename, delete, undo delete
│       │   ├── TutorCard.tsx          # The last message and the reply; stays where it is dragged, expands into the conversation
│       │   ├── card-place.ts          # Moving inside the window, and how the place is remembered
│       │   ├── SendButton.tsx         # Send, stop, and the ring before spoken words send themselves
│       │   ├── Thread.tsx             # Every message, in order, and what the app has to say. Only the student's get a bubble
│       │   ├── use-thread.ts          # Rests on the last message, and scrolls
│       │   ├── MessageText.tsx, settle-math.ts   # Markdown and math; punctuation stays with its formula
│       │   ├── ActivityLine.tsx, ActivityIcon.tsx # What the tutor is doing right now
│       │   ├── OnboardingSheet.tsx    # `agy` is missing, signed out or broken
│       │   ├── CardNote.tsx, trouble.ts          # The app's own words, and what went wrong
│       │   └── icons.tsx, when.ts
│       ├── input/
│       │   ├── capture.ts             # Text typed or pasted anywhere goes to the reply
│       │   ├── reply.ts               # The draft; dictated words send themselves
│       │   └── arrival.ts             # Tells dictation from typing
│       ├── styles/
│       │   ├── tokens.css             # Every value, light and dark
│       │   ├── tokens.ts              # Reads a token from code
│       │   ├── app.css
│       │   └── excalidraw-skin.css    # Hides Excalidraw's own interface
│       └── mock/                      # backend.ts, fixture.ts, board.json, index.html
└── tests/
    └── e2e/
        ├── study.spec.ts              # A whole turn, pointing, dictation, settings, setup, restart
        ├── card.spec.ts               # The card stays put, shows one message, and glides into the whole conversation
        ├── safety.spec.ts             # The student's work survives whatever happens around it
        ├── desk.ts                    # The built app with an empty data folder, and a pen
        └── fake-agy.mjs               # Stands in for `agy`
```

---

## 11. Implementation Plan (3 Focused Milestones)

### Milestone 1 — The Polished macOS Canvas Shell
*Goal: An app you genuinely love opening and writing math in, even before connecting AI.*
- Scaffold `electron-vite` + React 19 + TypeScript + Tailwind + `@excalidraw/excalidraw`.
- Configure native macOS window (`hiddenInset`, traffic light alignment, native menu bar, Light/Dark system sync).
- Strip Excalidraw web chrome, craft the minimal floating tool pill, Warm Paper / Graphite Slate palettes, subtle dot-grid toggle, Freedraw defaults, calibrated `Cmd+0` zoom, and auto-quiet HUD on `pointerdown`.
- Implement atomic local session store + clean slide-over `SessionDrawer` (new, switch, rename, delete, export `.excalidraw`).

### Milestone 2 — Antigravity Socratic Tutor & Wispr Flow Loop
*Goal: Seamless voice + handwriting tutoring with Gemini 4 Neon.*
- Build the `agy acp --stdio` client in Main (initialize, auth preflight, `session/new`, `session/resume`, streaming notifications, permission gate, model/effort config switching).
- Build the collapsible frosted-glass `TutorPanel` with crisp streaming Markdown + KaTeX rendering and `Socratic` / `Study Partner` mode selector.
- Build the Wispr Flow–first `Composer` (text inserted anywhere in the window lands in it, typed or dictated; auto-dirty canvas attachment pill).
- Implement `snapshot.ts` (viewport/selection PNG export + spatial context header attached automatically on Send).

### Milestone 3 — Bidirectional Shared Canvas (MCP) & Final Craft Pass
*Goal: Neon visibly teaches on the paper beside you.*
- Spin up the authenticated `127.0.0.1` Streamable HTTP MCP server and register it in ACP `session/new`.
- Implement all 6 `canvas_*` tools (`inspect`, `insert_math`, `insert_svg`, `insert_elements`, `highlight`, `remove`), MathJax SVG rendering, strict SVG sanitization, collision-free smart placement, and `CaptureUpdateAction.IMMEDIATELY` undoable batches.
- Wire inline canvas action chips (`Jump` / `Undo`) and subtle `600ms` arrival highlight pulse.
- Final polish pass: keyboard shortcut audit, pen latency check while streaming, dark/light contrast verification for generated SVGs & math, and crash-recovery testing.
