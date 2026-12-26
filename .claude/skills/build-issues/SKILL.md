---
name: build-issues
description: Build decided issues one at a time, each with its own PR, review loop and hand-over to you.
argument-hint: "[issue numbers in build order]"
disable-model-invocation: true
---

Build the issues in `$ARGUMENTS`, in that order, one at a time. You orchestrate: the `issue-implementer` agent writes the code and the `pr-reviewer` agent reviews it. The user reviews and merges.

Before the first issue, check that each one has a "Decisions" comment and that nothing it depends on comes later in the order. Ask the user about any gap.

## For each issue

1. **Branch.** Fetch. Base on `origin/main`, or on the previous issue's branch while its PR is unmerged (a stacked PR). Create the branch in its own worktree in `.claude/worktrees/<branch>`.
   Read the previous PR for comments from the user first.

2. **Brief.** Write the points to watch. They are the part no template can supply, so work them out from this issue's Decisions, the other issues' Decisions and the handoff notes of earlier issues (`.claude/handoff-notes.md` says where they are):
   - keys, screen space, save fields or functions another issue claims or will reuse
   - what recent merges changed underneath this issue
   - where the spec is likely to break: numbers that may not be reachable, states it doesn't mention

3. **Build.** Start an `issue-implementer` with the issue, worktree, branch, PR base, a scratch folder of its own and the points to watch.

4. **Review.** Start a new `pr-reviewer` with the PR, issue, worktree and scratch folder, plus points to check: every addition, unmet target and weak spot in the implementer's report.

5. **Fix and re-review.** Message the same implementer about the open threads, then the same reviewer about the fixes. Repeat until a round ends with no open threads. Bring a disagreement that survives two rounds to the user.

6. **Hand over.** Confirm it yourself: no unresolved threads, mergeable, tests pass in the worktree, and the issue's notes match the final commit. Then tell the user the PR is ready, with additions, missed targets and untested parts first. Wait for their review in the background with `gh event listen` (review, comment and state events), and go on to the next issue meanwhile.

## While the PRs are open

- **The user comments:** pass it to that PR's implementer. The fix and the replies go through the review loop; the user resolves their own threads.
- **The user merges:** squash merging rewrites the commits. An unpushed branch stacked on the merged one moves with `git rebase --onto origin/main <old base commit>`. A pushed one merges `origin/main` in, and its PR is retargeted to `main`.
- **The user says stop:** finish what they name, start nothing new, and cancel any scheduled update that would.
- **Updates:** report at each stage change: done, running, next, and what waits on the user.

Agents work one at a time because these issues tend to touch the same shop, save and engine code.
