---
id: cc-interface
title: "The interactive interface"
minutes: 25
level: beginner
certs: ["CCDV-F:claude-code", "CCAO-F:workflows"]
summary: "Drive the Claude Code REPL fluently: feed it files, shell output and images, steer or interrupt it mid-turn, and use the keyboard shortcuts that experts rely on."
---

Most of the leverage in Claude Code comes from how fast you can hand it the right context and how quickly you can redirect it when it drifts. The interactive interface is optimized for both: a few prefix characters change what your input means, a handful of keys interrupt, rewind or background work, and messages typed while Claude works are queued instead of lost. This lesson is the operator's manual. Slash commands get their own tour in [Built-in slash commands](lesson:cc-builtin-commands); permission modes in [Models, effort, fast mode and permission modes](lesson:cc-models-modes).

## Anatomy of the REPL

```text
╭──────────────────────────────────────────────────────────────╮
│ ✻ Claude Code v2.1.332 · Opus 5.5 with medium effort          │
│   ~/code/payments-service                                     │
╰──────────────────────────────────────────────────────────────╯

> find where refunds are validated and explain the rules

● Searching for "validateRefund"…
● Read(src/refunds/validator.ts)
  ⎿ 212 lines

  Refund validation lives in src/refunds/validator.ts …

✶ Deciphering… (42s · ↓ 3.1k tokens)

╭──────────────────────────────────────────────────────────────╮
│ >                                                             │
╰──────────────────────────────────────────────────────────────╯
  ⏵⏵ auto mode on (shift+tab to cycle)            PR #446
```

(Layout simplified; exact glyphs vary by renderer and version.) The parts that matter:

- **Header**: version, model and effort level. A level shown here ("with medium effort") is what you set, even if a running turn is still finishing at an older level.
- **Transcript**: your prompts, Claude's text, and collapsed tool calls (`Read(...)`, `Bash(...)`). Press `Ctrl+O` to open the **transcript viewer** with full tool input/output, timestamps and the model per message; thinking appears there as gray italic text.
- **Spinner line**: elapsed time and a live count of *output* tokens for the current turn (it does not count your context).
- **Prompt box** and **status bar**: the permission-mode indicator (`⏸ manual mode on`, `⏵⏵ accept edits on`, `⏸ plan mode on`, `⏵⏵ auto mode on`), a PR badge when your branch has an open pull request (green approved, yellow pending, red changes requested, gray draft), and `↯` while fast mode is on.

There are two renderers: classic and the flicker-free **fullscreen** renderer (`/tui fullscreen`, back with `/tui classic`). Fullscreen adds mouse support, a diff panel and a few viewer keys; everything below works in both unless noted.

## Input prefixes: what the first character means

| Typed at start | Effect |
|---|---|
| `/` | Command or skill (`/compact`, `/my-skill args`) |
| `!` | **Shell mode**: run the command directly, add command and output to the conversation, and Claude responds to it |
| `@` (anywhere) | File/directory path autocomplete; the referenced content is attached |
| `?` on empty input | Toggle the keyboard-shortcut help panel |
| `:name:` | Emoji shortcode |

### `@` file mentions

```text
> Explain the retry logic in @src/http/client.ts and compare it with @src/queue/worker.ts
> What's the structure of @src/components ?
```

- A file mention includes the file's contents (up to the Read tool's limit, 25,000 tokens by default; text files over 256 KB are not included) so Claude does not spend a turn reading it.
- A directory mention includes a **listing**, not contents.
- Mentioning a file also pulls in any `CLAUDE.md` files in that file's directory and its parents.
- MCP servers can expose resources you mention the same way, e.g. `@github:repos/owner/repo/issues` (see [MCP servers in Claude Code](lesson:cc-mcp)).
- Because no tool call happens, `PreToolUse` hooks do not fire for `@` includes. Protect sensitive paths with a `Read` deny rule instead, which `@` respects.

### `!` shell mode

```text
> ! npm test -- --runInBand src/refunds
  FAIL src/refunds/validator.test.ts
    ✕ rejects partial refunds above captured amount (14 ms)
  ...
● The failing test expects a RefundTooLarge error, but validator.ts compares against
  the *authorized* amount instead of the *captured* amount (line 88) …
```

Shell mode runs the command yourself (no permission prompt; it also runs outside the sandbox), streams output, supports `Ctrl+B` to background long commands, and `Tab` completes from your previous `!` commands. Claude replies automatically; set `respondToBashCommands: false` if you want to run several commands and then ask one question about all of them. Exit shell mode with `Esc`, `Backspace` or `Ctrl+U` on an empty prompt.

