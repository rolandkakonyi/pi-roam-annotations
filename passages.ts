import type { Annotation, Passage } from "./annotations.ts";

const answer = "[data-transcript] [data-transcript-answer] [data-transcript-markdown]";
const highlightName = "rolandk-annotations";
const selectionName = "rolandk-annotation-selection";
export type Target = {
	passage: Passage;
	rect: DOMRect;
	ranges?: Range[];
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
	// Prefer the committed entry's stable anchor when matching a rendered row.
	const keys = body.closest<HTMLElement>("[data-row-key]")?.dataset;
	const row = keys?.scrollAnchor ?? keys?.rowKey;
	const quote = selection.toString().trim();
	if (!row || !quote) return;
	const before = document.createRange();
	before.selectNodeContents(body);
	before.setEnd(range.startContainer, range.startOffset);
	const start = before.toString().length;
	const end = start + range.toString().length;
	return { passage: { row, start, end, quote }, rect: range.getBoundingClientRect(), ranges: [range.cloneRange()] };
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

// Count every text node for offsets, but only paint visible text. A single range
// across blocks also reports whole paragraph boxes, making empty space clickable.
function rangesFor(scope: Element, passage: Passage) {
	const body = rowFor(scope, passage.row)?.querySelector("[data-transcript-answer] [data-transcript-markdown]");
	if (!body) return;
	const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
	const ranges: Range[] = [];
	let offset = 0;
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const length = node.nodeValue?.length ?? 0;
		const start = Math.max(0, passage.start - offset);
		const end = Math.min(length, passage.end - offset);
		if (start < end && node.parentElement?.checkVisibility()) {
			// Pi wraps the last words of a paragraph in an inline span. Keep the
			// selection continuous across inline markup, but not across paragraphs.
			const previous = ranges.at(-1);
			if (previous && node.parentElement.closest("p")?.contains(previous.startContainer)) {
				previous.setEnd(node, end);
			} else {
				const range = document.createRange();
				range.setStart(node, start);
				range.setEnd(node, end);
				ranges.push(range);
			}
		}
		offset += length;
		if (offset >= passage.end) {
			// Don't highlight unrelated words if rendering changed after a reload.
			if (ranges.length && ranges.join("").replace(/\s/g, "") === passage.quote.replace(/\s/g, "")) return ranges;
			return;
		}
	}
}

// Focusing the textarea clears the native selection. Paint its exact range
// while editing, without taking the caret back from the comment.
export function highlightSelection(scope: HTMLElement, target: Target | undefined) {
	if (!target || target.discard || !CSS.highlights) return;
	const ranges = target.ranges ?? rangesFor(scope, target.passage);
	if (ranges) return paint(selectionName, ranges, 1);
}

function paint(name: string, ranges: Range[], priority: number) {
	const marks = CSS.highlights.get(name) ?? new Highlight();
	marks.priority = priority;
	for (const range of ranges) marks.add(range);
	CSS.highlights.set(name, marks);
	return () => {
		for (const range of ranges) marks.delete(range);
		if (!marks.size) CSS.highlights.delete(name);
	};
}

// Scroll only inside the current transcript. Pi owns loading and restoring older rows.
export function jumpToPassage(scope: HTMLElement, note: Annotation, fallback: DOMRect): Target {
	const missing = { passage: note, note, rect: fallback, missing: true };
	const scroller = scope.querySelector<HTMLElement>("[data-transcript-scroller]");
	if (!scroller?.clientHeight) return missing;
	const ranges = rangesFor(scroller, note);
	if (!ranges) return missing;
	const range = ranges[0]!.cloneRange();
	const last = ranges.at(-1)!;
	range.setEnd(last.endContainer, last.endOffset);
	const rect = range.getBoundingClientRect();
	if (!rect.height) return missing;
	const view = scroller.getBoundingClientRect();
	if (rect.top < view.top || rect.bottom > view.bottom) {
		scroller.scrollBy({ top: rect.top - view.top + (rect.height - view.height) / 2, behavior: "instant" });
	}
	if (CSS.highlights) setTimeout(paint("rolandk-annotation-jump", ranges, 2), 700);
	return { passage: note, note, ranges, rect: range.getBoundingClientRect() };
}

// CSS highlights leave the transcript DOM untouched. All open panes share the
// registry, so remove only the ranges belonging to this composer.
export function highlight(scope: HTMLElement, notes: Annotation[], open: (targets: Target[]) => void) {
	if (!notes.length || !CSS.highlights) return;
	const marks = CSS.highlights.get(highlightName) ?? new Highlight();
	CSS.highlights.set(highlightName, marks);
	const byNote = new Map<Annotation, Range[]>();
	function refresh(changes: MutationRecord[] = []) {
		const visibilityChanged = changes.some((change) => change.attributeName === "open");
		for (const note of notes) {
			const previous = byNote.get(note);
			if (!visibilityChanged && previous?.every((range) => !range.collapsed && scope.contains(range.startContainer)))
				continue;
			if (previous) {
				for (const range of previous) marks.delete(range);
				byNote.delete(note);
			}
			const ranges = rangesFor(scope, note);
			if (ranges) {
				byNote.set(note, ranges);
				for (const range of ranges) marks.add(range);
			}
		}
	}
	function click(event: MouseEvent) {
		const body = event.target instanceof Element && event.target.closest(answer);
		if (!body || !document.getSelection()?.isCollapsed) return;
		if (event.target instanceof Element && event.target.closest("a[href], summary, button")) return;
		const hits: Target[] = [];
		for (const note of notes) {
			const ranges = byNote.get(note);
			if (!ranges || !body.contains(ranges[0]!.startContainer)) continue;
			for (const range of ranges) {
				const rect = [...range.getClientRects()].find(
					(r) =>
						event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom,
				);
				if (rect) {
					hits.push({ passage: note, note, ranges, rect });
					break;
				}
			}
		}
		if (!hits.length) return;
		event.preventDefault();
		event.stopPropagation();
		open(hits);
	}
	refresh();
	// The draft can load before its transcript, or before an older row is paged in.
	const observer = new MutationObserver(refresh);
	observer.observe(scope, { childList: true, subtree: true, attributeFilter: ["open"] });
	scope.addEventListener("click", click, true);
	return () => {
		observer.disconnect();
		scope.removeEventListener("click", click, true);
		for (const ranges of byNote.values()) for (const range of ranges) marks.delete(range);
		if (!marks.size) CSS.highlights.delete(highlightName);
	};
}
