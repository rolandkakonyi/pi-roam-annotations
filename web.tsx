import { Chip, Composer } from "@earendil-works/elanor-react";
import { arr, bool, defineFacet, int, obj, str } from "@earendil-works/pi-roam/v1";
import { ChatBubbleIcon, plugin, useMe, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { composerPart, type ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { type Annotation, annotations, changeNote, type Passage, preview, sameNotes, quoted } from "./annotations.ts";
import { Editor, Review } from "./panels.tsx";
import { highlight, highlightSelection, jumpToPassage, type Target, watchSelection } from "./passages.ts";
import "./annotations.css";

const web = plugin("rolandk.quote");
const toolbarFirst = web.pageSlot<boolean>("toolbar", { initial: false, stored: { version: 1, schema: bool() } });
// Only saved chips go into the message. Keep unfinished edits separately, even
// when their original chip is sent before the edit is finished.
const unfinished = web.pageSlot<Annotation[]>("unfinished", {
	initial: [],
	stored: {
		version: 1,
		evict: "last",
		schema: arr(
			obj({
				row: str(),
				start: int({ min: 0 }),
				end: int({ min: 0 }),
				quote: str(),
				comment: str(),
				id: str(),
			}),
		),
	},
});

export default defineFacet((_host, self) => {
	composerPart(self, { slot: "footer", part: web.id("annotations"), component: AnnotationsButton });
});

function AnnotationsButton({ where }: ComposerButtonProps) {
	const me = useMe();
	if (me?.kind !== "person" || !where.session || !where.conversation) return null;
	const draft = `${me.person}:${where.session}/${where.conversation}`;
	return <Annotations key={draft} draft={draft} />;
}

type Panel = { trigger?: HTMLElement } & (
	| { kind: "edit"; target: Target; id: string }
	| { kind: "review"; rect: DOMRect; choices?: Target[] }
);

function Annotations({ draft }: { draft: string }) {
	const actions = Composer.useActions();
	const notes = Composer.useValue(annotations, sameNotes);
	const [pending, setPending] = usePageSlot(unfinished, draft);
	const [toolbar, setToolbar] = usePageSlot(toolbarFirst);
	const [scope, setScope] = useState<HTMLElement | null>(null);
	const attach = useCallback(
		(el: HTMLButtonElement | null) => setScope(el?.closest<HTMLElement>("[data-attach-drop]") ?? null),
		[],
	);
	const [panel, setPanel] = useState<Panel>();
	function edit(target: Target, id = target.note?.id ?? crypto.randomUUID(), trigger?: HTMLElement) {
		setPanel({ kind: "edit", target, id, trigger });
	}
	const onSelection = useEffectEvent((target: Target) => {
		const { row, start, end, quote } = target.passage;
		const matches = (p: Passage) => p.row === row && p.start === start && p.end === end && p.quote === quote;
		// On touch, pointerup can still report the toolbar's selection before the
		// outside tap clears it. Remounting the editor would lose that tap.
		if (panel?.kind === "edit" && !panel.target.note && matches(panel.target.passage)) return;
		const previous = pending.find((p) => matches(p) && !notes.some((n) => n.id === p.id));
		edit(target, previous?.id);
	});
	const onHighlight = useEffectEvent((matches: Target[]) => {
		// A drag opens the editor on pointerup. Focusing it collapses the native
		// selection before the trailing click reaches the underlying highlight.
		if (panel?.kind === "edit" && !panel.target.note) return;
		const first = matches[0]!;
		if (matches.length === 1) edit(first);
		else setPanel({ kind: "review", choices: matches, rect: first.rect });
	});
	useEffect(() => (scope ? watchSelection(scope, onSelection) : undefined), [scope]);
	useEffect(() => (scope ? highlight(scope, notes, onHighlight) : undefined), [scope, notes]);
	const active = panel?.kind === "edit" ? panel : undefined;
	const target = active?.target;
	useLayoutEffect(() => (scope ? highlightSelection(scope, target) : undefined), [scope, target]);

	function open(note: Annotation, rect: DOMRect, discard = false, trigger = panel?.trigger) {
		if (!scope) return;
		const target = discard ? { note, passage: note, rect, discard } : jumpToPassage(scope, note, rect);
		edit(target, note.id, trigger);
	}
	function close(reason?: "outside") {
		setPanel(undefined);
		if (reason !== "outside") panel?.trigger?.focus({ preventScroll: true });
	}
	const saved = notes.find((n) => n.id === active?.id);
	const work = pending.find((n) => n.id === active?.id);
	function update(comment: string) {
		if (!active) return;
		const {
			id,
			target: { passage },
		} = active;
		setPending((before) => {
			const rest = before.filter((p) => p.id !== id);
			if (comment === (saved?.comment ?? "")) return rest;
			return [...rest, { ...passage, id, comment }];
		});
	}
	// Cancel clears only the unfinished edit; Discard (null) also removes a saved chip.
	function finish(comment?: string | null) {
		if (!active) return;
		if (comment !== undefined && (comment !== null || saved)) {
			changeNote(actions, active.target.passage, saved?.id, comment);
		}
		setPending((before) => before.filter((p) => p.id !== active.id));
		close();
	}
	function quote() {
		if (!target) return;
		actions.insert(quoted(target.passage.quote), { at: "end", startLine: true });
		setPanel(undefined);
		actions.focus();
	}
	const count = notes.length + pending.filter((p) => !notes.some((n) => n.id === p.id)).length;
	const label = `Review annotations (${count})${pending.length ? " · Unfinished edits" : ""}`;
	return (
		<>
			<button
				ref={attach}
				type="button"
				aria-label={label}
				title={label}
				data-annotation-review-button=""
				aria-expanded={panel?.kind === "review"}
				onClick={(e) =>
						setPanel({ kind: "review", rect: e.currentTarget.getBoundingClientRect(), trigger: e.currentTarget })
					}
			>
				<ChatBubbleIcon />
				{count > 0 && count}
				{pending.length > 0 && <span data-annotation-unsaved="">Unfinished</span>}
			</button>
			{scope && notes.map((note) => <Pill key={note.id} scope={scope} note={note} open={open} />)}
			{panel?.kind === "review" && (
				<Review
					rect={panel.rect}
					notes={notes}
					pending={pending}
					choices={panel.choices}
					toolbar={toolbar}
					setToolbar={setToolbar}
					open={open}
					choose={edit}
					close={close}
				/>
			)}
			{active && (
				<Editor
					key={active.id}
					target={active.target}
					saved={saved}
					work={work}
					toolbar={toolbar}
					update={update}
					finish={finish}
					close={close}
					quote={quote}
				/>
			)}
		</>
	);
}

// Keep Pi's editable chip host (and thus undo, draft storage and send). Only
// replace the presentation of our own paste chips, not ordinary long pastes.
function Pill({
	scope,
	note,
	open,
}: {
	scope: HTMLElement;
	note: Annotation;
	open: (note: Annotation, rect: DOMRect, discard: boolean, trigger: HTMLElement) => void;
}) {
	const [host, setHost] = useState<HTMLElement | null>(null);
	useLayoutEffect(() => {
		setHost(scope.querySelector(`[data-message] [data-chip-id="${CSS.escape(note.id)}"]`));
	}, [scope, note.id]);
	if (!host) return null;
	function show(trigger: HTMLElement, discard: boolean) {
		open(note, host!.getBoundingClientRect(), discard, trigger);
	}
	return createPortal(
		<Chip.Root
			data-annotation-pill=""
			variant="soft"
			onPointerDown={(e) => {
				e.preventDefault();
				e.stopPropagation();
			}}
			onClick={(e) => e.stopPropagation()}
		>
			<button
				type="button"
				title={note.comment}
				aria-label={`Edit annotation: ${note.comment}`}
				aria-description={note.quote}
				onClick={(e) => show(e.currentTarget, false)}
			>
				<ChatBubbleIcon />
				<span data-annotation-comment="">{preview(note.comment)}</span>
				<Chip.Label render={<q />}>{note.quote}</Chip.Label>
			</button>
			<Chip.Remove aria-label="Discard annotation" onClick={(e) => show(e.currentTarget, true)} />
		</Chip.Root>,
		host,
	);
}
