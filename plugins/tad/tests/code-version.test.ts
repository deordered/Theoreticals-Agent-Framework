import assert from "node:assert/strict";
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { listChanges, readCodeVersion } from "../src/code-version.ts";
import { commitAll, createEmptyRepo, createRepo, git, writeFiles } from "./temporary-repo.ts";

const EMPTY_COMMIT = ["commit", "--quiet", "--allow-empty", "--message", "Save"];
const FILES = {
  "shop.ts": "open\n",
  "src/cart.ts": "empty\n",
  ".gitignore": "dist/\n",
  ".rules": "strict\n",
};

function listNames(repo: string, except?: string[]): string[] {
  return listChanges(repo, except)
    .map(({ name }) => name)
    .sort();
}

/** `git add --all` stores such a repo as a link to its last commit. */
function createNestedRepo(repo: string): string {
  const nested = join(repo, "nested");
  git(repo, "init", "--quiet", nested);
  git(nested, "config", "user.name", "Sam Rivers");
  git(nested, "config", "user.email", "sam@example.com");
  writeFiles(nested, { "a.ts": "" });
  commitAll(nested);
  return nested;
}

const changes: Record<string, (repo: string) => void> = {
  "an edit": (repo) => appendFileSync(join(repo, "shop.ts"), "closed\n"),
  "an edit that keeps the size and the time": (repo) => {
    utimesSync(join(repo, "shop.ts"), 1, 1);
    git(repo, "add", "--all");
    writeFileSync(join(repo, "shop.ts"), "shut\n");
    utimesSync(join(repo, "shop.ts"), 1, 1);
  },
  "an edit in a file that git was told not to look at": (repo) => {
    git(repo, "update-index", "--assume-unchanged", "shop.ts");
    appendFileSync(join(repo, "shop.ts"), "closed\n");
  },
  "a new untracked file": (repo) => writeFiles(repo, { "new/file.ts": "" }),
  "a new empty dotfile below the top folder": (repo) => writeFiles(repo, { "src/.keep": "" }),
  "a new dotfile with something in it": (repo) => writeFiles(repo, { ".env.test": "A=1\n" }),
  "a new file with a name in accents": (repo) => writeFiles(repo, { "été.ts": "" }),
  "a deletion": (repo) => rmSync(join(repo, "shop.ts")),
  "a rename": (repo) => renameSync(join(repo, "shop.ts"), join(repo, "store.ts")),
  "an executable bit": (repo) => chmodSync(join(repo, "shop.ts"), 0o755),
  "a link in place of a file": (repo) => {
    rmSync(join(repo, "shop.ts"));
    symlinkSync("open\n", join(repo, "shop.ts"));
  },
  "an executable bit for the owner beside one for others": (repo) => {
    chmodSync(join(repo, "shop.ts"), 0o654);
    git(repo, "add", "--all");
    chmodSync(join(repo, "shop.ts"), 0o754);
  },
  "a tracked dotfile that is made empty": (repo) => writeFiles(repo, { ".rules": "" }),
  "another repo in a folder": (repo) => createNestedRepo(repo),
  "an ignored file that was added to git": (repo) => {
    writeFiles(repo, { "dist/shop.js": "open\n" });
    git(repo, "add", "--force", "dist/shop.js");
  },
};
for (const [change, make] of Object.entries(changes)) {
  test(`the version changes with ${change}`, (context) => {
    const repo = createRepo(context, FILES);
    const before = readCodeVersion(repo);
    make(repo);
    assert.notEqual(readCodeVersion(repo), before);
  });
}

// macOS refuses such a name.
test("the version changes with an edit in a file whose name isn't valid text", {
  skip: process.platform === "darwin",
}, (context) => {
  const repo = createRepo(context, FILES);
  const file = Buffer.concat([Buffer.from(`${repo}/`), Buffer.from([0x66, 0xe9])]);
  writeFileSync(file, "one");
  const before = readCodeVersion(repo);
  writeFileSync(file, "two");
  assert.notEqual(readCodeVersion(repo), before);
});

