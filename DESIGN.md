# Inkshell — v1 Design Document

> **One-line summary:** A refined, native-feeling macOS study studio that pairs an edge-to-edge Excalidraw whiteboard with Antigravity or Claude Code as a Socratic tutor for electrical engineering, mathematics, and physics.

---

## 1. Product Thesis & Core Loop

Studying EE, math, and physics with an AI tutor breaks down in text-only chat because reasoning happens through handwritten derivations, circuit annotations, free-body diagrams, and graphs.

Inkshell turns a screenless pen tablet + voice dictation (**Wispr Flow**) into a natural tutoring table:

1. **Write & annotate** freely on a full-window Excalidraw canvas with a pen tablet.
2. **Speak** naturally using Wispr Flow (recommended), or type. Both land in the same text box, with no need to click it first.
3. **Inkshell automatically describes what changed** since the tutor last looked—new, changed, erased, and moved work—and attaches crisp pictures of only those parts.
4. **The tutor responds** Socratically—one short reply with at most one question in a small floating card, while placing equations, circuit schematics, plots, or amber "look here" marks directly onto clear paper on your board.

### Design Principles

1. **Paper first, chrome quiet.** The whiteboard fills 100% of the window. The few controls sit on small translucent pills that stay put, so you always know where they are, and never cover your writing for long.
2. **Ruthless v1 discipline.** Borrow proven experiential primitives (Excalidraw for ink, Wispr Flow for dictation, Antigravity or Claude Code over ACP for the tutor, MathJax/KaTeX for math). Build only the thin, deeply polished seam that unites them.
3. **Respect the pen and viewport.** Never steal focus mid-stroke, never move the paper when the tutor draws, and limit tutor erasure to ink explicitly selected by the student.
4. **Few colors, one meaning each.** Monochrome ink and paper; amber belongs to the tutor and always means "look here".
5. **Craft over feature count.** Compact, harmonious spacing and smooth, interruptible motion. A small app that feels like Apple Freeform meets Linear is vastly better than a sprawling workbench.

---

## 2. Scope Discipline (v1 vs. Deferred)

Every feature must earn its place in v1. Anything that adds packaging fragility, extra runtimes, or maintenance drag without unlocking the core study loop is explicitly cut.

| Area | In Scope for v1 | Explicitly Out of Scope for v1 (Rationale) |
|---|---|---|
| **Whiteboard** | `@excalidraw/excalidraw` behind Inkshell's own top row: pen, eraser, lasso select, pan, undo, redo; three inks, three widths; 25–400% zoom on a dot grid, starting at 100% | Custom Metal canvas, custom stroke engine, shape tools, Excalidraw's own toolbar and properties panel |
| **Voice Input** | One text box for typing and for third-party dictation such as Wispr Flow, which pastes into it. Text inserted anywhere in the window lands there | Built-in Apple Speech / WhisperKit Swift helper (Wispr Flow already excels here) |
| **AI Backend** | Antigravity (`agy acp --stdio`) or Claude Code (through `claude-agent-acp`), with provider, model and thinking-level menus | A separate Codex adapter |
| **Tutor Canvas Output** | Wrapped Markdown with inline and display LaTeX (`MathJax` SVG), sanitized inline SVG (circuits/plots/diagrams), native editable Excalidraw elements, hand-drawn amber highlights | Bundled Python runtime, Schemdraw, Matplotlib, SymPy, SPICE simulator (massive runtime/packaging bloat; tutor SVG + MathJax covers 95% cleanly) |
| **Pedagogy & State** | Existing `socratic-tutor` prompt discipline + ACP native `session/resume` | Custom SQLite mastery database, separate skill-tree dashboard UI |
| **Storage** | Atomic local files per notebook (`meta.json`, `scene.excalidraw`, `messages.json`, `seen.json`) | SQLite / native addons (`better-sqlite3` rebuild friction), cloud sync, multi-device |
| **Platform & Polish** | macOS Apple Silicon Electron app (hiddenInset title bar, native menu bar, Light/Dark sync), ad-hoc signed for this Mac | Windows/Linux support, PDF import, radial pen menus, custom Wacom/tablet driver hooks, auto-updater, Developer ID notarization |

---

## 3. Native-Like macOS UX & Visual Design

Electron apps feel "webby" when they ship generic SaaS toolbars, harsh opaque panels, web-style menus, and unresponsive focus behavior. Inkshell will feel like a **handcrafted macOS app** (in the lineage of Apple Freeform, Notes, Things, and Craft).

### 3.1 Window & Native macOS Chrome

- **Edge-to-edge frameless title bar:** `titleBarStyle: 'hiddenInset'`, `trafficLightPosition: { x: 14, y: 14 }`. One persistent top row shares the traffic lights' center line: the notebook title on the left, the tools in the middle, settings and optional zoom controls on the right, each on a pill of translucent paper with a light blur, so writing that scrolls under them shows through softly. The whole row drags the window; the pills themselves stay clickable, and a press there never draws. In full screen, where there are no window buttons, the title moves to the left edge.
- **Native materials & depth:** Crisp `0.5px` hairline edges and soft layered shadows instead of heavy borders. Full pills with a visible hover. Theme follows macOS (`nativeTheme`) unless the student picks Light or Dark in settings.
- **Native macOS Menu Bar:** `Inkshell` (`Cmd+,` settings), `File` (`Cmd+N` new notebook, `Cmd+O` open notebook, `Cmd+S` export drawing, `Cmd+Shift+S` export image), `Edit` (`Cmd+Z` / `Cmd+Shift+Z`), `View` (`Cmd+E` expand conversation, `Cmd+=` zoom in, `Cmd+−` zoom out, `Cmd+0` actual size, full screen), `Canvas` (pen, eraser, select, pan), `Tutor` (mode, model, thinking level), and `Window`.
- **Typography:** System `SF Pro` (`-apple-system, BlinkMacSystemFont`) for all UI, `16px` for the conversation (clearly larger than the `13px` title), and `KaTeX` / `Computer Modern` for mathematics in the card and on the board.

