# sigma

Σ — my collection of plugins for the [pi](https://github.com/earendil-works) agent.
The sum of my pieces, kept separate so I can install and change only what I want.

## Extensions

| Extension | What it does | Idle cost |
|-----------|--------------|-----------|
| `hello`   | The "hello world": draws a one-line footer. A base for learning. | none |
| `claude-mode` | Two-line footer: project path, model, active profile, branch, context bar, tokens, thinking level and cost. Optional Claude model aliases. | none — one preference read at session start |
| `wsl-clipboard-image` | Pastes images from the Windows clipboard into the prompt with `Alt+V` (or the `wsl-paste-image` command) and shows a spinner while loading. Reads the native clipboard via `powershell.exe` and tries several formats (PNG, file, bitmap), so it also works with `Win+V` history. WSL only. | none — `powershell.exe` and the spinner only run during a paste |
| `context` | `/context`: what is filling the context window, itemised — system prompt, skills, context files and tool schemas grouped by MCP server or extension, with the compaction point marked. | none — computed when you run the command |
| `model-favorites` | Adds `/models` and `Alt+M` for a searchable, price-aware model picker where `Ctrl+F` toggles favorites and favorites rank first. | none — model metadata and configuration files are read only when the picker opens |
| `handoff` | `/handoff [focus]` creates a compact continuation prompt in a new session, then either switches to it or saves it for later. | none — one model request and session write when invoked |
| `usage` | `/usage`: remaining Codex allowance, reset times, credit balance and reset-credit expiry details. | none — one or two HTTP requests only when invoked |
| `undo-send` | Sends immediately; `Esc` cancels a plain-text turn before reply text or a committed tool call and returns the prompt to the editor. | none — terminal listener only while recovery is available or in progress |
| `visual-explainer-shiki` | Highlights TypeScript and TSX excerpts before a Visual Explainer render in Pi. | one filtered `tool_call` listener; Shiki loads on demand |
| `undo-clear` | Press `Alt+R` to recover the last draft cleared with `Ctrl+C`. | none — uses the editor's existing input and render cycle |

### `undo-clear`

When `Ctrl+C` clears a nonempty editor, `Alt+R to restore cleared text` appears as a dim
placeholder inside it. The placeholder disappears when you start typing, but `Alt+R`
still restores the last cleared draft once, above anything you've typed since then.
Pi's normal clear and double-`Ctrl+C` exit still work.
The draft is held in memory only, and discarded when the session ends or changes.

Try it with `pi -ne -e ./agent/extensions/undo-clear/index.ts`.

**Idle cost: none.** The placeholder uses Pi's existing editor render cycle; no
extra terminal listeners, processes, timers, watchers, or connections.

### `visual-explainer-shiki`

Load this extension alongside Visual Explainer. Write plain, HTML-escaped excerpts as
`<pre><code class="language-ts">…</code></pre>` or use `language-tsx` for TSX.
Call `visual_explainer` with `action: render` and `path` as usual. The hook updates
only the marked block contents in the `.src.html` before Visual Explainer reads it,
so the normal visual checks see the result. Unmarked code, inline code and blocks
that already contain markup are left as-is. To revise a highlighted excerpt,
replace its `<code>` contents with plain, escaped text. CLI renders do not trigger this hook.

To try it locally with Visual Explainer already loaded, run `npm ci` in Sigma,
then run `pi -e /path/to/sigma/agent/extensions/visual-explainer-shiki/index.ts`.
The extension does not need its own settings.

**Idle cost:** one filtered Pi listener; no timers, watchers, resident processes,
or connections. The highlighter is created only for eligible excerpts and disposed
after each render; imported modules remain cached after first use.

### `undo-send`

Requires Pi 1.8 or newer. Plain-text prompts in the terminal are sent immediately.
Press `Esc` while the hint is visible to interrupt the turn, remove it from the
active conversation, and restore the original prompt before any new draft. The
first nonblank reply text or committed tool call closes the window; reasoning
alone does not. Outside the window, `Esc` behaves as usual. Slash commands, image
prompts, blocking extension dialogs, and Pi's busy message queue are unchanged.

If the branch changes during cancellation, the extension won't rewind over
unrelated entries. The cancelled turn remains in the session tree, and
cancellation cannot recall a request the provider already received.
`PI_UNDO_SEND_MS=0` still disables the extension; other values no longer configure
a delay.

**Idle cost: none.** Only Pi event hooks and an internal command are registered.
The terminal listener exists only while recovery is available or in progress.
There are no timers, watchers, processes, or connections.

### `usage`

Run `/usage` after signing in with `/login` → OpenAI Codex (legacy).
The command also checks OpenAI first for compatible subscription tokens, but
Pi's newer OpenAI → Sign in with ChatGPT flow can issue tokens with encrypted
auth metadata instead of the account ID required by this internal usage API.
Those tokens cannot be used by this extension; keep that login for models and
configure the legacy provider separately for usage checks.
It works even when another provider's model is selected. Authentication and
token renewal use Pi's model registry; the extension does not read or write
credential files.

The command shows the remaining percentage, time until reset and local reset date
for each window returned by `https://chatgpt.com/backend-api/wham/usage`. Windows
are labelled by their actual duration, not their position in the response; an
absent five-hour or weekly window is not invented. This is subscription quota,
not session token usage, API billing or the general ChatGPT message allowance.
API keys are not supported. The endpoint is internal and may change.

The same response also supplies the credit balance (`credits`), including its
unlimited status, and available resets (`rate_limit_reset_credits.available_count`).
Missing values are shown as `not reported`, not zero. When resets are available,
a second request to `/wham/rate-limit-reset-credits` retrieves each reset's title
(or type), status, grant date and expiry. Remaining time uses nonzero months
(`mo`, approximated as 30 days), weeks (`w`), days (`d`), hours (`h`) and minutes
(`m`), for both quota resets and credit expiry. The exact local date is also
shown; an absent expiry is shown as `expiry not reported`, not unlimited.
The detail response supplies the latest available count. If that request fails,
quotas and credits are still shown with a detail-unavailable notice. No reset
credits are consumed.

Requests time out after ten seconds and refuse redirects so credentials cannot
be forwarded to another host. Errors are displayed without response bodies or
tokens. In the terminal, a spinner is shown only while the check is pending.
Results are notifications, not model-context messages.

```bash
pi -ne -e ./agent/extensions/usage/index.ts
node --experimental-strip-types --test agent/extensions/usage/*.test.ts
```

**Idle cost: none.** No processes, polling, timers, watchers, event listeners or
connections are started at idle. Only `/usage` resolves authentication and makes
up to two requests; simultaneous invocations are ignored while one is pending.

### `handoff`

```bash
/handoff
/handoff focus on the auth token issue and the proposed solution
/handoff-add-model
```

With no arguments, the command asks for an optional focus; leaving it blank
produces a general handoff. It summarizes the compaction-aware active context,
opens the result for editing, then offers to save and switch, save for later, or
cancel. A saved handoff is a normal named Pi session, linked to its parent and
available through `/resume`; its generated context is the first user message.

Preferred summarization models can be listed in `~/.pi/agent/handoff.json`:

```json
{
  "thinkingLevel": "low",
  "models": [
    "google/gemini-2.5-flash",
    "anthropic/claude-haiku-4-5"
  ]
}
```

Models are tried in order. Missing models, unavailable authentication, API
errors and empty responses fall through to the next candidate. The model active
in the current session is always added as the final fallback. Cancelling with
Escape stops immediately instead of trying another model. The configuration is
optional; without it, `/handoff` uses the active model directly.

`thinkingLevel` accepts `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, or
`max` and defaults to `low` when omitted. It is sent to reasoning-capable models;
non-reasoning models ignore it. `off` means the handoff does not request an
explicit reasoning effort, though a provider may still perform reasoning that
its model cannot disable. The completion notification reports the effective
handoff effort.

`/handoff-add-model` opens a searchable picker containing authenticated models
that are not already configured. The selected model's exact `provider/model-id`
is appended to the list. A missing file is created; malformed JSON is reported
and left untouched. Writes use a temporary file and atomic rename so a failed
write cannot leave a partial configuration. Ordering remains manual.

**Idle cost: none.** The extension registers one command and leaves no process,
timer, watcher or connection running. It reads the small configuration file,
makes model requests until one succeeds, and writes one session only when
`/handoff` is invoked.

### `model-favorites`

```bash
/models          # open the favorite-aware model picker
/models sonnet   # open with an initial search
```

Press `Alt+M` to open this picker directly. The built-in `/model` command remains
unchanged. Inside the favorites picker, `Ctrl+F` toggles the highlighted model as
a favorite. Favorites are stored in
`~/.pi/agent/model-favorites.json` and matching favorites are shown before other
search results.

Prices are the input (`↓`) and output (`↑`) rates in US dollars per million
tokens. They come from pi's model metadata and are right-aligned when the terminal
is wide enough. A dotted leader connects the selected model to its price; the
entire price column and leader are omitted on narrow terminals. Press `Tab` to
cycle between favorites-first, ascending-price and descending-price
sorting. Price sorting uses output price first and input price as the tiebreaker;
models without pricing remain last. Optional manual overrides can be added to
`~/.pi/agent/model-prices.json`:

```json
{
  "version": 1,
  "prices": {
    "anthropic/claude-sonnet-4-6": {
      "input": 3,
      "output": 15
    }
  }
}
```

The keys use `provider/model-id`. Overrides take precedence over model metadata,
so the same file also supports custom models or manual price updates.

This is a separate picker rather than a modification of pi's built-in picker:
pi does not currently expose hooks for changing that component's sorting or key
handling. The extension uses pi's public model registry and `setModel()` API.

**Idle cost: none.** It registers commands and a shortcut, but leaves no process,
timer, watcher or connection running. The small favorites and optional price files
are read on demand when the picker opens; models come from pi's catalogue already
held in memory.
| `profiles` | Several pi configurations in one install, switched with `/profile`. Swaps symlinks in `~/.pi/agent` so other plugins read a different `mcp.json`, `agents/`, `skills/`, `prompts/` and `AGENTS.md`, then reloads the current session. | none — a few path operations per switch, no watchers |

The `◆ <name>` segment appears only when `profiles` is in use — `claude-mode` reads
`~/.pi/agent/profiles/active` directly rather than importing from `profiles/`, so
the two stay separately installable and neither needs the other.

### `claude-mode`

- `/claude-mode on` enables model aliases here and saves the choice for new Pi sessions.
- `/claude-mode off` restores the original model names and saves that choice.
- `/claude-mode` applies the saved style to an already open Pi without changing the preference.

In Claude Mode, standard GPT-6 models use aliases in the footer: Luna → Haiku,
Terra → Sonnet, and Sol → Opus 5.5. Specialized variants and unrelated models
keep their real names. Claude Mode puts a muted `π` beside the path and hides the
provider label. Usage, cost, the actual provider, and model selection do not
change. Herdr's icons are controlled separately.

**Idle cost:** no added watchers, timers, background processes, signals or
connections. Pi reads the preference from its agent directory at session start
or on command. Changing this setting does not notify other running Pi sessions.

### `profiles`

```bash
/profile                      # pick a profile, then choose the session behavior
/profile study                # switch and keep this conversation (default)
/profile study --keep         # explicitly keep this conversation
/profile study --new          # switch and start a new session
/profile new study            # create an empty profile
/profile new study --from code  # create it as a copy
/profile delete study         # permanently delete an inactive profile
/profile disable              # restore real top-level paths before uninstalling
```

Which paths are profile-scoped is set in `~/.pi/agent/profiles/manifest.json`:

```json
{
  "swap": ["mcp.json", "agents/", "skills/", "prompts/", "AGENTS.md"],
  "blacklist": []
}
```

Anything not listed in `swap` is left alone — that is already the answer for
loose docs and one-off files, so they need no entry anywhere. The blacklist is
narrower: paths where listing them *by mistake* does real damage. Those are
hardcoded, cannot be removed by editing the manifest, and are skipped with a
warning rather than an error:

| Path | Why |
|------|-----|
| `auth.json`, `trust.json` | credentials and project trust — forking them fails silently |
| `git/`, `npm/`, `bin/`, `tmp/` | pi-managed runtime, heavy and machine-specific |
| `package.json`, package-manager lockfiles, `node_modules/`, `.npmrc` | dependency graph for shared extensions; generated modules are heavy and registry config may contain credentials |
| `fff/`, `missions/`, `run-history.jsonl`, `.playwright-mcp/` | extension indexes, durable subagent state, execution history and credential-bearing browser runtime |
| `mcp-cache.json`, `mcp-npx-cache.json`, `mcp-onboarding.json` | caches derived from `mcp.json`; keyed by config hash, so already correct shared |
| `sessions/` | shared across profiles on purpose |
| `settings.json`, `models-store.json` | global preference and provider catalogue |
| `extensions/`, `.git`, `profiles/` | swapping these removes the way back |

`blacklist` in the manifest only *adds* to that list. Entries are canonicalised
first, so `./auth.json` and `git/config` are caught too, and nothing outside
`~/.pi/agent` is ever accepted.

Deliberately **not** blacklisted: `keybindings.json` and plugin configs like
`pi-statusline.json`. Swapping those is a defensible choice and easily undone, so
the option stays open.

The store lives **inside** `~/.pi/agent` so a dotfiles repo tracking that
directory versions the profiles too, and the symlinks it writes are relative
(`mcp.json -> profiles/code/mcp.json`) so they survive being cloned to a
different home directory. Track `manifest.json` and the profile directories;
ignore `profiles/active`, `profiles/lock` and `profiles/disable-lock`, which are
machine-local.

Profile names must match `[A-Za-z0-9][A-Za-z0-9._-]*`; plugin-owned names and
command verbs (`active`, `lock`, `disable-lock`, `manifest.json`, `new`, `delete`,
`disable`) are reserved. `--from` only accepts an existing profile.

Deleting is available through `/profile delete <name>` and the `/profile` picker.
It refuses to delete the active profile or one held by another live Pi instance,
and requires typing the profile name exactly before removing it. No restart is
needed; the profile list is read on each command.

After you pick a different profile, **Keep current session** is selected by
default, with **Start a new session** just below it. Direct switches keep the
conversation unless you pass `--new`. `/resume` uses the last profile
recorded for that session. Once a session has used multiple profiles, the agent
is reminded each turn that older tool calls are history, not a list of
available tools.

Running `/profile <current>` re-checks the symlinks and adopts any newly listed
path, which is how you install a new plugin's config into the profile.

Files already in `~/.pi/agent` are moved into the active profile and symlinked
back, after asking. **Your own symlinks are preserved**: a path like
`AGENTS.md -> ~/dotfiles/AGENTS.md` is adopted as a link, never deleted.

Before uninstalling the extension or deleting `profiles/`, run `/profile disable`.
It materializes the active profile as real paths in `~/.pi/agent`, removes the
active marker, reloads Pi, and leaves every profile directory intact as a backup.
Only links owned by this extension are replaced; real paths and user-owned
symlinks are already independent and remain untouched. It also finds owned links
from older manifest entries, and refuses while any other Pi instance is open.
Once it reports success, the extension and `profiles/` can be removed without
leaving dangling links.

**Idle cost: none.** No watchers, no timers, no eager loading of inactive
profiles. The manifest is read when you run `/profile`, and a switch is a handful
of `symlink`/`rename` calls. A lockfile records which pid holds which profile,
written at session start and on switch, released on quit — so with two pi
instances open, switching in one now **refuses** rather than silently changing
config under the other. Resuming a session from another profile switches to it
first; opening one via `pi -c` warns instead, since config cannot be swapped
mid-startup.

See [`agent/extensions/profiles/DESIGN.md`](agent/extensions/profiles/DESIGN.md)
for why it works this way.

### `context`

```bash
/context        # grid, grouped totals
/context all    # every tool and context file, one row each
```

The footer already shows the running total, so the number is not the point. The
breakdown is: *65k tokens* does not tell you that an MCP server you never call is
eating 15k of it, and that is the fact a `disabled: true` follows from.

What it reports:

- **System prompt**, split into the base prompt, skills and context files. Skills
  are measured with pi's own `formatSkillsForPrompt`, so the figure is the block
  that actually ships — skills marked `disable-model-invocation` correctly cost
  nothing, and since pi only includes the skills block while the `read` tool is
  active, the row says so instead of inventing a cost when it is not.
- **Tool schemas**, grouped by the thing you could switch off: an MCP server, an
  extension, the built-ins. Not by `sourceInfo.source` — "extension: 4.9k" names
  nothing you can act on.
- **Configured, not in context.** A tool that is not active has no schema in the
  request, so it costs zero however much it weighs on disk. Same for MCP servers
  in `mcp.json` with no registered tool — in proxy mode that is every one of
  them, and the single `mcp` gateway is listed separately as what you do pay for.
- **The compaction point.** pi compacts at `contextWindow - reserveTokens`
  (16384 by default), so the last ~16k of the window is not yours. A `┊` in the
  grid marks where it fires. The setting is resolved through pi's own
  `SettingsManager`, so an untrusted project's `.pi/settings.json` is ignored
  here exactly as pi ignores it — otherwise the mark would point somewhere pi is
  not going.

Token counts come from pi's exported `estimateTokens`, the same function that
decides when compaction triggers — a `/context` doing its own arithmetic would
be confidently wrong about the one number it exists to predict.

Tools are attributed to an MCP server through the adapter's own metadata cache
(`mcp-cache.json`), which maps servers to the tool and resource names they
registered, and only then by rebuilding the adapter's name prefixes. Cache
matching works even under `toolPrefix: none`, where there is no prefix left to
match on; if two servers claim the same unprefixed name, attribution stays
unknown rather than depending on stale cache order. Server names are discovered from pi's MCP configs, a
`--mcp-config` override, explicit `imports`, and host configs when
`hostConfigDiscovery` is on. JSON sources are parsed as JSONC, comments and
trailing commas included, because that is what the adapter accepts. Codex's
TOML config is not parsed.

Attribution is gated on the tool actually coming from the MCP adapter, so a
server named `web` cannot capture some other extension's `web_search`. Anything
that cannot be traced lands in a **`MCP · server unknown`** row at its real cost,
and while such a row exists no server is listed as idle — one of them may be the
server paying for it.

**Idle cost: none.** No watcher, no timer, no per-turn bookkeeping to keep a live
figure warm — the footer is the live indicator, this is the on-demand X-ray. The
only work is on invocation: a handful of small JSON reads and a walk over the
tool list already in memory.

## How it works

`package.json` declares where the extensions live:

```json
"pi": { "extensions": ["./agent/extensions/*/index.ts"] }
```

pi loads the default exported function from each `index.ts`. Each extension
subscribes to events (`pi.on(...)`) and/or registers UI (`ctx.ui.setFooter(...)`).

## Install / try locally

Try a single extension without installing anything:

```bash
pi -ne -e ./agent/extensions/claude-mode/index.ts
```

Test profiles together with its footer indicator while disabling every installed
extension:

```bash
pi --no-extensions \
  -e /home/alejandro/Projects/Development/Personal/Pi-plugins/sigma/agent/extensions/profiles/index.ts \
  -e /home/alejandro/Projects/Development/Personal/Pi-plugins/sigma/agent/extensions/claude-mode/index.ts
```

Install it permanently from git (once published):

```bash
pi install git:github.com/dosorio55/sigma-pikit
```

### `summary`

- `/summary one` summarizes the current branch without saving a daily entry.
- `/summary all` saves a Markdown summary for the latest local date with a Pi user message.
- `/summary all YYYY-MM-DD [YYYY-MM-DD]` saves one summary per active day in an inclusive date range.
- `/summary list` opens a picker of saved dates; `/summary show YYYY-MM-DD` opens one directly.

The archive is local: `${XDG_DATA_HOME:-~/.local/share}/pi/summaries/`. A successful
regeneration replaces the existing file for that date. Chat text selected for a
summary is sent to the active model's provider, unless the model is local.

For Herdr, call `node agent/extensions/summary/herdr.mjs list|generate` or
`node agent/extensions/summary/herdr.mjs show YYYY-MM-DD` (Node 22.18+).
`list` and `show` only read the archive; `generate` starts one temporary Pi RPC
process with the summary extension and the configured default model. It does not
use or interrupt another Pi session.

**Idle cost: none.** No processes, timers, watchers or external connections are
started until a command needs them.
