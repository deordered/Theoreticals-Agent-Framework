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

# Contributing

Found a mistake, or missing something? Open an issue first, so we can agree on the change before you write it. For a security problem, see [SECURITY.md](SECURITY.md).

## Set up

You need Node 24 or later and git. Lab's tests also need Linux or WSL2, `python3`, `socat` and `bwrap` (the `bubblewrap` package). They make no real requests to Claude.

```sh
git clone https://github.com/deordered/Theoreticals-Agentic-Development.git
cd Theoreticals-Agentic-Development
npm ci
npm run check
```

`npm run check` runs the type checker, the linter and all tests. For one plugin's tests alone:

| Command | Runs | When it's enough |
|---|---|---|
| `npm run test:tad` | TAD's tests, in under a minute | You changed only TAD's texts, or you have no `bwrap` |
| `npm run test:lab` | Lab's tests, in several minutes | You changed only Lab or its cases |

GitHub always runs TAD's tests. It runs Lab's when Lab, a case, TAD's code, the packages or the workflow changed.

If `bwrap` can't start on Ubuntu, AppArmor may be blocking user namespaces. [The workflow](.github/workflows/check.yml) shows the setting that allows them. It loosens a protection of your whole computer, so decide for yourself.

To try your copy in Claude Code, start it with `claude --plugin-dir plugins/tad`.

## Rules

| For | Rule |
|---|---|
| Code | TypeScript that Node runs as it is, without a build. Plain `sh` that also runs on macOS |
| Packages | None at run time |
| Tests | Written first and seen failing. One behaviour each. Real git in temporary folders |
| The skill | `SKILL.md` stays under 1,300 words |
| Codex's rules | Change Claude Code's, or the other words in `plugins/tad/apps/codex/words.ts`. Then `npm run rules` writes them |
| Repos without `.claude/tad.json` | The guard does nothing there |
| Claims | Only what Lab has measured |
| Text | Plain words. No personal names, home paths or secrets |

With your contribution, you agree that it's published under the [MIT licence](LICENSE).
