# Handoff notes

What one agent learned, kept so the next one starts there. They live in a folder every worktree shares. Run this first; it sets the folder up if needed, prints its path and lists the notes in it:

```sh
notes="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.claude/notes"
mkdir -p "$notes/scripts" && echo '*' > "$notes/.gitignore"
echo "$notes"; find "$notes" -maxdepth 1 -name '*.md' -exec grep -m1 -H '' {} +
```

Shell variables last for one command, so use the printed path, written out, from then on. It stands as `<notes>` below.

| File | Written by |
|---|---|
| `issue-<n>.md`, `scripts/issue-<n>/` | the implementer |
| `issue-<n>-review.md`, `scripts/issue-<n>-review/` | the reviewer |

The folder is local and ignores itself in git: the repo is public, so its paths and contents stay out of commits and PR text. Notes stay after the issue closes.

## Reading

1. From the list, read your own issue's files, then those of issues yours depends on or that touched the same code.
2. A note is a lead, true at the commit it names. Check what you rely on against the code: `git diff --stat <commit> -- <files>` shows whether it has moved since. The issue's Decisions outrank any note.
3. When a note is wrong, correct that line with a targeted edit. The reviewer records what is wrong with the notes under review in the review file instead.

## Writing

Write only in your own file, apart from corrections. Save as you learn, so an interrupted run still leaves something, and bring the file up to date before you report. Rewrite stale lines; the file describes the present, not a diary.

Keep what cost you effort to find and the diff, PR or `CLAUDE.md` does not say. Aim for under 60 lines.

The implementer's file:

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
Reusable test or measurement scripts, copied to `<notes>/scripts/issue-<n>/` (`mkdir -p` it first), each with a command that runs as pasted.

## Open
Loose ends, older problems seen, questions for the owner.
```

The reviewer's file:

```markdown
#<n> review: <findings open, and the one thing to know>
PR #<pr>, at commit <hash>

## Checked
What was checked and how, what held, what broke.

## Measured
The reviewer's own numbers, beside the implementer's, and its scripts in `<notes>/scripts/issue-<n>-review/` (`mkdir -p` it first).

## Unchecked
What is still open, and older problems seen.
```