test("the version changes with an edit in a submodule", (context) => {
  const repo = createRepo(context, FILES);
  const module = createRepo(context, { "price.ts": "1\n" });
  git(repo, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", module, "prices");
  const before = readCodeVersion(repo);
  appendFileSync(join(repo, "prices/price.ts"), "2\n");
  assert.notEqual(readCodeVersion(repo), before);
});

test("the version changes with a commit in another repo in a folder", (context) => {
  const repo = createRepo(context, FILES);
  const nested = createNestedRepo(repo);
  const before = readCodeVersion(repo);
  commitAll(nested);
  assert.notEqual(readCodeVersion(repo), before);
});

const harmless: Record<string, (repo: string) => void> = {
  "staging a new file": (repo) => git(repo, "add", "--all"),
  "committing everything": (repo) => commitAll(repo),
  "an ignored file": (repo) => writeFiles(repo, { "dist/shop.js": "open\n" }),
  "an empty dotfile that the sandbox left": (repo) => writeFiles(repo, { ".bashrc": "" }),
  "such a file in .claude": (repo) => writeFiles(repo, { ".claude/agents": "" }),
  "a dotfile that leads to nothing": (repo) => symlinkSync("/dev/null", join(repo, ".zshrc")),
  "an executable bit that isn't the owner's": (repo) => chmodSync(join(repo, "shop.ts"), 0o655),
  "a new empty folder": (repo) => mkdirSync(join(repo, "empty")),
  "a new worktree inside the repo": (repo) =>
    git(repo, "worktree", "add", "--quiet", ".claude/worktrees/other"),
  "only a file's time": (repo) => utimesSync(join(repo, "shop.ts"), 1, 1),
};
for (const [change, make] of Object.entries(harmless)) {
  test(`the version stays the same for ${change}`, (context) => {
    const repo = createRepo(context, FILES);
    writeFiles(repo, { "new.ts": "new\n" });
    const before = readCodeVersion(repo);
    make(repo);
    assert.equal(readCodeVersion(repo), before);
  });
}

test("the version stays the same for committing a deletion", (context) => {
  const repo = createRepo(context, FILES);
  rmSync(join(repo, "shop.ts"));
  const before = readCodeVersion(repo);
  commitAll(repo);
  assert.equal(readCodeVersion(repo), before);
});

test("reading the version leaves the user's index as it is", (context) => {
  const repo = createRepo(context, FILES);
  appendFileSync(join(repo, "shop.ts"), "closed\n");
  utimesSync(join(repo, "src/cart.ts"), 1, 1);
  const before = readFileSync(join(repo, ".git/index"));
  readCodeVersion(repo);
  assert.deepEqual(readFileSync(join(repo, ".git/index")), before);
});

for (const { variable, path } of [
  { variable: "GIT_DIR", path: ".git" },
  { variable: "GIT_COMMON_DIR", path: ".git" },
  { variable: "GIT_OBJECT_DIRECTORY", path: ".git/objects" },
  { variable: "GIT_WORK_TREE", path: "." },
]) {
  test(`the repo's own folder is read, whatever ${variable} says`, (context) => {
    const repo = createRepo(context, { ...FILES, ".gitignore": "*.log\n", "shop.log": "sold\n" });
    git(repo, "add", "--force", "shop.log");
    const read = () => [readCodeVersion(repo), listChanges(repo)];
    const before = read();
    process.env[variable] = join(createEmptyRepo(context), path);
    context.after(() => Reflect.deleteProperty(process.env, variable));
    assert.deepEqual(read(), before);
  });
}

test("lists what changed since the last commit, staged or not", (context) => {
  const repo = createRepo(context, FILES);
  writeFiles(repo, { "shop.ts": "closed\n", "new files/a.ts": "" });
  git(repo, "add", "--all");
  rmSync(join(repo, "src/cart.ts"));
  assert.deepEqual(listNames(repo), ["new files/a.ts", "shop.ts", "src/cart.ts"]);
});

test("lists a change that is staged and undone in the folder", (context) => {
  const repo = createRepo(context, FILES);
  writeFiles(repo, { "shop.ts": "closed\n" });
  git(repo, "add", "--all");
  writeFiles(repo, { "shop.ts": "open\n" });
  assert.deepEqual(listNames(repo), ["shop.ts"]);
});

test("lists both names of a renamed file", (context) => {
  const repo = createRepo(context, FILES);
  git(repo, "mv", "shop.ts", "shop.md");
  assert.deepEqual(listNames(repo), ["shop.md", "shop.ts"]);
});

test("lists every file before the first commit", (context) => {
  const repo = createEmptyRepo(context, { "docs/a/b.md": "", "shop.ts": "" });
  assert.deepEqual(listNames(repo), ["docs/a/b.md", "shop.ts"]);
});

test("lists a tracked dotfile that is made empty", (context) => {
  const repo = createRepo(context, FILES);
  writeFiles(repo, { ".rules": "" });
  assert.deepEqual(listNames(repo), [".rules"]);
});

test("lists another repo in a folder", (context) => {
  const repo = createRepo(context, FILES);
  createNestedRepo(repo);
  assert.deepEqual(listNames(repo), ["nested/"]);
});

test("lists a submodule at another commit, whatever the repo's settings hide", (context) => {
  const repo = createRepo(context, FILES);
  const module = createRepo(context, { "price.ts": "1\n" });
  git(repo, "-c", "protocol.file.allow=always", "submodule", "--quiet", "add", module, "prices");
  commitAll(repo);
  git(repo, "config", "submodule.prices.ignore", "all");
  git(join(repo, "prices"), "-c", "user.name=S", "-c", "user.email=s@example.com", ...EMPTY_COMMIT);
  assert.deepEqual(listNames(repo), ["prices"]);
});

for (const { staging, make, staged, stale } of [
  {
    staging: "an edit after it was staged",
    make: (repo: string) => {
      writeFiles(repo, { "shop.ts": "closed\n", "src/cart.ts": "full\n" });
      git(repo, "add", "--all");
      writeFiles(repo, { "shop.ts": "open again\n" });
    },
    staged: ["shop.ts", "src/cart.ts"],
    stale: ["shop.ts"],
  },
  {
    staging: "a new file that is gone after it was staged",
    make: (repo: string) => {
      writeFiles(repo, { "new.ts": "" });
      git(repo, "add", "--all");
      rmSync(join(repo, "new.ts"));
    },
    staged: ["new.ts"],
    stale: ["new.ts"],
  },
  {
    staging: "a file that is still there after git was told to forget it",
    make: (repo: string) => git(repo, "rm", "--quiet", "--cached", "shop.ts"),
    staged: ["shop.ts"],
    stale: ["shop.ts"],
  },
  {
    staging: "a dotfile that is removed, with the sandbox's empty one in its place",
    make: (repo: string) => {
      git(repo, "rm", "--quiet", ".rules");
      writeFiles(repo, { ".rules": "" });
    },
    staged: [".rules"],
    stale: [],
  },
  {
    staging: "files that are staged, changed and new, but none of them twice",
    make: (repo: string) => {
      writeFiles(repo, { "shop.ts": "closed\n" });
      git(repo, "add", "--all");
      writeFiles(repo, { "src/cart.ts": "full\n", "new.ts": "" });
    },
    staged: ["shop.ts"],
    stale: [],
  },
]) {
  test(`${staging}: ${staged.length} staged, ${stale.length} in another version`, (context) => {
    const repo = createRepo(context, FILES);
    make(repo);
    const changes = listChanges(repo);
    const namesOf = (key: "isStaged" | "isStale") =>
      changes.filter((change) => change[key]).map(({ name }) => name);
    assert.deepEqual([namesOf("isStaged"), namesOf("isStale")], [staged, stale]);
  });
}

test("lists no placeholder of the sandbox and no worktree inside the repo", (context) => {
  const repo = createRepo(context, FILES);
  writeFiles(repo, { ".bashrc": "", ".claude/agents": "" });
  git(repo, "worktree", "add", "--quiet", ".claude/worktrees/other");
  assert.deepEqual(listNames(repo), []);
});

test("leaves the user's index as it is when it lists changes", (context) => {
  const repo = createRepo(context, FILES);
  utimesSync(join(repo, "shop.ts"), 1, 1);
  const before = readFileSync(join(repo, ".git/index"));
  listChanges(repo);
  assert.deepEqual(readFileSync(join(repo, ".git/index")), before);
});

for (const { pattern, fits, leaves } of [
  { pattern: "**/*.md", fits: ["README.md", ".notes.md", "a/b/c.md"], leaves: ["a.mdx", "md"] },
  { pattern: "docs/**", fits: ["docs/a.png", "docs/b/.c"], leaves: ["src/docs/a.ts", "docs2/a"] },
  { pattern: "*.md", fits: ["README.md"], leaves: ["a/b.md"] },
  { pattern: "LICENSE", fits: ["LICENSE"], leaves: ["a/LICENSE", "license.ts"] },
]) {
  test(`${pattern} fits ${fits.join(", ")} and leaves ${leaves.join(", ")}`, (context) => {
    const names = [...fits, ...leaves].map((name) => [name, "text"]);
    const repo = createEmptyRepo(context, Object.fromEntries(names));
    assert.deepEqual(listNames(repo, [pattern]), leaves.sort());
  });
}
