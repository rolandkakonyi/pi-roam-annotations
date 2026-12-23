# Contributing to Pi Roam Annotations

## Before you start

Small fixes and documentation improvements can go straight to a pull request.
For new features, changes to stored drafts or message formats, and larger
refactors, [open an issue](https://github.com/rolandkakonyi/pi-roam-annotations/issues)
first. Describe what you want to do and how it should feel in the composer.

## Run the project

Follow [Development](README.md#development) from the repository root for the
Node.js and browser requirements, locked npm install and test commands. Pi Roam
loads the plugin source directly. You don't need a build, API key or access to
a live chat. The browser tests start their own server and use scripted replies.

Use `npm run check` for quick TypeScript and plugin validation. Run a focused
browser case as you iterate, then run `npm test` with `CHROMIUM_BIN` set.
[CI](.github/workflows/ci.yml) runs both the checks and the full browser suite.

## Make a focused change

- Match the surrounding code. Prefer the smallest maintainable fix and explain
  any new dependencies or permissions. Request only the access you need.
- Reproduce bugs in `test/selection.test.ts` when practical. For example, when
  changing save behavior, check what the agent receives as well as what the
  card displays. Unfinished revisions must stay out of the message.
- Update the user guidance when behavior changes. Use synthetic examples in
  tests, screenshots and logs. Never commit secrets or private conversations.

## AI-assisted contributions

AI assistance is welcome. Follow [the repository instructions](AGENTS.md).
You are responsible for understanding, reviewing and testing everything you
submit. Leave out unreviewed output and speculative changes.

## Submit a pull request

Use a feature branch, imperative commit subjects and one logical change per PR.
Explain the problem, the result and how you verified it. Include screenshots
for UI changes and note any checks you couldn't run. Address review feedback
and make sure CI passes.

## Security and licensing

[Report vulnerabilities privately](SECURITY.md), never in public issues or
pull requests. Contributions follow the [MIT license](LICENSE). Preserve
third-party licenses and attribution.
