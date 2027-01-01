#!/bin/sh
# Prints where the repo stands, for the skill. It never fails: a failing command stops the skill.
exec 2> /dev/null
export LC_ALL=C
root=$(git rev-parse --show-toplevel) && cd "$root" || {
  echo "git can't read a repo here"
  exit 0
}

# Prints at most this many lines, and says how many it left out.
show_first() {
  awk -v most="$1" 'NR <= most { print } END { if (NR > most) print "... and " NR - most " more" }'
}

echo "-- last commits, git status, branches, worktrees"
git log --oneline --no-color -6
git -c color.status=false status --short --branch | show_first 40
git branch --all --no-color --sort=-committerdate | show_first 20
git worktree list | show_first 20

echo "-- settings"
if [ -L .claude ] || [ -L .claude/tad.json ]; then
  # A repo from someone else could link to a file with your secrets.
  echo ".claude/tad.json is behind a link, so it isn't shown"
elif [ ! -e .claude/tad.json ] && [ "$TAD_APP" != codex ] && [ -e "$(git rev-parse --git-common-dir)/tad-never" ]; then
  echo "no .claude/tad.json, and the user never wants one here: don't offer it"
else
  head -c 2000 .claude/tad.json || echo "no .claude/tad.json"
fi

echo
echo "-- plans and progress notes, with their steps"
{
  # In these patterns a * also stands for folders.
  git -c core.quotePath=false ls-files --cached --others --exclude-standard -- 'docs/plans/*.md' \
    'docs/superpowers/*.md' 'specs/*.md' '.specify/*.md' 'openspec/changes/*.md' \
    '.planning/*.md' '*PLAN.md' '*TODO.md'
  # Git ignores these.
  ls .superpowers/sdd/progress.md .superpowers/sdd/*/progress.md
} | sort -ru | while IFS= read -r file; do
  [ -f "$file" ] && printf '%s\n' "$file"
done | awk '
  # Plans with open steps come first, so the limit never hides them behind finished ones.
  {
    ticked = open = 0
    while ((getline line < ("./" $0)) > 0) {
      if (line ~ /^[ \t]*([-*+]|[0-9]+[.)]) \[[xX]\]/) ticked++
      if (line ~ /^[ \t]*([-*+]|[0-9]+[.)]) \[ \]/) open++
    }
    close("./" $0)
    count = $0 ": " ticked " ticked, " open " open"
    if (open) print count
    else finished[++amount] = count
  }
  END { for (number = 1; number <= amount; number++) print finished[number] }' | show_first 60

echo "-- tracked files"
git -c core.quotePath=false ls-files | show_first 80
exit 0
