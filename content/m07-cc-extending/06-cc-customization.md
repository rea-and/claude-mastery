---
id: cc-customization
title: "Output styles, status line and keybindings"
minutes: 20
level: intermediate
certs: ["CCDV-F:claude-code"]
summary: "Shape how Claude responds with built-in and custom output styles, build a live status line from the JSON Claude Code pipes to your script, remap shortcuts in keybindings.json, and set up themes, terminal integration and notifications."
---

Once Claude Code is part of your daily loop, small frictions compound. Responses may be longer than you want. You can't tell how full the context is or which branch you're on. Shift+Enter submits instead of adding a newline. You miss the moment Claude stops to ask for permission. This lesson covers the presentation layer: **output styles** (how Claude talks), the **status line** (what you see at a glance), **keybindings**, **themes**, terminal setup, and **notifications**. None of these change *what* Claude is allowed to do. That is the job of [settings](lesson:cc-settings) and [permissions](lesson:cc-permissions-sandbox).

```mermaid
flowchart TB
  subgraph Model["Changes what Claude is told"]
    OS["Output style: system prompt instructions"]
  end
  subgraph UI["Changes only your terminal UI"]
    SL["statusLine: script reads JSON on stdin"]
    KB["~/.claude/keybindings.json"]
    TH["/theme and ~/.claude/themes/*.json"]
    NT["preferredNotifChannel / Notification hook"]
  end
  OS -->|"costs input tokens, cached"| API["Claude API"]
  SL -->|"runs locally, no tokens"| T["Terminal"]
  KB --> T
  TH --> T
  NT --> T
```

## Output styles

An output style is a set of instructions that Claude Code adds to the **system prompt** for every request in a session. It sets Claude's role, tone and format once, so you don't repeat "be brief" in each prompt. Because it is an instruction, it is **not enforced**. Use a [hook](lesson:cc-hooks) for anything that must happen every time.

### Built-in styles

| Style | Effect | When |
| :- | :- | :- |
| **Default** | No style instructions; the standard software-engineering system prompt | Normal work |
| **Proactive** | Starts implementing immediately and makes reasonable assumptions on routine decisions. Doesn't enter plan mode unless asked. Still checks in conversation before destructive or production-affecting actions | You'll course-correct rather than answer questions |
| **Concise** | Leads with the result and drops preamble, narration and recaps. Simple questions get 1–3 sentences. Errors, failing tests, security warnings and destructive-action confirmations stay complete | Default is too wordy |
| **Explanatory** | Adds short `★ Insight` blocks explaining the choices behind the code | Learning a codebase |
| **Learning** | Insight blocks, plus Claude leaves `TODO(human)` spots for you to write design-relevant code, then waits | Hands-on practice |

Proactive does **not** change your permission mode. Permission prompts still appear exactly as before. It is a common confusion: style shapes communication, and the permission mode gates tools (see [permission modes](lesson:cc-models-modes)).

### Switching styles

- `/output-style concise` switches by name, ignoring case. With no argument it lists styles and marks the current one. It also works in `-p` and Agent SDK sessions.
- `/config` → **Output style** opens a menu.
- In settings: `"outputStyle": "Explanatory"`. This value **is** case-sensitive: `explanatory` silently falls back to Default.

The command and menus save to `.claude/settings.local.json`. To set a personal default across projects, put `outputStyle` in `~/.claude/settings.json`. Project files take precedence over it. A switch applies from your next message. The system prompt changes, so the first request after a switch pays a prompt-cache miss.

### Custom styles

A custom style is a Markdown file with frontmatter. Locations: `~/.claude/output-styles/` (user), `.claude/output-styles/` (project), or the managed settings directory. Project styles load from every `.claude/output-styles/` between the working directory and the repo root, and the closest one wins on a name clash.

