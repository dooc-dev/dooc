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
| `status` | workflow | `Unreleased` while changes collect, `Released` once published |
| `date` | workflow | The publication date (UTC) |
| `tag`, `release` | workflow | The `dooc-v<version>` tag and the URL of its GitHub release |
| `commit` | workflow | The commit of `main` that was built and tested |
| `npm` | workflow | Package name, version, registry URL and the `sha512` integrity of the published tarball |
| `artifacts` | workflow | File name and `sha256` of each executable archive, as in `SHA256SUMS` |
| `pull_requests` | workflow | URLs of the pull requests merged since the previous release |

Add a line to the unreleased record with each change that users will notice. A release without a prepared record still gets one, with a generated summary. The GitHub release notes are still generated from commits.

## Before you release

1. Commit and push everything to `main`. The workflow releases the remote `main` branch, not your working tree.
2. Confirm the **Check** workflow passed for that commit with the command below. It covers the build, unit and package checks, and the standalone and split-application Chromium scenarios. The developer pre-commit hook runs the full Chromium suite for staged application and test changes.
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

The command dispatches the workflow on `main`, prints the run URL, and waits up to 30 minutes per attempt. It reports `status: success` with the new version once the GitHub release (or, for `dooc-plugin`, the npm package) is published. The **Run workflow** button in GitHub Actions starts the same workflow.

If GitHub cannot assign a hosted macOS runner, the `dooc` command retries the failed job once in the same run. The retry requires a runner allocation error before the first step, successful checks on every other platform and a skipped publishing job. Test failures, manual cancellations and publishing errors require inspection. Releases started in the GitHub UI use the same checks and require a manual retry.

If the command times out or is interrupted, the workflow keeps running. Inspect that run before dispatching again; a second dispatch publishes a second version.

## What the dooc workflow does

Release jobs build the portable Wasm profile. The npm package includes the compiler, manifest and license file under `dist/engine/rust/`. Each standalone executable embeds those files. Local combined builds also contain a platform-specific Node addon and are intended for testing.

1. Applies the version bump in each build job. Four jobs build and test the standalone executables on Linux and macOS, x64 and arm64. In parallel, two jobs split the unit tests and a separate job checks formatting, types, the build, packages and both Chromium smoke scenarios before packing the npm package.
2. Waits for all validation jobs to succeed, then downloads the tested npm package, its versioned `package.json`, and the four executables. The publishing job uses that exact package without rebuilding it.
3. Writes `SHA256SUMS` for the four archives.
4. Completes the release record with the tag, source commit, npm package, archive hashes and merged pull requests, and starts the record for the next version.
5. Commits `Release dooc-v<version>` with the version and the record, tags it, and pushes both atomically. Nothing is public before this step.
6. Publishes `@dooc-dev/dooc` to npm.
7. Publishes the GitHub release with the archives, `SHA256SUMS`, `install.sh`, and generated notes, and marks it latest.
8. Updates `Formula/dooc.rb` with the released version and its published archive checksums, then pushes the formula as a second commit. The source repository is also the Homebrew tap, so this push makes the new version available through Homebrew.

The plugin workflow tests the plugin runtime, verifies the packed SDK in a separate consumer, commits and tags the bumped `plugins/package.json`, and publishes to npm. It has no executables, GitHub release, or formula.

Check runs cancel older runs for the same branch or pull request. Release runs are serialized. The Check and release preparation jobs allow 25 minutes, each native release build allows 15 minutes, and the publishing job allows 10 minutes. Hosted runner availability can add queue time.

## After the release

```sh
git pull
npm view @dooc-dev/dooc version
gh release view --repo dooc-dev/dooc
```

`git pull` brings in the release commit and the formula commit. To check an installation, run `dooc self update` or `brew update && brew upgrade dooc`.

The pull also brings the completed record of the published version and a new unreleased record for the next one.

## When a release fails

Do not use **Re-run failed jobs** once the tag exists: the run would try to create the same tag again. Dispatch a new release instead. A skipped version number is harmless.

| Failed step                          | State                                                         | Recovery                                                                 |
| ------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Binary, unit or package checks       | Nothing published                                             | Fix `main` and release again. The same version is reused                 |
| Commit and tag (push rejected)       | Nothing published; `main` moved during the run                | Release again                                                            |
| Publish npm package                  | Tag and version commit exist; no package                      | Fix the cause and release again; the next version is published           |
| Publish GitHub release               | npm has the version; curl and Homebrew still serve the old one | Release again                                                            |
| Update Homebrew formula (push rejected) | Release is complete; Homebrew still serves the old version | Update the formula manually (below)                                      |

### Update the Homebrew formula manually

```sh
git pull
node --import tsx scripts/release/formula.ts
git commit -m "Update Homebrew formula for dooc-v<version>" Formula/dooc.rb
git push
```

The script reads the version from `package.json` and the checksums from that version's published `SHA256SUMS`, so it only works after the GitHub release exists.
