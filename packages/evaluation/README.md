# Evaluation baseline

Four independent implementations of the order API follow the
[functional contract v2](../../docs/evaluation/evaluation-contracts-v2.md) and
[protocol v0.2](../../docs/evaluation/evaluation-protocol-v0.2.md).

The [protocol v0.3 draft](../../docs/evaluation/evaluation-protocol-v0.3-draft.md)
and contract revision 2.1 propose P1 over the complete reference application and
E3 on EC2. They remain subject to review and freeze. B3's contractual HTTP 400
is an expected response; transport failures and unexpected responses are separate
failure categories.

| ID  | Production root                   | Composition and HTTP                                    |
| --- | --------------------------------- | ------------------------------------------------------- |
| EF  | `applications/elyum-fastify/src`  | Elyum DI/controllers, native Fastify plugin/hooks       |
| FN  | `applications/fastify-native/src` | Manual composition, native Fastify handlers, direct Zod |
| EE  | `applications/elyum-express/src`  | Elyum DI/controllers, native Express middleware         |
| EN  | `applications/express-native/src` | Manual composition, native Express handlers, direct Zod |

Each root owns its domain, application ports/use cases, in-memory infrastructure,
validation schemas, HTTP integration, startup and shutdown. There are no shared
production modules or imports between applications. EE was copied from EF; EN
was copied from FN. Only tests, fixtures, HTTP clients, scripts and manifests are
shared. The shared client uses `fetch`; it is not a production HTTP layer.

