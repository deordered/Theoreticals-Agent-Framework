#!/bin/sh
# Git runs this just before a commit that Claude makes, in the top folder of a repo without TAD
# settings. start-session.sh sets that up, and $1 is the folder that the session works in. It
# prints a note for Claude and never stops the commit.

# Codex has its own rules.
[ "$TAD_APP" != codex ] || exit 0
# It would lead `cd` elsewhere.
unset CDPATH

# Only in the session's own repo and its worktrees. A test or a tool can commit in a repo of its
# own, and then read what git prints.
common=$(cd "$(git rev-parse --git-common-dir)" && pwd -P) || exit 0
own=$(
  exec 2> /dev/null
  unset GIT_COMMON_DIR GIT_DIR GIT_WORK_TREE
  cd "$1" && cd "$(git rev-parse --git-common-dir)" && pwd -P
)
[ "$common" = "$own" ] || exit 0

plain=${0%/*}/plain-commit.sh
if [ -f "$plain" ] && [ -r "$plain" ]; then . "$plain"; fi
command -v is_plain_commit > /dev/null && is_plain_commit || exit 0

# The user's answer for this repo. It isn't a git setting, because Claude Code's sandbox keeps
# those read-only.
never=$common/tad-never
[ ! -e "$never" ] || exit 0

# As isDefaultBranch in git.ts.
advice=
branch=$(git symbolic-ref --quiet HEAD)
branch=${branch#refs/heads/}
main=$(git symbolic-ref --quiet refs/remotes/origin/HEAD)
case ${main:-$branch} in
  "refs/remotes/origin/$branch" | main | master)
    advice=" This commit is on $branch, the default branch, where the guard refuses commits. If the user wants them there, the file also needs \"allowDefaultBranch\": true, and the dialog has to say so."
    ;;
esac

# Git puts a space before it.
quoted=$(git rev-parse --sq-quote "$never")
printf '%s\n' "TAD: $PWD has no .claude/tad.json, so nothing made sure that this commit passed its checks. If this thread works with /tad:start-work and you have not offered that file in it yet, do it before your reply, in a dialog that names the commands it would hold, with three options: \"Add and commit it (Recommended)\", \"Not now\" and \"Never in this repo\".$advice After a yes, write it, run \`tad check\` and commit it. After \"Never\", run \`touch$quoted\`." >&2
exit 0
