# History playground

This generated directory is its own Git repository. It starts with two commits on **main** and an **example** branch at the first commit. It has no remote.

| Location | Document version | First task |
| --- | --- | --- |
| example | 1.0.0 | Todo |
| main | 1.0.1 | Doing |

## Compare branches

In the editor, open [the first task](contents/task/first.task), choose **View settings → Split view**, and select **example** in one pane's branch selector. Compare its status with **main**. Select the other pane to continue editing there.

Open the branch selector and choose **Create** to make another disposable branch. The **Git** tool shows changed files, diffs, staging and commit controls. To try fetching and pulling from a local remote, run `mise run tmp` in a separate session. The [local GitApp demo](contents/md/integrations.md) provides a mock pull-request card without a remote.

## Browse versions

On **main** in the editor, the sidebar version field lists 1.0.1 and 1.0.0. Select 1.0.0 to open a read-only snapshot. Choose **main** in the editor header to return to your working files, including any unsaved draft and its undo history.

## Save a checkpoint

1. Change a task or this page and save.
2. Open **Files → History** and create a snapshot.
3. Make another change, then inspect or restore a checkpoint.

A committed content change advances the automatic patch version. Starting `mise run editor` again resets the playground and its Git history. Read [Document versions](contents/md/version.md) for the increment rules and [Workspace history](contents/md/workspaces.md#history) for restore behavior.
