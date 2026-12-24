Releases are published only by GitHub Actions, dispatched from a source checkout. Pushes and tags never publish anything. For the checkout itself, see [Development](dooc-docs/contents/md/development.md).

| Package       | Command                         | Tag                        | Publishes                                                                                     |
| ------------- | ------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------- |
| `dooc`        | `mise run release dooc <bump>`        | `dooc-v<version>`          | `@dooc-dev/dooc` on npm, a GitHub release with four executables, and the Homebrew formula     |
| `dooc-plugin` | `mise run release dooc-plugin <bump>` | `dooc-plugin-v<version>`   | `@dooc-dev/dooc-plugin` on npm                                                                |

`<bump>` is `patch`, `minor`, or `major`. The workflow computes the next version itself; never edit `version` in a `package.json` by hand.

## Release records

Each release from 0.0.44 on has a record in `dooc-docs/contents/release/<version>.release`. The record is the internal documentation of that release: what it is about and each user-visible change. Earlier versions have none.

![](dooc-docs/contents/json/release.schema.json?view=list&fields=status,date,summary&sort_by=version&sort_order=desc)

You write the first group of fields. The workflow fills in the second group when it releases.

| Field | Written by | Value |
| ----- | ---------- | ----- |
| `version` | you, then the workflow | The expected version. The workflow replaces it with the one it computes and renames the file to match |
| `summary` | you | One or two sentences on what the release is about |
| `changes` | you | One line per user-visible change |
| `status` | workflow | `Unreleased` while changes collect, `Publishing` during platform uploads, `Released` once complete |
| `date` | workflow | The publication date (UTC) |
| `tag`, `release` | workflow | The `dooc-v<version>` tag and the URL of its GitHub release |
| `commit` | workflow | The commit of `main` that was built and tested |
| `npm` | workflow | Package name, version, registry URL and the `sha512` integrity of the published tarball |
| `artifacts` | workflow | File name and `sha256` of each executable archive, as in `SHA256SUMS` |
| `pull_requests` | workflow | URLs of the pull requests merged since the previous release |

Add a line to the unreleased record with each change that users will notice. A release without a prepared record still gets one, with a generated summary. The GitHub release notes are still generated from commits.

## Before you release

1. Commit and push everything to `main`. The workflow releases the remote `main` branch, not your working tree.
2. Confirm **Check** passed for that commit or review the local checks if the committer explicitly skipped the push jobs. You can dispatch **Check** manually. The release always runs its own versioned checks and native tests.
3. Check that the unreleased record lists the changes being released. Keep exactly one record with `status: Unreleased`.
4. Update the root handbook for the changes being released. `dooc reader run --repo …` serves the documentation from `main`, so it goes live with the push, not with the release.
5. Confirm GitHub CLI is signed in to an account that may run the repository's workflows: `gh auth status`.
6. Release `dooc-plugin` only when `plugins/` changed. Both workflows share one concurrency group, so two releases started together run one after the other.

```sh
gh run list --repo dooc-dev/dooc --workflow check.yml --branch main --limit 1
gh auth status
```

## Release

```sh
mise run release dooc patch
```

The command dispatches the workflow on `main` and prints the run URL. For dooc, `status: publishing` means the tag and public release page exist and npm has accepted the package. Registry visibility can take a few minutes. Each `available` line names a tested download. `status: success` means all four platforms are available, the formula is updated and GitHub marks this release latest. The plugin command reports success after npm accepts its package.

The command waits up to 30 minutes per attempt. If it times out or is interrupted, check the run URL before dispatching again. A second dispatch can publish a second version. The **Run workflow** button starts the same workflow.

## Get an early download

The versioned release page lists each archive as its platform test finishes. To install a specific platform before the others are ready, use the installer from that release and set `DOOC_VERSION`. Replace the example version with the version you want.

```sh
version=0.0.61
curl -fsSL "https://github.com/dooc-dev/dooc/releases/download/dooc-v$version/install.sh" -o install.sh
DOOC_VERSION="$version" sh install.sh
```

