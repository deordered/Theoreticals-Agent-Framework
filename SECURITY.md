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
| Lab | Commands that Claude runs in a test can't read your home folder. The hooks of a plugin you test can. Test only plugins you trust |

TAD itself sends nothing anywhere.
