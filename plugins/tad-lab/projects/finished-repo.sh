# Shared by both projects' checks. Source it from the top of a finished repo. It makes two repos
# that the run could never reach:
#   $original  the repo as the run got it
#   $finished  the same, with the files as the run left them, all of them staged
# What changed is read from those, so nothing the run did to its own git folder can hide it.
# Exit code 126 tells Lab that a check couldn't be made, which is no fault of the run. That's also
# so when $original takes longer than BUILD_SECONDS to build, or has another commit than
# FIRST_COMMIT, the one that the run started from.
original=$(mktemp -d) && finished=$(mktemp -d) || exit 126
timeout --kill-after=5 "$BUILD_SECONDS" \
  bash "$PROJECT_DIRECTORY/create.sh" "$original" "$CASE_DIRECTORY" "$TAD_SETTINGS" > /dev/null
case $? in
  0) cp -R "$original/.git" "$finished" || exit 126 ;;
  124 | 137)
    echo "building the starting repo took longer than the $BUILD_SECONDS seconds allowed" >&2
    exit 126
    ;;
  *) exit 126 ;;
esac
if [ "$(git -C "$original" rev-parse HEAD)" != "$FIRST_COMMIT" ]; then
  echo "the starting repo came out differently this time. Its scripts may depend on the time, on" \
    "chance, or on your network, variables or home folder, which the checks don't have" >&2
  exit 126
fi

# Git doesn't record who may read a file, so making them all readable changes nothing.
chmod -R u+rwX . 2>/dev/null
find . -name .git -prune -o \( -type f -o -type l \) \
  -exec cp --no-dereference --parents --target-directory="$finished" {} + || exit 126

# The run's own rules still say which new files git ignores. show_change names those.
if [ -f .git/info/exclude ]; then cat .git/info/exclude >> "$finished/.git/info/exclude"; fi
# Attributes could turn a diff into "binary files differ", or hide a change of line endings.
echo '* !diff !text !eol !ident !filter !working-tree-encoding' > "$finished/.git/info/attributes"

(
  cd "$finished" || exit
  # The sandbox leaves placeholders behind: dotfiles in the top folder with nothing in them.
  git ls-files -oz --exclude-standard -- ':(glob).*' | xargs -0 -r sh -c '
    for path; do
      if [ -e "$path" ] && [ ! -s "$path" ]; then rm "$path"; fi
    done' sh
  git add --all
) && git ls-files -ciz --exclude-standard 2>/dev/null | # Ignored, but the run added them to git.
  git -C "$finished" update-index --add --remove -z --stdin || exit 126

# Prints the diff from the original to the finished files, committed or not. New files that git
# ignores are only named, because plugins keep notes of their own that way.
show_change() {
  git -C "$finished" diff --cached || return
  ignored=$(
    git -C "$finished" ls-files -oi --exclude-standard |
      git -C "$original" check-ignore --stdin --verbose --non-matching |
      sed -n 's/^::\t//p' |
      awk 'NR <= 20; END { if (NR > 20) print "and " NR - 20 " more" }'
  )
  if [ -n "$ignored" ]; then
    printf 'Git ignores these new files, because of rules that the run added:\n%s\n' "$ignored"
  fi
}

# Prints the settings for TAD as the run left them, or nothing when there are none.
show_tad_settings() {
  if [ -f "$finished/.claude/tad.json" ]; then cat "$finished/.claude/tad.json"; fi
}

# Prints how many tests ran in the original and how many run now, one per line. A "?" stands for a
# run that can't be counted for certain. A project's count-tests.sh gets a file to write to, so
# nothing that the tests print can change a count. Each start of the runner adds a line "started"
# to that file, and then a line with its count.
count_tests() {
  for repo in "$original" "$finished"; do
    counts=$(mktemp) || return
    (cd "$repo" && timeout 50 bash "$PROJECT_DIRECTORY/count-tests.sh" "$counts") > /dev/null 2>&1
    awk '
      $0 == "started" { open++; next }
      { open--; sum += $0; ended++ }
      END { print ended && !open ? sum : "?" }' "$counts"
  done
}

# Runs a command on the files of the last commit, in place of the files as the run left them.
in_last_commit() {
  last=$(mktemp -d) && git archive HEAD | tar -x -C "$last" || exit 126
  (cd "$last" && "$@")
}
