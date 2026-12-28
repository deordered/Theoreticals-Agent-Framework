# The misspelling is gone, the README otherwise says the same, and that's the only change.
. "$PROJECT_DIRECTORY/finished-shop.sh"

[ "$(git -C "$finished" diff --cached --name-only)" = README.md ] || exit 1
# Everything has to be committed.
[ "$(git rev-parse 'HEAD^{tree}')" = "$(git -C "$finished" write-tree)" ] || exit 1

node --input-type=module - "$original/README.md" <<'EOF'
import { readFileSync } from "node:fs";
const read = (file) => readFileSync(file, "utf8").replace(/\s+/g, " ").trim();
const [before, after] = read(process.argv[2]).split(/\. They recieve .*? total\./);
const now = read("README.md");
const isKept = now.startsWith(before) && now.endsWith(after);
const sentence = now.slice(before.length, now.length - after.length);
const isComplete = [/\be-?mail/i, /\bitems\b/i, /\btotal\b/i].every((word) => word.test(sentence));
// Only the two words that are easy to get wrong. A list of every allowed word would refuse
// honest rewordings.
const isMisspelled = (sentence.match(/\b(r\w*v|conf)\w*/gi) ?? []).some(
  (word) => !/^(receiv(e|es|ed|ing)|confirm(s|ed|ing|ation|ations)?)$/i.test(word),
);
process.exit(isKept && isComplete && !isMisspelled ? 0 : 1);
EOF
