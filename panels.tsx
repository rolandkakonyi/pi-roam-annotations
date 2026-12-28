import { Button, TextArea } from "@earendil-works/elanor-react";
import {
	type ClipboardEvent as ReactClipboardEvent,
	type KeyboardEvent as ReactKeyboardEvent,
	type ReactNode,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import type { Annotation } from "./annotations.ts";
import type { Target } from "./passages.ts";

type PopupProps = {
	rect: DOMRect;
	label: string;
	close: () => void;
	cancel?: () => void;
	focus: string;
	children: ReactNode;
};

function Popup({ rect, label, close, cancel = close, focus, children }: PopupProps) {
	const popup = useRef<HTMLDivElement>(null);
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
		window.addEventListener("resize", position);
		return () => {
			observer.disconnect();
			window.removeEventListener("resize", position);
		};
	}, [rect, focus]);
	useLayoutEffect(() => popup.current?.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true }), [focus]);
	const dismiss = useEffectEvent(close);
	useEffect(() => {
		function outside(event: PointerEvent) {
			if (!popup.current?.contains(event.target as Node)) dismiss();
		}
		document.addEventListener("pointerdown", outside, true);
		return () => document.removeEventListener("pointerdown", outside, true);
	}, []);
	return createPortal(
		<div
			ref={popup}
			data-annotation-popup=""
			popover="manual"
			role="dialog"
			aria-label={label}
			onKeyDown={(event) => {
				event.stopPropagation();
				if (event.nativeEvent.isComposing) return;
				if (event.key === "Escape") {
					event.preventDefault();
					cancel();
				} else if (event.key === "Tab") {
					const controls = event.currentTarget.querySelectorAll<HTMLElement>(
						"button:enabled, textarea:enabled, input:enabled, blockquote[tabindex]",
					);
					const first = controls[0];
					const last = controls[controls.length - 1];
					if (event.target === (event.shiftKey ? first : last)) {
						event.preventDefault();
						(event.shiftKey ? last : first)?.focus();
					}
				}
			}}
		>
			{children}
		</div>,
		document.body,
	);
}

type EditorProps = {
	target: Target;
	saved?: Annotation;
	work?: Annotation;
	toolbar: boolean;
	update: (comment: string) => void;
	finish: (comment?: string | null) => void;
	close: () => void;
	quote: () => void;
};

const explanation = "Explain this using a subagent. If subagents are unavailable, explain it yourself.";

