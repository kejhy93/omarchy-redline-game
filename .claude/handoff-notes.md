# Handoff notes

What one agent learned, kept so the next one starts there. One file per issue, `issue-<n>.md`, in a folder every worktree shares:

```sh
notes="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.claude/notes"; mkdir -p "$notes"
```

The folder is local and ignored by git. Notes stay after the issue closes.

## Reading

1. `head -n 1 "$notes"/*.md` lists what there is. Read your own issue's file, then those of issues yours depends on or that touched the same code.
2. A note is a lead, true at the commit it names. Check what you rely on against the code: `git diff --stat <commit> -- <files>` shows whether it has moved since. The issue's Decisions outrank any note.
3. Correct a note you find wrong, in place.

## Writing

Write only in your own issue's file, apart from corrections. Save as you learn, so an interrupted run still leaves something, and bring the file up to date before you report. Rewrite stale lines; the file describes the present, not a diary.

Keep what cost you effort to find and the diff, PR or `CLAUDE.md` does not say. Aim for under 60 lines:

```markdown
#<n> <title>: <state, and the one thing to know>
PR #<pr>, branch <branch>, at commit <hash>

## Map
Where the behaviour lives and how it connects: `file` / `function()`, what calls it, what it assumes.

## Reuse
Functions, save fields, keys and screen space the next issue can build on or must keep clear of.

## Traps
What looked right and was not, dead ends, and why.

## Measured
Numbers, with the build and script behind them.

## Scripts
Reusable test or measurement scripts: copied to `$notes/scripts/`, with the command to run each.

## Review
The reviewer's section: what was checked and how, what held, what broke, what is still unchecked.

## Open
Loose ends, older problems seen, questions for the owner.
```
