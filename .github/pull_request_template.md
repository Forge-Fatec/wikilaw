# [SCRUM-XXX] USXX — Title

**Jira:** https://forgefatec.atlassian.net/browse/SCRUM-XXX

## Summary
<!-- One or two sentences: what changes for the user or for the team, and why. -->

## What was implemented

| Change | File | Why |
| --- | --- | --- |
| | | |

## How it maps to the acceptance criteria
<!-- One item per Gherkin scenario of the story. Say how this PR meets it. -->

**Scenario 1 — ...**
- 

**Scenario 2 — ...**
- 

## Tests performed

### Files and what each test verifies
<!-- Full path of each test file and whether it is new or modified. -->

`path/to/TestFile` (new | modified)

| Test | Verifies |
| --- | --- |
| | |

### Results
<!-- Commands run, how many passed / failed / skipped, final result. -->

| Validation | Command | Result |
| --- | --- | --- |
| Backend | `./mvnw verify` | |
| Frontend lint | `npm run lint` | |
| Frontend unit tests | `npm run test:unit` | |
| Frontend build | `npm run build` | |
| Playwright | `npm run test:e2e` | |

## Evidence
<!-- Screenshots (drag them here) and links to the CI runs. Keep failures too: they are part of the evidence. -->

| # | Commit | CI run | Result |
| --- | --- | --- | --- |
| 1 | | | |

### Failures found and how they were solved
<!-- Failing test or check → cause → fix → result after running again. Write "None" if nothing failed. -->

## How to test
1. 
2. 
3. 

## Checklist
- [ ] Branch up to date with `develop`, no conflicts
- [ ] Tests added or updated for what changed
- [ ] All CI checks green (`CI passed`)
- [ ] New variables in `.env.example`, `docker-compose.yml` and the docs
- [ ] Docs updated (`docs/` and/or wiki)
- [ ] No secrets, `.env`, test reports or build output committed

## Out of scope
<!-- What this PR does not do, and where it will be handled. -->
