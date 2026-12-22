Each **benchmark class** measures one operation. The list below ranks active classes by their most recent median time. Open a row to see its feature, priority, next experiment and latest speed. Use **Benchmark classes** in the sidebar to see all classes, including retired ones.

![](dooc-docs/contents/json/performance.schema.json?view=list&fields=median_ms,max_ms,engine,priority,feature&filter.status=Active&sort_by=median_ms&sort_order=desc)

## Follow a class over time

Each `.performance` file gives a class its permanent ID. Every recorded run adds a dated `.speed` file for each measured class. **Speed history** lists the newest observations first. Filter by **Benchmark class** to follow one operation and by **Engine** to isolate an implementation. Open a speed for the class link, run label, output size where relevant, revision and environment. Each class shows the engine and timings of its latest speed and links to that record.

Keep the same class ID when comparing TypeScript, Rust Native and Wasm. Suite 2 observes the calls made during each timed operation. A Rust result lists the operations that ran, the module digest, build profile and toolchain. A class that makes no binding call in the measured process keeps the TypeScript label. An automatic fallback or a change of implementation between timed trials invalidates the measurement.

Several classes can measure different parts of the same feature. For example, `check-render` and `check-all` share the feature ID `validation`. A feature ID stays the same when its display name changes.

Focused pilots also check that an enabled operation actually ran. For example, `markdown-parse` fails if you selected the Rust parser and the fixture unexpectedly took the canonical path. When you select only language ranking, the same parser workload runs in TypeScript and keeps its TypeScript label.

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

Open **Performance → Migration tasks** for the numbered backlog. Each row lists the source files, work, prerequisites, acceptance criteria, build checks and benchmark classes. **MIG-001** tracks the overall decision.

### Build and select an engine

