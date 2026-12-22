import { Button, Chip, Composer, TextArea } from "@earendil-works/elanor-react";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, ReplyIcon } from "@earendil-works/pi-roam/v1/web";
import { ComposerFooterView, type ComposerFooterViewProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type Annotation, annotations, changeNote, preview, sameNotes } from "./annotations.ts";
import { highlight, highlightSelection, type Target, watchSelection } from "./passages.ts";
import "./annotations.css";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(ComposerFooterView, Footer, { replaces: true })]);
});

// Each writable conversation (including a side pane) has its own footer and composer.
function Footer(props: ComposerFooterViewProps) {
	const [scope, setScope] = useState<HTMLElement | null>(null);
	const attach = useCallback((element: HTMLSpanElement | null) => {
		setScope(element?.closest<HTMLElement>("[data-attach-drop]") ?? null);
	}, []);
	return (
		<>
			<props.BuiltIn {...props} />
			<span hidden ref={attach} />
			{scope && <Annotations scope={scope} />}
		</>
	);
}

function Annotations({ scope }: { scope: HTMLElement }) {
	const actions = Composer.useActions();
	const notes = Composer.useValue(annotations, sameNotes);
	const [target, open] = useState<Target>();
	useEffect(() => watchSelection(scope, open), [scope]);
	useEffect(() => highlight(scope, notes, open), [scope, notes]);
	useLayoutEffect(() => highlightSelection(scope, target), [scope, target]);

	function close() {
		open(undefined);
	}
	function save(comment: string | null) {
		if (!target) return;
		changeNote(actions, target.passage, target.note?.id, comment);
		close();
	}
	return (
		<>
			{notes.map((note) => (
				<Pill key={note.id} scope={scope} note={note} open={open} />
			))}
			{target &&
				createPortal(
					<Editor
						key={target.note?.id ?? `${target.passage.row}:${target.passage.start}:${target.passage.end}`}
						target={target}
						close={close}
						save={save}
					/>,
					document.body,
				)}
		</>
	);
}

// Keep Pi's editable chip host (and thus undo, draft storage and send). Only
// replace the presentation of our own paste chips, not ordinary long pastes.
function Pill({ scope, note, open }: { scope: HTMLElement; note: Annotation; open: (target: Target) => void }) {
	const [host, setHost] = useState<HTMLElement | null>(null);
	useLayoutEffect(() => {
		setHost(scope.querySelector(`[data-message] [data-chip-id="${CSS.escape(note.id)}"]`));
	}, [scope, note.id]);
	if (!host) return null;
	function show(discard: boolean) {
		open({ passage: note, note, rect: host!.getBoundingClientRect(), discard });
	}
	return createPortal(
		<Chip.Root
			data-annotation-pill=""
			density="compact"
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
				onClick={() => show(false)}
			>
				<ReplyIcon />
				{preview(note.comment)}
			</button>
			<Chip.Remove aria-label="Discard annotation" onClick={() => show(true)} />
		</Chip.Root>,
		host,
	);
}

type EditorProps = { target: Target; close: () => void; save: (comment: string | null) => void };

function Editor({ target, close, save }: EditorProps) {
	const popup = useRef<HTMLDivElement>(null);
	const [text, setText] = useState(target.note?.comment ?? "");
	const [discard, setDiscard] = useState(target.discard ?? false);
	const { rect, note, passage } = target;
	useLayoutEffect(() => {
		const element = popup.current!;
		element.showPopover();
		const position = () => {
			const gap = 8;
			const left = rect.left + (rect.width - element.offsetWidth) / 2;
			const above = rect.top - element.offsetHeight - gap;
			const below = Math.min(rect.bottom + gap, window.innerHeight - element.offsetHeight - gap);
			element.style.left = `${Math.max(gap, Math.min(left, window.innerWidth - element.offsetWidth - gap))}px`;
			element.style.top = `${Math.max(gap, above >= gap ? above : below)}px`;
		};
		position();
		const observer = new ResizeObserver(position);
		observer.observe(element);
		const focus = discard ? "[data-annotation-cancel]" : "textarea";
		element.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
		return () => observer.disconnect();
	}, [rect, discard]);
	useEffect(() => {
		function outside(event: PointerEvent) {
			if (!popup.current?.contains(event.target as Node)) close();
		}
		document.addEventListener("pointerdown", outside, true);
		return () => document.removeEventListener("pointerdown", outside, true);
	}, [close]);
	const cancel = () => (discard && !target.discard ? setDiscard(false) : close());
	const comment = text.trim();
	return (
		<div
			ref={popup}
			popover="manual"
			role="dialog"
			aria-label="Annotation"
			data-annotation-editor=""
			onKeyDown={(event) => {
				event.stopPropagation();
				if (event.nativeEvent.isComposing) return;
				if (event.key === "Escape") {
					event.preventDefault();
					cancel();
				}
				if (!discard && event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
					event.preventDefault();
					if (comment) save(comment);
				}
			}}
		>
			<strong>{discard ? "Discard annotation?" : note ? "Edit annotation" : "Add annotation"}</strong>
			<blockquote>{discard ? text : passage.quote}</blockquote>
			{!discard && (
				<TextArea
					rows={3}
					aria-label="Comment"
					placeholder="Write a comment…"
					// Focusing the editor cleared the browser selection. Keep Copy working before typing.
					onCopy={(event) => {
						if (note || text) return;
						event.clipboardData.setData("text/plain", passage.quote);
						event.preventDefault();
					}}
					value={text}
					onValueChange={setText}
				/>
			)}
			<div data-annotation-actions="">
				{note && !discard && (
					<Button hierarchy="tertiary" semantic="negative" onClick={() => setDiscard(true)}>
						Delete
					</Button>
				)}
				<Button data-annotation-cancel="" hierarchy="tertiary" onClick={cancel}>
					Cancel
				</Button>
				{discard ? (
					<Button semantic="negative" onClick={() => save(null)}>
						Discard
					</Button>
				) : (
					<Button disabled={!comment} onClick={() => save(comment)}>
						Save
					</Button>
				)}
			</div>
		</div>
	);
}
