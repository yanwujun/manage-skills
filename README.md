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
- 🌐 **Translations** — add Chinese names and descriptions for English skills; the desktop app shows Chinese first and always keeps the original
- 📊 **Diff** — hub-and-spoke comparison against a canonical library (local dir or git repo), markdown + JSON reports for CI
- 🖥️ **Desktop app** — overview, resource catalog, cross-root compare, similarity review, topic insights, audit summary, version history, sync workspace, backups, hub diff reports and Chinese translation import/export; light/dark/system themes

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

## Translations

```bash
npx manage-skills translate export --out pending.json   # list untranslated skills with hashes
npx manage-skills translate import translated.json      # write translations back
```

Translations live in `~/.manage-skills/translations.json`, keyed by skill path and
content hash; a changed skill body makes its old translation stale. The desktop app
reads translations on startup or after clicking "Scan refresh", shows Chinese names
and descriptions first, keeps the original text available in the detail view, and
offers export/import under Settings → 中文译文.
See [docs/translate.md](./docs/translate.md).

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

## Scan roots, links, and generated files

Besides the built-in `~/.claude/skills`, `~/.cursor/skills`, `~/.codex/skills`, and `~/.hermes/skills`, add shared directories through `scanRoots` in `~/.manage-skills/config.json` (absolute paths only; `~` is not expanded):

```json
{
  "scanRoots": [
    { "path": "C:\\Users\\<user>\\.agents\\skills", "agent": "custom", "label": "Shared skills (Codex/Cursor)" }
  ]
}
```

- "Add scan root" in the desktop app writes the directory to both `config.json` and the desktop grant file, so the desktop app and the CLI scan it after a restart.
- Directory symlinks are followed; entries record `link` and `linkTarget`. Each real path is indexed once and link cycles terminate safely.
- Directories named `.skills` are skipped, so copies inside the Magpie router pack do not inflate the skill count.
- The generated `magpie-skills` router index stays visible in the skill list but is excluded from audit counts and similarity.

## Backup cleanup

Every sync writes a full backup under `~/.manage-skills/backups/<timestamp>/` and
never deletes old ones automatically:

```bash
npx manage-skills backup prune --keep 50 --dry-run   # preview what would be removed
npx manage-skills backup prune --keep 50             # keep the latest 50
```

## Vector similarity

```bash
npx manage-skills embedding status      # provider, model, vector files
npx manage-skills embedding rebuild     # incremental rebuild by content hash
npx manage-skills audit --embedding off # lexical only for this run
```

- Uses the local `bge-small-zh-v1.5` model by default (int8, 512-dim, ~23MB); after cloning run `npm run model:fetch && npm run model:prepare`. Model files land under `~/.manage-skills/models`, repo `models/`, or CLI `dist/models/` and are not committed.
- If the local model is unavailable, similarity falls back to lexical without failing the audit.
- Optional OpenAI-compatible remote endpoint (`embedding.provider = "remote"`, off by default): only skill name and description are sent unless body sending is explicitly enabled; the desktop app stores the API key in Windows Credential Manager, the CLI reads `MANAGE_SKILLS_EMBEDDING_API_KEY`. The desktop renderer CSP only permits loopback connections, so external remote endpoints are currently CLI-only; configure a local loopback endpoint for the desktop app.
- Vector candidates are unioned with lexical candidates; groups show both scores, vector-only pairs appear in a separate "semantic" section, and default ordering stays lexical. Default cosine threshold is 0.92.
- Vector indexes live in `~/.manage-skills/vectors/<provider>-<model>-<dim>.jsonl`, isolated per model and dimension; switching models requires a rebuild.

## Desktop updates

The desktop app's Settings → Software update checks GitHub Releases, then downloads
a signed installer, installs it and restarts. The first version with update support
still needs a manual install. Release and signing setup: [docs/release.md](./docs/release.md).

Desktop installers are currently Windows-only (NSIS). Scanning itself supports
macOS/Linux, but no desktop packages are published for them yet. See
[docs/desktop.md](./docs/desktop.md).

## Privacy

100% local. Zero telemetry. The CLI makes no network calls (except your own git
credentials when the hub is a remote repo; a remote embedding endpoint must be
configured explicitly). The desktop app stays offline unless you configured git
sources — then it pulls them on startup and hourly when due, contacting only those
remotes — or you explicitly click "Check for updates". `msk eval` explicitly launches
your local agent CLI — that CLI, not manage-skills, talks to the model. Reports are
redacted by default — skill bodies are never printed unless you pass `--full`.

## Status

✅ **Core engine, CLI and desktop app are all usable.**

- Engine (`src/packages/core`): scan, classify, audit, hub diff — 477 tests (48 files), 94% core line coverage; 691 tests (88 files) across the full repository
- CLI: 0.1.0 is published on npm (`latest`); `npx manage-skills` works directly, and a global install also provides the `msk` short command. The packed tarball passes a clean-directory install-and-run smoke test
- Desktop app (Tauri + React): Windows v0.2.3 released; light/dark/system themes, overview dashboard, resource catalog, cross-root compare, similarity review, topic insights, audit summary, version history, sync workspace, backup management, hub diff reports and Chinese translation import/export; see GitHub Releases and [docs/desktop.md](./docs/desktop.md)

Pre-release gate: `npm run typecheck && npm run test:coverage && npm run lint && npm run test:rust && npm run smoke:pack`; CI runs the same checks on push and pull request, plus `cargo check`/`cargo test` on the desktop Rust crate.

## License

MIT © 2026 yanwujun
