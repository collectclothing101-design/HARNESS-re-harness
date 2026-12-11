# Changelog

## 1.7.0 — 2026-11-27

- Persist canonical workflow state with an explicit schema kind, monotonic revision, required-review set, and SHA-256 integrity hash.
- Add `acceptCompletedRun` to re-read canonical state from disk and reject running, failed, stale, partial, tampered, or unapproved results.
- Add deep-cloned provider projections that carry source identity but cannot be submitted to the canonical acceptance API.
- Add regression fixtures proving interrupted state, rejected reviews, stale revisions, partial files, and provider-projection mutations cannot become success.
- Refresh the locked transitive `cross-spawn` dependency from 7.0.6 to 7.1.2 after the former became affected by Windows command- and argument-injection advisories.
- Add a dependency-free Python raw-stdio client fixture and pin Python 3.14 in CI to verify negotiation, capability discovery, valid and invalid calls, unrelated-working-directory launch, and clean shutdown independently of the TypeScript MCP SDK client.

## 1.6.0 — 2026-11-20

- Add a fixed-purpose bounded `harness_worker` probe that cannot execute caller-supplied commands.
- Require operational verification to observe the worker start, cancel it over MCP, escalate from `SIGTERM` to `SIGKILL`, await its exit, and prove its PID no longer exists.
- Extend `harness_status` with active-worker accounting and the last worker exit record.
- Exercise worker termination through the exact installed descriptor for all eight runtime adapter formats.

## 1.5.0 — 2026-11-13

- Add `protocol-check` to exercise every protocol revision supported by the pinned MCP SDK over separate real stdio processes.
- Require initialization, exact supported-version negotiation, tool discovery, bounded shutdown, and no surviving process for each revision.
- Record the latest-version counteroffer produced for an unsupported revision instead of silently treating it as accepted.
- Enforce the production dependency audit in every Node 20/22/24 CI matrix job.
- Keep MCP SDK v2 and its modern 2026 protocol era as an explicit migration target rather than an unreviewed in-place dependency replacement.

## 1.4.0 — 2026-11-06

- Extend operational verification with a real cancellation request over the installed stdio descriptor.
- Require the cancelled long-running call to reject before its timeout.
- Add `harness_status` task accounting, require the cancelled task count to return to zero, and probe server responsiveness immediately afterward.
- Keep external worker-process termination outside the claimed support boundary because this server does not spawn task workers.
- Refresh the exact MCP SDK, TOML, YAML, and Zod runtime pins and their transitive lockfile; the production dependency audit reports zero known vulnerabilities.

## 1.3.0 — 2026-10-30

- Add opt-in `verify --operational` for all eight runtime configuration formats.
- Refuse to execute a configured descriptor unless its command and arguments match the current installed package.
- Probe MCP initialization, tools/resources/prompts discovery, one valid call, and one rejected invalid-input call.
- Enforce bounded initialization, discovery, calls, and shutdown; confirm the spawned server PID exits.
- Run operational verification from an unrelated temporary working directory.
- Preserve the README badge added to `master` after the 1.2.0 candidate branch was created.

## 1.2.0 — 2026-10-23

- Write a complete install transaction journal before configuration mutation.
- Add an idempotent `recover` command for interrupted project-scoped installs.
- Exercise hard kills in separate child processes after backup, configuration replacement, asset creation, and receipt creation.
- Restore byte-identical original configuration and remove only hash-owned generated assets during recovery.
- Preserve post-crash user edits and retain the journal and backup for manual resolution.
- Reject post-crash symlink swaps before recovery mutates any path.

## 1.1.0 — 2026-10-16

- Emit absolute, working MCP launch descriptors for all eight runtime adapters.
- Exercise the exact installed descriptors from an unrelated working directory.
- Reject generated-asset collisions, existing receipts, stale backups, unsafe replacement, and symlink escapes before configuration mutation.
- Record SHA-256 ownership for generated assets in receipt schema 2.
- Preserve externally modified generated assets during uninstall and report them.
- Remove completed configuration backups during uninstall.
- Record the merged upstream Harness v2.1.0 source commit as experimental compatibility metadata without changing the production pin.

## 1.0.0 — 2026-08-26

- Initial clean-room runtime-neutral distribution.
