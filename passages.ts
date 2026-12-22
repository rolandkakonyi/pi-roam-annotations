import type { Annotation, Passage } from "./annotations.ts";

const answer = "[data-transcript] [data-transcript-answer] [data-transcript-markdown]";
const highlightName = "rolandk-annotations";
const selectionName = "rolandk-annotation-selection";
export type Target = {
	passage: Passage;
	rect: DOMRect;
	range?: Range;
	note?: Annotation;
	discard?: boolean;
	missing?: boolean;
};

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
	// A committed entry's scroll anchor lets Pi load that row directly, even after a reload.
	const keys = body.closest<HTMLElement>("[data-row-key]")?.dataset;
	const row = keys?.scrollAnchor ?? keys?.rowKey;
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

function rowFor(scope: Element, row: string) {
	const key = CSS.escape(row);
	// Drafts made while streaming or before scroll anchors were used carry the render key.
	return scope.querySelector(`[data-row-key="${key}"], [data-row-key][data-scroll-anchor="${key}"]`);
}

function rangeFor(scope: Element, passage: Passage) {
	const body = rowFor(scope, passage.row)?.querySelector("[data-transcript-answer] [data-transcript-markdown]");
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
	return paint(selectionName, range, 1);
}

function paint(name: string, range: Range, priority: number) {
	const marks = CSS.highlights.get(name) ?? new Highlight();
	marks.priority = priority;
	marks.add(range);
	CSS.highlights.set(name, marks);
	return () => {
		marks.delete(range);
		if (!marks.size) CSS.highlights.delete(name);
	};
}

// Pi's list restoration protocol (pi:page): ask for an unmounted row and wait
// for the list to report its position. A missing entry never reports one.
function requestRow(scroller: HTMLElement, row: string) {
	return new Promise<void>((resolve) => {
		function finish() {
			observer.disconnect();
			clearTimeout(timeout);
			resolve();
		}
		const observer = new MutationObserver(finish);
		const timeout = setTimeout(finish, 1000);
		observer.observe(scroller, { attributeFilter: ["data-scroll-wanted-at"] });
		scroller.dataset.restoring = highlightName;
		scroller.dataset.scrollWanted = row;
	});
}

export async function jumpToPassage(scope: HTMLElement, note: Annotation, fallback: DOMRect): Promise<Target> {
	const missing = { passage: note, note, rect: fallback, missing: true };
	const scroller = scope.querySelector<HTMLElement>("[data-transcript-scroller]");
	if (!scroller || !scroller.clientHeight) return missing;
	// Only committed anchors have a direct lookup. Seeking a render key could load every earlier page.
	const seek = note.row.startsWith("entry:") && !rowFor(scroller, note.row);
	if (seek && (scroller.dataset.restoring !== undefined || scroller.dataset.scrollWanted !== undefined)) return missing;
	try {
		if (seek) await requestRow(scroller, note.row);
		const range = rangeFor(scroller, note);
		if (!range) return missing;
		const rect = range.getBoundingClientRect();
		if (!rect.height) return missing;
		const view = scroller.getBoundingClientRect();
		if (rect.top < view.top || rect.bottom > view.bottom) {
			scroller.scrollBy({ top: rect.top - view.top + (rect.height - view.height) / 2, behavior: "instant" });
		}
		if (CSS.highlights) setTimeout(paint("rolandk-annotation-jump", range, 2), 700);
		return { passage: note, note, range, rect: range.getBoundingClientRect() };
	} finally {
		if (seek && scroller.dataset.restoring === highlightName) {
			delete scroller.dataset.scrollWanted;
			delete scroller.dataset.restoring;
		}
	}
}

// CSS highlights leave the transcript DOM untouched. All open panes share the
// registry, so remove only the ranges belonging to this composer.
export function highlight(scope: HTMLElement, notes: Annotation[], open: (targets: Target[]) => void) {
	if (!notes.length || !CSS.highlights) return;
	const marks = CSS.highlights.get(highlightName) ?? new Highlight();
	CSS.highlights.set(highlightName, marks);
	const ranges = new Map<Annotation, Range>();
	function refresh() {
		for (const note of notes) {
			const previous = ranges.get(note);
			if (previous && !previous.collapsed && scope.contains(previous.commonAncestorContainer)) continue;
			if (previous) {
				marks.delete(previous);
				ranges.delete(note);
			}
			const range = rangeFor(scope, note);
			if (range) {
				ranges.set(note, range);
				marks.add(range);
			}
		}
	}
	function click(event: MouseEvent) {
		const body = event.target instanceof Element && event.target.closest(answer);
		if (!body || !document.getSelection()?.isCollapsed) return;
		const hits: Target[] = [];
		for (const note of notes) {
			const range = ranges.get(note);
			if (!range || !body.contains(range.commonAncestorContainer)) continue;
			const rect = [...range.getClientRects()].find(
				(r) =>
					event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom,
			);
			if (rect) hits.push({ passage: note, note, range, rect });
		}
		if (!hits.length) return;
		event.preventDefault();
		event.stopPropagation();
		open(hits);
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
