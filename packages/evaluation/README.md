# Evaluation baseline

Four independent implementations of the order API follow the
[functional contract v2](../../docs/evaluation/evaluation-contracts-v2.md) and
[proposed protocol v0.3](../../docs/evaluation/evaluation-protocol-v0.3-draft.md).
Protocol v0.2 is preserved as historical methodology.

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
  EF→EE/FN→EN mapping and static imports over all production source, including
  public entrypoints and launchers. No route selection or reachability filter.
- `manifests/provenance.json`: original source commit/path/hash and copy/adaptation
  origin for each file.
- `manifests/ef-structural-origin.json`: unchanged record of the original EF move.

P1 includes the complete reference application, all baseline routes and all
production files, including `index.ts` and `main.ts`. Historical reports retain
the former scope. The graph records relationships, not an inclusion filter.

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
`pilot.json` is an exploratory profile. The completed AWS pilot is historical;
proposed official loads are B1/B2 c=1,4 and B3 c=1, ten repetitions and 30/60 s.
Use the reviewed aws-official.json package for future official preparation, not
exploratory profiles. No official collection is authorized by this README.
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

`pidstat` samples both PIDs once per second. Schema2 preserves raw epoch
labels and monotonic receipt times, requires a baseline preceding load, paired
PIDs, at least floor(duration)−1 samples per PID, no gaps/duplicates, intervals
and leading/trailing coverage within 1.5 s. The oha load interval is distinct
from printing/process-close overhead. Historical schema1 is not reclassified.
Server CPU is the mean; RSS median/maximum is KiB. Official criteria retain the
pilot's steal >2% and generator mean/peak >=95% limits; CPU PSI is required as
telemetry but explicitly observational (`cpuPressureObservationOnly: true`).
Frequency is contextual. Missing required telemetry fails.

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
failure leaves a readable fallback and explicit INVALID/NOT_RUN rows and original recorded states, never successful metrics.

For an external uploader, `runEvaluation(config, { onCheckpoint })` awaits an
optional callback at `READY`, `BLOCK` and `FINAL`, outside load. It receives the
run directory, block checkpoint path (for BLOCK) and an AbortSignal. Callbacks must
leave raw files unchanged, verify their own delivery, stop work on abort and
return only after uploads/processes finish. A configured callback failure stops
the run; callbacks have a 120 s default timeout (`checkpointTimeoutSeconds`).
The CLI configures no callback. A final delivery error preserves valid local
metrics and records `EXTERNAL_HOOK_FAILED`, without claiming remote success.

The local executor performs no AWS calls or uploads: final state records
`delivery: LOCAL_ONLY`. S3 upload and instance supervision use the
AWS controller described in the [AWS plan](../../docs/evaluation/e3-aws-operational-plan.md).
The [cost estimate](../../docs/evaluation/e3-aws-cost-estimate.md) is separate.

The `collect` command requires B1/B2 c=1,4, B3 c=1, ten repetitions, 30/60 s,
pinned versions and explicit containment policy. It requires real human review:
`approved`, `reviewedBy`, `reviewedAt`, `pilotRunId`, `baselineTag`, `baselineSha`,
`configHash`, `protocolHash`, `executorHash` and `automationHash`. AWS preparation
also checks `campaignHash`, binding infrastructure/deadlines to the review.
`config.baselineTag` (currently `evaluation-baseline-v2`) must resolve to clean HEAD in the measurement checkout.
Runtime instance identity goes into metadata, preserving the reviewed config hash.
No human approval record is generated by the tooling or by this preparation.

## Proposed official AWS execution package

See [the review package and future commands](../../docs/evaluation/e3-official-execution-plan-2026-11-30.md),
[exact config](benchmarks/aws-official.json), and
[200-position order](../../docs/evaluation/freeze/e3-2026-11-30/order.md).
All preparation in this task stops before provisioning or measuring.

Read-only local inspection (does not run apps, benchmarks or AWS):

```sh
node packages/evaluation/scripts/performance/review.mjs \
  --campaign packages/evaluation/benchmarks/aws-official.json
```

Run the command from the repository root. Config hash uses JSON.stringify(config);
executor hash uses the sorted performance-script inventory; automation hash uses
the sorted AWS-script inventory excluding **pycache**; protocol hash uses reviewed
v0.3 bytes. Byte hashes and canonical matrix hash are distinguished in the package.
A technical baseline tag is not human approval. After changes, regenerate hashes
and obtain review again before execution.

