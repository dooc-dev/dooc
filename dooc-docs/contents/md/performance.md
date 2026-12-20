Each **benchmark class** measures one operation. The list below ranks active classes by their most recent median time. Open a row to see its feature, priority, next experiment and latest speed. Use **Benchmark classes** in the sidebar to see all classes, including retired ones.

![](dooc-docs/contents/json/performance.schema.json?view=list&fields=median_ms,max_ms,engine,priority,feature&filter.status=Active&sort_by=median_ms&sort_order=desc)

## Follow a class over time

Each `.performance` file gives a class its permanent ID. Every recorded run adds a dated `.speed` file for each measured class. **Speed history** lists the newest observations first. Filter by **Benchmark class** to follow one operation and by **Engine** to isolate an implementation. Open a speed for the class link, run label, output size where relevant, revision and environment. Each class shows the engine and timings of its latest speed and links to that record.

The engine belongs to the measured operation. Keep the same class ID when comparing TypeScript, Rust Native and Wasm implementations of that operation. The current workloads all run TypeScript. The runner identifies the engine in code, independently of the run label.

Several classes can measure different parts of the same feature. For example, `check-render` and `check-all` share the feature ID `validation`. A feature ID stays the same when its display name changes.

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

Each operation gets one untimed warm-up followed by five timed trials by default. The median is the middle duration or the mean of the middle pair. The maximum is the slowest measured trial. Times are elapsed milliseconds. Peak memory covers the Node runner over the whole suite and excludes its child processes.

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

### Progress in 0.0.52

The handbook includes 70 TypeScript observations across 22 active classes. The compiler reuses Markdown trees within a read and the resource index batches Git ignore checks. The first release of the migration board has one task in progress, 18 planned tasks and 31 candidates.

| Work | What remains |
| --- | --- |
| MIG-002 · Reference outputs | Timings are available. Capture the expected output, diagnostics and source positions so each implementation can replay the same fixtures. |
| MIG-003 to MIG-010 · Build and comparison | The task runner selects checks and the report records engines. Add the shared interface, Native and Wasm artifacts, per-operation selection and comparison of equivalent outputs. |
| MIG-011 and MIG-013 · First experiments | Compare language ranking and Markdown parsing independently. Include startup, data conversion and the full operation in the decision. |
| MIG-018, MIG-029, MIG-034 and MIG-043 · Missing workloads | Add dedicated classes for formatting, search, document comparison and workspace queries before timing these candidates. |
| MIG-044 to MIG-050 · Delivery | Automated tests run in parallel. Target-specific builds, distribution checks and rollback trials are still open. |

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

The proposed **Target** describes where to try an operation. Shared Rust means a single computation behind both adapters. The host retains file access, network requests, permissions, credentials, UI events and writes. Only TypeScript runs today. The native and Wasm builds are open tasks.

### Inspect and verify a task

From the checkout root, give the task ID alone to see its prerequisites and commands without building. Add `--verify` for build checks or `--bench` for the linked active classes. Combining both performs one production build. A failed check stops the sequence. These commands never publish a package.

```sh
node --import tsx scripts/performance/task.ts MIG-011
node --import tsx scripts/performance/task.ts MIG-011 --verify --bench
node --import tsx scripts/performance/task.ts MIG-013 --bench --reuse-build --samples 5
```

Verification runs `check:build` and then the checks named in the task. **Unit** runs Vitest, **Browser** runs the browser suite, **Packages** checks installation and the npm packages, and **Binary** builds and tests the executable on this machine. A fresh build replaces `dist`. Use an isolated checkout when another build is running. Use `--reuse-build` only for a benchmark on a current production build.

Add `--record` to a benchmark to append speeds with the task ID as the run label. The engine comes from the workload. If no active class covers a task, add its missing benchmark before measuring. Prerequisites describe the implementation order. You can measure the reference before implementing them.

Keep a task's ID and its `.migration` filename together. Mark speculative work as **Candidate** until it has a representative workload. Record the evidence in **Decision and evidence** when setting **Done**, **Deferred** or **Retired**. Dropping an implementation keeps the benchmark class active while the operation still exists.

## What the operations measure

| Record | Timed operation |
| --- | --- |
| `cli-version` | Start a fresh Node process, print the built CLI version and exit. |
| `compile`, `recompile` | Compile the whole handbook with a new compiler or reuse one across trials. Both run in an already loaded process. |
| `draft`, `feature-board` | Compile a new draft of Workspaces & branches or just the Feature gaps collection. |
| `files`, `index`, `index-git` | Build a file snapshot, then index the same list separately in a plain folder and in a clean Git repository. |
| `git-status` | Read the editor's local Git state with one branch and no remote. |
| `editor-issues` | Request the first sidebar issue scan from a fresh document application. |
| `check-render`, `check-all` | Run the offline render check or all checks including language and theme checks. |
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

When adding another implementation, pass its engine as the third argument to `time(id, operation, engine)`. The default is `TypeScript`. Use the same engine for warm-up and every timed trial of a class. Verify equivalent results on the same inputs before comparing timings.