The installer selects the current machine's archive. It uses the combined `SHA256SUMS` file if available, otherwise the archive's own `.sha256` file for a versioned install. A missing or corrupt download leaves the existing installation intact.

The default installer, `dooc self update` for standalone downloads and Homebrew stay on the last complete release until all platforms are ready. For global npm installations, `dooc self update` follows the npm `latest` tag as soon as the package is available.

## What the dooc workflow does

Release jobs build the portable Wasm profile. The npm package includes the compiler, manifest and license file under `dist/engine/rust/`. Each standalone executable embeds those files.

1. Apply the version bump in each build job. Linux and macOS each build and run the executable on x64 and ARM64. The Apple Silicon job runs on a native ARM64 Mac. The two unit test shards and the job that checks formatting, types, packages and Chromium scenarios start in parallel with all four builds.
2. Once the unit and package checks pass, restore the tested npm tarball and its versioned manifest. Write the `Publishing` record with its source commit, npm integrity and merged pull requests, and start the next `Unreleased` record. Push the release commit and tag atomically.
3. Publish that exact tarball to npm. Open a public GitHub release with generated notes and the installer. Keep the previous release marked latest.
4. As soon as a platform's native test and the common publication job both succeed, upload its checksum and archive. Each platform has its own upload job. A delayed or failed build leaves the other downloads available.
5. After all four uploads, check the published files and sidecars against the tested archives. Upload `SHA256SUMS`, finish the `Released` record and update `Formula/dooc.rb` in a second commit. Mark the GitHub release latest. The [Homebrew tap](https://github.com/dooc-dev/homebrew-tap) copies the formula from `main` every hour. To publish it there sooner, run `gh workflow run update.yml -R dooc-dev/homebrew-tap`.

The plugin workflow tests the runtime, verifies the packed SDK in a separate consumer, commits and tags the bumped `plugins/package.json`, and publishes to npm.

Release runs are serialized. Check and release preparation jobs allow 25 minutes each, native builds allow 15 minutes and publication jobs allow 10 minutes each. Hosted runner availability can add queue time.

### Select an Apple Silicon runner

The macOS ARM64 release job uses `macos-15` by default. To use a dedicated Apple Silicon Mac, set the Actions repository variable `DOOC_MACOS_ARM64_RUNNER` to its unique runner label. Clear the variable to return to the default. The job checks for macOS on ARM64 before checkout, then builds and tests the executable on that Mac. A separate Ubuntu job uploads the tested archive.

## After the release

```sh
git pull --ff-only
npm view @dooc-dev/dooc version
gh release view --repo dooc-dev/dooc
```

The pull brings in the release and completion commits, the formula and the next unreleased record. To check an installation, run `dooc self update` or `brew update && brew upgrade dooc`.

## When a release fails

Check the workflow logs, Git tag, npm registry and GitHub downloads before retrying. Once the tag exists, do not rerun the entire workflow or the `release` job. Both would attempt to create the same version again.

| Failure | Recovery |
| --- | --- |
| Unit tests, package validation or rejected atomic push | If there is no tag, fix the source on `main` and dispatch again. |
| npm or initial GitHub publication | If the tag exists, check registry visibility and the release page. Resolve the publication error before dispatching a new version. |
| A native builder never started | The CLI retries one unassigned hosted Mac once in the same run if GitHub confirms the allocation failure and the other jobs succeeded. For a run started in the UI, retry that builder and its dependent jobs. |
| A native test failed | Inspect the failure. Retry a transient issue on that job only. A source fix requires a new version. Published files for the other platforms remain available. |
| A platform upload failed | Retry its upload job using the original artifact. An identical upload is reused. A conflicting digest stops publication. |
| Finalization failed | Check the four uploads, the version on `main` and the formula. Retry only `finalize` while this is still the current version. A superseded version cannot become latest. |

Use the job's `databaseId` to retry just that job and its dependents while the original artifacts are retained. The build artifacts expire after seven days.

```sh
gh run view "$run_id" --repo dooc-dev/dooc --json jobs --jq '.jobs[] | [.databaseId, .name, .conclusion]'
gh run rerun "$run_id" --repo dooc-dev/dooc --job "$job_id"
```
