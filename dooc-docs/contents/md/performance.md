Each **benchmark class** measures one operation. The list below ranks active classes by their most recent median time. Open a row to see its feature, priority, next experiment and latest speed. Use **Benchmark classes** in the sidebar to see all classes, including retired ones.

![](dooc-docs/contents/json/performance.schema.json?view=list&fields=median_ms,max_ms,engine,priority,feature&filter.status=Active&sort_by=median_ms&sort_order=desc)

## Follow a class over time

Each `.performance` file gives a class its permanent ID. Every recorded run adds a dated `.speed` file for each measured class. **Speed history** lists the newest observations first. Filter by **Benchmark class** to follow one operation and by **Engine** to isolate an implementation. Open a speed for the class link, run label, output size where relevant, revision and environment. Each class shows the engine and timings of its latest speed and links to that record.

Keep the same class ID when comparing TypeScript, Rust Native and Wasm. Suite 2 observes the calls made during each timed operation. A Rust result lists the operations that ran, the module digest, build profile and toolchain. A class that makes no binding call in the measured process keeps the TypeScript label. A failed operation or a change of implementation between timed trials invalidates the measurement.

Several classes can measure different parts of the same feature. For example, `check-render` and `check-all` share the feature ID `validation`. A feature ID stays the same when its display name changes.

Focused workloads also check that the expected operation ran. For example, `markdown-parse` fails if the fixture unexpectedly takes the host grammar path. The TypeScript label covers historical results and work done entirely in the host.

## Where to start

- **Validation and compilation.** The compiler shares a Markdown tree when the exact source is needed again during one synchronous read. An unchanged document can supply its parsed tree to inline collections. Keep checking that edits, translated files and links from nested manifests produce the right diagnostics. Full validation also checks the language of individual sentences.
- **Workspace index.** Git ignore decisions are collected in batches. The reader still checks the resolved targets of symbolic links. Compare the same file list in a plain folder and a Git repository.
- **First edit.** The initial sidebar scan can overlap a slow first preview. Compare the maximum with the median, then vary when the first edit happens. The scan shares the compiler's parsed Markdown when it checks file references.
- **Publishing.** Source export follows links to collect files before compression. Measure each step separately. Check that readers can open the result offline and download the source files.

Priority reflects how often a delay interrupts a user and how much work might be avoidable. A slow publication can have lower priority than a shorter stall on each edit.

## Collect a run

