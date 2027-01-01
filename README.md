# sigma

Σ — my collection of plugins for the [pi](https://github.com/earendil-works) agent.
The sum of my pieces, kept separate so I can install and change only what I want.

## Extensions

| Extension | What it does | Idle cost |
|-----------|--------------|-----------|
| `hello`   | The "hello world": draws a one-line footer. A base for learning. | none |
| `footer-ui` | Two-line footer with optional Claude aliases and ChatGPT quota from `usage`. | none — one preference read at session start |
| `wsl-clipboard-image` | Pastes images from the Windows clipboard into the prompt with `Alt+V` (or the `wsl-paste-image` command) and shows a spinner while loading. Reads the native clipboard via `powershell.exe` and tries several formats (PNG, file, bitmap), so it also works with `Win+V` history. WSL only. | none — `powershell.exe` and the spinner only run during a paste |
| `context` | `/context`: what is filling the context window, itemised — system prompt, skills, context files and tool schemas grouped by MCP server or extension, with the compaction point marked. | none — computed when you run the command |
| `model-favorites` | Adds `/models` and `Alt+M` for a searchable, price-aware model picker where `Ctrl+F` toggles favorites and favorites rank first. | none — model metadata and configuration files are read only when the picker opens |
| `handoff` | `/handoff [focus]` creates a compact continuation prompt in a new session, then either switches to it or saves it for later. | none — one model request and session write when invoked |
| `usage` | ChatGPT quota in the footer and full details via `/usage`. | no polling — one quota request at startup and after eligible runs; up to two for `/usage` |
| `undo-send` | Sends immediately; `Esc` cancels a plain-text turn before reply text or a committed tool call and returns the prompt to the editor. | none — terminal listener only while recovery is available or in progress |
| `visual-explainer-shiki` | Highlights TypeScript and TSX excerpts before a Visual Explainer render in Pi. | one filtered `tool_call` listener; Shiki loads on demand |
| `tool-display` | Shows tool activity captions, compact `edit` diffs, and `write` confirmations without replacing tools. | render resolver and filtered session/tool listeners; no idle processes, timers, watchers, or connections |
| `undo-clear` | Press `Alt+R` to recover the last draft cleared with `Ctrl+C`. | none — uses the editor's existing input and render cycle |

### `tool-display`

Requires a Pi version with `registerToolRenderer` (tested against the API in
Pi 1.11.0). Disable `pi-tool-display` in the same profile when switching: loading
both leaves its tool overrides in place. To try the visual extension on its own:

```bash
pi -ne -e ./agent/extensions/tool-display/index.ts
```

A successful `edit` shows a change summary and a syntax-highlighted diff with
tinted change rows. At 120 columns of usable width it shows `old` and `new` side
by side with separate line numbers; in narrower panes it uses a unified diff.
Use Pi's tool expansion shortcut to see the rest. Pending edits and errors keep
Pi's native rendering. `write` retains Pi's content preview and adds
a success line with the byte count; it cannot show an overwrite diff because
Pi does not return the previous contents. Supported read, search, Bash, and
`codemode` blocks show their caption in a short tab above Pi's tool box.
Captions describe recognizable operations, not the agent's intent. Pi's native
command, output, failure styling, and expansion remain available.

Rule-based captions do not call a model. On Pi 1.12+, opt into AI fallback with
`/sigma-tool-display ai on` and turn it off with `/sigma-tool-display ai off`.
It uses the configured `openai/gpt-6-luna` login at `low` reasoning. For hard
shell blocks the request contains only fixed, allowlisted command and code
terms, not the raw script, arguments, or output. AI captions are skipped in
`--no-session` mode or while another caption request is in flight. Failed or
unavailable captions leave the rule-based or native display unchanged.

An `AI` tab spins while its background request is pending, then shows the
caption and its `≈ $…` API-equivalent estimate when available. The spinner
stops on completion, cancellation, or timeout and does not run at idle.
AI captions are saved in the session and reused when reopening it.
`/sigma-tool-cost` totals recorded caption usage from locally saved sessions
for the current calendar month, without a network request. It is not a bill
or a subscription quota reading. Replaying a caption does not add usage.

Use `/sigma-tool-display off` to try Pi's native rendering or another loaded
renderer on new calls, and `/sigma-tool-display on` to restore Sigma's rendering.
Run `/sigma-tool-display` to check the current state. The setting is saved in
`sigma-ui.json` in Pi's base agent directory (usually `~/.pi/agent`), shared
across profiles with the footer style. It does not redraw existing calls.

To compare `/context`, use the same Pi version, model, profile, and active tools
in both sessions, changing only the visual extension. Compare the extension row
and the total for active tool schemas separately. This extension adds no
schemas; any tools that reverted to Pi's built-ins still count toward the total.

**Idle cost:** no processes, timers, watchers, event listeners, or connections.
One resolver is registered; it runs when Pi needs to display a tool call.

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

In the TUI, `usage` checks the quota endpoint in the background once when Pi
starts or reloads, and again after Pi settles, if the selected model uses an
OpenAI or OpenAI Codex subscription. The footer shows only the
remaining percentages for the reported five-hour and weekly windows, with no
reset or credit request. It clears the quota when switching away from that
subscription provider. API-key sessions do not trigger automatic checks.
`/usage` remains available for full details regardless of the active model.

**Idle cost:** Pi lifecycle handlers and an in-memory status, with no processes,
polling, timers, watchers or persistent connections. The automatic check and
`/usage` do not start a second check while one is pending.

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

The `◆ <name>` segment shows the current profile when Pi is launched by [pi-profile-switch](https://github.com/VincentFF/pi-profile-switch). The footer reads the instance's `pi-profile.json` at session start; it does not depend on a profile package.

### `footer-ui`

Press Enter on `/footer-ui` or `/claude-mode` to open a picker, or type a space
and press Tab for argument suggestions. You can also type the full command:

| Footer style | Claude mode shortcut | Effect |
| --- | --- | --- |
| `/footer-ui claude` | `/claude-mode on` | Use Claude model aliases in the footer. |
| `/footer-ui native` | `/claude-mode off` | Show original model names in the footer. |

Both commands save the same preference. Neither turns off the Sigma footer.
If you installed the former `claude-mode` extension by path, point Pi at
`agent/extensions/footer-ui/index.ts` instead.
The footer style and the tool display switch share `sigma-ui.json`. Until that
file exists, Sigma reads the legacy `footer-style`; the first change to either
preference saves both values without deleting the old file.

In Claude Mode, standard GPT-6 models use aliases in the footer: Luna → Haiku,
Terra → Sonnet, and Sol → Opus 5.5. Specialized variants and unrelated models
keep their real names. A muted `π` beside the path marks an active alias, not
Claude Mode itself. Claude Mode hides the provider label without changing the
actual model or provider. Herdr's icons are controlled separately.

With `usage` also loaded, the remaining ChatGPT quota appears on the right of
the project path in either style, when there's room. `footer-ui` does not make
any network requests.

**Idle cost:** no added watchers, timers, background processes, signals or
connections. Sigma reads the preference at session start and saves it when you
select a style. Changing it does not notify other running Pi sessions.

### Profiles (external)

Sigma no longer manages or swaps profile configuration. Use [pi-profile-switch](https://github.com/VincentFF/pi-profile-switch) for per-instance profiles. If migrating an existing Sigma setup, back up your profile sources and remove only the legacy-managed links after stopping all Pi sessions; uninstalling the old extension alone does not materialize those links. Follow your configuration repository's migration instructions.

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
pi -ne -e ./agent/extensions/footer-ui/index.ts
```

To test the footer with profiles, launch Pi through `pi-profile <name>` with `footer-ui` enabled in that profile.

Install it permanently from git (once published):

```bash
pi install git:github.com/dosorio55/sigma-pikit
```

### `summary`

Generate and browse daily Pi conversation summaries with `/summary`. See the
[summary extension guide](agent/extensions/summary/README.md) for installation,
model and prompt settings, archive location, and the Herdr integration.
