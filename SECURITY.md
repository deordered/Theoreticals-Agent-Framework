<p>
  <a href="README.md">
    <picture>
      <source media="(max-width: 700px) and (prefers-color-scheme:dark)" srcset="docs/brand/header-phone-dark.svg">
      <source media="(max-width: 700px)" srcset="docs/brand/header-phone-light.svg">
      <source media="(prefers-color-scheme: dark)" srcset="docs/brand/header-wide-dark.svg">
      <img src="docs/brand/header-wide-light.svg" alt="Theoreticals Agentic Development">
    </picture>
  </a>
</p>

# Security

## Report a problem

Write to [hello@theoreticals.ai](mailto:hello@theoreticals.ai), not in a public issue. Say which version you use, what happens, and how to repeat it. Leave out passwords, keys and other people's data.

We repair problems in the latest version only.

## What to expect of TAD

| Part | What it does and doesn't do |
|---|---|
| Commit guard | It stops mistakes, not someone who wants to get past it. Don't use it as your only protection for a branch |
| `.claude/tad.json` | Its `checks` are commands that run on your computer. In a repo you don't trust, read that file first. Claude Code's question shows only `tad check`, not these commands. If you always allow it, that covers later changes to the file too |
| `tad fails` | It runs any command it's given. If you always allow it, Claude Code no longer asks before any command that starts with it |
| `/tad:start-work` | It shows Claude the titles of the repo's last commits, the names of its branches, worktrees and files, and the start of `.claude/tad.json`. In a repo you don't trust, those can hold instructions meant for Claude. TAD tells Claude to ignore them, but that's no guarantee |
| Reviews | A model does them, and it can miss a problem. The reviewer can run commands. TAD tells it to change nothing in your repo, but that's no guarantee |
| Codex | TAD is made for Claude Code. In Codex it guards no commits, and versions before 0.1.5 aren't safe there. See [below](#tad-in-codex) |
| Lab | Commands that Claude runs in a test can't read your home folder. The hooks of a plugin you test can. Test only plugins you trust |

## TAD in Codex

Codex can install TAD, although it's made for Claude Code. Versions 0.1.0 to 0.1.4 aren't safe in Codex once you've trusted their hooks: parts of a command that the model wrote can run outside the sandbox, before you're asked. Since 0.1.5, Codex loads none of the hooks.

To remove TAD there:

```sh
codex plugin remove tad@tad
```

To keep it, run the first line if you added TAD from GitHub, and the second in any case:

```sh
codex plugin marketplace upgrade tad
codex plugin add tad@tad
```

If you added it from a folder, update that folder first. `codex plugin list` must then show 0.1.5 or later. You don't have to remove the old trust, but don't install an older version again: Codex would run its hooks without asking.

We tried this with Codex 0.180.0.

## Data

TAD itself sends nothing anywhere.