Follow [development setup](dooc-docs/contents/md/development.md#set-up-and-run) including Chromium. From the repository root, run one of these commands.

```sh
pnpm run performance
pnpm run performance --samples 9
pnpm run performance --baseline /path/to/report.json
pnpm run performance --class check-all --class index-git
pnpm run performance --record --label "After the compiler change"
```

The command builds production assets first. On an unchanged build, run `node --import tsx scripts/performance/run.mjs` with the same options to skip rebuilding. The runner uses temporary copies of the current handbook and the Atlas project sample. It omits class, speed and migration records from the input so updating the boards leaves the workload unchanged. Browser edits, saves and Git operations stay in temporary workspaces.

Each operation gets one untimed warm-up followed by five timed trials by default. The median is the middle duration or the mean of the middle pair. The maximum is the slowest measured trial. Times are elapsed milliseconds. Peak memory covers the Node runner over the whole suite and excludes its child processes. The JSON report keeps warm-up observations separate and includes the call count, byte counts, binding time, conversion time and Wasm memory for each measured Rust trial. Use the offline worker test to check browser execution separately.

Ordinary runs write a timestamped folder under `build/performance/` containing `report.json` with individual timings, `summary.md` and the linked class and speed records. The summary automatically compares medians for the same class and engine in the last complete local run. A positive change means slower. Repeat a surprising result on an idle machine. The timings are observations and have no pass threshold.

Repeat `--class` to measure selected IDs. A focused run leaves the previous full report in place. A prerequisite may run without being measured, such as opening the editor before a save. Use `--record` to append speeds to the handbook and update only the classes that ran. It preserves priorities, investigation notes and earlier speeds. The source commit identifies the checkout at the start of measurement. **Local changes** indicates whether the working tree differed from it.

The **Performance** workflow runs on pushes to main and by manual dispatch. It publishes the summary and a downloadable artifact, and attempts to reuse the previous report for comparison. It has read-only repository access. A failed operation stops the run before the runner replaces the previous report or updates the handbook.

## Compare engines

Supply `--baseline` explicitly to compare different engines for the same class. The table shows both engines, both medians and the percentage change from the baseline. Comparisons require matching inputs, workload version, trial count, platform, CPU, Node, Git and, for browser runs, Chromium. Older suite 1 reports without engine fields come from the TypeScript runner.

To compare saved results after a build, use `--compare` for the candidate and `--baseline` for the reference. Each path can point to a JSON report or a single `.speed` record. This prints the comparison without running workloads or updating history.

```sh
node --import tsx scripts/performance/run.mjs \
  --compare dooc-docs/contents/speed/compile-20261220-213210282.speed \
  --baseline dooc-docs/contents/speed/compile-20261220-213008282.speed
```

## Rust migration tasks

Open **Performance → Migration tasks** for the numbered backlog. Each row lists the source files, work, prerequisites, acceptance criteria, build checks and benchmark classes. **MIG-001** tracks the overall decision. [Rust engine results](dooc-docs/contents/md/rust-engine.md) records the speed, size and memory measured when Rust became the standard.

### Build and select an engine

Rust runs the shared compiler operations in the CLI, the JavaScript API and browser workspaces. The standard npm package and standalone executable include WebAssembly (Wasm). Installed users need no Rust toolchain, compiler download or setup step.

For a source build, follow [development setup](dooc-docs/contents/md/development.md#set-up-and-run). The workspace pins Rust 1.95.0, the `wasm32-unknown-unknown` target and a locked dependency graph.

| Command | Node with the default selection | Browser worker and Bun executable |
| --- | --- | --- |
| `pnpm run build` or `pnpm run build:wasm` | Wasm | Wasm |
| `pnpm run build:rust` or `pnpm run build:native` | Local Node-API 8 addon on a compatible host, otherwise Wasm | Wasm |

Each build verifies a staging directory before replacing `dist`. The build records digests of its inputs, worker and distribution. The Rust manifest records the package version, protocol, toolchain, target, licenses and module digests.

Set `DOOC_ENGINE` before starting Node. The default `auto` selects a compatible binding on first use. The explicit settings `native` and `wasm` require that binding. The old `typescript` setting is invalid. Remove `DOOC_ENGINE_OPERATIONS` from launch scripts because operation lists no longer affect execution.

```sh
pnpm run build
node scripts/build/profile.mjs wasm --verify
node dist/server/cli.js check
pnpm run build:rust
node scripts/build/profile.mjs combined --verify
DOOC_ENGINE=native node dist/server/cli.js check
DOOC_ENGINE=wasm node dist/server/cli.js check
```

A missing, corrupt or incompatible selected binding stops the operation. After a trap or a malformed reply the host discards the instance. It never replays the request. A browser worker checks its embedded Wasm before opening project storage and releases request buffers after each call. Browser builds are independent of the server's engine setting.

| Work | Rust operations |
| --- | --- |
| Parse and render documents | `markdown`, `anchors`, `inline`, `visibleText`, `render`, `positions` for coordinate checks |
| Index files and reuse sources | `resources`, `routes`, `inventory`, `retainSources` |
| Check prose and merge diagnostics | `language`, `diagnostics`, `issues` |
| Parse tables and records and evaluate queries | `delimited`, `records`, `collection` |
| Parse and lay out diagrams | `graph`, `schema`, `placement`, `graphRoutes`, `schemaRoutes` |
| Handle edits and history | `versions`, `edits`, `patches`, `changes` |
| Write archives, encode applications and inspect viewers | `zip`, `applicationArchive`, `extensionDirectory`, `extensionCrc` |

The host handles file access, permissions, Git, network requests, plugins, DOM updates and writes. It also supplies the full Markdown grammar for unsupported syntax and large sources, complex YAML, schema validation, locale comparisons and sentence boundaries. Rust receives pure calculations. Read-only callers can request just the needed Markdown subtrees. Editing can request a complete tree.

Requests are limited to 32 MiB and replies to 64 MiB. The Rust Markdown parser accepts up to 1 MiB of UTF-8 source and a budget of 100,000 nodes. Tables and archives have binary frames. Large ZIP entries use bounded chunks.

For a native binding problem, select `DOOC_ENGINE=wasm` and restart Node. To restore an earlier release, reinstall the known working package or executable and regenerate any single-file or split applications with that version. Keep the complete split directory together. Project sources and historical speed records are independent of the engine.

### Compare output before timing

```sh
pnpm run build:rust
pnpm run test:engine-build
pnpm run test:engine
pnpm run test:engine-package
pnpm run performance:resources --samples 5
pnpm run performance:worker --samples 5
```

The replay runs the handbook, Atlas, drafts, reopened documents and invalid inputs in separate processes. A combined build compares native output with Wasm. The checks cover ordered diagnostics, source positions, trees, HTML, references, indexes and exported bytes. ZIP checks cover names, extracted content and reproducibility. Use `pnpm run test:engine --capture` to save Wasm results and `pnpm run test:engine --reference /path/to/reference.json.gz` to check a later build. The fixture digest and runtime must match. A matching reference from a previous TypeScript build can also be replayed.

The build check rehearses failure in a temporary copy and verifies stale inputs and damaged artifacts. The package check runs the installed API and CLI with an empty executable search path. The resource run alternates fresh Node processes over the same handbook. It reports cold elapsed time, initialization, peak resident memory, Wasm linear memory and byte counts for the worker body and the complete worker with its embedded module.

The worker run uses the packaged script in offline Chromium. It measures the handshake, storage initialization, two draft previews and a search. Each trial starts a project and reopens it in a new worker. It checks cancellation, compares content and counts calls, releases, bytes and peak Wasm memory.

For performance changes, compare at least two runs of five or more trials. Look for a repeatable 10% gain on the whole operation. Inspect slow trials and neighboring operations. The initial comparison budgets are 64 MiB of extra resident memory, 100 ms of extra startup time and 1 MiB of extra gzip-compressed worker data.

### Task ranges

| Task IDs | Scope |
| --- | --- |
| MIG-002 to MIG-004 | Reference outputs, a batched interface with source positions and a locked Rust workspace |
| MIG-005 to MIG-008 | Native and Wasm adapters, binding selection, error recovery and build profiles |
| MIG-009 to MIG-010 | Comparable benchmarks, reference replays and cross-binding tests |
| MIG-011 to MIG-014 | Language ranking, prose extraction, Markdown parsing and conversion to document blocks |
| MIG-015 to MIG-020 | Links, terms, structured fences, formatting, file discovery and indexing |
| MIG-021 to MIG-028 | Manifests, records, schema validation, queries, incremental compilation, diagnostics, HTML and asset references |
| MIG-029 to MIG-033 | Search, syntax highlighting, graph layout, diagrams and media |
| MIG-034 to MIG-038 | Document differences, Git data, version history, source export and ZIP compression |
| MIG-039 to MIG-043 | Publication, editing, CLI startup, extension packages and workspace queries |
| MIG-044 to MIG-050 | CI, npm, standalone executables, offline Wasm, resource budgets, release and rollback |

The proposed **Target** describes where to try an operation. Shared Rust means a single computation behind both adapters. The task's **Decision and evidence** field records what runs now and any work still needed.

### Inspect and verify a task

From the checkout root, give the task ID alone to see its prerequisites and commands without building. Add `--verify` for build checks or `--bench` for the linked active classes. Combining both performs one production build. A failed check stops the sequence. These commands never publish a package.

```sh
node --import tsx scripts/performance/task.ts MIG-011
node --import tsx scripts/performance/task.ts MIG-011 --verify --bench
pnpm run build:rust
node --import tsx scripts/performance/task.ts MIG-011 --engine native --bench --reuse-build
node --import tsx scripts/performance/task.ts MIG-013 --engine wasm --bench --samples 5
```

Default verification runs `check:build` and the Wasm checks. An explicit `--engine` checks formatting and types, builds the required profile and verifies the requested binding. Then **Unit** runs Vitest, **Browser** runs the browser suite, **Packages** checks installation and the npm packages, and **Binary** builds and tests the portable executable on this machine, according to the task. Use `--reuse-build` only for benchmarks. It verifies the current profile, inputs and artifacts. A combined build supports either Rust target. For direct comparisons on that build, start `node --import tsx scripts/performance/run.mjs` with a different `DOOC_ENGINE` value for each run.

Add `--record` to a benchmark to append speeds with the task ID as the run label. The engine comes from the workload. If no active class covers a task, add its missing benchmark before measuring. Prerequisites describe the implementation order. You can measure the reference before implementing them.

Keep a task's ID and its `.migration` filename together. Mark speculative work as **Candidate** until it has a representative workload. Record the evidence in **Decision and evidence** when setting **Done**, **Deferred** or **Retired**. Dropping an implementation keeps the benchmark class active while the operation still exists.

## What the operations measure

| Record | Timed operation |
| --- | --- |
| `cli-version` | Start a fresh Node process, print the built CLI version and exit. |
| `compile`, `recompile` | Compile the whole handbook with a new compiler or reuse one across trials. Both run in an already loaded process. |
| `draft`, `feature-board` | Compile a new draft of Workspaces & branches or just the Feature gaps collection. |
| `outline-edit` | Recompile after reversing 48 pages in the manifest. The source files and links stay unchanged. |
| `files`, `index`, `index-git` | Build a file snapshot, then index the same list separately in a plain folder and in a clean Git repository. |
| `git-status` | Read the editor's local Git state with one branch and no remote. |
| `editor-issues` | Request the first sidebar issue scan from a fresh document application. |
| `issue-aggregation` | Merge 500 failed file previews and 5,000 line diagnostics, retaining repeated references and unlocated findings. |
| `search-index`, `search-query` | Build 600 sections and file entries from a mixed-language book or run five queries over the completed index. |
| `mcp-search` | Search handbook documents with the read-only MCP handler, including the compiler and snippet creation. |
| `check-render`, `check-all` | Run the offline render check or all checks including language and theme checks. |
| `language-ranking`, `markdown-parse` | Rank 300 multilingual samples or parse a CRLF document with a large GFM table, nested list and incomplete fence. |
| `block-render`, `format-markdown`, `rewrite-links` | Render 480 blocks, format a document twice or move 180 link destinations while preserving the surrounding text. |
| `table-parse`, `structured-graphs`, `diagram-layout` | Parse quoted CSV and TSV, read graph and schema definitions or reroute diagrams after moving their boxes. |
| `nested-fences` | Check and convert 80 callouts and 80 term definitions with CRLF line endings. |
| `record-decode`, `collection-query` | Decode 1,800 YAML records or filter and sort 6,000 in-memory records. |
| `document-diff`, `line-patches`, `history-select` | Compare snapshots with 600 renames, compute hunks across 90 edited files or select revisions from 10,000 versions. |
| `extension-inspect` | Inspect a compressed viewer, including a large binary asset, without installing or running it. |
| `export`, `zip` | Collect handbook sources, then compress the collected entries. Bytes show total source size and ZIP size. |
| `publish-html`, `editor-html` | Build the Atlas standalone publication or assemble the standalone editor and its assets in memory. Bytes show the UTF-8 file size. |
| `reader-open`, `editor-open` | In a fresh Chromium context at 1440 × 900, open the handbook and wait for the first heading. The editor also waits for its source pane. Server startup is outside the timer. |
| `reader-navigate`, `editor-navigate` | Select Concept in the sidebar and wait for its heading and, in the editor, its source. |
| `editor-preview`, `editor-save` | Insert a paragraph and wait for the preview, including its debounce. Press Ctrl+S with automatic saving off and wait for the saved state. The runner verifies the write on disk. |

Operations overlap in scope. For example, the full check includes compilation. Compare the same row across runs and avoid adding rows together.

## Retire a feature

When a feature is removed, retire its benchmarks in the same change. Use the feature ID to retire all its classes together. Use a class ID if only one operation goes away. The following commands illustrate these two cases with example IDs.

```sh
pnpm run performance --retire-feature legacy-reader --reason "The legacy reader was removed"
pnpm run performance --retire-class old-preview --reason "Preview now runs in the editor"
```

Retirement records the date and reason on the affected classes. It performs no measurement. The active ranking, local runs and CI skip retired classes. They keep their last measured values and speed history. An explicit request to run a retired class fails. Remove the obsolete workload code when removing its implementation. Give a replacement operation a new ID so its results stay separate.

## Add a measurement

Add an operation under `scripts/performance/`. Check the result outside the timer. Create a file named `<id>.performance` under `dooc-docs/contents/performance/` using the [class schema](dooc-docs/contents/json/performance.schema.json). Set its name, feature ID, area, priority, status and next experiment. Set the status to `Active`. The runner fills in the measured fields and creates the [speed record](dooc-docs/contents/json/speed.schema.json) when you run with `--record`. Bump the suite number when the timing method changes.

Wrap the measured work in `time(id, operation)`. Keep preparation and assertions outside the timer. The runner attributes the result to the observed implementation. Verify equivalent results on the same inputs before comparing timings.