## AWS campaign controller

`pilotctl.py` retains pilot mode by default. Official mode requires an explicit
`--campaign-config`, real `--approval`, a clean tagged baseline, and fresh price,
identity and isolated S3 preflights. `prepare` packages tracked HEAD plus its tag,
excluding and hashing explicitly declared historical untracked evidence. It does
not fabricate approval. `run` rechecks official bindings before AWS operations.
Use `persistent.py configure` and `persistent.py start` only at the separately
authorized campaign start. They launch a detached user systemd service with verified
linger, no restart, a 12h runtime and 15min stop grace. It wraps monitored.py and
holds the sleep/idle/lid inhibitor until controller cleanup. Missing persistence or
inhibition refuses AWS operations. Status/logs survive the launching session;
`deconfigure` restores the previous linger setting after completion. This creates
no cloud-hosted supervisor. See the [local persistence plan](../../docs/evaluation/e3-local-persistent-controller-2026-11-30.md).

The controller creates the private bucket/scoped roles/no-ingress SG and independent
termination schedules only when run is later authorized. A separate idle canary
tests the deadline path before the benchmark VM. Bootstrap installs/builds/tests
outside load. Guest phase output uses pilot/ or final/ according to mode, with
200 planned positions preserved in official mode, even after early failure.
UserData serialization is tested through the actual pinned CLI against localhost
before provisioning and before each real launch. No double encoding is allowed.

S3 PUT/HEAD/GET verification requires version, length, checksum and recovered bytes;
transport retries are bounded and audited. Checkpoints run between blocks only.
`terminal.json` is the final measurement publication; `control/final-state.json`
records final operational cleanup. `campaign.json` is a prepublication snapshot.
A missing/unverified terminal is explicitly recorded and not linked as delivered.
Normal guest shutdown and the external Scheduler are independent termination paths.
Cleanup is idempotent, including absent/terminated/partially created resources;
buckets and object versions persist until separately authorized deletion.

## P1 structural collector — prepared for review

[Counting rules and operation](../../docs/evaluation/p1-structural-collection.md)
define the denominators before collection. Semantic correspondences drive the
comparison, including renamed paths and explicitly added/removed files. The
collector fails on ambiguous mapping, stale hashes or scope drift; it never
selects a counterpart through a similarity score.

Pinned cloc 2.06 measures production SLOC, Git numstat measures physical-line
churn. SLOC in byte-identical files is separate from unchanged physical lines
inside modified files. Raw JSON, patches, commands, hashes and tool/baseline
provenance are preserved, with per-file/component reports and a separate test
inventory. Reports can be regenerated without reading production or tools.

`p1:tools` installs the hashed Perl script locally. `test:p1` requires
`ELYUM_P1_CLOC` and exercises controlled fixtures with real cloc/Git; it never
measures the four applications. The ordinary suite excludes external cloc
integration when this variable is absent. The preparation validation sets it,
so those integration tests run in all final gates. `p1:collect` is a future
explicit collection command, **not run by tests or this preparation**; only run
it after reviewing the counting rules. No E3 data/automation or measured
application is changed. Contract §10's historical V1 reference is documented;
this proposed collector requires the author's explicit V2 baseline.

## E1 preparation — M1–M3

The [E1 policy addendum](../../docs/evaluation/e1/policy-addendum-2026-12-01.md)
permits supervised AI assistance equally for EF/FN and fixes baseline V2.
No prompt/response archive or interaction diary is required. Six independent
scenario worktrees keep production on V2 until the preparation is reviewed.

[Acceptance matrix](../../docs/evaluation/e1/acceptance-matrix.md),
[counting rules](../../docs/evaluation/e1/counting-rules.md) and
[execution procedure](../../docs/evaluation/e1/execution-plan.md) separate frozen
support from measured production/local tests. `e1:baseline-red` verifies expected
requirement failures rather than treating a harness error as evidence.
`e1:check` preserves historical baseline manifests while auditing current patch
boundaries; it does not rewrite baseline hashes. `e1:verify` runs common cases,
adapted regression and mandatory local domain/context tests. `e1:collect` is a
future explicit command for committed verified patches; it is not run by tests.
`test:e1` requires ELYUM_P1_CLOC and uses only controlled collector fixtures.
Production/test churn remains separate; no composite score or productivity claim.
