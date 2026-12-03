# manage-skills

> Audit, organize and sync your agent skills — across Claude Code, Cursor, Codex and Hermes.

[中文 README](./README.zh-CN.md)

Your skills directories are a mess. Hundreds of `SKILL.md` files piled up across
`~/.claude/skills`, `~/.cursor/skills`, `~/.codex/skills` and more — duplicated,
drifted apart, unclassified, and no tool tells you what you actually have.

**manage-skills** is a local-first, read-only-by-default CLI that governs the skills
you *already own* (not another installer):

- 🔍 **Scan** — full inventory across every detected agent, WSL + Windows/macOS/Linux included
- 🏷️ **Classify** — tag skills with categories via a sidecar index; your files stay untouched unless you explicitly opt in
- 🩺 **Audit** — detect same-name-different-content (drift), different-name-same-content (dupes), broken frontmatter, and name/path conflicts that silently break skill loading
- 🕘 **Version history** — every content change recorded with a full-text snapshot; `history` timeline, explicit `version bump` with change notes, and `version-drift` audit
- 🧪 **Eval** — replay fixed cases against two versions, judge by rules or rubric, and report whether an optimization improved or regressed pass rate and cost
- 📊 **Diff** — hub-and-spoke comparison against a canonical library (local dir or git repo), markdown + JSON reports for CI

## Version history

```bash
npx manage-skills scan                       # records new versions on change
npx manage-skills history show pdf-toolkit   # timeline for one skill
npx manage-skills version bump pdf-toolkit --kind patch --note "tune triggers"
```

History and snapshots live under `~/.manage-skills`; `scan` and `history` never
modify your skill files. See [docs/history.md](./docs/history.md).

## Eval

```bash
npx manage-skills eval compare pdf-toolkit              # latest two versions, 3 runs each
npx manage-skills eval compare pdf-toolkit --runs 1 --yes
```

Cases live in `<skill>/evals/cases.json`; pass rate differences of 10 percentage
points or more count as improved / regressed. See [docs/eval.md](./docs/eval.md).

## Sources and target hub

```bash
npx manage-skills source add <git-url> --confirm   # first import + confirm
npx manage-skills source list                      # pull status
npx manage-skills source pull [source-id]          # manual fast-forward pull
npx manage-skills source review <source-id> --confirm [--skip <dir>]
npx manage-skills source remove <source-id>
npx manage-skills target set <git-url> [--path <dir>]
npx manage-skills promote <skill> [--path <SKILL.md>]
npx manage-skills target status
```

- Sources are read-only and cached per URL under `~/.manage-skills/cache/sources/<source-id>/`; nothing is written into agent directories.
- Skills changed upstream are marked `unreviewed` and never enter a sync plan until reviewed; `source review` shows file-level changes per skill and lets you skip individual ones.
- `promote` writes only reviewed skills into `kept/` of the target repo's local clone; name collisions across sources get a `--<source-id>` suffix. The tool never commits or pushes.
- Config lives in `sources` and `targetRepo` in `~/.manage-skills/config.json`; state lives in `sources-state.json`.

## Vector similarity

```bash
npx manage-skills embedding status      # provider, model, vector files
npx manage-skills embedding rebuild     # incremental rebuild by content hash
npx manage-skills audit --embedding off # lexical only for this run
```

- Uses the local `bge-small-zh-v1.5` model by default (int8, 512-dim, ~23MB); after cloning run `npm run model:fetch && npm run model:prepare`. Model files land under `~/.manage-skills/models`, repo `models/`, or CLI `dist/models/` and are not committed.
- If the local model is unavailable, similarity falls back to lexical without failing the audit.
- Optional OpenAI-compatible remote endpoint (`embedding.provider = "remote"`, off by default): only skill name and description are sent unless body sending is explicitly enabled; the desktop app stores the API key in Windows Credential Manager, the CLI reads `MANAGE_SKILLS_EMBEDDING_API_KEY`.
- Vector candidates are unioned with lexical candidates; groups show both scores, vector-only pairs appear in a separate "semantic" section, and default ordering stays lexical. Default cosine threshold is 0.92.
- Vector indexes live in `~/.manage-skills/vectors/<provider>-<model>-<dim>.jsonl`, isolated per model and dimension; switching models requires a rebuild.

## Desktop updates

The desktop app's Settings → Software update checks GitHub Releases, then downloads
a signed installer, installs it and restarts. The first version with update support
still needs a manual install. Release and signing setup: [docs/release.md](./docs/release.md).

## Privacy

100% local. Zero telemetry. The CLI makes no network calls (except your own git
credentials when the hub is a remote repo); the desktop app only contacts GitHub
Releases when you explicitly check for updates. `msk eval` explicitly launches
your local agent CLI — that CLI, not manage-skills, talks to the model. Reports are
redacted by default — skill bodies are never printed unless you pass `--full`.

## Status

🚧 **Core engine implemented; desktop app and CLI in progress.**

- Engine (`src/packages/core`): scan, classify, audit, hub diff — 106 tests, ~97% line coverage
- Desktop app (Tauri + React): see OpenSpec change [desktop-app](./openspec/changes/desktop-app/proposal.md)
- CLI: milestone 2 — see [bootstrap-mvp-cli](./openspec/changes/bootstrap-mvp-cli/proposal.md) group 8

npm package `manage-skills` is reserved (0.0.1 placeholder published); `npx manage-skills` will work once the CLI ships.

## License

MIT © 2026 yanwujun
