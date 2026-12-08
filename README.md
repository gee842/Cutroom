![Cutroom](docs/logo.png)

<h3 align="center">Direct your films with Claude Code or Codex.</h3>

<p align="center">
  A storyboard and cutting room you share with your agent. Watch the cut, point at what's wrong on the exact
  frame, and the agent fixes the shot, renders it and puts the new version on the board, saying what it's
  doing at every step.
</p>

<p align="center">
  <a href="#the-loop">The loop</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#a-tour-of-the-editor">The editor</a> ·
  <a href="#for-agents">For agents</a>
</p>

![A frame marked up on the monitor, the agent's answer in the side pane, and progress in the top bar](docs/hero.jpg)

Your agent can write a whole film: the code for every shot, the timing, the sound. Directing it is the hard
part. In a chat window you describe a frame in words ("the thing on the left, about two seconds in"),
the agent guesses, and soon neither of you knows which render is which.

Cutroom gives that work a room. The film sits on a timeline you can play, scrub and step frame by frame.
You say what's wrong by drawing on the frame itself. The agent gets the exact frame and every mark, answers
in the note's thread, and shows you what it's doing while it does it. Every render becomes a version on
its scene, so nothing gets lost.

## The loop

### 1. Your agent thinks it through, then storyboards it

Give your agent an idea. Before anything is built, it writes the treatment: the idea, the style, the shape of
the film, every scene and how it will be made. Then it lays the film out as scenes on a timeline, each
with a sketch: a code sketch that plays live in the editor, a drawing on storyboard paper, or a still.
You react to the whole film while changing it is still cheap.

![A board of eighteen code sketches, with the film's brief and treatment in the side pane](docs/plan.jpg)
<p align="center"><sub>WHY QWERTY?, laid out as eighteen code sketches timed to its voice-over, before any real render.</sub></p>

### 2. You point at what's wrong

Watch the cut with its soundtrack, scrub it, step it frame by frame. When something is off,
double-click the picture: the frame opens large, and you draw on it. Boxes, arrows, brush strokes and
points, each with its own words. The agent gets the exact frame, the version it's from, where every mark
sits and the picture as you saw it.

![The frame editor: a box, an arrow, a point and a brush stroke on a frame, each with its own words](docs/markup.jpg)

Notes wait until you press **Send** (⌘⏎), so you can watch the whole cut and send everything at
once. A note can be about the whole film, one scene or one frame, and carry references: drop in a still,
a clip or a screenshot. Your own edits go along too: rewrite a scene's picture, change its length or
reorder the cut, and the agent gets each change as it was and as it is now.

### 3. Your agent answers, and you watch it work

A session listening on the board gets your notes when you send them. Each note shows where it stands
(sent, read, being worked on, answered, done), and the agent replies in its thread. The **Agent** light
in the top bar is green while the session listens and orange while it works, with what it's doing,
on which shot and how far along. Click it to ping the session: it answers in its own window, so you know
which terminal has the board.

![A note's thread with the marked frame and reply, beside the agent's status card from the top bar](docs/conversation.jpg)

New renders land on their scene as versions, captioned with what changed and the quality they were made
at. The cut plays the newest; click an older one to flip back. Anything the agent changes on the board can be
reverted.

### 4. You decide what gets rendered

Rendering is the expensive part, so it's your call. Ask for the whole film, one scene or one frame, at
4K, 1080p or 720p, as a draft or the final.

Every scene is its own little movie, made its own way: one ray traced, the next an edit of a 4K film, the
next a screen capture or a three.js scene, each at its own settings and frame rate. Pick how a scene is made
in its Render as (add a scene and make it ray traced), and the agent records what draft and final mean for it
and the command that renders it. A ray-traced scene's draft is 8 samples a pixel, grainy but fine for
checking motion; its final is 64. The whole film is the cut of its scenes: the agent renders the scenes that
need it, each its own way, and the cut takes each scene's own render, fits it into the film's frame,
conforms it to the film's frame rate and joins them with the soundtrack. A 4K final is the master.

![The render request, and the film's render type with what draft and final mean](docs/render.jpg)

## The whole film at once

Board view is the classic storyboard wall, one panel per scene with where it stands and its notes. Beside
it, the film: how it's rendered, how far along it is, the brief, the treatment and its settings.

![Board view: the wall of scenes, and the film pane with its render type, progress and brief](docs/board.jpg)

And it's built like an editor, not a document: a monitor with timecode, J/K/L shuttle and full-screen
playback; a timeline with thumbnails, a waveform, a beat grid and snapping; scenes you reorder and trim
by dragging. It runs on your Mac: no account, no build step, no npm packages, and boards are plain
folders on disk.

## Quick start

You need macOS, [Node](https://nodejs.org) 22 or later, ffmpeg (`brew install ffmpeg`) and Google
Chrome (for code-sketch posters and contact sheets). There are no packages to install.

```bash
git clone https://github.com/kanin-design/Cutroom.git ~/dev/storyboard
~/dev/storyboard/sb start          # runs in the background; sb stop stops it
open http://127.0.0.1:8840
```

To run it like an app, with its own window and Dock icon, install it from the browser: Chrome's install
button in the address bar, or Safari's File → Add to Dock.

### Connect an agent

Both clients use the same `storyboard` skill. Link the skill folder for the client you use. Substitute
your checkout path if you cloned Cutroom elsewhere. For a custom checkout, put its `sb` on PATH or give
the agent the absolute path to that checkout's `sb`.

**Codex CLI or Codex in the desktop app**

```bash
mkdir -p ~/.agents/skills
ln -s ~/dev/storyboard/skill ~/.agents/skills/storyboard
```

Open a local chat in the film folder and invoke `$storyboard`. The user-level link lets Codex find
the skill from film folders outside the Cutroom checkout. [Codex skill discovery](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills)

**Claude Code**

```bash
mkdir -p ~/.claude/skills
ln -s ~/dev/storyboard/skill ~/.claude/skills/storyboard
```

Open a Claude Code session in the film folder and ask it to plan a film in Cutroom.

You can also start a board in the editor. Describe the film, pick its shape, then select **Claude Code**
or **Codex** in the handoff and paste the message into that client. An agent can also start from
`http://127.0.0.1:8840/agent`.

Run Codex on the Mac that hosts Cutroom. The chat needs loopback access for the live API and local
file access to the film folder, board media and checkout as used by `sb`. If the sandbox blocks a path
or the loopback connection, grant the local access required by your permissions profile. Hosted cloud
sessions run in their own environment, where `127.0.0.1` points to that environment. [Codex sandbox and network settings](https://learn.chatgpt.com/docs/agent-approvals-security#sandbox-and-approvals)

In an active Codex turn, use `sb --as codex -b <slug> wait --since <rev> --timeout 30`, with the
revision from the initial board read or the last delivered send. Keep the same cursor after a quiet
timeout. To handle continuing notes, keep the turn open and collect each wait result. If the shell
returns a terminal session ID, poll it for the result. After the turn ends, resume the same chat to
pick up anything received while it was idle.

See the [Claude Code and Codex compatibility audit](docs/agent-compatibility.md) for delivery behavior and open gaps.

### Wake an idle Codex chat

For a board whose Send button should start new work in a specific local Codex chat, copy the UUID
from that chat's link and run:

```bash
sb -b <board-slug> wake bind <chat-uuid>
```

Cutroom queues each new Send, including render requests, through `codex queue`. A chat loaded in
Codex can start the turn while idle. An unloaded chat receives its queued prompt when it loads.
The binding starts at the current board revision and leaves earlier sends available through the
ordinary handoff. The linked chat can finish its turn after each batch. Use a single delivery
path for that board so a separate `sb wait` listener does not act on the same note.

Use `sb -b <board-slug> wake status` to inspect the last queue result and `wake off` to stop
future submissions. If a submission fails, check the destination chat before running `wake retry`.
For a custom Codex executable, set `SB_CODEX_BIN` to its absolute path when starting Cutroom.
[Codex CLI queue](https://learn.chatgpt.com/docs/cli/reference#codex-queue)

### Review clips in parallel

On a board with multiple scenes, send a whole-film note with the direction for each clip you
want changed. Identify clips by name, order or time. The Codex listener maps those directions to
scene IDs and uses `sb clips run` to launch a worker for each named clip on the listener's model.
Workers use separate copies of the film project and stage their 720p previews. The parent keeps
shared edits, reviews the staged work and publishes each approved preview on its assigned scene.
A scene stays assigned while its preview awaits review. Cutroom checks that the scene and shared
render settings still match the assignment before activating the preview.

Run `sb manual clips` for the plan format and the review, publish and discard commands.

## A tour of the editor

Two views, each with its own side pane: **Edit** (one scene at a time, with the picture and the timeline)
and **Board** (the whole film as a wall). G switches between them. Drag the side pane's edge to resize it;
each view keeps its own width, and a double-click on the edge gives the default back. Press `?` in the
editor for every shortcut.

<details>
<summary><b>Every panel and control</b></summary>

- **Top bar.** The film's title, the ways its scenes are made (Raster · Edit · Ray traced, say; hover it for
  what each is and which scenes, click it for the film), and its shape, frame rate, tempo, scenes and length.
- **Edit's side pane: the scene.** The scene under the playhead (it says so, and follows the playhead as
  the cut plays, except while you type in it). Click a scene to go to it; it stays until the playhead moves
  on to another. Its status, the version
  playing and the quality it was rendered at, its length and colour, how it's made (Render as: pick 2D,
  raster, ray marched, ray traced, path traced, an edit or a screen capture, or as the film; with what draft
  and final mean for it, the command that renders it, its frame rate and its footage), what we see and
  hear, and every version. Each clip on the timeline carries a tag for how it's made (RT, EDIT, RAS…).
- **Board's side pane: the film.** How it's made, scene by scene (the ways, with how many scenes each, and
  the default for scenes that don't say); where it stands (its scenes by status, its length,
  and the notes waiting for you); the brief; the treatment; and its settings, folded with their values
  beside them: the project folder, shape, frame rate, tempo and soundtrack.
- **Monitor.** Plays the cut, with the soundtrack as the master clock. Scenes with a render play that
  clip or show that still; scenes without one show a storyboard card with their title, picture and
  sound. The timecode reads hours:minutes:seconds:frames; click it to type a time (2115 is
  00:00:21:15, +12 is twelve frames on). J K L play backwards, stop and play forwards (press again for
  2×, 4×, 8×). The arrows work like a media player's: stopped, ← → step a frame (⇧ ten), with the picture
  exactly on that frame; playing, they jump a second (⇧ ten) and play on, and held, the jumps grow. F, or
  the button under the picture, plays it full screen (F again to leave). For a bigger
  picture without going full screen, hide the side pane (I), or drag the divider above the timeline
  (double-click it for a big monitor and back).
- **Timeline.**
  - Scenes sit end to end. Drag one to reorder it.
  - Drag a scene's right edge to change its length. With snapping on, the length lands on the beat
    grid, or on cuts and markers. Alt-drag an edge to roll the cut between two scenes instead.
  - Dragging the playhead, it catches on cuts and markers; hold ⇧ to drag it freely, frame by frame, as near a cut
    as you like.
  - Pinch or ⌘-scroll to zoom. The ruler counts bars when the board has a tempo, or timecode.
  - Drag the lower edge of a lane's name (Scenes, the soundtrack's waveform, its layers) to make it taller or
    shorter; double-click the edge for automatic again.
  - Each scene has a colour line on top: its own colour, or one the editor picks so neighbours differ.
  - The Notes lane shows every open note in time. The Audio lane shows the soundtrack's waveform.
  - **Sound view.** When the score publishes its layers, the Audio lane gets a row per layer (glass,
    bass, drums…), every sound a block at its time, with marks inside it at the height of its notes, so a
    melody shows its shape. Click a sound to hear just it, shift-click to pick more, and write a note on the
    picked sounds: the agent gets exactly which ones (⌥← ⌥→ step to the next sound in a layer; Esc lets go).
  - **Layers** (beside the waveform) shows or hides the rows. Showing them makes the timeline as tall as they
    need, as far as the window allows; hiding them puts it back to the height it had.
  - A picked sound opens close up in the side panel: its notes lit on a keyboard, a piano roll of its layer
    around it (click any note to hear it) and its waveform.
  - Double-click a layer to play the film from there with only that layer (double-click its name for the whole
    mix); M and S mute or solo layers while the film plays. **Layers** shows or hides the rows. The agent can read
    what you're hearing and what you've picked (`sb view`).
  - **Finding a sound:** under the picture, *Sounding now* lists the sounds at the playhead, newest first (click
    one to pick it), and each layer's name lights up with its level as the film plays. Right-click a sound there
    or in its row to hear it, write a note about it, or mark it for removal (a ready note, "Remove this sound.",
    that goes to the agent when you send; the sound is struck through in red until then).
  - **A passage:** drag across the soundtrack's waveform to loop it while the film plays; a note written then is
    about the passage. Esc lets go.
  - **Before and after:** when the agent publishes the score again, a note's sounds show as changed (or gone), with
    *before* and *after* to hear the sound as it was when you wrote the note and as it is now.
  - Right-click the ruler to add a marker.
- **Sync** (beside Mute): play the soundtrack a little later or earlier than the picture, in 10 ms or one-frame
  steps, to find by ear how far something should move (words lighting up with the lyrics). It shows what that
  means ("the picture belongs 120 ms earlier") for you to tell the agent; it's only for listening here, never saved
  or sent, and back to 0 on every board you open.
- **Notes.** Write in the bar under the monitor (press C).
  - It always shows what the note is about: the scene you're in (click to pick another, or the whole
    board). Turn on **Frame** (⇧F) for the exact frame you're on.
  - **Mark up a frame** (double-click the picture, A, or the markup button): the frame opens large over
    the editor, zoomable. Draw boxes, brush strokes, arrows and points; each mark is numbered and asks
    what it's about. ⇧ squares a box or straightens an arrow, and a selected mark can be reshaped. ← →
    step frames. **Add note** keeps it with your other notes, or send it straight away.
  - Attach references: the paperclip, a drop, or ⌘V a screenshot. Stills and clips show as thumbnails.
  - Enter adds a note. **Send** (⌘⏎) delivers all your drafted notes and tells the agent to start
    work. An unsent note has a hollow light and a dashed edge.
  - Each note has a light for where it stands (sent, read, being worked on, answered, done); hover it to
    read which.
  - Changes you make yourself count as well: a scene's title, picture, sound, length, status or version,
    scenes added, deleted or moved, the board's title, brief or treatment. Send hands them to the agent with
    your notes, each as was → now. Until then a changed field has the same dashed edge as a note not sent
    and says **Not sent**, with **Put back** to bring back what was there (hover it to read it first).
    Hover **Send** to see every note and change it will hand over. Undone changes drop out.
  - Open notes sit on the timeline with their words: a frame note at its frame, a scene note across its
    scene. Marks show on the picture on their own frame only.
  - The Notes panel groups notes by scene, in the order of the cut; picking one takes you to it.
    ⇧↑ ⇧↓ jump from note to note.
  - Right-click the Audio lane for a note on the soundtrack, at that moment or about all of it.
- **Render (R).** Ask the agent for a render, choosing:
  - **What:** the whole film, one scene (any scene, from a list), or one frame: the frame under the
    playhead, as a still. A frame is the cheapest way to judge the look of an expensive, ray-traced film.
  - **Size:** 4K, 1080p or 720p, in the board's shape and frame rate.
  - **Quality:** draft or final, meaning what each scene's render says they mean. Until the agent sets them,
    draft is the scene's quickest settings that still show the look, and final its full settings. A
    final 4K is the master, in 10-bit HEVC; other clips are H.264, and a frame is a PNG.
  - **The whole film** shows which scenes already have a render that fits that size and quality, and which
    the agent will render first, each its own way.

  Add anything else the agent should know. It says how long a render will take before starting anything
  over about ten minutes. The request goes straight to the agent and shows in Notes. The button carries
  a dot while one is open and spins while the agent renders. Open it again to see where your requests
  stand or to cancel one. You can also cut the scenes' existing renders at that size and quality, or
  export the animatic from the current versions at half size.
- **Versions.** Every still, clip or sketch on a scene is kept, oldest to newest; click one to make it
  the one that plays. A render says the quality it was made at (final, 64 samples) when the agent records
  it. Drop a file onto a scene, the monitor or the Versions list to add one, onto empty timeline for a
  new scene, or onto the Audio lane for the soundtrack.
- **Board view (G).** The storyboard wall, the whole height of the window: one panel per scene, each with
  where it stands (its status, a sketch or the render's quality, its open notes) and its text
  underneath. Drag panels to reorder; double-click one to open it in Edit.
- **Agent, in the top bar.** The light reports the session's status:
  - green while its session listens for your notes;
  - orange while it works on notes you sent (what you send meanwhile reaches it the moment it's done);
  - red when it isn't listening;
  - grey when no session has the board yet.

  Hover it for a card saying which session it is, what that means and what it's doing. Then what it's
  doing, on which shot, and how far along (that shot shows it on the timeline too). Click it to **ping**
  the session: it answers in its own window. With nobody listening, click it to open the handoff and
  copy the message for Claude Code or Codex.
- **Activity.** Every change, yours or the agent's, with a run of the same kind of change (old versions taken
  off one by one, say) shown once, with how many more. Any agent change can be **reverted**: it shows what
  the revert will do first, and ⌘Z undoes the revert.
- **Boards.** The switcher lists boards newest first, with their owner, a green light when an agent is
  listening, how many notes wait on you, and how many you wrote there but haven't sent. Each board's ⋯
  renames it, opens its settings, archives it or deletes it to the Trash.
  - **A new board starts from the idea:** say what the film is, pick its shape (16:9, 9:16, 1:1, 4:5, 4:3,
    2.39:1 or any other) and frame rate, and it opens with the handoff for the agent, who
    fills in the rest and lays the idea out. A board has a shape, not a resolution: renders come in
    whatever size you ask for.
  - **Board settings** (the menu, or click the shape line in the top bar) open the film pane in the
    Board view, settings unfolded.
  - **Render:** how the film is made, scene by scene: 2D, raster (three.js), ray marched, ray traced, path
    traced, an edit of existing clips, or a screen capture, each scene its own way. You pick it on a scene;
    The agent fills in what draft and final mean and the command, and sets the default for scenes that don't
    say. You see the mix beside the title and in the film pane, and each scene's in the render menu.

</details>

## For agents

An agent never uses the page. `GET /agent` serves a short overview (the current boards, the rules and
one line per capability); `GET /agent/help/<topic>` serves the detail for one topic, and
`/agent/help/all` the complete manual. (`curl http://127.0.0.1:8840/` gives the overview; browsers get
the editor.) `sb` is the same API as a command line. The API covers:
- **Reading:** a shot-list view of a board, one scene, the notes, the change log. Reading a board also
  lists anything still to fill in, so boards stay current.
- **Sketching:** a rough version of a shot, so a whole idea can be laid out before anything is rendered.
  It can be:
  - a code sketch: JS that draws the frame from `t`, which plays live in the editor;
  - an SVG drawing on storyboard paper;
  - any still or clip.

  To add one, save `s3.js`, `s3.svg`, `s3.png` or `s3.mp4` into the board's `sketches/` folder; saving
  it again updates it. The API works too. A sketch stays as an earlier version once the real render
  arrives.
- **Seeing:** a contact sheet of the whole board, frames across a scene, and the exact frame a note
  points at with the user's marks drawn on it. Use `?format=path` and open the returned JPEG with the
  client's local image viewer. An image attached to a note already has a local path. Codex CLI can also
  attach an image with `--image` when starting a chat. The sheets are drawn natively by `tools/sheet.swift`.
  [Codex CLI command reference](https://learn.chatgpt.com/docs/developer-commands?surface=cli#cli-codex-interactive)
- **Changing:** atomic batches of ops, with dry runs, a check that the board hasn't changed since you
  read it, and ops that undo each batch.
- **Renders and sound:** put a still or a clip on a scene from a path on disk, with the command that
  made it and the quality it was rendered at; cut a whole film into a new version of every scene in one
  call; set the soundtrack, and its layers and every sound in it for the sound view (`sb sound <folder>`).
- **Talking to you:** a status line in your top bar (optionally about one shot, with progress), and
  moving your playhead to what it's talking about. Replies and notes can carry files.
- **How each scene is made:** every scene is its own movie: its render type, what draft and final mean for
  it, the command that renders it, its frame rate and footage (`sb set s3 render.type=raytrace
  render.final="64 samples a pixel" render.cmd="…"`); the board's render is the default. Requests repeat it.
- **The cut:** the film at a size and quality from each scene's own render, fitted, conformed to the film's
  frame rate and joined with the soundtrack (`sb cut --size 4k --quality final`; `--plan` says what's ready
  and what's missing first).
- **Render requests:** when you ask for a render, the agent gets a note that says exactly what to render, at
  what size, quality and encoding, and how to hand it back.
- **Listening:** `sb wait` returns when you send notes, and rides out server restarts. A ping from the
  editor returns it too, so the session can say which window it is.

The server started by `sb start` restarts itself when its own code changes (after checking the new code
parses, and falling back if it doesn't start), so agents never talk to an out-of-date server.

How agents find out about it:
- `AGENTS.md` and `CLAUDE.md` point any agent working in this folder to the manual.
- The [storyboard skill](skill/SKILL.md) serves Claude Code and Codex sessions in film folders.
- A `.storyboard` file in a film's folder (`sb use <board>`) names its board, and a board's `project`
  field points back at the film's folder.

## How it works

- `server.js` keeps each open board in memory and applies every change as an op.
  - It saves `boards/<slug>/board.json` after each op.
  - It appends each op to `log.jsonl`.
  - It sends each op to every open page over Server-Sent Events.
  - It also notices when `board.json` is edited by hand.
- `lib/ops.js` is the only code that changes a board. The server, the CLI and the browser all use it,
  so the same ops in the same order always give the same board. Each op also returns its inverse, which
  is what undo uses.
- Media (`lib/media.js`):
  - Clips get a 1080p H.264 proxy with a keyframe every 12 frames, so scrubbing is instant.
  - Every clip gets a poster and a 10-frame filmstrip for the timeline.
  - Soundtracks get a peaks file for the waveform.
- Contact sheets and frame grids (`lib/sheet.js`) are drawn natively by `tools/sheet.swift`.
- The editor (`web/`) is plain JavaScript modules and CSS, with no build step and no dependencies.
- Only this machine can reach the server: it listens on 127.0.0.1 and answers only to local host names.
- `npm test` runs the tests: the board model, what agents read, and the agent API, the `sb` command and
  the sketches folder against a throwaway server and boards folder. They need ffmpeg and Chrome too.