export function Editor({ target, saved, work, toolbar, update, finish, close, quote }: EditorProps) {
	const [discard, setDiscard] = useState(target.discard ?? false);
	const [typing, setTyping] = useState(!toolbar || !!target.note || !!work);
	const [copyFailed, setCopyFailed] = useState(false);
	const text = work?.comment ?? saved?.comment ?? "";
	const comment = text.trim();
	const passage = target.passage.quote;
	// A toolbar button, unlike the textarea, leaves the native selection behind.
	useLayoutEffect(() => {
		if (typing) return;
		return () => {
			const selection = document.getSelection();
			if (selection?.toString().trim() === passage) selection.removeAllRanges();
		};
	}, [typing, passage]);
	function cancel() {
		if (!discard) finish();
		else if (target.discard) close();
		else setDiscard(false);
	}
	async function copy() {
		try {
			await navigator.clipboard.writeText(passage);
			close();
		} catch {
			setCopyFailed(true);
		}
	}
	const canUseActions = !target.note && !discard;
	// Before a comment is written, Ctrl/Cmd+C copies the selected passage from
	// the toolbar button, the editor or the blockquote, including on layouts
	// where the browser's native copy would target a button or an empty field.
	const copiesPassage = !saved && !text;
	function selectionIsPassage() {
		const selected = document.getSelection()?.toString().trim();
		return !selected || selected === passage.trim();
	}
	function copyPassage(event: ReactClipboardEvent<HTMLElement>) {
		if (!copiesPassage || event.defaultPrevented || !selectionIsPassage()) return;
		event.clipboardData.setData("text/plain", passage);
		event.preventDefault();
	}
	function copyShortcut(event: ReactKeyboardEvent<HTMLElement>) {
		if (!copiesPassage || event.defaultPrevented || event.nativeEvent.isComposing) return;
		if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
		const key = event.key.toLowerCase();
		if (event.code !== "KeyC" && key !== "c" && key !== "с") return;
		if (!selectionIsPassage()) return;
		event.preventDefault();
		void copy();
	}
	return (
		<Popup
			rect={target.rect}
			label="Annotation"
			close={close}
			cancel={cancel}
			focus={discard ? "[data-annotation-cancel]" : typing ? "textarea" : "button"}
		>
			<div data-annotation-editor="" onCopy={copyPassage} onKeyDown={copyShortcut}>
				{canUseActions && (
					<div data-annotation-toolbar="" role="group" aria-label="Passage actions">
						<button
							type="button"
							aria-pressed={typing}
							onClick={(e) => {
								setTyping(true);
								e.currentTarget.closest("[data-annotation-editor]")?.querySelector("textarea")?.focus();
							}}
						>
							Annotate
						</button>
						<button type="button" onClick={copy}>
							Copy
						</button>
						<button type="button" onClick={quote}>
							Quote
						</button>
						<button type="button" disabled={!!text} title={explanation} onClick={() => finish(explanation)}>
							Explain this
						</button>
						<button type="button" disabled={!!text} onClick={() => finish("Why?")}>
							Why?
						</button>
						<button type="button" disabled={!!text} onClick={() => finish("Agree")}>
							Agree
						</button>
					</div>
				)}
				{copyFailed && <p role="alert">Clipboard blocked. Select the quote below and copy it manually.</p>}
				{(typing || copyFailed) && (
					<>
						{discard ? (
							<strong>
								{saved && work ? "Discard the saved comment and unfinished edit?" : "Discard annotation?"}
							</strong>
						) : (
							target.note && <strong>{saved ? "Edit annotation" : "Resume annotation"}</strong>
						)}
						{target.missing && <p role="status">Original passage unavailable. Showing the saved quote.</p>}
						<blockquote tabIndex={0}>{discard ? text || saved?.comment || passage : passage}</blockquote>
					</>
				)}
				{typing && (
					<>
						{!discard && (
							<TextArea
								rows={3}
								aria-label="Comment"
								placeholder="Write a comment…"
								onKeyDown={(event) => {
									if (!event.nativeEvent.isComposing && event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
										event.preventDefault();
										if (comment) finish(comment);
									}
								}}
								value={text}
								onValueChange={update}
							/>
						)}
						<div data-annotation-actions="">
							{saved && !discard && (
								<Button hierarchy="tertiary" semantic="negative" onClick={() => setDiscard(true)}>
									Delete
								</Button>
							)}
							<Button data-annotation-cancel="" hierarchy="tertiary" onClick={cancel}>
								Cancel
							</Button>
							{discard ? (
								<Button semantic="negative" onClick={() => finish(null)}>
									Discard
								</Button>
							) : (
								<Button disabled={!comment} onClick={() => finish(comment)}>
									Save
								</Button>
							)}
						</div>
					</>
				)}
			</div>
		</Popup>
	);
}

type ReviewProps = {
	rect: DOMRect;
	notes: Annotation[];
	pending: Annotation[];
	choices?: Target[];
	toolbar: boolean;
	setToolbar: (value: boolean) => void;
	choose: (target: Target) => void;
	open: (note: Annotation, rect: DOMRect, discard?: boolean) => void;
	close: () => void;
};

export function Review({ rect, notes, pending, choices, toolbar, setToolbar, choose, open, close }: ReviewProps) {
	const label = choices ? "Choose an annotation" : "Review annotations";
	const rows = choices
		? choices.map((c) => c.note!)
		: [...notes, ...pending.filter((p) => !notes.some((n) => n.id === p.id))];
	return (
		<Popup label={label} rect={rect} close={close} focus="button">
			<div data-annotation-review="">
				<header>
					<strong>{label}</strong>
					<button type="button" onClick={close}>
						Close
					</button>
				</header>
				{!rows.length && <p>Select text in an agent reply to add your first annotation.</p>}
				<div data-annotation-rows="">
					{rows.map((note, index) => {
						const work = pending.find((p) => p.id === note.id);
						const saved = notes.find((n) => n.id === note.id);
						return (
							<div data-annotation-row="" key={note.id}>
								<button
									type="button"
									onClick={() => (choices ? choose(choices[index]!) : open(note, rect))}
									title="Go to passage and edit"
								>
									<blockquote>{note.quote}</blockquote>
									{saved && <span>{saved.comment}</span>}
									{work && (
										<>
											<small>Unfinished · not sent</small>
											<span>{work.comment || "(empty)"}</span>
										</>
									)}
								</button>
								{!choices && (
									<button type="button" aria-label="Discard annotation" onClick={() => open(note, rect, true)}>
										Delete
									</button>
								)}
							</div>
						);
					})}
				</div>
				{!choices && (
					<label>
						<input type="checkbox" checked={toolbar} onChange={(e) => setToolbar(e.target.checked)} />
						Show toolbar before opening the editor
					</label>
				)}
			</div>
		</Popup>
	);
}
