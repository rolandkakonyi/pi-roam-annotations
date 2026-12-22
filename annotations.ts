import type { ComposerActions, ComposerChip, ComposerValue } from "@earendil-works/elanor-react";

// Pi Roam persists paste chips in the conversation draft and sends only their text.
// Keep the anchor in the draft-only ID, never in the message the agent receives.
type Paste = ComposerChip & { kind: "paste"; text: string };
export type Passage = { row: string; start: number; end: number; quote: string };
export type Annotation = Passage & { id: string; comment: string };
const anchor = /^rolandk-note:[^:]+:(\d+):(\d+):(.+)$/;

export function annotations(value: ComposerValue): Annotation[] {
	const notes: Annotation[] = [];
	for (const part of value) {
		if (typeof part === "string" || !("kind" in part) || part.kind !== "paste") continue;
		const match = anchor.exec(part.id);
		if (!match) continue;
		const text = (part as Paste).text.trim();
		const split = text.indexOf("\n\n");
		if (split < 0) continue;
		notes.push({
			id: part.id,
			row: match[3],
			start: Number(match[1]),
			end: Number(match[2]),
			quote: text.slice(0, split).replace(/^> /gm, ""),
			comment: text.slice(split + 2),
		});
	}
	return notes;
}

export function sameNotes(a: Annotation[], b: Annotation[]) {
	return a.length === b.length && a.every((note, i) => note.id === b[i].id && note.comment === b[i].comment);
}

export function preview(comment: string) {
	const characters = Array.from(comment.replace(/\s+/g, " "));
	return characters.slice(0, 15).join("") + (characters.length > 15 ? "…" : "");
}

export function quoted(text: string) {
	return `\n\n${text.replace(/^/gm, "> ")}\n\n`;
}

// One editor operation per save or discard. Offsets count a chip as one character.
export function changeNote(actions: ComposerActions, passage: Passage, id: string | undefined, comment: string | null) {
	let at: "end" | { start: number; end: number } = "end";
	if (id) {
		let start = 0;
		for (const part of actions.getValue()) {
			if (typeof part !== "string" && part.id === id) {
				at = { start, end: start + 1 };
				break;
			}
			start += typeof part === "string" ? part.length : 1;
		}
		if (at === "end") return;
	}
	if (comment === null) {
		actions.insert([], { at });
		return;
	}
	const { row, start, end, quote } = passage;
	const chip: Paste = {
		kind: "paste",
		id: id ?? `rolandk-note:${crypto.randomUUID()}:${start}:${end}:${row}`,
		label: preview(comment),
		text: `${quoted(quote)}${comment}\n\n`,
	};
	actions.insert(chip, { at });
}