## Build and run

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter @elyum/evaluation... build
HOST=127.0.0.1 PORT=3000 pnpm --filter @elyum/evaluation start:ef
HOST=127.0.0.1 PORT=3001 pnpm --filter @elyum/evaluation start:fn
HOST=127.0.0.1 PORT=3002 pnpm --filter @elyum/evaluation start:ee
HOST=127.0.0.1 PORT=3003 pnpm --filter @elyum/evaluation start:en
```

Run one application per terminal. SIGINT/SIGTERM closes its server. `start` and
`dev` select EF. The four public `src/index.ts` entrypoints export
`startApplication({ host, port, logger, clock?, idGenerator? })`, returning
`{ baseUrl, close }`. Port `0` selects an ephemeral port. The native
`buildApplication` is also exported for application-local tests; the shared
suite consumes only `startApplication`.

Every new instance owns a fresh catalog and order repository. Default
dependencies use system time and random UUIDs; tests can provide objects with
`now(): Date` and `generate(): string`. Startup does not consume those objects.
All baseline routes are public. The source header is supplied by native hooks
or middleware. Express uses `json({ strict: false })` so well-formed scalar JSON
is rejected by the same Zod object schemas as in Fastify. Malformed JSON and
missing-route response bodies remain host-specific.

## Validation

```sh
pnpm --filter @elyum/evaluation test:ci
pnpm --filter @elyum/evaluation check:boundaries
pnpm --filter @elyum/evaluation check:manifests
pnpm --filter @elyum/evaluation check:origins
pnpm test:ci
pnpm typecheck
pnpm typecheck:ts6
pnpm ci:lint
pnpm build
git diff --check
```

`test:ci` first builds the evaluation package and its dependencies. The shared
HTTP tests load the emitted entrypoints to exercise actual constructor metadata,
without importing controllers or application services. Every case creates new
state, uses loopback TCP and closes the server in `finally`.

The common matrix covers success, validation boundaries, normalized failures,
known application/domain errors, transitions, catalog pricing, duplicate lines,
unknown-field stripping, deterministic dependencies, preview side effects,
instance reset, defaults and socket cleanup. Lists are compared by identity;
order lines preserve input order. Outside B3, error message text is required but
is not compared. B1–B3 compare raw bodies, statuses and normative headers.

## Inventories and dependency boundaries

- `manifests/applications.json`: file inventories, external production packages,
  allowed dependencies and the explicitly empty set of shared production code.
- `manifests/component-map.json`: responsibility, current SHA-256, semantic
  EF→EE/FN→EN mapping and static dependency reachability from the previous P1
  scope. Its P1 inclusion rules still require alignment with the complete
  reference application before measuring P1.
- `manifests/provenance.json`: original source commit/path/hash and copy/adaptation
  origin for each file.
- `manifests/ef-structural-origin.json`: unchanged record of the original EF move.

The existing startup graph includes combined route-registration and composition
modules and keeps whole files. It currently excludes the CLI launcher `main.ts`
from the graph used by the external harness. The revised P1 scope includes all
production files and all baseline routes, including initialization; the current
graph alone does not establish coverage of that scope. Historical baseline
reports describe the previous scope.

The boundary check parses static imports, re-exports, import types, `require()`
and dynamic imports. Non-literal module loading is rejected. The common harness
has one audited registry of literal public entrypoint paths. Negative checker
tests exercise the forbidden dependency cases. Native production cannot import
Elyum or the opposite HTTP host; no production tree may import outside itself.

`check:manifests` verifies current inventories/hashes/graphs and needs no Git
history, so it works in a shallow CI checkout. `check:origins` additionally
verifies recorded source hashes against historical Git objects and requires
those commits. After an intentional source change, review the boundary check
and regenerate with `pnpm --filter @elyum/evaluation manifests:update`; commit
the reviewed source and manifests together. Regeneration also requires history.

These are baseline functional checks and inventories. They do not run a load
generator, calculate experimental metrics, create a tag or produce experimental
results. Human review and protocol freeze remain separate steps.

## Local E3 executor

Build first, outside the measured window. Install the pinned tools separately;
`oha` and `pidstat` must be on PATH or have absolute paths in the config. The
initial tested versions are Node `24.15.0`, oha `1.17.0`, sysstat `12.6.1` and
util-linux `2.39.3`. Version mismatches fail explicitly.

From the repository root:

```sh
pnpm --filter @elyum/evaluation... build
pnpm --filter @elyum/evaluation test:runner
pnpm --filter @elyum/evaluation perf:pilot --config benchmarks/pilot-short.json
pnpm --filter @elyum/evaluation perf:report --run /absolute/path/to/pilot-run
```

`pilot-short.json` runs all four treatments in B1–B3 with 0.2 s warmup and 3 s
measurement, one concurrency and repetition, exclusively for technical validation.
`pilot.json` starts exploratory runs at 30/60 s. Its concurrency levels and 95%
generator CPU threshold are proposals, not final choices. Edit a copy for the
pilot; choose and review final levels after inspecting all pilot observations.
No load is run by `test:runner`: its functional tests use fixtures and tiny HTTP
control servers. The real oha pilot is a separate command.

Results default to `results/pilot/<run-id>/` or `results/final/<run-id>/`; `--out`
changes their common parent. One treatment runs at a time in a fresh process,
using the public production entrypoint, ephemeral loopback port and `logger: false`.
The executor uses the same normative fixtures as the equivalence suite. Body and
header controls run before and after load. During load, oha observes only HTTP
status and transport-error distributions; contractual B3 400 is expected. Request
bodies/headers are not checked individually during measurement.

The generator runs one worker thread. Optional `affinity.server` and
`affinity.generator` CPU lists are applied using `taskset -apc`; no assumption is
made about independent physical cores. The process replacing the idle generator
gate preserves its PID for `pidstat`. CPU is summed process usage (100% = one
logical CPU); `generatorCpuCapacity` is the declared capacity used to normalize
mean and peak sampled CPU. Any sample at the configured saturation threshold
fails the execution. This threshold alone does not establish generator headroom:
the EC2 pilot must also test sensitivity to CPU allocation.

`pidstat` samples both PIDs every second using epoch timestamps. The parser
requires at least the integer measurement duration in samples per PID, matching
PID counts, no gaps/duplicates, first sample within 1.5 s of start and last within
1.5 s of end. Durations below 3 s are rejected. Boundary timestamps have one-second
resolution; tolerance and coverage must be reviewed in the EC2 pilot. Server CPU
is the mean; RSS is median/maximum in KiB. CPU steal and CPU pressure are preserved
from `/proc` snapshots. Containment limits are optional observations during pilot
and mandatory, symmetric frozen criteria for final collection. CPU frequency is
context only. Linux `/proc/pressure/cpu` is required; missing telemetry fails.

`oha -w` drains ongoing requests after the load-generation deadline, with a fixed
request timeout. Commands and observed elapsed duration preserve this bounded
extension; deadline-aborted requests are not silently ignored. Warmup output is
retained and excluded from measurement. Installation, build, reports and local
checkpoints run outside load. After each block, the executor closes processes and
writes a report plus a checkpoint inventory of immutable execution/configuration
files. Mutable summaries and run-state markers are excluded from block inventories;
the final manifest inventories the delivered files. Unexpected responses, saturation,
missing samples, tool failures and response-control mismatches stop the run.

Each run retains `config.json`, `plan.json`, `metadata.json`, `run.json`, raw files
under `executions/`, block inventories under `checkpoints/`, `summary.md`,
`summary.csv`, `manifest.json` and final `terminal.json`. The manifest excludes
itself and its referring terminal marker. Report regeneration checks existing
raw hashes and recomputes metrics from raw oha/pidstat files and response controls.
Every planned row is retained, including invalid/missing rows. Paired effects
are descriptive; no bootstrap or selection of best results. Report-generation
failure leaves a readable fallback and unverified rows, never successful metrics.

For an external uploader, `runEvaluation(config, { onCheckpoint })` awaits an
optional callback at `READY`, `BLOCK` and `FINAL`, outside load. It receives the
run directory, block checkpoint path (for BLOCK) and an AbortSignal. Callbacks must
leave raw files unchanged, verify their own delivery, stop work on abort and
return only after uploads/processes finish. A configured callback failure stops
the run; callbacks have a 120 s default timeout (`checkpointTimeoutSeconds`).
The CLI configures no callback. A final delivery error preserves valid local
metrics and records `EXTERNAL_HOOK_FAILED`, without claiming remote success.

The local executor performs no AWS calls or uploads: final state records
`delivery: LOCAL_ONLY`. S3 upload and instance supervision belong to the future
AWS wrapper described in the [minimal AWS plan](../../docs/evaluation/e3-aws-operational-plan.md).
The [cost estimate](../../docs/evaluation/e3-aws-cost-estimate.md) is separate.

The `collect` command additionally requires the exact 200-run design (10 repeats,
30/60 s, two B1/B2 levels and one B3 level), pinned versions and defined containment
limits. It also requires `--approval FILE` with explicit human review fields:
`approved`, `reviewedBy`, `reviewedAt`, `pilotRunId`, `baselineTag`, `baselineSha`,
`configHash`, `protocolHash` and `executorHash`. Hashes use SHA-256; configHash is
of `JSON.stringify(config)`, executorHash is of the sorted script inventory, and
protocolHash is of the reviewed protocol bytes. The tag must be
`evaluation-baseline-v1`, resolve to HEAD and match the recorded SHA; the worktree
must be clean. The runner exports helpers for computing the hashes. No approval
file or tag has been created by this implementation. An absent or mismatched
record cannot start application measurement.

## AWS pilot automation

The AWS wrapper runs only pilot mode. Its prospective matrix and stop criteria
are recorded in [the AWS pilot plan](../../docs/evaluation/e3-aws-pilot-plan-2026-11-27.md).
Commit the code and plan before packaging. From the repository root:

```sh
python3 packages/evaluation/scripts/aws-pilot/pilotctl.py prepare --directory packages/evaluation/results/aws/e3p-YYYYMMDDtHHMMSSz
python3 packages/evaluation/scripts/aws-pilot/pilotctl.py run --directory packages/evaluation/results/aws/e3p-YYYYMMDDtHHMMSSz
python3 packages/evaluation/scripts/aws-pilot/pilotctl.py status --directory packages/evaluation/results/aws/e3p-YYYYMMDDtHHMMSSz
python3 packages/evaluation/scripts/aws-pilot/pilotctl.py cleanup --directory packages/evaluation/results/aws/e3p-YYYYMMDDtHHMMSSz
```

`prepare` checks prices/AMI/tools, records checksums and the exact seeded matrix,
and creates an archive of HEAD with shallow Git metadata (no repository history). `run` creates the private bucket, scoped roles,
empty-ingress security group and external termination schedules. A separate idle
canary tests the deadline path before launching the benchmark VM. Bootstrap fixes
Node/tool versions, installs/builds/tests before load, then runs the pilot under
systemd. It uploads verified checkpoints between blocks and shuts down after final
or partial delivery. A guest timer and an external Scheduler deadline remain
independent of Node. There is no Lambda reconciler or additional alarm stack.

The controller observes EC2 externally, records failure/incomplete states and
cleans temporary resources after termination. It does not resume or silently
replace a failed campaign. `cleanup` is safe to repeat after completed cleanup;
run state, API commands and actual resource identifiers remain in the preparation
directory. The bucket, versions and uploaded artifacts remain until explicit
removal. Raw checkpoints are tar.gz archives under the campaign's private S3
prefix; direct summary/CSV/manifest objects and verified receipt markers provide
console navigation. Local `LOCAL_ONLY` markers and remote `S3_VERIFIED` receipts
remain distinct.
