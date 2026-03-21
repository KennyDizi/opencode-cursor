# .GITHUB/WORKFLOWS

GitHub Actions workflow definitions for this repo.

## Current workflow
- `ci.yml` runs on pushes and pull requests to `main`.
- It checks out the repo, sets up Bun, installs dependencies, runs typecheck, builds, checks formatting, then runs smoke tests and unit tests.

## Rules
- Keep CI aligned with the local `bun run check` and `bun run build` commands.
- Prefer explicit steps over custom shell wrappers.
- When changing proxy or bridge behavior, run `bun test --timeout=60000 test/integration/` locally as well.
- If you add another workflow, document what it protects and which local command it mirrors.