```markdown title=".claude/output-styles/reviewer.md"
---
name: Strict reviewer
description: Terse, severity-tagged findings; no praise, no restating the diff
keep-coding-instructions: true
---

You are reviewing code with a senior engineer who wants signal only.

- Lead with a one-line verdict: SHIP, SHIP WITH FIXES, or BLOCK.
- List findings as `[severity] path:line — problem — concrete fix`.
  Severities: `critical` (data loss, security, crash), `major` (wrong behavior), `minor` (maintainability).
- Never comment on formatting the linter already enforces.
- If you are unsure whether something is a bug, say what you would check, not "might be an issue".
```

| Frontmatter key | Meaning |
| :- | :- |
| `name` | Picker name (default: file name) |
| `description` | Shown in `/config` picker |
| `keep-coding-instructions` | Default `false`. `true` keeps Claude Code's built-in software-engineering section (scoping changes, comments, verification) alongside your style |
| `force-for-plugin` | Plugin styles only: apply automatically when the plugin is enabled, overriding the user's `outputStyle` |

The key design decision is `keep-coding-instructions`. A custom style **drops** the built-in engineering guidance unless you set it to `true`. Leave it out when Claude isn't coding, for example when you've turned it into a writing assistant or data analyst. Keep it when you're only changing tone or format. Misspelled keys are ignored silently. Claude Code reads style files at startup, so restart after creating or editing one.

