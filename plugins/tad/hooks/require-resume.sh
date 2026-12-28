#!/bin/sh
# Claude Code runs this before each shell command. When TAD was loaded partway through a session, git
# can't ask TAD yet, so in a repo with TAD settings this refuses a command that mentions a commit.
input=$(cat)
case $input in
  *'"tool_name":"PowerShell"'*)
    advice="git can't ask TAD from PowerShell. Use the Bash tool for this command."
    ;;
  *)
    # start-session.sh leaves this note when git can ask.
    [ ! -f "$CLAUDE_PLUGIN_DATA/sessions/$CLAUDE_CODE_SESSION_ID" ] || exit 0
    advice="TAD was loaded partway through this session, so git can't ask it yet. Ask the user to end the session and resume it, then commit again."
    ;;
esac

# In JSON, a line break is written as \n and a tab as \t, which would join up with the word after it.
printf '%s\n' "${input#*\"tool_input\":}" |
  sed -E 's/"description":"([^"\\]|\\.)*"//; s/\\[nt]/ /g' |
  grep -Eq '(^|[^[:alnum:]_-])git[^[:alnum:]_-](.*[^[:alnum:]_-])?commit([^[:alnum:]_-]|$)' || exit 0
root=$(git rev-parse --show-toplevel 2> /dev/null) || exit 0
[ -e "$root/.claude/tad.json" ] || [ -L "$root/.claude/tad.json" ] || exit 0
echo "TAD stopped this command in $root: $advice" >&2
exit 2
