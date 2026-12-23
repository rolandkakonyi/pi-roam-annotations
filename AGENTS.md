# Pi Roam Annotations

This repository is the web plugin, not Pi Roam itself. Work in the checkout.
Use the [development workflow](README.md#development) to test without installing
anything into a running Pi Roam instance. Keep the plugin ID `rolandk.quote`
consistent in `plugin.json`, `plugin.ts`, and `web.tsx`.

## Follow an annotation

- `passages.ts` captures a selection within one reply. The quote is readable
  text; the row anchor and UTF-16 offsets into DOM text nodes distinguish
  repeated phrases. Don't derive offsets from the trimmed quote. Only scroll
  to a loaded range that still matches. Otherwise open the saved quote without
  requesting older rows. CSS highlights share a registry across panes; remove
  only this composer's ranges.
- `web.tsx` connects the composer to the editor and review UI in `panels.tsx`.
  Keep unfinished edits in the page slot keyed by person, session, and
  conversation, outside the sendable draft. Sending during an edit must send
  the last saved version and leave the unfinished revision recoverable.
- `annotations.ts` reads and writes native paste chips. Keep the parser and
  writer compatible with saved drafts. Anchors belong in the chip ID; only the
  Markdown quote and full comment go in its text. Saving never sends. The
  standalone **Quote** action uses `startLine` for leading separation, unlike
  the explicit spacing in a saved chip.
- For card changes, edit `Pill` in `web.tsx` and `annotations.css`. Preserve
  the native chip host for undo and draft persistence. The shortened comment
  is for display only. Leave ordinary paste chips alone.

## Verify and release

- For behavior changes, add or adjust a regression in `test/selection.test.ts`.
  Run the relevant case first, then `npm run check` and the full browser suite
  with `CHROMIUM_BIN` set. Report what ran and any checks you couldn't run.
- For a release, keep versions aligned in `plugin.json`, `package.json`, and
  the root package of `package-lock.json`. Describe user-visible changes in
  `CHANGELOG.md`. The Git install follows the default branch; merging and
  updating a live installation are separate actions requiring approval.