:::note The old `#` shortcut is gone
Early versions saved a memory when your message started with `#`. That shortcut was removed. Today you either ask in plain words ("remember that the API tests need a local Redis" saves to auto memory; "add this to CLAUDE.md" edits the file), or open the file with `/memory`. Details in [Path-scoped rules and auto memory](lesson:cc-rules-memory). Older tutorials (and some exam prep material) still mention `#`; treat it as historical.
:::

### Multiline input, pastes and images

| Method | Keys |
|---|---|
| Works everywhere | `\` then `Enter`, or `Ctrl+J` |
| Native in iTerm2, WezTerm, Ghostty, Kitty, Warp, Windows Terminal 1.25+ | `Shift+Enter` |
| macOS with Option-as-Meta | `Option+Enter` |
| Other terminals (VS Code, Cursor, Alacritty, Zed) | run `/terminal-setup` to install a `Shift+Enter` binding |
| Long text | paste it; it collapses to a `[Pasted text #N]` chip |

Images: paste with `Ctrl+V` (`Cmd+V` in iTerm2, `Alt+V` on Windows/WSL), drag and drop a file, or give a path ("analyze /tmp/mockup.png"). Each paste becomes an `[Image #N]` chip you can reference positionally: "make the header in [Image #1] match [Image #2]". Screenshots of UI bugs, design mockups and architecture diagrams are first-class input; visual iteration is a whole workflow in [Test-driven and iterative refinement](lesson:cc-tdd-iteration).

For long prompts, `Ctrl+G` (or `Ctrl+X Ctrl+E`) opens your `$EDITOR` on the prompt; saving returns the text to the input box.

## Interrupting and steering

This is the most important skill in the interface. Claude works in an agentic loop (gather context, act, verify), and you are part of the loop.

```mermaid
stateDiagram-v2
  [*] --> Working: Enter
  Working --> Working: you type + Enter (message queued, delivered after current tool calls)
  Working --> Stopped: Esc (keeps work done so far)
  Stopped --> Working: new instruction
  Working --> Background: Ctrl+B (move running Bash/agent to background)
  Stopped --> Rewind: Esc Esc on empty prompt
  Rewind --> Stopped: restore code and/or conversation
  Working --> Idle: turn ends
  Idle --> Working: next prompt
```

- **`Esc`** stops the current response or tool call mid-turn and keeps everything done so far. Use it the moment Claude heads somewhere you did not intend; a one-line redirect is cheap, a wrong 20-file edit is not. On a permission prompt, `Esc` declines the action.
- **Queue instead of interrupt.** Type a message and press `Enter` while Claude works: it is queued (shown in gray) and handed to Claude as soon as the current tool calls finish, *within the same turn*. Commands and `!` commands wait until the turn ends. `Ctrl+Enter` (or `Ctrl+X Ctrl+S` in terminals without extended keys) sends what you queued immediately. Press `Up` from the first line to take queued messages back for editing.
- **`Esc` `Esc`** on an empty prompt opens the **rewind menu** (same as `/rewind`): restore code, conversation, or both to an earlier prompt, or summarize part of the conversation. With text in the prompt, double `Esc` clears it instead (and saves the draft to history). Checkpoints are covered in [Sessions, context window and cost](lesson:cc-sessions-context).
- **`/btw <question>`** asks a side question answered from what is already in context, with no tools, and *never added to history*. Perfect for "what was that config file called again?" while Claude keeps working.
- **`Ctrl+C`** interrupts; on an idle prompt the first press clears input and a second exits. Press `Up` to recover a draft you cleared with `Ctrl+C`.

The official best-practices guidance distills steering into one rule: watch the first minute, press `Esc` the moment Claude drifts, and after two failed corrections run `/clear` and write a better prompt instead of a third correction.

## Keyboard shortcuts worth memorizing

| Shortcut | Action |
|---|---|
| `Esc` | Interrupt Claude / close dialog / decline permission |
| `Esc` `Esc` | Clear draft, or open rewind menu when input is empty |
| `Shift+Tab` | Cycle permission modes (Manual → acceptEdits → plan → bypass/auto where available); at the plan approval prompt it *approves* the plan |
| `Ctrl+R` | Reverse-search prompt history (fullscreen opens a dialog; `Ctrl+S` there cycles session/project/all projects) |
| `Ctrl+O` | Transcript viewer (full tool detail, thinking, timestamps) |
| `Ctrl+B` | Background the running Bash command or agent (tmux users press twice) |
| `Ctrl+T` | Toggle Claude's task checklist |
| `Ctrl+G` | Edit the prompt in your external editor |
| `Ctrl+S` | Stash the current prompt; press again on an empty prompt to restore it |
| `Ctrl+L` | Redraw a garbled screen (keeps history) |
| `Ctrl+D` | Exit (press twice) |
| `Ctrl+X Ctrl+K` | Stop all background subagents (press twice within 3 s) |
| `Option+P` / `Alt+P` | Switch model without clearing your prompt |
| `Option+T` / `Alt+T` | Toggle extended thinking (no effect on Opus 5.5, Sonnet 5.5, Haiku 5.5 or Fable, which always think) |
| `Option+O` / `Alt+O` | Toggle fast mode |
| `Up` / `Down` | Move within multiline input, then navigate history (history is per working directory and spans past sessions) |

On macOS, `Alt`-based word motions (`Alt+B`, `Alt+F`, `Alt+D`) require "Option as Meta" in your terminal; `Option+T`/`P`/`O` work without it. Readline editing keys (`Ctrl+A`, `Ctrl+E`, `Ctrl+K`, `Ctrl+U`, `Ctrl+W`, `Ctrl+Y`) behave as in your shell. Remapping most actions is done in `~/.claude/keybindings.json` via `/keybindings` ([Output styles, status line and keybindings](lesson:cc-customization)).

## Vim mode

Enable it under `/config` → **Editor mode** (the old `/vim` command was removed in v2.1.92), or in settings:

```json title="~/.claude/settings.json"
{
  "editorMode": "vim",
  "vimInsertModeRemaps": { "jj": "<Esc>" }
}
```

You get NORMAL/INSERT/VISUAL modes with the usual motions (`w`, `b`, `e`, `0`, `$`, `gg`, `G`, `f{char}`, `%`), operators (`d`, `c`, `y`, `p`, `.`, `u`) and text objects (`iw`, `i"`, `i(`, `a{`). In vim mode, the rewind menu opens with `Esc` `Esc` from NORMAL mode, and `/` in NORMAL mode opens history search. `vimInsertModeRemaps` is read only from user, `--settings` and managed settings, so a cloned repo cannot remap your keys.

## The task list (to-do display)

For multi-step work Claude can keep a checklist with pending / in-progress / done indicators, toggled with `Ctrl+T` (shows up to five items; ask "show me all tasks" for the rest). Two current-version facts matter:

- The task-tracking tools (`TaskCreate`, `TaskGet`, `TaskList`, `TaskUpdate`, or the legacy `TodoWrite`) are provided by default only on **Opus 4.7, Sonnet 4.6, Haiku 4.5 and earlier**. Newer models track multi-step work without a written checklist, so the list stays empty unless you opt in with `CLAUDE_CODE_ENABLE_TODO_TOOLS=1` (or name a task tool in `--allowedTools`/`--tools`). Background and cloud sessions always have them.
- Tasks persist across compaction, and `CLAUDE_CODE_TASK_LIST_ID=my-project claude` shares one list across sessions via `~/.claude/tasks/`.

Do not confuse the task list (`Ctrl+T`) with background work: `/tasks` lists running shells and subagents.

## Ambient helpers

- **Prompt suggestions**: grayed-out next-prompt ideas; `Tab` or `Right` accepts. They cost a small cache-read request; turn off in `/config` or with `promptSuggestionEnabled: false`.
- **Session recap**: after you have been away a few minutes, a one-line recap of the session; `/recap` on demand.
- **Usage-limit auto-continue**: on a subscription, when a usage limit stops Claude mid-task, the open session waits and continues on its own after the reset (cancel with `Esc`).
- **`/diff`**: review the working tree and per-turn edits without leaving the session (a live side panel in fullscreen).

:::tip A fast context-loading habit
Instead of "look at the auth code", write "in @src/auth/session.ts, refreshToken() races with logout(); see the failing test output below" and paste the output. You saved Claude three exploratory tool calls and pinned the exact target.
:::

:::pitfall Queued messages vs interrupts
Pressing `Esc` to add a small clarification throws away the momentum of a good turn. If the direction is right and you only want to add information, type it and press `Enter`: it is queued and delivered after the current tool calls. Reserve `Esc` for wrong direction.
:::

:::exam
Exams in this area test *behavioral* knowledge rather than key trivia: that `Esc` stops Claude while preserving work, that double-`Esc` opens rewind/checkpoints, that `Shift+Tab` cycles permission modes into plan mode, and that `@` mentions add file contents directly to context. A distractor pattern is "restart the session to change direction", which is almost never the preferred answer when an interrupt or rewind exists.
:::

:::key
- Prefixes: `/` command or skill, `!` shell mode (output enters context and Claude responds), `@` attach files, directory listings or MCP resources.
- `Esc` interrupts and keeps work; typing + `Enter` mid-turn queues a message instead of interrupting.
- `Esc` `Esc` on an empty prompt opens the rewind menu; `/btw` asks a side question that never enters history.
- `Ctrl+O` transcript viewer, `Ctrl+R` history search, `Ctrl+B` background, `Ctrl+T` task list, `Ctrl+G` external editor.
- The `#` memory shortcut was removed: ask Claude to remember, or edit via `/memory`.
- Vim mode lives in `/config` → Editor mode; `/vim` no longer exists.
:::

```quiz
[
  {"q":"Claude is midway through a correct refactor and you want to add that the old API must stay exported for one release. What is the best action?","options":["Press Esc, then restate the whole task with the new constraint","Type the note and press Enter so it is queued for this turn","Run /clear and start over including the extra requirement","Wait for the turn to end, then rewind and re-prompt it"],"answer":1,"explain":"Messages typed while Claude works are queued and passed to Claude as soon as the current tool calls finish, within the same turn. Esc is for a wrong direction, not for adding information."},
  {"q":"What does pressing Esc twice on an empty prompt do?","options":["Exits the session after a confirmation","Opens the rewind menu for checkpoints","Toggles vim editor mode on or off","Clears the context window like /clear"],"answer":1,"explain":"Double Esc with empty input opens the rewind (checkpoint) menu, equivalent to /rewind. With text in the input it clears the draft instead."},
  {"q":"You run `! pytest -x` in the prompt. What happens?","options":["Claude asks permission first, then runs pytest for you","It runs directly; output enters context and Claude replies","Output is displayed but deliberately kept out of context","It is sent as text and Claude decides whether to run it"],"answer":1,"explain":"Shell mode runs the command without Claude interpreting or approving it, adds command and output to context, and Claude replies automatically unless respondToBashCommands is false."},
  {"q":"Which statement about @ mentions is correct?","options":["A directory mention inlines the contents of every file in it","A file mention attaches content plus nearby CLAUDE.md files","PreToolUse hooks fire for each @ mention before it is added","They only work for files Claude has already read this session"],"answer":1,"explain":"File mentions attach content (within the Read limit) and load CLAUDE.md files from that file's directory and parents; directory mentions attach listings. No tool call happens, so PreToolUse hooks do not run; use Read deny rules to protect files."},
  {"q":"A tutorial says to start a message with # to save a memory. On a current version, what should you do instead?","options":["Start the message with ## instead","Ask Claude to remember it, or use /memory","Enable legacy shortcuts in /config","Prefix the message with /vim first"],"answer":1,"explain":"The # quick-memory shortcut was removed. Ask Claude directly (auto memory, or 'add this to CLAUDE.md') or open the files with /memory."}
]
```

```flashcards
[
  {"front": "Interrupt Claude but keep the work done so far", "back": "`Esc`"},
  {"front": "Open the rewind menu from the keyboard", "back": "`Esc` `Esc` on an empty prompt (same as `/rewind`)"},
  {"front": "Queue a message without interrupting", "back": "Type it and press `Enter` while Claude works; `Ctrl+Enter` sends queued messages now"},
  {"front": "Transcript viewer with full tool output and thinking", "back": "`Ctrl+O`"},
  {"front": "Background a running command or agent", "back": "`Ctrl+B` (twice under tmux)"},
  {"front": "Side question that never enters history", "back": "`/btw <question>` (no tool access)"},
  {"front": "Newline in any terminal", "back": "`\\` then `Enter`, or `Ctrl+J`; `/terminal-setup` installs Shift+Enter for VS Code, Cursor, Alacritty, Zed"},
  {"front": "Paste an image", "back": "`Ctrl+V` (`Cmd+V` in iTerm2, `Alt+V` on Windows/WSL); becomes an `[Image #N]` chip"},
  {"front": "Enable vim editing", "back": "`/config` → Editor mode, or `\"editorMode\": \"vim\"` in user settings"},
  {"front": "Show Claude's task checklist", "back": "`Ctrl+T` (task tools are default only on older models; opt in with CLAUDE_CODE_ENABLE_TODO_TOOLS=1)"}
]
```
