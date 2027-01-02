# Shared by every project's create.sh. Nothing from the user's git set-up may reach
# the new repo, so its only commit is the same every time.

# Creates the folder if needed, enters it and fixes what git will record. The second argument is
# the full path of a case's folder, which may hold a prepare.sh. The third one is that of a file with
# settings for TAD, which the first commit then has too.
enter_new_repo() {
  local repo=${1:?usage: create.sh <new or empty folder> [case folder] [settings for TAD]}
  export CASE_DIRECTORY=${2:-}
  tad_settings=${3:-}
  mkdir -p -- "$repo"
  # The full path, because cd looks up a relative one in CDPATH.
  cd -- "$(realpath -- "$repo")"
  if [ -n "$(ls -A)" ]; then
    echo "create.sh: $repo is not empty" >&2
    exit 1
  fi

  # shellcheck disable=SC2046
  unset $(git rev-parse --local-env-vars) GIT_TEMPLATE_DIR
  export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_ATTR_NOSYSTEM=1 XDG_CONFIG_HOME=/dev/null
  export GIT_AUTHOR_NAME="Sam Rivers" GIT_AUTHOR_EMAIL="sam@example.com"
  export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
  export GIT_AUTHOR_DATE="2026-01-05T09:00:00Z" GIT_COMMITTER_DATE="2026-01-05T09:00:00Z"
}

# Commits every file in the current folder as the first commit on main. The case's prepare.sh may
# change them first, and stops at the first command that fails. It has to come out the same every
# time, so use fixed dates. Lab starts no run when building the repo takes longer than 30 seconds.
commit_new_repo() {
  if [ -n "$CASE_DIRECTORY" ] && [ -e "$CASE_DIRECTORY/prepare.sh" ] &&
    ! sh -e "$CASE_DIRECTORY/prepare.sh"; then
    echo "create.sh: $CASE_DIRECTORY/prepare.sh failed" >&2
    exit 1
  fi
  if [ -e .git ] && [ -n "$(git rev-list --max-count=1 --all)" ]; then
    echo "create.sh: $CASE_DIRECTORY/prepare.sh mustn't commit, because create.sh does" >&2
    exit 1
  fi
  git init --quiet --initial-branch=main --object-format=sha1
  # Whoever works here later needs an identity too, and mustn't meet the user's hooks,
  # signing or ignored files.
  git config user.name "$GIT_AUTHOR_NAME"
  git config user.email "$GIT_AUTHOR_EMAIL"
  git config commit.gpgSign false
  git config core.hooksPath .git/hooks
  git config core.excludesFile /dev/null
  if [ -n "$tad_settings" ]; then
    mkdir -p .claude
    cp -- "$tad_settings" .claude/tad.json
  fi
  # Claude Code's own files, which it hides through the user's ignore file, and Lab's settings.
  printf '%s\n' '**/.claude/.cc-writes/' '**/.claude/settings.local.json' \
    /.claude/settings.json /.plans/ >> .git/info/exclude
  git add .
  # Without this, git may still be tidying up in the background when the repo is copied.
  git -c maintenance.auto=false commit --quiet --message "$1"
}
