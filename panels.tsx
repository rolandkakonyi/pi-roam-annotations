import { Button, TextArea } from "@earendil-works/elanor-react";
import { type ReactNode, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Annotation } from "./annotations.ts";
import type { Target } from "./passages.ts";

type PopupProps = {
	rect: DOMRect;
	label: string;
	close: (reason?: "outside") => void;
	cancel?: () => void;
	focus: string;
	children: ReactNode;
};

function Popup({ rect, label, close, cancel = close, focus, children }: PopupProps) {
	const popup = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		const element = popup.current!;
		element.showPopover();
		// Phone keyboards can shrink or pan just the visual viewport, not the layout viewport.
		const viewport = window.visualViewport;
		const position = () => {
			const gap = 8;
			const top = (viewport?.offsetTop ?? 0) + gap;
			const leftEdge = (viewport?.offsetLeft ?? 0) + gap;
			const height = (viewport?.height ?? window.innerHeight) - gap * 2;
			const width = (viewport?.width ?? window.innerWidth) - gap * 2;
			element.style.maxHeight = `${height}px`;
			element.style.maxWidth = `${width}px`;
			const left = rect.left + (rect.width - element.offsetWidth) / 2;
			const above = rect.top - element.offsetHeight - gap;
			const y = above >= top ? above : rect.bottom + gap;
			element.style.left = `${Math.max(leftEdge, Math.min(left, leftEdge + width - element.offsetWidth))}px`;
			element.style.top = `${Math.max(top, Math.min(y, top + height - element.offsetHeight))}px`;
			// A long quote can push the focused field below the fold on a short screen.
			const field = element.querySelector("textarea:focus");
			if (field) {
				const bottom = field.getBoundingClientRect().bottom - element.getBoundingClientRect().bottom;
				if (bottom > 0) element.scrollTop += bottom + gap;
			}
		};
		position();
		const observer = new ResizeObserver(position);
		observer.observe(element);
		window.addEventListener("resize", position);
		viewport?.addEventListener("resize", position);
		viewport?.addEventListener("scroll", position);
		return () => {
			observer.disconnect();
			window.removeEventListener("resize", position);
			viewport?.removeEventListener("resize", position);
			viewport?.removeEventListener("scroll", position);
		};
	}, [rect, focus]);
	useLayoutEffect(() => popup.current?.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true }), [focus]);
	const dismiss = useEffectEvent(close);
	useEffect(() => {
		// A touch can turn into a scroll. Only a tap dismisses, and the first tap
		// on the transcript while typing is for putting the keyboard away.
		let outsideTap = false;
		function down(event: PointerEvent) {
			outsideTap = false;
			if (popup.current?.contains(event.target as Node)) return;
			if (event.pointerType !== "touch") return dismiss("outside");
			const typing = popup.current?.querySelector("textarea:focus");
			outsideTap = !(typing && event.target instanceof Element && event.target.closest("[data-transcript]"));
		}
		function click(event: MouseEvent) {
			if (outsideTap && !popup.current?.contains(event.target as Node)) dismiss("outside");
			outsideTap = false;
		}
		document.addEventListener("pointerdown", down, true);
		document.addEventListener("click", click, true);
		return () => {
			document.removeEventListener("pointerdown", down, true);
			document.removeEventListener("click", click, true);
		};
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
	close: PopupProps["close"];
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
	return (
		<Popup
			rect={target.rect}
			label="Annotation"
			close={close}
			cancel={cancel}
			focus={discard ? "[data-annotation-cancel]" : typing ? "textarea" : "button"}
		>
			<div
				data-annotation-editor=""
				onCopy={(event) => {
					if (!canUseActions || text || event.defaultPrevented || !document.getSelection()?.isCollapsed) return;
					event.clipboardData.setData("text/plain", passage);
					event.preventDefault();
				}}
			>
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
						{/* Bypass the composer's focus guard only when tapping the quote to dismiss the keyboard. */}
						<blockquote tabIndex={0} onMouseDown={(event) => event.stopPropagation()}>
							{discard ? text || saved?.comment || passage : passage}
						</blockquote>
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
	close: PopupProps["close"];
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
					<button type="button" onClick={() => close()}>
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
