## Agent skills

### Issue tracker

Issues are tracked in GitHub Issues (hopfi-org/birthday-quiz) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default vocabulary: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Testing

- A fresh worktree has no `node_modules`: run `npm ci` in it before running any tests.
- Integration tests (`tests/integration`, vitest) call the Hono app directly with an in-memory SQLite database (`openDatabase(":memory:")`); use a temp-file database when a test must reopen it.
- The load test (`tests/load`, `npm run test:load`) plays a full Game with 40 simulated Players against its own Docker instance (`docker-compose.loadtest.yml`, port 3200); run it by hand, it is not part of `test:all`.
- E2E tests (`tests/e2e`, Playwright) drive the built app in a browser. For restart or crash scenarios use `AppProcess` (`tests/e2e/helpers/app-process.ts`), which runs the app as its own process on a data directory.

## Git workflow

- Every new branch uses a git worktree, never a plain `git checkout -b` in the main checkout. Create it as a sibling of this repo in the projects directory (`/Users/hpfister/Development/Projects/softabout/`): `git worktree add ../birthday-quiz-<branch-name> -b <branch-name>`.
- Work on the branch only inside its worktree directory.
- After the PR is merged, delete the worktree and branch: `git worktree remove ../birthday-quiz-<branch-name>`, then `git branch -d <branch-name>` and `git worktree prune`.
- A pre-commit hook in `.githooks/` runs gitleaks (config: `.gitleaks.toml`) on staged changes, with a built-in fallback scanner if gitleaks is missing. It is enabled with `git config core.hooksPath .githooks` (set once per clone; worktrees inherit it). Don't bypass it with `--no-verify` unless a finding is a confirmed false positive.
- Never add `Co-Authored-By:` lines (for Claude or anybody else) or other attribution trailers to commit messages or PR descriptions.
