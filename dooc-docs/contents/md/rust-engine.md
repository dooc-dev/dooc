These measurements record the change from the TypeScript engine to the shared Rust engine on 2026-12-22. They explain why Rust became the standard and which costs remain. For build commands, engine selection and the operation list, see [Performance](dooc-docs/contents/md/performance.md#build-and-select-an-engine).

On the same handbook, the Wasm build ran the full check about 4.9 times as fast as the last TypeScript engine and compiled about 2.4 times as fast. A few small operations became slower because converting data for Rust costs more than the calculation saves.

## Conditions

| Item | Value |
| --- | --- |
| TypeScript reference | `2c656e8`, the last revision before Rust became mandatory |
| Rust build | `8babbc2`, dooc 0.0.59, with Wasm and native selected explicitly |
| Input digest | `a88cfeaa9946`, identical for all three engines |
| Machine | AMD Ryzen 9 PRO 8945HS, Linux x64 |
| Runtimes | Node 22.22.0, Chromium 149, Bun 1.4.4, Rust 1.95.0 |

Each engine ran two sets of five timed trials after a warm-up. The tables show medians. A negative change means faster or smaller. Windows, macOS and ARM were not measured. Small time differences include machine noise.

## Speed

Wasm lowered the median in 32 of 42 benchmark classes and raised it in 10. `search-query`, `cli-version` and `git-status` make no Rust calls, so their differences come from the host or the machine.

![All 42 benchmark classes](dooc-docs/contents/csv/rust-engine-speed.csv#H)

The largest Wasm increases among classes that call Rust are `issue-aggregation` at 3.63 to 4.88 ms and `document-diff` at 2.15 to 2.85 ms. The source ZIP is about 0.8% larger because the engine spends less work recompressing large PNG and JPEG files.

## Distribution size

The size comparison uses `44dd14d` from main as the previous build. Sizes are decimal MB. The npm row shows unpacked and transfer sizes. Other compressed sizes use gzip level 6.

| Output | Before | After | Change | Before, compressed | After, compressed | Change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Editor HTML | 18.19 | 12.39 | -31.9% | 13.52 | 9.99 | -26.1% |
| Reader HTML | 16.38 | 10.74 | -34.4% | 12.22 | 8.72 | -28.7% |
| Static document HTML | 8.28 | 4.60 | -44.4% | 3.39 | 2.44 | -27.8% |
| Minimum editor HTML | 10.15 | 9.90 | -2.5% | 7.47 | 7.95 | +6.4% |
| Minimum reader HTML | 8.34 | 8.25 | -1.0% | 6.17 | 6.67 | +8.1% |
| Complete browser worker | 4.60 | 3.77 | -18.0% | 1.11 | 1.38 | +24.8% |
| npm package | 41.70 | 30.58 | -26.7% | 15.50 | 15.35 | -1.0% |
| Linux x64 executable | 197.72 | 170.37 | -13.8% | 86.22 | 82.31 | -4.5% |

The reductions also include reusing scripts already present in viewer archives and leaving Mermaid out of documents that do not need it. The minimum HTML files and the worker are larger when a server applies gzip to them.

## Startup and memory

The first table measures opening an HTML file directly in offline Chromium until its project controls are ready. Each value is the median of eight launches in a balanced order, compared with `44dd14d`.

| Output | Before (ms) | After (ms) | Change |
| --- | ---: | ---: | ---: |
| Editor HTML | 3271 | 1403 | -57.1% |
| Reader HTML | 2822 | 1178 | -58.2% |
| Minimum editor HTML | 2157 | 1261 | -41.5% |
| Minimum reader HTML | 1646 | 1048 | -36.3% |

Machine speed varied during these launches. The standard editor ranged from 1.67 to 3.78 seconds before and from 0.73 to 1.76 seconds after. Treat the absolute times as observations.

The next table runs the CLI check in a fresh Node process. Values are medians of five trials on a combined build.

| Engine | Start to exit (ms) | Engine initialization (ms) | Peak resident memory (MiB) | Wasm memory (MiB) |
| --- | ---: | ---: | ---: | ---: |
| Native | 970.5 | 3.75 | 161.3 | 0 |
| Wasm | 1029.2 | 4.68 | 163.4 | 4.25 |

A fresh offline worker started in 320.9 ms, returned its first preview in 51.1 ms and the next in 19.0 ms. Over the whole benchmark suite the runner peaked at 813 MiB with TypeScript, 627 and 648 MiB with Wasm, and 639 and 630 MiB with native.

An earlier Rust revision, `1c32248`, compiled 600 successive drafts and restored the original every 15 edits. All engines returned the same 642 outputs. The retained JavaScript heap ended between 29.6 and 31.8 MiB. This finite test cannot rule out leaks on other inputs.

## Compatibility checks

- Wasm and native both matched 195 saved TypeScript results in a replay covering all 29 operations.
- At `8babbc2`, 50 Rust tests, 2,223 Vitest tests and 149 browser tests passed.
- The npm package passed on Node 22, 24, 25 and 26. The npm package and the executable produced working standard, minimum and split applications.
- Relocated HTML files edited, saved and reopened a project offline. Blocked Wasm stopped startup before storage opened. Allocation failures and traps recovered after an explicit retry.
- An earlier revision, `816c15c`, matched the reference on all 652 CommonMark 0.31.2 examples and 35,345 generated documents. The Rust parser accepted 33,084 of the generated documents. The host parser handled the others.

## Decisions from the trials

- **Rust replaced TypeScript for every shared operation.** The first trials at `816c15c` kept TypeScript as the default because small operations lost time in conversion. For example, `document-diff` took more than three times as long. Smaller requests narrowed that gap before the switch.
- **Schema validation stays in the host.** Encoding 6,752 rows and decoding them in Rust took 32.3 ms, compared with 11.9 ms for the existing validation alone. Reconsider this only if a Rust decoder already owns the parsed rows.
- **A failed engine never falls back or replays a request.** An automatic retry could repeat a write.
- **Annotated text and file reference records need the full host data.** Annotations must receive each text run. A recorded file use needs its original label and position. Inline diff edits must be derived after the line hunks are complete.

To measure a later change, follow [Collect a run](dooc-docs/contents/md/performance.md#collect-a-run). New results belong in **Speed history**. This page stays a record of the switch.
