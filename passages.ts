import type { Annotation, Passage } from "./annotations.ts";

const answer = "[data-transcript] [data-transcript-answer] [data-transcript-markdown]";
const highlightName = "rolandk-annotations";
const selectionName = "rolandk-annotation-selection";
export type Target = { passage: Passage; rect: DOMRect; range?: Range; note?: Annotation; discard?: boolean };

// Native selection supplies the readable text (including paragraph breaks). Range
// offsets refer to the underlying text nodes so repeated phrases stay distinct.
function selected(scope: Element): Target | undefined {
	const selection = document.getSelection();
	if (!selection || selection.rangeCount !== 1 || selection.isCollapsed) return;
	const range = selection.getRangeAt(0);
	const common = range.commonAncestorContainer;
	const element = common instanceof Element ? common : common.parentElement;
	const body = element?.closest(answer);
	if (!body || body.closest("[data-attach-drop]") !== scope) return;
	const row = body.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey;
	const quote = selection.toString().trim();
	if (!row || !quote) return;
	const before = document.createRange();
	before.selectNodeContents(body);
	before.setEnd(range.startContainer, range.startOffset);
	const start = before.toString().length;
	const end = start + range.toString().length;
	return { passage: { row, start, end, quote }, rect: range.getBoundingClientRect(), range: range.cloneRange() };
}

export function watchSelection(scope: Element, open: (target: Target) => void) {
	const controller = new AbortController();
	const capture = { signal: controller.signal, capture: true };
	let selecting = false;
	function update() {
		const target = selected(scope);
		if (target) open(target);
	}
	function finish() {
		if (!selecting) return;
		selecting = false;
		update();
	}
	scope.addEventListener(
		"pointerdown",
		(event) => {
			selecting = event.target instanceof Element && !!event.target.closest(answer);
		},
		capture,
	);
	document.addEventListener("pointerup", finish, capture);
	document.addEventListener("pointercancel", finish, capture);
	document.addEventListener(
		"selectionchange",
		(event) => {
			if (!selecting && event.target === document) update();
		},
		{ signal: controller.signal },
	);
	return () => controller.abort();
}

function rangeFor(scope: Element, passage: Passage) {
	const body = scope.querySelector(`[data-row-key="${CSS.escape(passage.row)}"] [data-transcript-markdown]`);
	if (!body) return;
	const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
	const range = document.createRange();
	let offset = 0;
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const next = offset + (node.nodeValue?.length ?? 0);
		if (offset <= passage.start && next > passage.start) range.setStart(node, passage.start - offset);
		if (next >= passage.end) {
			range.setEnd(node, passage.end - offset);
			// Don't highlight unrelated words if rendering changed after a reload.
			if (range.toString().replace(/\s/g, "") === passage.quote.replace(/\s/g, "")) return range;
			return;
		}
		offset = next;
	}
}

// Focusing the textarea clears the native selection. Paint its exact range
// while editing, without taking the caret back from the comment.
export function highlightSelection(scope: HTMLElement, target: Target | undefined) {
	if (!target || target.discard || !CSS.highlights) return;
	const range = target.range ?? rangeFor(scope, target.passage);
	if (!range) return;
	const selection = CSS.highlights.get(selectionName) ?? new Highlight();
	selection.priority = 1;
	selection.add(range);
	CSS.highlights.set(selectionName, selection);
	return () => {
		selection.delete(range);
		if (!selection.size) CSS.highlights.delete(selectionName);
	};
}

// CSS highlights leave the transcript DOM untouched. All open panes share the
// registry, so remove only the ranges belonging to this composer.
export function highlight(scope: HTMLElement, notes: Annotation[], open: (target: Target) => void) {
	if (!notes.length || !CSS.highlights) return;
	const marks = CSS.highlights.get(highlightName) ?? new Highlight();
	CSS.highlights.set(highlightName, marks);
	const ranges = new Map<Annotation, Range>();
	function refresh() {
		for (const note of notes) {
			const previous = ranges.get(note);
			if (previous && !previous.collapsed && scope.contains(previous.commonAncestorContainer)) continue;
			if (previous) marks.delete(previous);
			const range = rangeFor(scope, note);
			if (range) {
				ranges.set(note, range);
				marks.add(range);
			}
		}
	}
	function click(event: MouseEvent) {
		if (!(event.target instanceof Element) || !event.target.closest(answer) || !document.getSelection()?.isCollapsed)
			return;
		for (const [note, range] of ranges) {
			const rect = [...range.getClientRects()].find(
				(r) =>
					event.clientX >= r.left &&
					event.clientX <= r.right &&
					event.clientY >= r.top &&
					event.clientY <= r.bottom,
			);
			if (!rect) continue;
			event.preventDefault();
			event.stopPropagation();
			open({ passage: note, note, rect });
			return;
		}
	}
	refresh();
	// The draft can load before its transcript, or before an older row is paged in.
	const observer = new MutationObserver(refresh);
	observer.observe(scope, { childList: true, subtree: true });
	scope.addEventListener("click", click, true);
	return () => {
		observer.disconnect();
		scope.removeEventListener("click", click, true);
		for (const range of ranges.values()) marks.delete(range);
		if (!marks.size) CSS.highlights.delete(highlightName);
	};
}
