# Code Viewer

Shows the source lines of an issue inside the issue panel.

## Where the code comes from

Analyses store metrics and findings, **never file content** (P07). The code shown with an issue is read again from the repository when the panel opens:

1. `getIssueCode(tenant, issueId)` (`modules/issues/code.ts`) looks the issue up **inside the caller's organization**. An issue of another organization is "not found" before anything else happens.
2. It takes the file path and line range from the issue and the repository and commit SHA from the issue's analysis.
3. `resolveRepositoryAccess` — the same repository provider the worker uses — finds the repository through that organization and returns how it may be read: a short-lived GitHub App installation token for a connected repository, or anonymous access for a public repository referenced by URL.
4. `GitHubSource.getFileContent` requests the file from GitHub's contents API **at the analyzed commit SHA**, not at a branch. The lines are therefore the ones the analysis read, even if the branch has moved on.
5. The engine's `highlightLines` cuts out the issue's lines with 8 lines of context on each side and classifies the text.

Nothing is cached or stored. Each opened issue is one request to GitHub.

## Access to private repositories

Repository content can only reach members of the organization that connected the repository:

- The route requires a session; the organization comes from the session, never from the request.
- The issue is found only with `organizationId = caller's organization`.
- The repository is looked up again with that same organization, and a connection that belongs to another organization or is not active is refused. A forged link between an analysis and another organization's repository yields "repository unavailable", not content.
- Installation tokens stay on the server. The response contains text segments, the path, the commit and a link.

Tests cover: no session → 401 and no GitHub call; another organization → 404 and no GitHub call; a forged repository link → no content and no GitHub call.

## No HTML, ever

Source files are untrusted text. A file may contain `<script>` or any other markup, and the viewer must show those characters, not interpret them.

- The server returns **data**, not markup: `lines: [{ number, tokens: [{ text, kind }] }]`, where `kind` is `plain`, `keyword`, `string`, `number` or `comment`.
- The client renders each token as a React text node, with a class chosen from a fixed table by `kind`. There is no `dangerouslySetInnerHTML` and no HTML string anywhere in the path.
- Evidence values, titles and descriptions in the panel are rendered the same way.

A test renders the viewer with a source line containing `<img onerror>` and `<script>` and asserts that the output contains them only escaped.

## Syntax highlighting

`packages/analysis-engine/src/highlight.ts` classifies JavaScript and TypeScript (including JSX/TSX) with the TypeScript compiler's own scanner positions: keywords, string and template literals, regular expressions, numbers and comments. Identifiers and punctuation keep the normal text color. Text inside JSX is not treated as code.

Other languages (Vue, and anything else) are returned as plain text, and the viewer says that highlighting is not available. A file that fails to parse is also returned as plain text; highlighting never produces an error.

Token colors are design-system tokens: accent for keywords, success for strings, warning for numbers, subtle text for comments.

## Limits

| Limit | Value | Behavior |
| --- | --- | --- |
| File size | 512 KB (`MAX_CODE_FILE_BYTES`) | Larger files are not downloaded in full; the viewer says the file is too large. The download stops at the limit. |
| Lines returned | 160 (`MAX_CODE_LINES`) | A longer issue is cut off, with a note and the link to GitHub |
| Context | 8 lines before and after (`CODE_CONTEXT_LINES`) | |
| Line length | 400 characters (`MAX_HIGHLIGHT_LINE_LENGTH`) | Longer lines end with `…` |
| Request time | 15 seconds | |

## Features

- Line numbers from the real file.
- The issue's lines are highlighted (accent bar and background); context lines are dimmed.
- File path with the line range in the header.
- **Copy** copies the lines shown.
- **Open on GitHub** opens the file at the analyzed commit with the lines selected.
- The viewer scrolls inside the panel and is keyboard-focusable.

## The GitHub link

`githubBlobUrl` (`src/lib/github-url.ts`) builds
`https://github.com/{owner}/{repo}/blob/{commitSha}/{path}#L{start}-L{end}` and returns nothing when a part is invalid:

- owner and repository must match GitHub's name characters (`[A-Za-z0-9._-]`), exactly two parts;
- the commit must be a 40–64 character hex SHA — a branch name is never used;
- the path is split into segments; empty, `.` and `..` segments, backslashes and control characters are refused; each segment is percent-encoded (`a b#c?.ts` → `a%20b%23c%3F.ts`);
- line numbers must be positive integers.

The host is a constant. The link opens in a new tab with `rel="noopener noreferrer"`. The same path validation guards the request to GitHub's API.

## When the code cannot be shown

`getIssueCode` answers `available: false` with a reason; the viewer shows the message and, when it can be built, the GitHub link. It never shows placeholder or reconstructed code.

| Reason | Cause |
| --- | --- |
| `FILE_NOT_FOUND` | GitHub has no such file at that commit (for example after a force-push that removed the commit) |
| `FILE_TOO_LARGE` | Over 512 KB |
| `BINARY_FILE` | The content contains NUL bytes |
| `LINE_OUT_OF_RANGE` | The file is shorter than the issue's first line |
| `REPOSITORY_UNAVAILABLE` | The repository was unlinked from the project or removed |
| `ACCESS_REVOKED` | The GitHub App connection is inactive, access was revoked, or GitHub refused |
| `NO_COMMIT` | The analysis has no recorded commit |
| `RATE_LIMITED` | GitHub's rate limit |
| `PROVIDER_UNAVAILABLE` | Network or unexpected GitHub error |

A failed request in the browser (network) shows "could not be loaded" with a retry button.