Styles apply to the main conversation and to a **fork** (which inherits the parent's system prompt). They do *not* apply to other subagents, which run their own system prompt (see [subagents](lesson:cc-subagents)). Plugins can ship styles in `output-styles/` (see [plugins](lesson:cc-plugins)).

:::tip Output style vs the alternatives
Every response in a voice or format → output style. Project facts and conventions → [CLAUDE.md](lesson:cc-claude-md). One kind of task → [skill](lesson:cc-skills-commands). Must happen without exception → [hook](lesson:cc-hooks). Focused helper with its own tools → [subagent](lesson:cc-subagents). One-off addition at launch → `--append-system-prompt` (see [headless mode](lesson:cc-headless)).
:::

:::exam Where does a behavior belong?
Scenario questions describe a need ("every response must be terse", "the team's test conventions", "always run the formatter after edits") and offer output style, CLAUDE.md, skill and hook as options. The test is enforcement vs instruction and always-on vs on-demand. The classic distractor is putting a guaranteed behavior, such as formatting or blocking, into an output style or CLAUDE.md. Instructions are probabilistic and hooks are deterministic.
:::

## The status line

The status line is a row at the bottom of the interface whose content **your command** produces. Claude Code runs the command, pipes a JSON document describing the session to its **stdin**, and displays whatever it prints to **stdout**. It runs locally and consumes **no API tokens**.

### Configure it

The quickest route is `/statusline show model, git branch and context % as a bar`. Claude writes a script into `~/.claude/` and updates your settings. To configure it manually:

```json title="~/.claude/settings.json"
{
  "statusLine": {
    "type": "command",
    "command": "~/.claude/statusline.sh",
    "padding": 0,
    "refreshInterval": 5
  }
}
```

| Field | Meaning |
| :- | :- |
| `type` | `"command"` |
| `command` | Script path or inline shell command (runs in a shell) |
| `padding` | Extra horizontal characters, default `0` |
| `refreshInterval` | Also re-run every N seconds (min `1`), useful for clocks or when the session idles while background subagents work |
| `hideVimModeIndicator` | `true` hides the built-in `-- INSERT --` if your script renders `vim.mode` |

The script runs at session start, on each new assistant message, after `/compact`, on permission-mode or vim-mode changes, when `refreshInterval` elapses, and when a rate-limit window or warm prompt cache reaches its reset or expiry time. Updates are **debounced at 300 ms**, and a new trigger cancels an in-flight script. Output appears only after the script **exits 0**. A non-zero exit or empty output blanks the line. Multiple `echo`s produce multiple rows. ANSI colors and OSC 8 hyperlinks work. Width arrives in `$COLUMNS`. Keep output at least 4 columns narrower than the terminal, or it gets cut off with `…`.

### The JSON on stdin

The most useful fields:

| Field | Content |
| :- | :- |
| `model.id`, `model.display_name` | Current model |
| `workspace.current_dir`, `workspace.project_dir`, `workspace.added_dirs` | Directories (`cwd` mirrors `current_dir`) |
| `workspace.repo.{host,owner,name}` | Parsed from `origin` (absent outside git) |
| `context_window.used_percentage`, `.remaining_percentage`, `.context_window_size`, `.current_usage` | Context fill (percentages may be `null` early) |
| `cost.total_cost_usd`, `cost.total_duration_ms`, `cost.total_api_duration_ms`, `cost.total_lines_added/removed` | Client-side list-price estimate and timings |
| `effort.level`, `thinking.enabled`, `fast_mode` | Reasoning settings |
| `rate_limits.five_hour.used_percentage` / `.resets_at`, `rate_limits.seven_day.*` | Subscribers only, after the first response |
| `prompt_cache.{warm,hit_ratio,expires_at,…}` | Cache health of the main conversation |
| `session_id`, `session_name`, `transcript_path`, `version`, `output_style.name` | Session identity |
| `vim.mode`, `agent.name`, `pr.{number,url,review_state}`, `worktree.*` | Present only when applicable |

Many fields can be **absent** or **null**, so always use fallbacks (`// 0`, `// empty` in jq).

```bash title="~/.claude/statusline.sh"
#!/usr/bin/env bash
# Status line: model | repo:branch | context bar | cost | 5h limit
input=$(cat)

model=$(jq -r '.model.display_name // "?"' <<<"$input")
dir=$(jq -r '.workspace.current_dir // .cwd' <<<"$input")
pct=$(jq -r '.context_window.used_percentage // 0 | floor' <<<"$input")
cost=$(jq -r '.cost.total_cost_usd // 0' <<<"$input")
five=$(jq -r '.rate_limits.five_hour.used_percentage // empty' <<<"$input")

# Cache git branch for 5s: the script runs often and git can be slow in big repos
cache="/tmp/cc-statusline-branch-$(jq -r '.session_id // "x"' <<<"$input")"
if [[ ! -f $cache || $(( $(date +%s) - $(stat -f %m "$cache" 2>/dev/null || stat -c %Y "$cache") )) -gt 5 ]]; then
  git -C "$dir" branch --show-current 2>/dev/null >"$cache" || : >"$cache"
fi
branch=$(<"$cache")

# 10-cell bar, colored by fill
filled=$(( pct / 10 )); empty=$(( 10 - filled ))
printf -v bar '%*s' "$filled" ''; bar=${bar// /▓}
printf -v pad '%*s' "$empty" '';  bar+=${pad// /░}
if   (( pct >= 80 )); then c='\033[31m'
elif (( pct >= 50 )); then c='\033[33m'
else c='\033[32m'; fi

line="[$model] ${dir##*/}${branch:+:$branch} ${c}${bar}\033[0m ${pct}% \$$(printf '%.2f' "$cost")"
[[ -n $five ]] && line+=" 5h:${five%.*}%"
printf '%b\n' "$line"
```

Test it without starting Claude: `echo '{"model":{"display_name":"Opus"},"workspace":{"current_dir":"/tmp/app"},"context_window":{"used_percentage":63},"cost":{"total_cost_usd":0.42}}' | ~/.claude/statusline.sh`. Make it executable (`chmod +x`).

:::pitfall Why is my status line blank?
Work through these causes. The script isn't executable. It prints to stderr instead of stdout. It exits non-zero. The folder isn't **trusted** yet (`statusLine` runs a shell command, so it follows the same workspace-trust rule as hooks). `disableAllHooks` is true. Your org sets `allowManagedHooksOnly`, which means only a managed `statusLine` runs. Run `claude --debug` to see the script's stderr and exit code.
:::

## Keybindings

Run `/keybindings` to create or open `~/.claude/keybindings.json`. Changes are **hot-reloaded** with no restart. The file holds a `bindings` array of blocks, each with a `context` and a map from keystroke to action. Set an action to `null` to unbind a default.

```json title="~/.claude/keybindings.json"
{
  "$schema": "https://www.schemastore.org/claude-code-keybindings.json",
  "$docs": "https://code.claude.com/docs/en/keybindings",
  "bindings": [
    {
      "context": "Chat",
      "bindings": {
        "ctrl+e": "chat:externalEditor",
        "shift+enter": "chat:submit",
        "enter": "chat:newline",
        "meta+g": "command:compact",
        "ctrl+k ctrl+p": "chat:modelPicker",
        "ctrl+s": null
      }
    },
    {
      "context": "Global",
      "bindings": { "ctrl+t": null }
    }
  ]
}
```

That example swaps Enter and Shift+Enter, binds Option/Alt+G to run `/compact` via the `command:<name>` action, adds a **chord**, and unbinds two defaults.

- **Contexts** say where a binding applies: `Global`, `Chat`, `Autocomplete`, `Confirmation`, `Transcript`, `HistorySearch`, `Task`, `Settings`, `ThemePicker`, `Select`, `Plugin`, `DiffDialog`, `ModelPicker`, `Scroll`, `Agents`, plus mod-related `Pane`/`AbovePrompt*` and others.
- **Actions** are namespaced: `app:interrupt`, `app:toggleTranscript` (Ctrl+O), `app:toggleTodos` (Ctrl+T), `history:search` (Ctrl+R), `chat:cycleMode` (Shift+Tab), `chat:modelPicker` (Meta+P), `chat:thinkingToggle` (Meta+T), `chat:fastMode` (Meta+O), `chat:newline` (Ctrl+J), `chat:stash` (Ctrl+S), `chat:externalEditor` (Ctrl+G), `command:<name>`.
- **Modifiers**: `ctrl`, `shift`, `alt`/`opt`/`option`/`meta`, `cmd`/`super`. `cmd` only works in terminals that report Super, such as those using the Kitty protocol, so prefer `ctrl`/`meta`.
- **Chords** are space-separated, for example `ctrl+k ctrl+s`. Press each key within 3 seconds of the previous one.
- **Reserved**, not rebindable: Ctrl+C, Ctrl+D, Ctrl+M (= Enter), Ctrl+[ (= Esc), Ctrl+I (= Tab), Ctrl+H. Watch for multiplexer conflicts: Ctrl+B (tmux), Ctrl+A (screen), Ctrl+Z (suspend).
- **Validation**: bad JSON, misspelled modifiers (`ctl+k`), a stray space (`ctrl+ k` becomes a chord that never fires), unknown contexts or actions, and duplicates are all logged as warnings. Run `claude --debug` to see them.

Vim motions can't be remapped here. Enable vim mode with `"editorMode": "vim"` (or `/config`) and use `vimInsertModeRemaps` for sequences like `jj` → Escape.

## Themes and terminal setup

**Themes.** `/theme` (or `/config`) picks a preset: `dark`, `light`, their `-daltonized` and `-ansi` variants, or auto-detect from your terminal background. Custom themes are JSON files in `~/.claude/themes/`. The file slug becomes `custom:<slug>`, and the folder is watched for live reload.

```json title="~/.claude/themes/midnight.json"
{
  "name": "Midnight",
  "base": "dark",
  "overrides": {
    "claude": "#a78bfa",
    "planMode": "#38bdf8",
    "diffAdded": "#14532d",
    "diffRemoved": "#7f1d1d",
    "error": "#ff5555"
  }
}
```

Colors accept `#rrggbb`, `#rgb`, `rgb(r,g,b)`, `ansi256(n)` or `ansi:<name>`. Unknown tokens are ignored. Claude Code never changes your terminal's own color scheme.

**Terminal setup.**

- **Newlines**: Ctrl+J, or `\` then Enter, works everywhere. Shift+Enter works natively in Ghostty, Kitty, iTerm2, WezTerm, Warp and Windows Terminal 1.25+. Run `/terminal-setup` once for VS Code, Cursor, Alacritty < 0.16 and Zed. Run it in the host terminal, not inside tmux.
- **Option as Meta on macOS** is needed for Meta shortcuts such as Option+P. In Apple Terminal, enable "Use Option as Meta Key". In iTerm2, set the Option keys to "Esc+". In VS Code, set `"terminal.integrated.macOptionIsMeta": true`.
- **tmux**: add `set -g allow-passthrough on`, `set -g focus-events on`, `set -s extended-keys on`, and `set -as terminal-features 'xterm*:extkeys'` to get Shift+Enter and forwarded notifications.
- **Flicker**: switch to fullscreen rendering with `/tui fullscreen`. Inside it you scroll within Claude Code rather than through native scrollback.

## Notifications

When Claude finishes or pauses for a permission prompt while you seem to be away, Claude Code fires a notification. By default, Ghostty, Kitty and iTerm2 get a desktop notification. iTerm2 needs "Notification Center Alerts" plus "Send escape sequence-generated alerts" enabled. Apple Terminal gets at most a silent bell, and other terminals get nothing. To force a bell character anywhere:

```json title="~/.claude/settings.json"
{ "preferredNotifChannel": "terminal_bell" }
```

For anything richer, such as a sound, a desktop banner on Linux, or a Slack ping, add a `Notification` hook. Hooks run *alongside* the built-in notification rather than replacing it. The event, matchers and payload are covered in [hooks](lesson:cc-hooks).

```json title="~/.claude/settings.json"
{
  "hooks": {
    "Notification": [
      { "hooks": [ { "type": "command", "command": "afplay /System/Library/Sounds/Glass.aiff" } ] }
    ]
  }
}
```

:::lab Build your cockpit (15 min)
1. Run `/output-style concise`, ask a question, then `/output-style default` and compare.
2. Create `.claude/output-styles/reviewer.md` from above, restart, select it, and ask for a review of a recent diff.
3. Save the status line script, `chmod +x` it, pipe the mock JSON through it, then add `statusLine` to settings.
4. Run `/keybindings`, bind `meta+g` to `command:compact`, and confirm it works without restarting.
5. Add the `Notification` hook, start a long task, switch apps, and confirm you hear the sound when Claude needs you.
:::

:::key
- Output styles modify the **system prompt** for every response. Built-ins: Default, Proactive, Concise, Explanatory, Learning. They are instructions, not enforcement, and Proactive doesn't change permission mode.
- Custom styles live in `~/.claude/output-styles/` or `.claude/output-styles/`, with frontmatter `name`, `description` and `keep-coding-instructions` (default false, which drops the built-in engineering guidance), plus `force-for-plugin` for plugin styles.
- `outputStyle` in settings is case-sensitive. `/output-style` is not. Styles don't affect non-fork subagents.
- `statusLine` `{type: "command", command, padding, refreshInterval}` runs your script with session JSON on stdin. It costs no tokens, shows stdout only after exit 0, is debounced at 300 ms, and needs workspace trust.
- `~/.claude/keybindings.json` holds `bindings[]` of `{context, bindings}`. `null` unbinds, chords are space-separated, `command:<name>` runs a slash command, and changes hot-reload.
- Themes live in `~/.claude/themes/*.json` (`name`, `base`, `overrides`). Notifications go through `preferredNotifChannel` or a `Notification` hook.
:::

```quiz
[
  {"q": "You set `\"outputStyle\": \"concise\"` in `.claude/settings.json`, but Claude keeps answering at Default length. Why?", "options": ["Output styles only apply after `/clear` starts a fresh conversation", "The value is case-sensitive; built-in names must be written `Concise`, or Default is used", "Project settings can't set an output style; only user settings can", "Concise must also be enabled with `keep-coding-instructions: true`"], "answer": 1, "explain": "The `outputStyle` settings value must match the style name exactly, and an unmatched value falls back to Default. The `/output-style` command ignores case, which is why it seemed to work there. Since v2.1.251 a switch applies from the next message, so `/clear` isn't needed."},
  {"q": "You create a custom output style that makes Claude respond as a terse technical writer, and notice Claude has stopped verifying its code changes and scoping edits carefully. What fixes this while keeping the style?", "options": ["Add `force-for-plugin: true` to the style's frontmatter", "Add `keep-coding-instructions: true` to the style's frontmatter", "Move the file to `~/.claude/output-styles/` so it layers on Default", "Switch the permission mode to plan so Claude reviews before editing"], "answer": 1, "explain": "Custom styles drop Claude Code's built-in software-engineering instructions unless `keep-coding-instructions: true` is set. `force-for-plugin` only applies to plugin-shipped styles. The file's location doesn't affect which instructions are included."},
  {"q": "Your team requires `prettier` to run after every file Claude edits. A colleague proposes adding \"always run prettier after editing\" to a custom output style. What is the better approach?", "options": ["Put it in CLAUDE.md instead, since CLAUDE.md is loaded into every single session", "Use a PostToolUse hook on Write|Edit; output styles aren't guaranteed", "Put it in the status line script so it runs after each response is rendered", "Use the built-in Proactive output style, which runs formatters automatically"], "answer": 1, "explain": "Output styles and CLAUDE.md are probabilistic instructions. A guaranteed, every-time action belongs in a hook that the harness runs deterministically. The status line only renders text and has no role in editing files."},
  {"q": "Your status line script works when you run it by hand but shows nothing in Claude Code. Which is NOT a plausible cause?", "options": ["The script exits with a non-zero code even though it prints output", "The workspace trust dialog hasn't been accepted yet for this project folder", "The script writes its output to stderr instead of to stdout", "The status line consumes API tokens and your rate limit is exhausted"], "answer": 3, "explain": "The status line runs locally and consumes no API tokens. A non-zero exit, output on stderr, an untrusted workspace, `disableAllHooks`, or `allowManagedHooksOnly` can all leave it blank."},
  {"q": "Which keybindings.json entry makes Option+G run `/compact` from the prompt?", "options": ["`{\"context\": \"Global\", \"bindings\": {\"option-g\": \"slash:/compact\"}}`", "`{\"context\": \"Chat\", \"bindings\": {\"meta+g\": \"command:compact\"}}`", "`{\"context\": \"Chat\", \"bindings\": {\"meta + g\": \"command:compact\"}}`", "`{\"context\": \"Global\", \"bindings\": {\"cmd+g\": \"command:/compact\"}}`"], "answer": 1, "explain": "Modifiers join with `+` and no spaces (a space turns the binding into a chord). The `command:<name>` action runs a slash command, and the Chat context covers the prompt input. On macOS, Option must also send Meta in your terminal."}
]
```

```flashcards
[
  {"front": "Five built-in output styles", "back": "Default, Proactive, Concise, Explanatory, Learning."},
  {"front": "keep-coding-instructions", "back": "Output style frontmatter, default false. true keeps Claude Code's built-in software-engineering section; otherwise a custom style drops it."},
  {"front": "Where are custom output styles stored?", "back": "~/.claude/output-styles/ (user), .claude/output-styles/ (project, closest wins), or the managed settings directory; plugins use output-styles/."},
  {"front": "Do output styles apply to subagents?", "back": "Only to the main conversation and forks (which inherit the system prompt); other subagents use their own system prompt."},
  {"front": "statusLine settings shape", "back": "{\"type\": \"command\", \"command\": \"~/.claude/statusline.sh\", \"padding\": 0, \"refreshInterval\": N} — script gets session JSON on stdin, prints to stdout."},
  {"front": "When is status line output shown?", "back": "Only after the script exits 0 with stdout output; updates debounced 300ms; in-flight run cancelled by a new trigger; needs workspace trust."},
  {"front": "keybindings.json structure", "back": "~/.claude/keybindings.json: {\"bindings\": [{\"context\": \"Chat\", \"bindings\": {\"ctrl+e\": \"chat:externalEditor\", \"ctrl+s\": null}}]} — null unbinds; hot-reloaded."},
  {"front": "Chord syntax and timeout", "back": "Space-separated keystrokes, e.g. \"ctrl+k ctrl+s\"; each within 3 seconds of the previous."},
  {"front": "Force a terminal bell for notifications", "back": "\"preferredNotifChannel\": \"terminal_bell\" in settings; or add a Notification hook (runs alongside built-in)."},
  {"front": "Custom theme file format", "back": "~/.claude/themes/<slug>.json with name, base (dark/light/...-daltonized/...-ansi), overrides {token: color}; selected as custom:<slug>."}
]
```
