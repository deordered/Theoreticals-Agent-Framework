#!/bin/sh
# Claude Code runs this when a session starts, resumes or is cleared. It writes a line that Claude's
# shell commands run first. That line adds a hook to git's settings, by variable, so git asks TAD
# before each commit. After compacting nothing is needed, because the line is still there.
set -e
[ -n "$CLAUDE_ENV_FILE" ] || exit 0

quote() {
  printf "'%s'" "$(printf %s "$1" | sed "s/'/'\\\\''/g")"
}

# After the settings that are there already: the sandbox and the user can both have some.
line='tad_count=${GIT_CONFIG_COUNT:-0}'
add_setting() {
  line="$line; export \"GIT_CONFIG_KEY_\$tad_count=$1\" \"GIT_CONFIG_VALUE_\$tad_count\"=$(quote "$2")"
  line="$line; tad_count=\$((tad_count + 1))"
}

# The variables stay in the session when the plugin is updated or removed, so this has to work
# without the plugin too. Git adds its arguments at the end. In a repo without TAD settings, no
# commit may fail, so whatever offer-guard.sh does, the line ends with 0.
offer=$(quote "${0%/*}/offer-guard.sh")
# A line break would end the line, and resuming couldn't take it out again.
project=$(quote "$(printf %s "${CLAUDE_PROJECT_DIR:-$PWD}" | tr '\n' ' ')")
guard=$(quote "${0%/*}/ask-guard.sh")
gone="TAD was updated or removed while this session was open. Ask the user to start a new session; after an update, resuming this one works too."
add_setting hook.tad.event prepare-commit-msg
add_setting hook.tad.command "[ -e .claude/tad.json ] || [ -L .claude/tad.json ] || { [ ! -r $offer ] || ! command -v sh > /dev/null || sh $offer $project; exit 0; }; [ -r $guard ] || { echo \"TAD stopped this commit in \$PWD: $gone\" >&2; exit 1; }; sh $guard"
add_setting hook.tad.enabled true

# A git before 2.54 knows no hooks in its settings. In a repo with TAD settings it gets a hooks
# folder that asks TAD. The folder is beside the variables, so it stays as long as they do.
hooks=${CLAUDE_ENV_FILE%/*}/tad-hooks
rm -rf "$hooks"
mkdir -p "$hooks"
cp "${0%/*}/pass-on.sh" "$hooks/pass-on"
# Most tools then get an error when they write to a hook. One that can write changes only that hook.
chmod 555 "$hooks/pass-on"
# All but those of a repo that is pushed to: git leaves these variables out there.
for name in applypatch-msg pre-applypatch post-applypatch pre-commit pre-merge-commit \
  prepare-commit-msg commit-msg post-commit pre-rebase post-checkout post-merge pre-push \
  pre-auto-gc post-rewrite sendemail-validate p4-changelist p4-prepare-changelist \
  p4-post-changelist p4-pre-submit; do
  cp "$hooks/pass-on" "$hooks/$name"
done
# Git runs these hundreds of times in one fetch or rebase.
for name in reference-transaction post-index-change; do
  if [ -x "$(git rev-parse --git-path "hooks/$name" 2> /dev/null)" ]; then
    cp "$hooks/pass-on" "$hooks/$name"
  fi
done
original=$(quote "$hooks/pass-on")
asking=$(quote "$hooks/prepare-commit-msg")
line="$line; case \$(command git version 2> /dev/null) in 'git version '2.[0-9].* | 'git version '2.[1-4][0-9].* | 'git version '2.5[0-3].*)"
line="$line tad_file=\$(command git rev-parse --show-toplevel 2> /dev/null)/.claude/tad.json || :"
# A tool can have put its own hook there. It can be a link, and what that leads to isn't TAD's.
line="$line; if [ -e \"\$tad_file\" ] || [ -L \"\$tad_file\" ]; then command cmp -s $original $asking 2> /dev/null || { command rm -f $asking; command cp $original $asking; } || :"
add_setting core.hooksPath "$hooks"
line="$line; fi; unset tad_file;; esac; export GIT_CONFIG_COUNT=\$tad_count; unset tad_count"

# A resumed session still has the line from before. Lines of other plugins stay.
others=$(grep -v '^tad_count=' "$CLAUDE_ENV_FILE" 2> /dev/null || true)
printf '%s\n' "$others" "$line" > "$CLAUDE_ENV_FILE"

# For require-resume.sh. A session that was resumed in the last 30 days keeps its note.
notes=$CLAUDE_PLUGIN_DATA/sessions
mkdir -p "$notes"
: > "$notes/$CLAUDE_CODE_SESSION_ID"
find "$notes" -type f -mtime +30 -exec rm -f {} +
