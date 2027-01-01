# Pi Roam Annotations

[![npm version for pi-roam-annotations](https://img.shields.io/npm/v/pi-roam-annotations.svg)](https://www.npmjs.com/package/pi-roam-annotations)

Select text in a [Pi Roam](https://github.com/earendil-works/pi/tree/main/apps/roam)
reply, write a comment, and keep reading. When you're ready, send all your
comments in one message, each paired with the exact words you selected.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/preview.png">
  <img src="assets/demo.gif" width="800" alt="Selecting 50 teams and daily sign-ins in a rollout plan, commenting on each, reviewing the draft, then sending both suggestions together in Pi Roam.">
</picture>

## Installation

Requires Pi Roam 1.x from version 1.10.0 and Node.js 26.15.1 or later.
In **Plugins → Add plugin**, paste this source for the latest npm release
and confirm the installation:

```text
npm:pi-roam-annotations
```

Or, with Pi Roam running:

```sh
pi-roam plugin install npm:pi-roam-annotations
```

To follow the repository's default branch instead, use
`git:github.com/rolandkakonyi/pi-roam-annotations`. Install only one source:
both use the same plugin ID (`rolandk.quote`). If you already use
**Add to chat**, remove its old folder source first. Check for updates on the
Plugins page.

## Annotate a reply

1. **Select text** within one agent reply. The editor opens immediately, and
   your selection stays visible as you type.
2. **Save** the comment. The passage stays highlighted and a card appears in
   the message box. The first line previews your comment; the second shows
   the quoted passage. Repeat for other passages, even in earlier replies.
3. **Review** all comments with **Cmd/Ctrl+K → Review annotations**.
   On touch, select another passage and tap **Review** in the selection toolbar.
   Click a row or card to edit. The transcript scrolls to the passage only if
   it is already loaded. Click overlapping highlights to choose a comment.
   To remove a note, click **Delete** or the card's close button and confirm.
4. **Send** from the main message box, with or without additional text.
   Saving a comment never sends it. The highlights clear after sending.

### Selection toolbar

**Annotate** comes first. The editor opens by default. To see just the actions
when you select text, go to **Your settings → Preferences → Pi Roam Annotations**
and turn on **Show toolbar before opening the editor**. This applies to all
your sessions and devices on this Pi. Choose **Annotate** to open the editor.

- **Copy** copies the selected text. **Quote** adds it to the message box
  as a Markdown quote without a comment.
- **Explain this** adds an editable request asking the main agent to use a
  subagent when you send, or explain directly if subagents are unavailable.
  The button itself does not start a subagent or send a separate message.
- **Why?** and **Agree** add those exact comments to the draft.

### Unfinished comments

Clicking outside the editor keeps your work. Select the same passage again
or open **Review annotations** to resume it, even after a reload. Unfinished
text stays on this device and is never sent. If you're editing a saved comment,
the last saved version still goes with the message. **Cancel** or **Escape**
abandons the unfinished edit without changing the saved version.

### Keyboard shortcuts

- **Cmd/Ctrl+Enter** saves the comment to the draft.
- **Enter** adds a line in the comment editor.
- **Escape** cancels the edit without changing the saved comment.
- **Cmd+C** on macOS or **Ctrl+C** on Windows and Linux copies the passage
  from the editor or toolbar before you start a new comment. The popup stays
  open. If you select text in the popup, only that text is copied.

To quote a whole reply without annotating it, use Pi Roam's **Quote** button.

### What the agent receives

Each annotation becomes a Markdown quote followed by the full comment. For
example, the two annotations in the demo send this text:

```markdown
> 50 teams

Start with 10 teams.

> daily sign-ins

Count completed projects instead.
```

Saved annotations belong to the conversation's draft and survive reloads on
this device. They are not permanent notes on the transcript. Only the toolbar
preference syncs through Pi Roam's preferences service. Selection offsets and
internal IDs are not sent to the agent.

## Compatibility and troubleshooting

Tested with Pi Roam 1.12.0 in Chrome. This plugin is for Pi Roam, not the
terminal coding agent.

- **No editor?** Check that the plugin is enabled and you're selecting text
  in an agent reply in a conversation where you can send messages. If you see
  just the toolbar, click **Annotate**.
- **Missing highlight?** Open the comment from its card. Highlighting needs
  the CSS Custom Highlight API and the original passage to be visible in the
  transcript. If the passage has changed or isn't loaded, the editor shows
  the saved quote without requesting older messages.

## Development

Use Node.js 26.15.1 or later, npm, and Chrome or Chromium. From the repository
root, set `CHROMIUM_BIN` to the browser executable and run the same checks as
[CI](.github/workflows/ci.yml):

```sh
export CHROMIUM_BIN="/path/to/chrome"
npm ci --ignore-scripts
npm run check
npm test
```

`npm run check` runs TypeScript and Pi Roam's plugin validator. `npm test`
runs the full browser suite against an isolated Pi Roam server with a scripted
model. You don't need an API key or a running Pi Roam installation.

To run just one case while iterating, match part of its name in
[`test/selection.test.ts`](test/selection.test.ts). For example, with
`CHROMIUM_BIN` still set:

```sh
node --import @earendil-works/pi-roam/v1/testing/register \
  --test --test-timeout=90000 --test-name-pattern='unfinished edits' test/selection.test.ts
```

Check that the intended test ran, then run the full suite before submitting
code changes. The `chat()` fixture copies plugin files to a temporary directory
so Pi Roam doesn't discover a second set of built-in plugins under `node_modules`.
If you add or rename a runtime file, update the copy list in `chat()` too.
When updating Pi Roam, check the transcript and composer DOM selectors in
`passages.ts` and `web.tsx` against the new version.

Bug reports and pull requests are welcome. For UI issues, include your Pi Roam
and browser versions and a minimal example without private chat content.

[Contributing](https://github.com/rolandkakonyi/pi-roam-annotations/blob/main/CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)
