# Pi Roam Annotations

Select text in a [Pi Roam](https://github.com/earendil-works/pi/tree/main/apps/roam)
reply, write a comment, and keep reading. When you're ready, send all your
comments in one message, each paired with the exact words you selected.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="assets/preview.png">
  <img src="assets/demo.gif" width="800" alt="Selecting 50 teams and daily sign-ins in a rollout plan, commenting on each, then sending both suggestions together in Pi Roam.">
</picture>

## Install

In Pi Roam, open **Plugins → Add plugin**, paste the following source, and
confirm the installation:

```text
git:github.com/rolandkakonyi/pi-roam-annotations
```

Or, with Pi Roam running:

```sh
pi-roam plugin install git:github.com/rolandkakonyi/pi-roam-annotations
```

This follows the repository's default branch. Use the Plugins page to check
for updates. If you already use **Add to chat**, remove its old folder source
first. Both use the same plugin ID (`rolandk.quote`).

## Annotate a reply

1. **Select text** within one agent reply. The editor opens immediately, and
   your selection stays visible as you type.
2. **Save** the comment. The passage stays highlighted and a pill appears in
   the message box. Repeat for other passages, even in earlier replies.
3. **Review** by clicking a highlight or its pill. The pill previews the first
   15 characters of your comment. To remove it, click the pill's close button
   or **Delete** in the editor, then confirm **Discard**.
4. **Send** from the main message box, with or without additional text.
   Saving a comment never sends it. The highlights clear after sending.

### Keyboard shortcuts

- **Cmd/Ctrl+Enter** saves the comment to the draft.
- **Enter** adds a line in the comment editor.
- **Escape** cancels the edit without changing the saved comment.
- **Cmd/Ctrl+C** copies the selected passage before you start typing a new comment.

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
this device. They are not permanent notes on the transcript. The plugin uses
Pi Roam's draft storage, makes no separate network requests, and does not send
selection offsets or internal IDs to the agent.

## Compatibility and troubleshooting

Tested with Pi Roam 1.10.0 and 1.11.0 in Chrome. This is a Pi Roam web plugin,
not an extension for the terminal coding agent.

- **No editor?** Check that the plugin is enabled and you're selecting text
  in an agent reply in a conversation where you can send messages. Another
  plugin replacing `ComposerFooterView` may conflict.
- **Missing highlight?** Open the comment from its pill. Highlighting needs
  the CSS Custom Highlight API and the original passage to be visible in the
  transcript. The plugin skips a highlight if the rendered text no longer matches.

## Development

Use Node.js 26.15.1 or later, npm, and Chrome or Chromium. From a clone:

```sh
npm ci --ignore-scripts
npm run check
CHROMIUM_BIN=/path/to/chrome npm test
```

The checks run TypeScript and Pi Roam's plugin validator. The browser test
uses an isolated Pi Roam server and a scripted model; no API key is needed.
It exercises selection, editing, reloads, deletion, and the final sent message.
When updating Pi Roam, check the transcript and composer DOM selectors in
`passages.ts` and `web.tsx` against the new version.

Bug reports and pull requests are welcome. For UI issues, include your Pi Roam
and browser versions and a minimal example without private chat content.

[Changelog](CHANGELOG.md) · [MIT license](LICENSE)
