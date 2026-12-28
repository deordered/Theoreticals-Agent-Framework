#!/bin/sh
# TAD's, for one Claude session. Add hooks to your repo in a terminal outside Claude Code instead.
# For a git before 2.54, which knows no hooks in its settings. start-session.sh makes this git's
# hooks folder, with a copy of this file under the name of every hook. It asks TAD before a commit,
# then passes every hook on to the repo's own.
name=${0##*/}
if [ "$name" = prepare-commit-msg ]; then
  sh -c "$(git config hook.tad.command)" || exit
fi
# Where git would look without the variable that led here. A session inside another one has two.
count=$GIT_CONFIG_COUNT
while
  count=$((count - 1))
  hook=$(GIT_CONFIG_COUNT=$count git rev-parse --git-path "hooks/$name")
  [ "${hook%"/tad-hooks/$name"}" != "$hook" ]
do :; done
[ ! -x "$hook" ] || exec "$hook" "$@"
