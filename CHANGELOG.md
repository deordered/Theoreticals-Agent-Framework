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

# Changes

## 0.1.1, 29 December 2026

We haven't timed this version yet. The times and costs in the README are from 0.1.0.

- Ask `/tad:start-work` where things stand, and you get one table: what's done, what's in progress, what's next and whose turn it is. Asking changes nothing in your repo.
- New tests go with your repo's own, in the same style, and call functions directly. They start the whole program only for what no function call can prove.
- A change that no check ran on, such as a corrected typo in a document, is now called "unchecked".
- A single change that needs a review now stays in progress on the task list until you've answered whether to commit it.
- The README and the other pages have a new look.

## 0.1.0, 28 December 2026

The first version.

- `/tad:start-work` starts work or finishes half-done work, also from other workflows.
- Changes that can do lasting harm are reviewed in the background, before they're committed.
- `tad check` runs your repo's checks, and a guard stops Claude from committing anything else.
- TAD Lab tests a plugin against plain Claude: scores, time and cost.
