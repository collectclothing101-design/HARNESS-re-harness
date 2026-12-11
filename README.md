# HARNESS-re-harness

A pinned, runtime-neutral compatibility distribution for `revfactory/harness`. It represents agents, skills, workflows, review gates, model tiers, tools, and artifacts in one canonical manifest, then generates explicit runtime assets for Claude, Codex, ChatGPT, MiMo, OpenCode, Hermes, F.R.A.N.K., and generic MCP clients.

This package does not track an upstream branch at runtime. The production line is pinned to reviewed upstream commit `cceac68ea1d0ad198ef4b7b906cd238375836387`; user manifests reject branch names such as `main`. Upstream v2.1.0 identity and policy are isolated in `compat/upstream-v2.experimental.json` and are not a production pin.

## What is solved

| Former blocker | Implemented control |
|---|---|
| No immutable upstream release | Mandatory 40-character commit SHA and downstream package version |
| Missing local package | Complete npm package, lockfile, schema, CLI, MCP server, adapters, tests, and CI |
| Cross-runtime mismatch | Canonical IR, capability matrix, and emitted downgrade records |
| SDK import drift | TypeScript MCP SDK pinned exactly to `1.32.2`; no Python `RequestContext` or `ToolResult` imports |
| Unsafe config or asset replacement | Preflight collision and symlink-escape rejection, atomic config writes, receipt SHA-256 ownership, modified-file preservation, rollback, JSONC comment preservation, and idempotent merge API |
| Divergent versions | `src/version.ts` reads the npm package version and defines schema/IR/adapter/migration versions together |
| Vendor-specific models | Symbolic `reasoning`, `balanced`, and `fast` tiers in the canonical schema |
| Global config risk | Project scope is default; global installation requires both `--global --allow-global` |
| Weak MCP validation | Real client/server tests for version negotiation, discovery, calls, errors, concurrency, cancellation, and shutdown |
| Marker-only installer | Runtime-aware transactional `install`, `verify`, `rollback`, and `uninstall` commands with receipts |
| Config-only adapters | Runtime-local agent, skill, workflow, canonical-manifest, model-map, and configuration assets |
| Missing orchestration | Topological execution, persisted state, bounded retry, review gates, and artifact records |

## Install and verify

```sh
npm ci
npm run acceptance
node dist/cli.js protocol-check --timeout-ms 5000
node dist/cli.js doctor --json
```

Node.js 20.11 or later is required. `npm ci` uses the committed lockfile and exact dependency versions.

## Canonical workflow

Copy and edit the example:

```sh
cp templates/harness.manifest.example.json harness.manifest.json
node dist/cli.js validate harness.manifest.json
```

Generate runtime-local assets:

```sh
for runtime in claude codex chatgpt mimo opencode hermes frank generic; do
  node dist/cli.js compile harness.manifest.json --runtime "$runtime" --out generated
done
```

The compiler writes project-scoped paths under `generated/`. It never edits home-directory configuration. Any unsupported requirement appears in `<runtime>.downgrades.json`; it is never silently dropped.

Install into a project-scoped runtime config, verify it, and retain a rollback path:

```sh
node dist/cli.js install harness.manifest.json --runtime codex --project . --config .codex/config.toml
node dist/cli.js verify --project .
node dist/cli.js verify --project . --operational --timeout-ms 5000
node dist/cli.js rollback --project .
node dist/cli.js recover --project .
node dist/cli.js uninstall --project .
```

The receipt is `.harness-re-harness/install.json`. Receipt schema 2 records a SHA-256 ownership hash for every generated asset. Before any configuration mutation, installation writes `.harness-re-harness/transaction.json`; after a process or host interruption, `recover` restores the original configuration and removes only hash-owned assets. If a file changed after the interruption, recovery preserves it and retains the journal and backup for manual resolution. Installation refuses an existing receipt or journal, any generated-file collision, stale configuration backups, path escapes through symlinks, and `--replace`. Uninstall removes only generated files whose current hashes still match the receipt and reports modified files as preserved. Global mutation remains disabled unless both `--global` and `--allow-global` are supplied.

Structural `verify` performs receipt, version, existence, and ownership-hash checks without executing a command. Opt-in `verify --operational` additionally requires the configured MCP command and arguments to exactly match the current package, launches that descriptor from an unrelated temporary directory, performs initialization and discovery, checks valid and invalid tool calls, cancels both an in-process wait and a fixed-purpose child worker over stdio, verifies that the worker PID exits after bounded `SIGTERM`/`SIGKILL` escalation, probes post-cancellation liveness, and confirms bounded server shutdown. `--timeout-ms` accepts 100–30000 milliseconds and defaults to 5000. The worker accepts only a bounded duration; it cannot execute caller-supplied commands.

`protocol-check` launches the packaged stdio server separately for every protocol revision supported by the pinned SDK (`2025-11-25`, `2025-06-18`, `2025-03-26`, `2024-11-05`, and `2024-10-07`). Each session must negotiate the requested revision, discover `harness_validate`, and exit cleanly. A deliberately unsupported revision must receive the SDK's latest-version counteroffer. This is legacy-era coverage; the MCP TypeScript SDK v2 modern `2026-07-28` era remains a separate migration target.