TypeScript is the default for Node and the standalone Bun executable. You can run `pnpm run build` without installing Rust. To try the shared engine, install rustup, finish the standard [development setup](dooc-docs/contents/md/development.md#set-up-and-run) and run the following from the repository root. The workspace pins Rust 1.95.0 and uses a locked dependency graph. The Wasm builds require an additional compilation target.

```sh
(cd rust && rustup show active-toolchain && rustup target add wasm32-unknown-unknown)
pnpm run build:rust
node scripts/build/profile.mjs combined --verify
DOOC_ENGINE=native node dist/server/cli.js check
DOOC_ENGINE=wasm node dist/server/cli.js check
```

| Build command | Node options in this build | Browser workspace |
| --- | --- | --- |
| `pnpm run build` | TypeScript | TypeScript |
| `pnpm run build:native` | TypeScript and the local Node-API 8 addon | TypeScript |
| `pnpm run build:wasm` | TypeScript and Wasm | Automatic Wasm in the worker |
| `pnpm run build:rust` | TypeScript, the local addon and Wasm | Automatic Wasm in the worker |

Each build assembles and verifies a private distribution before replacing `dist`. The profile records a digest of build inputs, the worker and the finished files. The Rust manifest records the package version, protocol, compiler, target, license inventory and module digests. Native builds use the current operating system and CPU architecture. The portable package remains the release build. There is no download or compilation step for an installed consumer.

Set `DOOC_ENGINE` before starting Node. The choices `native` and `wasm` require the requested artifact the first time a selected operation runs. A missing or incompatible binding fails the experiment. `auto` prefers a matching native build, chooses Wasm when there is no matching native target, and can continue in TypeScript if the chosen binding fails. It retries only a pure calculation. The host owns file reads, URL and permission checks, Git, network, plugins and writes. A save runs once.

`DOOC_ENGINE_OPERATIONS` takes a comma-separated list of operations. Omit an operation to keep that part of the pipeline in TypeScript. Use the same input to test one pilot at a time.

```sh
DOOC_ENGINE=native DOOC_ENGINE_OPERATIONS=language node dist/server/cli.js check
DOOC_ENGINE=wasm DOOC_ENGINE_OPERATIONS=markdown,inline,visibleText,anchors node dist/server/cli.js check
DOOC_ENGINE=typescript node dist/server/cli.js check
```

Use the exact operation names listed below. `auto` uses the middle column unless you specify an operation list. A forced target enables all supported operations unless you narrow the selection. The list controls which calls the host can make. A specific document may need only some of them.

| Work | Automatic operations | Additional experiments |
| --- | --- | --- |
| Parse and render a document | `markdown`, `anchors`, `inline`, `visibleText`, `render` | `positions` for coordinate tests |
| Index files and reuse sources | `resources` | `routes`, `inventory`, `retainSources` |
| Check prose and merge diagnostics | `language` | `diagnostics`, `issues` |
| Parse records and evaluate queries | `delimited` | `records`, `collection` |
| Parse and lay out diagrams | — | `graph`, `schema`, `placement`, `graphRoutes`, `schemaRoutes` |
| Handle edits and history | `versions`, `edits`, `patches` | `changes` |
| Write archives and inspect viewers | — | `zip`, `extensionDirectory`, `extensionCrc` |

The compiler can request a read-only plan with just the subtrees it still needs. Editors that change Markdown receive a full tree. Ambiguous syntax uses the canonical parser or printer. The host also handles locale-sensitive comparisons, sentence boundaries, complex YAML and schema validation. Large revision comparisons keep their timed line differ.

Messages have a 32 MiB request limit and a 64 MiB reply limit. The Markdown tree path accepts up to 1 MiB of UTF-8 source and 100,000 nodes per batch. Separate frames carry delimited tables and archive bytes. Browser builds with Wasm embed the module in the workspace worker for offline use. Each worker initializes lazily and releases its request buffers after each call. The server environment does not change a previously built worker.

For rollback, remove `DOOC_ENGINE` or set it to `typescript` and restart Node. To remove the addon and embedded worker module, run `pnpm run build`, verify with `node scripts/build/profile.mjs typescript --verify` and regenerate any standalone editor or split distribution. This leaves source documents and recorded speeds unchanged.

### Compare output before timing

```sh
pnpm run build:rust
pnpm run test:engine-build
pnpm run test:engine
pnpm run test:engine-package
pnpm run performance:resources --samples 5
pnpm run performance:worker --samples 5
```

The replay runs the handbook, Atlas, drafts, reopened documents and invalid inputs in separate processes. It compares ordered diagnostics, source positions, block trees, HTML, references, indexes and exported bytes. ZIP checks cover names, extracted content and reproducibility within each implementation. To keep a reference across builds, use `pnpm run test:engine --capture typescript` and then `pnpm run test:engine --reference /path/to/reference.json.gz`. A different fixture digest or runtime rejects the reference. On a single-target build, pass `native` or `wasm` as the final argument to `test:engine`.

The build check rehearses a failed rebuild in a temporary copy and verifies that stale inputs and damaged outputs prevent reuse. The package check unpacks the npm tarball into a temporary consumer and tests the API and CLI with an empty executable search path. It covers damaged and missing artifacts and a disabled engine. The resource run rotates fresh Node processes over the same handbook and compares their check results. It reports cold elapsed time, initialization, peak resident memory, Wasm linear memory and compressed artifact sizes. Run it on the portable build as well to measure the extra worker bytes.

The worker run uses the packaged script in offline Chromium. It measures startup from worker creation to the protocol handshake, storage initialization, two draft previews and a search request. Each trial starts a new project and then opens it again in a replacement worker. It checks cancellation, compares the returned content and records calls, buffer releases, bytes and peak Wasm memory. Compare the portable and Wasm profiles with the same browser and input digest.

For the initial pilots, look for a repeatable gain of at least 10% on the whole operation in two runs of five or more trials. Inspect the slowest trials and adjacent operations. The initial comparison budgets are 64 MiB of extra resident memory, 100 ms of extra startup time and 1 MiB of extra gzip-compressed worker data. Keep the portable default while any target lacks evidence.

### Task ranges

| Task IDs | Scope |
| --- | --- |
| MIG-002 to MIG-004 | Reference outputs, a batched interface with source positions and a locked Rust workspace |
| MIG-005 to MIG-008 | Native and Wasm adapters, per-operation selection, fallback and isolated build profiles |
| MIG-009 to MIG-010 | Comparable benchmarks and differential tests against TypeScript |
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

TypeScript verification runs `check:build`. Rust verification checks formatting and types, builds the requested profile and runs the differential tests. Then **Unit** runs Vitest, **Browser** runs the browser suite, **Packages** checks installation and the npm packages, and **Binary** builds and tests the portable executable on this machine, according to the task. Use `--reuse-build` only for benchmarks. It verifies the current profile, inputs and artifacts. A combined build supports either Rust target. For direct comparisons on that build, start `node --import tsx scripts/performance/run.mjs` with a different `DOOC_ENGINE` value for each run.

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
