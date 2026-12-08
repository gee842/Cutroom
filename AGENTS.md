# Cutroom, for agents

You work on boards through the agent API and `sb`. From this checkout run `./sb manual` for the
overview. For live work, use `http://127.0.0.1:8840/agent` (or the board's supplied port) and
`/agent/help/<topic>`. If the local server is stopped, run `./sb start`.

From a film folder use `sb` on PATH or the absolute path to this checkout's `sb`. For onboarding and
the session workflow see [Connect an agent](README.md#connect-an-agent) and [the storyboard skill](skill/SKILL.md).

**Never make a project in this folder. This is forbidden.** Each Cutroom checkout or worktree
holds only Cutroom's code and the board files Cutroom writes itself: no film, edit, render, sound, scratch file or
project folder, here or in `boards/`. A film gets its own folder, `~/dev/#VIDEO/<name>/` (the layout is in
`~/dev/#VIDEO/README.md`). If this session started here and the task is a film, make or open that folder, work there
by absolute paths, and tell the user the session was started in the wrong folder. Change Cutroom's code only when the
user asks for work on Cutroom itself.