Installed MCP descriptors contain the host's absolute Node executable and package entry path. Regenerate them on each destination host; do not copy an installed descriptor between machines.

## MCP server

Run over stdio:

```sh
node dist/cli.js serve
```

Tools:

- `harness_validate`: validate the canonical manifest and cross-references.
- `harness_compile`: generate a runtime-specific result plus downgrade records.
- `harness_wait`: bounded cancellation/concurrency acceptance probe.
- `harness_worker`: spawn a bounded fixed-purpose child-process cancellation probe.
- `harness_status`: report active wait/worker counts and the last worker exit record.

Resource: `harness://capabilities`. Prompt: `harness_plan`.

Stdio is reserved exclusively for JSON-RPC traffic. CLI diagnostics use stderr on failure; the server writes no banners to stdout.

## Runtime capability and downgrade policy

| Runtime | Native focus | Important fallback |
|---|---|---|
| Claude | Agents, teams, skills, workflows | None for the canonical feature set |
| Codex | Agents, skills, MCP, review gates | Team stages serialize through workflow handoffs |
| ChatGPT | Skills, tools, MCP, artifacts | Agent roles become parameterized MCP calls |
| MiMo | Agents, skills, MCP, workflows | Team stages serialize through workflow handoffs |
| OpenCode | Agents, skills, MCP, workflows | Review gates are enforced by the server |
| Hermes | Agents, skills, MCP, workflows | Review gates are enforced by the server |
| F.R.A.N.K. | Complete canonical feature set | None for the canonical feature set |
| Generic MCP | MCP tools and artifacts | Agents/skills/workflows are orchestrated server-side |

The canonical IR supports `workflow-orchestration`, `persistent-collaboration`, and `subagent-delegation`. It does not require Claude's former experimental Agent Teams flag. Other runtimes receive native assets or an explicit deterministic fallback.

## Transactional configuration API

`TransactionalConfig.merge(path, format, patch)` supports JSON, JSONC, TOML, and YAML. It:

1. Parses the existing file.
2. Deep-merges the requested keys without reading or emitting environment secrets.
3. Serializes and reparses the candidate.
4. Creates `<file>.hrh-backup` once.
5. Writes a mode-0600 sibling temporary file and atomically renames it.

`rollback(path)` restores the backup. Reapplying an identical patch returns `changed: false` and does not rewrite the target.

## Version and upstream policy

- Package: `1.7.0`
- Canonical schema: `1.0.0`
- IR: `1.0.0`
- Adapter contract: `1.0.0`
- Migration: `1`
- MCP SDK: exactly `1.32.2`

The production distribution is pinned to `cceac68ea1d0ad198ef4b7b906cd238375836387`. Change it only after reviewing a concrete replacement commit, then record imported paths and licenses in the same change. Never substitute a branch, pull request head, or mutable tag. `node dist/cli.js version-check` verifies package, schema, IR, adapter, migration, and MCP SDK metadata agree.

## Acceptance evidence

`npm run acceptance` performs:

- strict TypeScript compilation;
- canonical schema and cross-reference validation;
- generation for all eight runtimes;
- JSON/JSONC/TOML/YAML transactional merge tests;
- backup, rollback, idempotency, and failed-write preservation tests;
- zero-mutation collision/reinstall rejection, symlink-escape rejection, receipt ownership hashes, and modified-asset preservation;
- separate-process hard-kill recovery after backup, config replacement, asset creation, and receipt creation;
- exact installed-command startup for all eight adapter formats from an unrelated working directory;
- MCP initialization and capability discovery;
- explicit negotiation and discovery for every protocol revision supported by the pinned SDK, plus unsupported-version counteroffer behavior;
- successful and structured-error tool calls;
- concurrent calls and abort propagation;
- fixed-purpose child-process cancellation, bounded hard-kill escalation, and PID orphan detection;
- spawned-process stdio framing and discovery;
- dependency-free Python 3.14 raw-stdio initialization, tools/resources/prompts discovery, valid and invalid tool calls, unrelated-CWD launch, and clean shutdown;
- clean client/server shutdown;
- persisted canonical workflow state with monotonic revisions and SHA-256 integrity;
- rejection of running, failed, stale, partial, tampered, and provider-projected results as completed runs;
- retry, review-gate, artifact, and isolated provider-projection behavior;
- npm tarball content verification.

CI repeats this on Node 20, 22, and 24 and fails on high-severity production dependency audit findings.

## Upstream import procedure

1. Select and review a concrete `revfactory/harness` commit.
2. Replace the existing immutable SHA in `manifest.json` and any canonical user manifest.
3. Import only required templates/assets through a dedicated adapter; do not make upstream Python modules part of the MCP protocol boundary.
4. Run `npm ci && npm run acceptance`.
5. Inspect generated downgrade reports and package contents.
6. Commit the SHA, imported paths, compatibility notes, and lockfile together.

The documented Claude marketplace command remains `/plugin install harness@harness-marketplace`, but it is optional and separate from this distribution. No installer guesses or rewrites marketplace identifiers.

—--

[![M8ven Score](https://m8ven.ai/badge/mcp/collectclothing101-design-harness-re-harness-8msky2)](https://m8ven.ai/mcp/collectclothing101-design-harness-re-harness-8msky2?s=readme)