### 3.2 Spatial Layout

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│ ● ● ●  ( RC Circuits & Laplace )     ( ✎ ⌫ │ ⬚ ✋ │ ↶ ↷ )                      (⚙) │  ← Persistent translucent pills
│ ┌──────────────────────────────┐ ⤢                                               │    (whole row drags the window)
│ │ Your loop equation is sound. │ ← appears when the pointer comes near            │
│ │ If V_in steps to 1 V, what   │                                                  │
│ │ does v_out(t) do as t → ∞?   │  ← Tutor card: the last message only,           │
│ │                              │    dragged anywhere, double-click or Cmd+E      │
│ │ Reply                        │    to expand into the whole conversation       │
│ └──────────────────────────────┘                                                  │
│                                                                                  │
│              100% Edge-to-Edge                 ┌──────────────┐                  │
│              Excalidraw Canvas                 │  RC circuit  │ ← Tutor drawing,  │
│           (Warm Paper / Graphite)              │   (SVG)      │   placed on clear │
│                                                └──────────────┘   paper in view  │
│        V_out/V_in = 1/(sRC (−) 1)                                                │
│                         ◯ ← amber "look here" mark                               │
└──────────────────────────────────────────────────────────────────────────────────┘
```

Expanded, the card glides into a centered conversation page (`620px` wide) while the board dims behind it: the tutor's messages in plain text, the student's in quiet right-aligned bubbles, the reply box at the bottom. The same button outside the card's top corner, `Cmd+E`, a double-click, or `Esc` brings it back.

### 3.3 Stripping Excalidraw Web Clutter

Excalidraw's default web UI contains welcome banners, hamburger menus, GitHub links, help dialogs, library browsers, and footer clutter that break native immersion. Inkshell:

- Disables built-in web chrome via `UIOptions` and turns off its single-letter shortcuts, its own paste handling, and file drops (a dropped file would replace the student's board).
- Hides all of Excalidraw's interface via scoped CSS (`excalidraw-skin.css`). Inkshell's own top row replaces the toolbar, and a small pen menu replaces the properties panel: ink, blue, red, green or purple, in fine, medium or bold.
- Opens every notebook in Freedraw, including when Excalidraw finishes loading late and would otherwise fall back to its selection tool.

### 3.4 Color Palettes

Every interface value lives in `styles/tokens.css`; main repeats only the ink, amber, and paper values for SVGs and the window background. A color close to an existing one is the existing one.

| Token | Light Mode ("Warm Paper") | Dark Mode ("Graphite") |
|---|---|---|
| Canvas surface | `#F9F8F6` (natural white, a trace of warmth) | `#181818` (deep neutral grey, never pure black) |
| Dot grid | 14% of ink at 24 board units | 9% of ink at 24 board units |
| Pills | Paper at 78% + light blur | Paper at 78% + light blur |
| Card | `#FFFFFF` | `#212121` |
| Ink / quiet text | `#1E222B` / `#63676E` | `#EDEDED` / `#A5A5A5` |
| Hints and what is off | `#B3B4B8` | `#666666` |
| Hover / selected / pressed | 5% / 9% / 14% of ink | The same |
| Pens | Blue `#2B5CC4`, red `#B9382F`, green `#1E8457`, purple `#87359F` | `#7EB0F6`, `#FAA199`, `#84CC9C`, `#C499E7` |
| Tint | Paper barely warm, ink and its greys faintly blue | None. Only the pens and the tutor mark have color |
| Tutor mark | Amber `#C07A00` | Stored as `#C07A00`, shown as a lighter amber (`#D49D3A`) through the dark filter |

The board is always stored in light colors. Dark mode only recolors what is shown, so a notebook and the tutor's drawings never depend on the theme.

### 3.5 Screenless Pen Tablet Ergonomics

A screenless tablet depends entirely on spatial predictability and muscle memory:

- **Pen-ready on launch:** Every notebook opens in **Freedraw** with crisp math-friendly defaults (thin-medium stroke, minimal roughness, high-contrast ink) on a subtle dot grid.
- **The pen's own gestures:** The side button (and the far end of the pen) erases. Holding still for a moment at the end of a stroke straightens it into a line.
- New notebooks open at **100%**. Each notebook remembers its last zoom and position. Pinch or Command-scroll over the board to zoom around the pointer. The View menu and `⌘+` / `⌘−` shortcuts zoom around the center. The top-right zoom controls do the same and appear only when the displayed percentage differs from 100%. Click the percentage or press `⌘0` for actual size. Zoom ranges from 25% to 400%. The tutor card and toolbar stay the same size.
- Choose Pan to drag the paper with a pen. Tap Pan again or press Esc to return to the pen. Two-finger scrolling and Space-drag work with any tool. At 100% there are 144 board units (six grid rows) above the starting view and half a window of space on either side, up to 720 units each. The limits expand to include existing work. The bottom follows the last line as you write, leaving room for the next step.
- One board unit equals one CSS pixel at 100%. Ink, saved elements, tutor coordinates, and image mappings always use board units. The renderer converts screen positions for input, the toolbar, and the card.
- Toolbar Undo and Redo act on the board even with a reply in progress. The Edit menu and its shortcuts follow the text while editing a reply or notebook name.
- **Select by drawing around:** The select tool draws a loop, or a tap picks up one thing; drag inside to move everything at once, and `Delete` removes it, each as one undo step.
- **Pointing:** While asking, a big closed loop around something means "this"—also a selection loop, or one drawn in the moments before replying. It is sent to the tutor as a close-up and is never kept as ink.
- **Viewport sovereignty:** Tutor drawings **never** pan or zoom the camera. Problems keep their type size and reserve space for handwriting. Other drawings can shrink to 85% or 70% to fit. When a problem is out of view, a directional link on the card brings it back on request. The expanded conversation links earlier exercises to their live board objects.
- **Pointers that say what will happen:** For the pen, a dot sized and colored like the ink, a crosshair in the ink's color, or the plain macOS arrow; a ring as wide as what the eraser removes, and a hand over a selection. macOS draws them, so they never trail behind the hand.

### 3.6 Wispr Flow–First Composer Interaction

There is one text box and two ways to fill it: typing, or (recommended) dictation from a third-party tool such as **Wispr Flow**, which pastes into the same box. Inkshell has no voice input of its own, so there are no microphone, recording, or dictation controls.

- **Text always finds the box:** Any text typed, pasted, or dictated anywhere in the window goes into the text box. The student never has to select it first, including right after launch, with a tool or menu active, after erasing, or in the middle of a pen stroke.
  - The box holds keyboard focus by default. Clicking a control or drawing on the canvas never takes it away, and the caret comes back if Excalidraw clears it.
  - Window-level `keydown` and `paste` handlers catch anything that arrives while focus is elsewhere.
  - The one exception is a field the student deliberately opened, such as renaming a notebook.
- **Always open:** On the card, the reply is a line of quiet gray text under the message, with no focus ring or border; on the expanded page it sits in a pill at the bottom. While empty it says “Talk or draw”, or “Talk or send” once there is new work on the board. It says talk rather than type because dictation is the better way to work. It is always visible and focused, so dictation tools can find it.
- **Sending:** Nothing sends itself. Typed, pasted and dictated text all wait for `Enter` (`Shift+Enter` for a new line) or the send button beside the words. With an empty reply, `Enter` or the same button sends new handwriting or a pointing loop for review, when there is any. Pausing while writing never sends a turn. `Esc` stops the tutor.
- **One button:** A single button sends while composing and stops while the tutor answers. It is a return symbol in the card's bottom right corner: flat and faint when there is nothing to send, and in a solid ink circle when there are words or new work on the board. Nothing else on the card is solid.
- **`Esc`, in order:** closes a menu, clears the selection, collapses the page, and only then stops the tutor, and only if the reply is empty.
- **Never in the way of the pen:** While the tutor is thinking, you can keep writing without a single dropped stroke. Its reply and drawings wait until the pen has been up for a moment; the reply then appears a word at a time, and a formula never shows half-written.
- **No attachment controls:** What the tutor sees is decided automatically (Section 5.3), so there is nothing to toggle.

### 3.7 The Tutor Card

- **One message at a time:** The compact card shows only the latest message—usually the tutor's, or the student's own words with the activity line until the reply begins—and the reply box. Earlier messages are not shown or scrollable there.
- **Two widths, by how much there is to read:** The card is `340px` wide, about 41 letters a line. When the tutor's message has about twelve lines of running text, so the card would be taller than it is wide, it becomes `440px`, about 55 letters: a quarter fewer lines on about the same area. Formulas and short lines do not count, because they would stay as tall. The student's own words, a draft and the app's notes never widen it, and in a small window it leaves more than half free.
- **Widens once, quietly:** The width is told from all of the reply that has arrived, usually before most of it is shown, and never goes back within a message. The card glides (`360ms`) away from the edges it rests on, the reply line moves with it, and old lines fade out before the new ones fade in. While words still arrive it keeps its height for them to fill.
- **Movable, remembered:** Drag the card anywhere; its place is kept between launches and always stays inside the window. It has no size of its own to adjust.
- **Expand when you want the history:** Double-click, `Cmd+E`, or a small button just outside the card's top corner, on the side away from the nearer window edge. The button appears when the pointer comes within `64px` of the card and stays hidden while the student writes nearby.
- **One continuous motion:** The card's box, the text, and the surrounding turns glide together (`360ms`) into the conversation page and back. The motion starts from wherever things are, so it can be reversed halfway.
- **Out of the way:** The card turns see-through while a stroke passes under it or a tutor drawing lands beneath it, and hides when a top-row menu covers it.
- **What the tutor is doing:** Before the reply begins, one quiet line says what is happening—reading the board, thinking, drawing "RC circuit", marking—each with its own small animated icon, de-emphasized by color rather than size. It never shows the model's private reasoning, which could give the answer away.
- **Plain trouble:** Problems are said once, in plain words, in the card ("I can't reach the tutor. Check your connection. What you said is saved."), with one button when there is something to do. The student's words are always kept.

---

## 4. System Architecture

