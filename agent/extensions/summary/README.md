# Pi Summary plugin

Install the Sigma package in Pi (Pi 1.10 / Node 22.18 or newer):

```sh
pi install git:github.com/dosorio55/sigma-pikit
```

If already installed, run `pi update git:github.com/dosorio55/sigma-pikit` once its
release includes this extension. Enable `summary` in Pi's package configuration if
you use an extension allowlist. The package registers `/summary` in interactive Pi.
Herdr uses `agent/extensions/summary/herdr.mjs` in Pi's managed Git installation,
not a development checkout or a separate symlink. Its temporary Pi process gets
closed after generation. Closing the Herdr dialog does not stop generation.
Nothing runs at idle.

Use `/summary one` for the current conversation, `/summary all` for the most
recent past day with activity, `/summary all YYYY-MM-DD [YYYY-MM-DD]` for an
inclusive range, and `/summary list` or `/summary show YYYY-MM-DD` to browse.
Press Esc while generating in Pi, or use Stop generating in Herdr. Completed daily files are kept.
Selected transcript text and project paths go to the configured model provider.

The first daily save creates `settings.json`, `prompt.md`, and `summaries/`
under `~/.pi/agent/summary-plugin/` (or its equivalent under `PI_CODING_AGENT_DIR`).
The defaults are `"model": "openai/gpt-6-luna"` and `"modelEffort": "xhigh"`.
Use `model: "provider/model"` or `null` for Pi's active model. Set `modelEffort`
to a level the model supports (`off`, `minimal`, `low`, `medium`, `high`, `xhigh`,
or `max`). Edit `summaries` and `prompt` to set the archive and prompt locations.
New summaries show a short “En breve” line before each conversation's details. Relative paths resolve
from `summary-plugin/`. Status keys and project headings are controlled by the
extension; the editable prompt controls the prose. Older Markdown files from
`~/.local/share/pi/summaries/` are not moved automatically.
