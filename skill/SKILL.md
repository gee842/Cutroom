---
name: storyboard
description: Plan, review, and deliver films, showreels, and videos in the user's local Cutroom storyboard. Use for Cutroom boards, shot lists, sketches, render versions, and notes on an exact frame or scene.
---

# Cutroom

You and the user co-edit storyboards. They use the editor page. Use the agent HTTP API and `sb` for all agent board work.
Run `sb manual` for the overview and `sb manual <topic>` for detail. Find `sb` on PATH or use its
absolute path in the Cutroom checkout (default `~/dev/storyboard/sb`). For live work, check the local
`/agent` URL from the handoff (default `http://127.0.0.1:8840/agent`). If the server is stopped, run
`sb start` with the matching port and board store. `SB_PORT` and `SB_HOME` override the CLI defaults.
If the host blocks loopback, report the permission issue before making live board changes.

Pass the board slug explicitly with `-b <slug>` on board commands. In Codex use `--as codex` on
`sb` commands and `as=codex` on agent reads and waits or `"as": "codex"` in agent API writes. In
Claude Code use `claude`. Keep that identity consistent for note receipts, replies and versions.

- **Follow its rules.** Above all:
  - **Delegate per clip.** If a whole-film note gives different directions for multiple existing
    clips, match each direction to its scene ID and use `sb manual clips`. Launch one isolated
    worker per named clip with `sb -b <slug> --as codex clips run <plan.json>`. The workers use
    the listener's model. Mark the note working and use the board status line to report progress.
    Review the staged previews and compare each source change with the baseline. Integrate shared
    file changes once, then publish each approved clip yourself. Handle final exports in the parent.
  - Use one listener per board. Start from the revision in the handoff or initial board read.
    In Claude Code, run `sb -b <slug> wait --since <rev>` as a managed background task. In Codex,
    run `sb --as codex -b <slug> wait --since <rev> --timeout 30`. If the shell returns a terminal
    session ID, poll that terminal for the result before opening another wait. If the user asks
    you to keep listening, keep the turn open. Report completed work in a progress update before
    starting the next wait. A shell command can finish after a final reply, when the chat needs
    another user turn to act on the result. After a delivery, carry its revision into the next
    wait. On a quiet timeout or disconnect, reuse the previous cursor.
  - **Inspect the picture.** For a marked-up note, open the supplied local image path. For a
    board sheet, strip or frame, request `format=path` or use `sb sheet`, `sb strip` or `sb frame`.
    Use the session's local image viewer if available. If it cannot open the path, ask for the image
    as an attachment and use the recorded coordinates in the meantime. For a clip reference, open
    its poster or inspect extracted frames for the relevant moment.
  - Keep the board current without being asked: fill in its fields, put every new render on it right away with
    a caption and the command that made it, and keep one board per film. Reading the board lists what's missing.
  - **Every scene is its own little movie.** Set its `render` type, draft and final settings,
    render command and frame rate as soon as you know them. The board's `render` supplies the defaults.
    Use `set s3 render.type=raytrace render.final="64 samples a pixel" render.cmd="…"` on that
    board. For a final cut, render the scenes that need it, then use `cut --size 4k --quality final`
    to conform and join their renders.
  - **A finished scene goes on the board as a preview.** When you finish a scene (built it, or changed it for a
    note), render that scene at preview quality (its own draft quality, at 720p) and put it on its scene right
    away, without being asked, so the board always plays the film as it is now. Render only the scenes you changed.
    A final, or a bigger size, only when the user asks (a render request). Ideas stay sketches until the user agrees
    on them.
- **Never make a project inside Cutroom's folder. This is forbidden.** A Cutroom checkout or worktree
  holds only the app's code and the board files Cutroom writes itself. Nothing else goes
  there: no film, edit, test reel, render, sound, scratch file or project folder, in the repo or in its `boards/`.
  - **A film gets its own folder in `~/dev/#VIDEO/`:** `~/dev/#VIDEO/<name>/`, laid out as `~/dev/#VIDEO/README.md`
    says (for a film made with the engine: `cd ~/dev/video-render-engine && npm run new-film -- <name>`). Make it
    first, work there, and point its board at it (the board's `project` field). Renders reach the board through
    `sb render` or the API, which copy what they need.
  - **If your session started inside Cutroom's folder** (its working directory is `~/dev/storyboard` or a worktree
    of it) and the task is a film, don't build it where you are: make or open its folder in `~/dev/#VIDEO/` and work
    there by absolute paths, and tell the user the session was started in the wrong folder.
  - Change Cutroom's own code only when the user asks for work on Cutroom itself.
- **For detail, fetch one topic** (`GET /agent/help/<topic>`) when you need it, never the whole manual.
- **Always end film updates with the board's clickable link** on its own line, using the running
  server's port. For example, `[Storyboard](http://127.0.0.1:8840/#<board>)`. Create the board
  first when starting a film without one.
- **If the server is confirmed stopped and cannot start,** tell the user. `sb manual` and local
  board commands work on board files directly. `wait`, `say` and `focus` require the server.