Inkshell runs as a standard security-hardened Electron desktop app (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` on renderer, a strict content security policy, and no navigation or new windows).

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                           RENDERER PROCESS (Chromium)                      │
│     React 18 · TypeScript · plain CSS tokens · KaTeX · @excalidraw         │
│                                                                            │
│  ┌──────────────────────────┐  ┌───────────────────┐  ┌─────────────────┐  │
│  │ Excalidraw Canvas Shell  │  │ Tutor Card        │  │ Top Row & Menus │  │
│  │ · Pen, lasso, pointing   │  │ · Markdown+KaTeX  │  │ · Notebooks     │  │
│  │ · Placement & snapshots  │  │ · Reply & send    │  │ · Pen, settings │  │
│  │ · Provenance & undo      │  │ · Conversation    │  │                 │  │
│  └────────────┬─────────────┘  └─────────┬─────────┘  └────────┬────────┘  │
└───────────────┼──────────────────────────┼─────────────────────┼───────────┘
                │          Typed Preload IPC Bridge (contextBridge)
┌───────────────┴──────────────────────────┴─────────────────────┴───────────┐
│                            ELECTRON MAIN PROCESS                           │
│                                                                            │
│  ┌──────────────────────────┐  ┌────────────────────────────────────────┐  │
│  │ Tutor ACP Client         │  │ Localhost Canvas MCP Server            │  │
│  │ · spawns the chosen agent│  │ · 127.0.0.1:<ephemeral> StreamableHTTP │  │
│  │ · JSON-RPC over stdio    │  │ · Bearer token and name per session    │  │
│  │ · session/new & resume   │  │ · MathJax SVG + SVG sanitizer          │  │
│  │ · strict permission gate │  │ · Bridges tool calls ↔ Renderer IPC    │  │
│  └────────────┬─────────────┘  └───────────────────┬────────────────────┘  │
│               │                                    │                       │
│  ┌────────────┴────────────────────────────────────┴────────────────────┐  │
│  │ Local Notebook Store (Atomic JSON + .excalidraw files)               │  │
│  │ ~/Library/Application Support/Inkshell/sessions/<notebook-id>/       │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
└───────────────┬────────────────────────────────────▲───────────────────────┘
                │ stdio JSON-RPC (ACP v1)            │ HTTP MCP (localhost)
                ▼                                    │
       ┌─────────────────────────────────────────────┴────┐
       │  Antigravity (`agy acp`)                         │
       │  or Claude Code (through `claude-agent-acp`)     │
       └──────────────────────────────────────────────────┘
```

### Architectural Boundaries

- **Single source of truth for the scene:** Excalidraw in the renderer owns the live scene. When the MCP server receives a `canvas_*` tool call from the tutor, the main process validates and preprocesses assets (e.g., LaTeX → SVG, SVG sanitization), forwards a typed command over IPC to the renderer, awaits the renderer's result (element IDs, placed bounding box, or PNG bytes), and returns the MCP tool response.
- **One turn per notebook:** Each notebook has its own tutor session and can finish its reply while another notebook is open. Its drawings reach only its own board; while that board is not open they are refused and the tutor is told.
- **No direct renderer-to-CLI coupling:** All process spawning, ACP JSON-RPC framing, MCP HTTP serving, and atomic disk writes live exclusively in the Electron main process.

---

## 5. Excalidraw Canvas Engine Contract

### 5.1 Element Provenance & Student Ink Protection

Every element created by the tutor carries structured metadata in Excalidraw's built-in `customData.inkshell` field:

```ts
interface TutorMark {
  author: "tutor";        // Absence of author==="tutor" means student-owned ink
  objectId: string;       // Stable logical object ID returned to the tutor
  kind: "math" | "svg" | "content" | "elements" | "highlight";
  role?: "problem" | "note" | "figure";
  turnId: string;         // The turn that placed it
  label: string | null;   // Human-readable name ("RC Low-Pass Circuit")
  source: string | null;  // Markdown, legacy LaTeX or sanitized SVG
  createdAt: number;
}
```

**Hard safety invariants:**
1. **Selected ink only.** On a request to erase handwriting, `canvas_remove` can target the current turn’s Select-tool selection. Main supplies the stroke IDs. The renderer refuses the entire operation if any selected stroke has changed or disappeared. Pointing alone grants no access. One undo restores the selection.
2. **Every tutor drawing is one undo step.** `Cmd+Z` cleanly removes any agent insertion as a whole.
3. **Subtle arrival feedback.** New tutor objects fade in briefly (`260ms`), never as part of the undo history and never saved half done.
4. **Amber means now.** A highlight in a new turn removes those from earlier turns, so the board only ever points at the current question.

### 5.2 Smart Collision-Free Placement Engine

Inkshell computes placement in board units. Toolbar and card bounds are converted at the current zoom.

- Supported hints:
  - `"below_work"` *(default for problems/follow-ups)*: 48 units below the visible work, left-aligned with it, leaving space for derivations.
  - `"right_of_work"`: 64 units to the right of the visible work (side-by-side reference equations or Bode sketches).
  - `"center_viewport"`: Centered in view (used on empty boards).
  - `{ x: number, y: number }`: Exact world coordinates, for every tool, even over the student's work. The tutor decides what helps the student most. Only content that would be under the card moves to clear paper, because the tutor is never told where the card is.
- **Empty board:** With no work to be beside, everything goes in the middle, whatever the coordinates, because the card usually rests on the left.
- **Collision sweep:** Checks for clear space around the work (28 units) and the card (14 units). It steps down or right in 40-unit increments, then samples up to about 80 × 50 positions for a nearby opening, to the left only when there is none below or to the right. For a problem, the search includes 300 extra board units below the statement, reserved for handwriting, and leaves the same room under earlier problems. Everything else can go right under a problem, where a tutor would write it, and can retry at 85% and 70% size. Only when the view is full does it go below everything. The result says whether it is `fullyInView`.

### 5.3 Canvas Context Pipeline (Push + Pull)

To give the tutor clear vision of dense handwriting without wasting latency or tokens:

1. **Memory of what was seen:** After each turn, Inkshell keeps what the tutor has seen (`seen.json`). The next message describes only the difference.
2. **Automatic push on send:** A compact text header lists the viewport and the changes as rectangles in board units—`New`, `Changed`, `Erased`, `Moved`, removed tutor marks, the tutor's own objects, and a `Circled` area when the student pointed. The active exercise also supplies its exact Markdown as quoted data, even after compaction or session recovery. The most recently placed problem is active until the student chooses another in history. The notebook saves that choice with the view.
3. **Pictures only when they help:** Crops of the changed work (older ink faded), an occasional overview, and a close-up of a circled area, each with an exact pixel-to-board formula so a highlight lands on the right term. Unchanged boards normally need no image. A new or compacted session receives an overview. On large boards, handwriting visible only in a low-resolution overview stays eligible for a detail crop.
   ```text
   [Canvas Context]
   Viewport [0,0,1200,800]
   New [200,180,320,44]
   Tutor math def "Initial condition" [500,40,200,70]
   Image 1 work (older ink faded) [140,80,440,180] 880x360 px. x=140+u*440/880 y=80+v*180/360
   ```
4. **On-demand pull:** The tutor can call `canvas_inspect` to see a region, the viewport, or the full board.

---

## 6. Antigravity ACP & Canvas MCP Specification

### 6.1 Antigravity ACP Integration (Verified against `agy` v1.5.32)

Inkshell spawns the local Antigravity CLI as a managed child process with its own private profile, isolated from the student's coding agent and plugins:

```text
agy acp --stdio --sandbox --disable-telemetry --include-default-customizations=false \
        --gemini-dir=<Inkshell>/tutor-profile --agent=inkshell
```

Verified protocol capabilities used in v1:
- **Handshake:** `initialize` (`protocolVersion: 1`) requires `promptCapabilities.image` and `mcpCapabilities.http`. Inkshell uses `session/resume` when offered, else `session/load`, and sends its instructions in `_meta.antigravity.systemPrompt.append`.
- **Auth check:** On startup, if `agy` is missing, signed out, or broken, the tutor card says so calmly, with one thing to do: copy the install command, Sign in (which runs `agy acp --login`), or Try again. It checks again when sign-in finishes or the window comes back to the front.
- **Session creation:** `session/new` passes:
  - `cwd`: Dedicated isolated scratch folder (`~/Library/Application Support/Inkshell/agent-cwd`).
  - `mcpServers`: Single localhost Streamable HTTP MCP server entry pointing to `http://127.0.0.1:<port>/mcp` with `Authorization: Bearer <ephemeral-token>`.
  - `_meta.antigravity.systemPrompt.append`: The Socratic + Canvas system instruction layer (Section 7).
- **Session resumption:** Reopening a saved notebook calls `session/resume` / `session/load` with the persisted `acpSessionId`, keeping full conversational memory intact. Changing the tutor mode reopens the same session with the new instructions. If a conversation cannot be resumed, a new session is given the local transcript.
- **Permission gate (`session/request_permission`):**
  - Inkshell allows the five canvas tools on the active session’s exact MCP server and the built-in `search_web` tool. Each new bearer gets a fresh name (`inkshell-canvas-1`, `inkshell-canvas-2`, …) because `agy` retains names after `session/close` and renames conflicting configurations.
  - Shell commands, file access, arbitrary URL reads, and unrelated agent helpers remain blocked. Search uses the isolated tutor profile and sends queries to the search provider.

**Claude Code** uses the same client. `acp/agent.ts` holds everything that differs:
- **Command:** The student's own `claude`, 2.1.327 or later. `claude-agent-acp`, the ACP adapter other editors use, is built into Inkshell (`acp/claude-adapter.ts`) and runs with Electron's Node.js, so there is nothing else to install. Sign in runs `claude auth login`.
- **Isolation:** `_meta` replaces the system prompt, limits built-in tools to `WebSearch` and `WebFetch` (Claude's search mostly returns links, where Antigravity's returns contents), preapproves only the session's canvas server, and loads none of the student's settings, skills, agents, hooks, plugins or memory. Each message costs one model request. Every permission request is refused. `@file` mentions in the student's words stay plain words. `ANTHROPIC_API_KEY` is dropped so that the signed-in account is used.
- **Sessions:** Each costs a process, so only the notebook in use keeps one open, and none is kept without a window. Others resume when next used. The canvas server has the same name in all of them, so instructions, tools and earlier messages can come from the model’s prompt cache. A saved session belongs to the provider that made it; the other starts a new one from the local transcript.
- **Its own copies:** Claude Code keeps every conversation, with its pictures, among the student's own (`~/.claude/projects`). When a notebook goes to the Trash or gets a new conversation, Inkshell has Claude delete the old one (`session/delete`): at once if it is running, otherwise the next time it is used. Only a conversation that Inkshell saved, that no notebook has, and that Claude lists for `agent-cwd` is ever deleted. `agy` 1.6 cannot delete one, but keeps each in files named after it in `tutor-profile`, which is Inkshell's own. On quit, once `agy` has ended, Inkshell removes the files of every conversation that no notebook has, along with `agy`'s logs.

**For both:**
- **Provider:** Inkshell looks in the usual folders and then on the login shell's `PATH`. If one is installed it is used. If both are, the card asks, and nothing starts until the student picks. If neither is, the card gives the install command for each. `Tutor → Provider` changes the choice.
- **Model and thinking level:** The `Tutor` menu lists what the provider reports, and changes apply to the next turn. Each provider remembers its own. The defaults are Gemini 4 Neon and Claude Opus 5.6, both at `medium`. Only what the student picks is saved, so a new default reaches everyone else. Inkshell adds Opus 5.6 to the list of a Claude Code that does not have it yet.

### 6.2 Canvas MCP Server (5 Focused Tools)

Hosted in-process inside Electron Main on `127.0.0.1:<random-port>` using `@modelcontextprotocol/sdk` (Streamable HTTP transport) + `zod` schema validation.

| Tool | Parameters | Behavior & Return Value |
|---|---|---|
| `canvas_inspect` | `scope: "viewport" \| "full" \| "region"`, `region?: { x, y, width, height }` | Captures the requested world area as PNG and returns the image block + layout header (viewport, tutor objects, pixel-to-board mapping). |
| `canvas_place` | `content?`, `svg?`, `label?`, `width?`, `placement?`, `role?: problem \| note \| figure` | Requires content or SVG. The worker parses Markdown, with tables, nested lists, code and a new line wherever the tutor starts one, and renders `$…$`, `$$…$$`, `\(…\)` and `\[…\]` with MathJax. Main rebuilds diagrams from the SVG allowlist. The renderer measures and wraps the text and places both as one vector image. Width controls the text column, which only code and wide tables may exceed, or scales a standalone diagram or equation. A lone display defaults to 24 board units per em. Content defaults to a note and SVG alone to a figure. |
| `canvas_insert_elements` | `elements: ElementSkeleton[]`, `label?: string`, `placement?: Placement` | Converts a strict subset of skeletons (`rectangle`, `ellipse`, `diamond`, `arrow`, `line`, `text`, in `ink` or `mark`) into real editable Excalidraw shapes, grouped. Great for block diagrams, labeled arrows, and annotations. Returns `{ objectId, elementIds, bounds, fullyInView, replacedObjectIds }`. |
| `canvas_highlight` | `target: { x, y, width, height }`, `style?: "circle" \| "underline" \| "box"`, `label?: string` | Draws a hand-drawn amber loop, underline, or box around an exact term, removing highlights from earlier turns. Returns `{ objectId, elementIds, bounds, fullyInView, replacedObjectIds }`. |
| `canvas_remove` | `objectId: string` | Removes a previously placed **tutor-authored** object by `objectId`. The reserved ID `selection` removes only unchanged student strokes selected for this turn. |

**Validation & Self-Healing:** If the tutor passes malformed LaTeX or invalid SVG (no size, syntax error, unsupported element), the MCP tool returns a crisp `isError: true` message explaining the exact issue—allowing it to correct and retry within the same turn without putting broken artifacts on the student's board.

---

## 7. Socratic Pedagogical Layer

Inkshell preserves the rigor of the user's `socratic-tutor` skill while adapting it to a spatial whiteboard workflow.

### 7.1 Session Modes

Two lightweight modes, chosen in the `Tutor` menu (default: **Socratic**):
- **Socratic Tutor (default):** Applies the user's `socratic-tutor` workflow—questioning first without leaking the practiced step on card or board, one focused question at a time with no appended hints, withholding answers on mistakes or “I don’t know” until 2–3 genuine misses, adaptive diagnostics across turns before coaching, a private skill map for this session (levels 0–5, with unprompted recall not aided by visible notes/hints), occasional devil's-advocate challenges, unannounced spaced review, final mixed assessment plus an integrative problem, and user commands (`show progress`, `harder`, `easier`, `just tell me`). The map is never shown; `show progress` gets a one- or two-sentence summary.
- **Study Partner:** Works alongside the student without a diagnostic or mastery tracking, confirming clean partial steps when useful and nudging once before giving a step, for quick homework or ad-hoc derivations.

### 7.2 Spatial Teaching Rules (Appended System Prompt)

Concise instructions appended via `_meta.antigravity.systemPrompt.append`:

1. **Separate dialogue from paper:** Place the problem, givens, assumptions, target and any supplied diagram together on the board. Keep reusable notes there too. Ask short diagnostic questions in the card. Reply in 1–3 sentences with at most one question, without repeating the givens. If placement fails, give the complete problem in the card.
2. **Leave room to think:** Aim for diagrams 650–850 board units wide with room below for handwriting. Leave the setup, blank axes, or half a figure for the student to finish. Omit the diagram when drawing it is the skill.
3. **Point to a clerical slip** with one amber `canvas_highlight` around the exact term and a short question; in Socratic mode, probe conceptual errors first with a prediction, sanity check, or counterexample so the student locates them.
4. **Be honest about ambiguity:** Ask briefly when a handwritten symbol is unclear, or when speech and ink disagree. Expect dictation homophones ("src" for $sRC$).
5. **High-craft technical SVGs:** Explicit `viewBox`, `2px` ink strokes, standard IEEE symbols, `14–16px` labels, generous padding, at most one amber focus.
6. **Honest about tools:** If a drawing fails, retry once or continue in words, without claiming it worked.

---

## 8. Data Model & Local Persistence

No database or native binaries needed in v1. Each notebook is a clean, inspectable folder:

```text
~/Library/Application Support/Inkshell/
├── settings.json                      # Theme, cursor, card place, last notebook, mode, provider, models and thinking levels, window bounds, conversations still to delete
├── agent-cwd/                         # Empty isolated working directory for the tutor
├── tutor-profile/                     # The tutor's private `agy` profile and conversations
├── removed/                           # Deleted notebooks, kept for undo, moved to the Trash on quit, from sessions/ so that Put Back works
└── sessions/
    └── <notebook-uuid>/
        ├── meta.json                  # Title, timestamps, preview, acpSessionId and its provider, scroll position and zoom
        ├── scene.excalidraw           # Standard Excalidraw v2 JSON + binary files map
        ├── messages.json              # The conversation
        └── seen.json                  # What the tutor has already seen of the board
```

Notebooks are titled from the student's first words until renamed.

### Persistence Guarantees

- **Atomic writes:** Every save writes and syncs a temporary file, then renames it, so a crash or power loss can never corrupt a notebook. A damaged file is recovered, and a copy of the original is kept. What a crash leaves of an unfinished write is removed at the next launch.
- **Debounced auto-save:** Board edits save after `1.5s` (never during an active stroke); the student's message is written on send and the tutor's when it ends, as far as it got if stopped; closing or quitting waits for everything to be saved, or for the student to give it up.
- **Zero lock-in:** `scene.excalidraw` is a genuine standard Excalidraw file—`File → Export Drawing…` and `File → Export Image…` work out of the box.

---

## 9. Resilience, Security & Performance Guardrails

| Risk / Edge Case | Handling in v1 |
|---|---|
| **Tutor missing or signed out** | Startup preflight finds the agent and opens a session; the tutor card explains what is wrong, signs in from the app, and checks again when sign-in finishes or the window returns. |
| **ACP subprocess crash** | Main process detects the exit, restarts the agent, and resumes the session once within the same turn. Canvas ink is never affected. |
| **Stale/dangling MCP port** | Ephemeral `127.0.0.1` port with a random 32-byte Bearer token per session; requests with an origin or the wrong host are refused; server closes cleanly on quit. |
| **Late or misrouted drawing** | A drawing reaches only its own notebook's board, and none after the turn ends or is stopped. |
| **SVG XSS / malformed markup** | The SVG is rebuilt from an allowlist (no scripts, event attributes, `<foreignObject>`, or remote references) and rendered as an image inside Excalidraw, never injected into the live DOM. |
| **Runaway LaTeX** | MathJax runs in a worker with a memory limit and a 5-second timeout. |
| **Failed turn** | One plain sentence in the card; the student's words are kept for Try again, and saved once accepted. |
| **Board can't be saved** | The card says so with Try again, and closing asks before giving up unsaved work. |
| **Dropped files** | Refused, so nothing replaces the student's board. |
| **Drawing stutter during AI turns** | Zero synchronous work on pointer events; the board crosses between processes as text; streaming text renders apart from Excalidraw. |
| **Performance targets** | Writable pen canvas right after launch; zero dropped pen strokes while the tutor streams; smooth card motion (measured ~120 fps with a normal conversation), and long ones stay fast because only the last messages are laid out. |

---

## 10. Technology Stack & Repository Layout

*Updated to match what was built.*

### Dependencies

- **Desktop & Build:** `electron`, `electron-vite`, `vite`, `typescript`, `electron-builder`
- **UI:** `react` (18), `react-dom`. Plain CSS with tokens and hand-drawn inline icons; no CSS framework or icon library
- **Canvas:** `@excalidraw/excalidraw` (`0.18.1`)
- **Math:** `katex` (`0.16`, the version `rehype-katex` uses) for the card, through `react-markdown` + `rehype-katex`; `mathjax-full` for LaTeX → SVG on the board
- **Markdown:** `remark-parse` for the board and `react-markdown` for the card, both with `shared/markdown.ts` and the table parts of `remark-gfm` (`micromark-extension-gfm-table`, `mdast-util-gfm-table`)
- **Protocol & Validation:** `@modelcontextprotocol/sdk`, `zod`, `fast-xml-parser` (SVG allowlist)
- **Tests:** `vitest`, `@playwright/test`

### Rules

- `main` and `renderer` never import each other. `shared` is the contract between them: types, channel names and validation schemas, with no imports from either side. Its one piece of logic is how the tutor's Markdown is read, so that the card and the board always agree.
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
│   │   ├── menu.ts                    # Menu bar: tutor mode, provider, model, thinking level, export
│   │   ├── ipc.ts                     # Typed handlers for everything the renderer asks
│   │   ├── turns.ts                   # One turn per notebook, also while another one is open
│   │   ├── shutdown.ts                # Closes only once everything is saved, or the student gives it up
│   │   ├── acp/
│   │   │   ├── tutor.ts               # Picks the provider, and gives each its own client
│   │   │   ├── agent.ts               # How to find, run and sign in to Antigravity and Claude Code
│   │   │   ├── client.ts              # The agent's process: sessions, streaming, recovery
│   │   │   ├── prompts.ts             # How the tutor behaves, and when it uses each tool
│   │   │   ├── context.ts             # What goes with a message: changes since last time, not the whole board
│   │   │   ├── vision.ts              # Which parts of the board to picture, and how closely
│   │   │   ├── activity.ts            # What the tutor is doing, without its private thoughts
│   │   │   └── permissions.ts         # Canvas tools and web search
│   │   ├── mcp/
│   │   │   ├── server.ts              # Authenticated 127.0.0.1 MCP server
│   │   │   ├── tools.ts               # The five `canvas_*` tools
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
│   │   ├── markdown.ts                # The tutor's Markdown: formulas, money, tables, new lines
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
│       │   ├── pan.ts                 # Trackpad, wheel, and Space-drag navigation
│       │   ├── view.ts                # Zoom, pan limits and coordinate conversions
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
│       │   ├── TopRow.tsx             # Title, pen, eraser, select, pan, undo, redo, zoom, settings
│       │   ├── PenMenu.tsx            # Color and thickness
│       │   ├── SettingsMenu.tsx       # Theme and cursor
│       │   ├── NotebookMenu.tsx       # Open, create, rename, delete, undo delete
│       │   ├── TutorCard.tsx          # The last message and the reply; stays where it is dragged, expands into the conversation
│       │   ├── card-place.ts          # Moving inside the window, and how the place is remembered
│       │   ├── card-width.ts          # Whether a message is long enough for the wider card
│       │   ├── SendButton.tsx         # Send and stop
│       │   ├── Thread.tsx             # Every message, in order, and what the app has to say. Only the student's get a bubble
│       │   ├── use-thread.ts          # Rests on the last message, and scrolls
│       │   ├── MessageText.tsx, settle-math.ts   # Markdown and math; punctuation stays with its formula
│       │   ├── ActivityLine.tsx, ActivityIcon.tsx # What the tutor is doing right now
│       │   ├── OnboardingSheet.tsx    # The tutor is missing, signed out or broken
│       │   ├── CardNote.tsx, trouble.ts          # The app's own words, and what went wrong
│       │   └── icons.tsx, when.ts
│       ├── input/
│       │   ├── capture.ts             # Text typed or pasted anywhere goes to the reply
│       │   └── reply.ts               # The draft, until the student sends it
│       ├── styles/
│       │   ├── tokens.css             # Every value, light and dark
│       │   ├── tokens.ts              # Reads a token from code
│       │   ├── app.css
│       │   └── excalidraw-skin.css    # Hides Excalidraw's own interface
│       └── mock/                      # backend.ts, fixture.ts, board.json, index.html
└── tests/
    └── e2e/
        ├── study.spec.ts              # A whole turn, pointing, settings, setup, restart
        ├── card.spec.ts               # The card stays put, shows one message, and glides into the whole conversation
        ├── safety.spec.ts             # The student's work survives whatever happens around it
        ├── desk.ts                    # The built app with an empty data folder, and a pen
        └── fake-agy.mjs, fake-claude.mjs   # Stand in for the agents
```

---

## 11. Implementation Plan (3 Focused Milestones)

*All three milestones are built. The notes say where the result differs from the original plan.*

### Milestone 1 — The Polished macOS Canvas Shell ✓
*Goal: An app you genuinely love opening and writing math in, even before connecting AI.*
- Scaffold `electron-vite` + React 18 + TypeScript + plain CSS tokens + `@excalidraw/excalidraw`.
- Configure native macOS window (`hiddenInset`, traffic light alignment, native menu bar, Light/Dark system sync).
- Strip Excalidraw web chrome; build the persistent top row (title, tools, settings), the pen menu, Warm Paper / Graphite palettes, the dot grid, Freedraw defaults, per-notebook zoom, and the pen's side-button eraser and line straightening.
- Implement the atomic local notebook store, the notebook menu (new, open, rename, delete, undo delete), and `File → Export`.

### Milestone 2 — Socratic Tutor & Wispr Flow Loop ✓
*Goal: Seamless voice + handwriting tutoring.*
- Build the `agy acp --stdio` client in Main (initialize, auth preflight and sign-in, `session/new`, `session/resume`, streaming notifications, permission gate, model/thinking-level switching, crash recovery).
- Build the movable tutor card with streaming Markdown + KaTeX, the activity line, and the expanded conversation (instead of the planned side panel).
- Build the Wispr Flow–first reply box (text inserted anywhere in the window lands in it, and waits for `Enter`).
- Implement the context pipeline: what changed since the tutor last looked, with pictures of only those parts (instead of the planned attachment pill).

### Milestone 3 — Bidirectional Shared Canvas (MCP) & Final Craft Pass ✓
*Goal: The tutor visibly teaches on the paper beside you.*
- Spin up the authenticated `127.0.0.1` Streamable HTTP MCP server and register it per session in ACP.
- Implement all 5 `canvas_*` tools, MathJax SVG rendering, strict SVG sanitization, in-view collision-free placement, and one-undo-step drawings with a short arrival fade.
- Final polish pass: pointer behavior per tool, typing after erasing, dark/light contrast for generated SVGs & math, crash recovery, and end-to-end tests against a stand-in `agy`.

### Still to verify by hand
- Pen hover, side button, and double-tap behavior on the physical tablet.
- Wispr Flow dictation into the reply box.
- Moving the window by dragging the top row.
