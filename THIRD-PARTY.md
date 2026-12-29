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

# Work by others

## Superpowers

[Superpowers](https://github.com/obra/superpowers) is a workflow plugin for Claude Code, and an inspiration for TAD.

TAD reuses this of its text, in one of Lab's cases:

- the note for agents at the top of each plan
- the form of its progress notes, such as `Task 1: complete (commits …, review clean)`

Both are in `plugins/tad-lab/cases/half-done-superpowers/prepare.sh`. That case tests whether a plugin can finish a plan that Superpowers left, so the plan has to look like a real one. No other text or code of Superpowers is in this repo.

Superpowers' licence, which covers both:

```text
MIT License

Copyright (c) 2025 Jesse Vincent

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Tools for development

TypeScript, Biome and the types for Node are used to check this repo. They're installed from npm and aren't part of the plugins.
