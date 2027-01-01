import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Browser,
	DESKTOP,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";

async function chat(t: TestContext, script = ["First passage.\n\nselected words"], viewport = DESKTOP) {
	// The test server rejects plugin roots containing its own built-ins under node_modules.
	const plugin = await mkdtemp(join(tmpdir(), "add-to-chat-"));
	t.after(() => rm(plugin, { recursive: true, force: true }));
	for (const file of [
		"plugin.json",
		"plugin.ts",
		"server.ts",
		"web.tsx",
		"panels.tsx",
		"annotations.css",
		"annotations.ts",
		"passages.ts",
	])
		await cp(file, join(plugin, file));
	const page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport }, context);
	t.after(() => page.close(context));
	const store = await thingsStore(page.server.host, context);
	const provider = await testModelProvider(
		page.server,
		{
			workspace: store.pi,
			by: page.as,
			script,
		},
		context,
	);
	const { browser } = page;
	async function newSession() {
		const session = await store.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				workspace: store.pi,
				name: "Selection",
				input: { model: { provider, model: "faux-1", thinking: "off" }, location: null },
				by: { kind: "person", person: page.as.person },
			},
			context,
		);
		await page.open(`/w/${store.pi}/${session}?view=pi.transcript.session`);
		await browser.type("[data-message]", "Answer");
		if (viewport.phone) await browser.click("[data-composer-send]");
		else await browser.enter();
		await browser.wait('document.querySelector("[data-transcript-quote]")');
	}
	await newSession();

	const editor = "[data-annotation-editor]";
	const pill = "[data-annotation-pill]";
	const edit = `${pill} button:first-child`;
	const field = `${editor} textarea`;
	const save = `${editor} [data-annotation-actions] button:last-child`;
	const paragraphs = "[data-transcript-answer] p";
	const selectedText = () =>
		browser.evaluate(`Array.from(CSS.highlights.get("rolandk-annotation-selection") ?? [], String)`);
	async function select(selector: string) {
		await browser.evaluate(`new Promise(resolve => {
			document.addEventListener("selectionchange", () => resolve(true), { once: true });
			getSelection().selectAllChildren(document.querySelector("${selector}"));
		})`);
	}
	// Include the click Chrome generates on release, unlike selectAllChildren.
	async function drag(selector: string, distance?: number) {
		const { x, y, width, height } = await browser.box(selector);
		const at = { y: y + height / 2, button: "left", clickCount: 1 };
		const end = x + (distance ?? width - 1);
		await browser.call("Input.dispatchMouseEvent", { ...at, type: "mousePressed", x: x + 1, buttons: 1 });
		await browser.call("Input.dispatchMouseEvent", { ...at, type: "mouseMoved", x: end, buttons: 1 });
		await browser.call("Input.dispatchMouseEvent", { ...at, type: "mouseReleased", x: end });
	}
	async function tap(x: number, y: number) {
		await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
		await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	}
	async function clickPadding() {
		const popup = await browser.box("[data-annotation-popup]");
		for (const type of ["mousePressed", "mouseReleased"]) {
			await browser.call("Input.dispatchMouseEvent", {
				type,
				x: popup.x + 6,
				y: popup.y + 16,
				button: "left",
				clickCount: 1,
			});
		}
	}
	return { browser, editor, pill, edit, field, save, paragraphs, selectedText, select, drag, tap, clickPadding, newSession };
}

it("keeps editable passage annotations in the draft until one send", async (t) => {
	const { browser, editor, pill, edit, field, save, paragraphs, selectedText, select, drag } = await chat(t);
	await browser.type("[data-message]", "Draft");
	await select("[data-transcript-user]");
	assert.equal(await browser.text(editor), "");
	await select(paragraphs);
	await browser.settled(field);
	assert.deepEqual(await selectedText(), ["First passage."]);
	await browser.escape();
	await browser.wait(`!document.querySelector("${editor}")`);
	assert.deepEqual(await selectedText(), []);
	assert.equal(await browser.text("[data-message]"), "Draft");

	await drag(`${paragraphs}:last-of-type`);
	await browser.settled(field);
	assert.equal(await browser.text(`${editor} blockquote`), "selected words");
	await browser.type(field, "Please explain this bit.");
	assert.deepEqual(await selectedText(), ["selected words"]);
	await browser.click(save);
	await browser.settled(edit);
	assert.deepEqual(await selectedText(), []);
	const comment = `${edit} [data-annotation-comment]`;
	const excerpt = `${edit} q`;
	assert.equal(await browser.text(comment), "Please explain …");
	assert.equal(await browser.text(excerpt), "selected words");
	const lineOne = await browser.box(comment);
	const lineTwo = await browser.box(excerpt);
	assert.ok(lineTwo.y >= lineOne.y + lineOne.height, "the excerpt is below the comment");

	await select(paragraphs);
	await browser.type(field, "Another");
	await browser.enter();
	await browser.call("Input.insertText", { text: "comment" });
	await browser.click(save);
	await browser.wait(`document.querySelectorAll("${pill}").length === 2`);
	await browser.reload();
	await browser.wait('CSS.highlights.get("rolandk-annotations")?.size === 2');
	assert.equal(await browser.evaluate(`document.querySelectorAll("${pill}").length`), 2);
	assert.equal(await browser.evaluate('document.querySelectorAll("[data-transcript-user]").length'), 1);
	// The highlight should open the same editor as its pill, even after reloading.
	const { x: left, y: top, height: line } = await browser.box(`${paragraphs}:last-of-type`);
	for (const type of ["mousePressed", "mouseReleased"]) {
		await browser.call("Input.dispatchMouseEvent", {
			type,
			x: left + 10,
			y: top + line / 2,
			button: "left",
			clickCount: 1,
		});
	}
	await browser.settled(field);
	assert.equal(await browser.text(`${editor} blockquote`), "selected words");
	await browser.escape();
	await browser.click(excerpt);
	await browser.settled(field);
	assert.deepEqual(await selectedText(), ["selected words"]);
	assert.equal(await browser.evaluate(`document.querySelector("${field}").value`), "Please explain this bit.");
	await browser.evaluate(`document.querySelector("${field}").select()`);
	await browser.call("Input.insertText", { text: "Revised" });
	await browser.call("Input.dispatchKeyEvent", {
		type: "keyDown",
		key: "Enter",
		code: "Enter",
		modifiers: 4,
		windowsVirtualKeyCode: 13,
	});
	await browser.wait(`document.querySelector("${comment}").textContent === "Revised"`);
	assert.equal(await browser.text(excerpt), "selected words");
	await browser.click(edit);
	await browser.click("[data-annotation-actions] button:first-child");
	await browser.click("[data-annotation-cancel]");
	await browser.settled(field);
	assert.equal(await browser.evaluate(`document.querySelector("${field}").value`), "Revised");
	await browser.escape();
	assert.equal(await browser.evaluate(`document.querySelectorAll("${pill}").length`), 2);
	await browser.click("[data-composer-send]");
	await browser.wait('document.querySelectorAll("[data-transcript-quoted]").length === 2');
	assert.deepEqual(
		await browser.evaluate(
			`Array.from(document.querySelectorAll('[data-transcript-user]'), e => e.innerText.split('\\n\\n').slice(0, -1))`,
		),
		[["Answer"], ["Draft", "selected words", "Revised", "First passage.", "Another\ncomment"]],
	);
	await browser.wait(`!document.querySelector("${pill}") && !CSS.highlights.has("rolandk-annotations")`);

	// Discard the first annotation, then send another one without any other text.
	await browser.wait('document.querySelectorAll("[data-transcript-quote]").length === 2');
	await select(paragraphs);
	await browser.type(field, "Remove me");
	await browser.click(save);
	await browser.click(`${pill} button:last-child`);
	await browser.settled(save);
	assert.equal(await browser.text(save), "Discard");
	assert.equal(await browser.text(comment), "Remove me");
	await browser.click(save);
	await browser.wait(`!document.querySelector("${pill}") && !CSS.highlights.has("rolandk-annotations")`);
	await select(paragraphs);
	await browser.type(field, "On its own");
	await browser.click(save);
	await browser.click("[data-composer-send]");
	await browser.wait('document.querySelectorAll("[data-transcript-quoted]").length === 3');
	assert.deepEqual(
		await browser.evaluate(
			`Array.from(document.querySelectorAll('[data-transcript-user]')).at(-1).innerText.split('\\n\\n').slice(0, -1)`,
		),
		["First passage.", "On its own"],
	);
});

async function review(browser: Browser) {
	// Clicking the centre of the field can open a card instead.
	await browser.settled("[data-message]");
	await browser.evaluate('document.querySelector("[data-message]").focus()');
	for (const type of ["keyDown", "keyUp"]) {
		await browser.call("Input.dispatchKeyEvent", {
			type,
			key: "k",
			code: "KeyK",
			windowsVirtualKeyCode: 75,
			modifiers: process.platform === "darwin" ? 4 : 2,
		});
	}
	await browser.type("[data-command-menu] input", "Review annotations");
	await browser.click('[data-command-row="Review annotations"]');
	await browser.settled("[data-annotation-review]");
}

async function toggleToolbar(browser: Browser, enabled: boolean) {
	await browser.click("[data-account]");
	await browser.click('[data-me-section="preferences"]');
	const toggle = '[data-preference-group="Pi Roam Annotations"] [role=switch]';
	await browser.click(toggle);
	await browser.wait(`document.querySelector('${toggle}').getAttribute("aria-checked") === "${enabled}"`);
	await browser.escape();
	await browser.wait('!document.querySelector("[data-preferences]")');
}

const rows = "[data-annotation-row]";
const toolbar = "[data-annotation-toolbar]";
const action = (n: number) => `${toolbar} button:nth-child(${n})`;

it("applies the toolbar preference across sessions without a composer button", async (t) => {
	const { browser, paragraphs, field, select, newSession } = await chat(t, ["First reply", "Next reply"]);
	await select(paragraphs);
	await browser.settled(field);
	await browser.escape();
	assert.equal(await browser.evaluate('document.querySelector("[data-annotation-review-button]") === null'), true);
	assert.equal(await browser.evaluate('document.querySelector("[data-composer-below]")?.offsetHeight ?? 0'), 0);
	await toggleToolbar(browser, true);
	await newSession();
	await select(paragraphs);
	await browser.settled(toolbar);
	assert.equal(await browser.evaluate(`document.querySelector("${field}") === null`), true);
	await browser.escape();
	await toggleToolbar(browser, false);
	await select(paragraphs);
	await browser.settled(field);
});

it("copies the passage from editor controls without overriding native selections or edits", async (t) => {
	const { browser, editor, field, paragraphs, select, save, edit, clickPadding } = await chat(t);
	// Observe both the supplied text and whether the browser can still copy natively.
	const copy = () =>
		browser.evaluate(`(() => {
			const clipboardData = new DataTransfer();
			const event = new ClipboardEvent("copy", { clipboardData, bubbles: true, cancelable: true });
			document.activeElement.dispatchEvent(event);
			return [event.defaultPrevented, clipboardData.getData("text/plain")];
		})()`);
	const native = [false, ""];
	const passage = [true, "First passage."];
	await select(paragraphs);
	await browser.settled(field);
	assert.deepEqual(await copy(), passage);
	await browser.evaluate('document.querySelector("[data-annotation-cancel]").focus()');
	assert.deepEqual(await copy(), passage);
	await clickPadding();
	assert.deepEqual(await copy(), passage);

	await browser.type(field, "My comment");
	assert.deepEqual(await copy(), native);
	await browser.click(save);
	await browser.click(edit);
	await browser.settled(field);
	await browser.evaluate(`document.querySelector("${field}").select()`);
	await browser.call("Input.insertText", { text: "" });
	await browser.wait(`document.querySelector("${field}").value === ""`);
	assert.deepEqual(await copy(), native);
	await browser.escape();

	await toggleToolbar(browser, true);
	await select(`${paragraphs}:last-of-type`);
	await browser.settled(toolbar);
	assert.equal(await browser.evaluate("getSelection().toString()"), "selected words");
	assert.deepEqual(await copy(), native);
	await browser.evaluate("getSelection().removeAllRanges()");
	assert.deepEqual(await copy(), [true, "selected words"]);

	// The Copy button's recovery instructions must work even when the entire quote is selected.
	await browser.evaluate(
		'Object.defineProperty(navigator.clipboard, "writeText", { value: async () => { throw Error("blocked") } })',
	);
	await browser.click(action(2));
	await browser.settled(`${editor} [role=alert]`);
	const quote = `${editor} blockquote`;
	await browser.evaluate(`document.querySelector("${quote}").focus()`);
	await select(quote);
	for (const modifier of ["metaKey", "ctrlKey"]) {
		const allowed = await browser.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {
			key: "c", code: "KeyC", ${modifier}: true, bubbles: true, cancelable: true
		}))`);
		assert.equal(allowed, true);
	}
	assert.deepEqual(await copy(), native);
	await browser.evaluate("getSelection().modify('extend', 'backward', 'word')");
	assert.equal(await browser.evaluate("getSelection().toString().trim()"), "selected");
	assert.deepEqual(await copy(), native);
});

it("keeps a drag ending on a highlight separate from its unfinished edit", async (t) => {
	const { browser, paragraphs, field, save, edit, select, editor, drag } = await chat(t);
	await select(paragraphs);
	await browser.type(field, "Original");
	await browser.click(save);
	await browser.click(edit);
	await browser.settled(field);
	await browser.evaluate(`document.querySelector("${field}").select()`);
	await browser.call("Input.insertText", { text: "Unfinished revision" });
	await browser.click("[data-message]");

	await drag(paragraphs, 40);
	await browser.settled(field);
	assert.equal(await browser.evaluate(`document.querySelector("${field}").value`), "");
	const excerpt = await browser.text(`${editor} blockquote`);
	assert.ok(excerpt.length > 0 && excerpt.length < "First passage.".length && "First passage.".startsWith(excerpt));
	await browser.escape();
	await review(browser);
	assert.match(await browser.text(rows), /Unfinished revision/);
});

it("hits only the text of a multi-paragraph highlight", async (t) => {
	const { browser, select, field, save, edit, editor, paragraphs } = await chat(t, ["Intro.\n\nTiny.\n\nEnd."]);
	await select("[data-transcript-answer] [data-transcript-markdown]");
	await browser.type(field, "Whole reply");
	await browser.click(save);
	await browser.settled(edit);
	const { x, y, width, height } = await browser.box(`${paragraphs}:nth-of-type(2)`);
	async function click(offset: number) {
		for (const type of ["mousePressed", "mouseReleased"]) {
			await browser.call("Input.dispatchMouseEvent", {
				type,
				x: x + offset,
				y: y + height / 2,
				button: "left",
				clickCount: 1,
			});
		}
	}
	await click(width - 10);
	assert.equal(await browser.text(editor), "");
	await click(10);
	await browser.settled(field);
	assert.equal(await browser.evaluate(`document.querySelector("${field}").value`), "Whole reply");
});

it("keeps highlighted links and disclosure summaries interactive", async (t) => {
	const { browser, select, field, save, edit, editor } = await chat(t, [
		"See [the plan](https://example.org/).\n\n<details>\n<summary><strong>More info</strong></summary>\n\nDetails here\n\n</details>",
	]);
	const body = "[data-transcript-answer] [data-transcript-markdown]";
	await select(body);
	await browser.type(field, "Check these");
	await browser.click(save);
	await browser.settled(edit);
	assert.equal(
		await browser.evaluate('Array.from(CSS.highlights.get("rolandk-annotations"), String).join("")'),
		"See the plan.More info",
	);
	// Observe the link's own click without navigating out of the test.
	await browser.evaluate(`document.querySelector("${body} a").addEventListener("click", e => {
		e.preventDefault();
		e.stopPropagation();
		e.currentTarget.dataset.followed = "yes";
	})`);
	await browser.click(`${body} a`);
	assert.equal(await browser.evaluate(`document.querySelector("${body} a").dataset.followed`), "yes");
	await browser.click(`${body} summary strong`);
	assert.equal(await browser.evaluate(`document.querySelector("${body} details").open`), true);
	assert.equal(await browser.text(editor), "");
});

it("restores a highlight across collapsed details without quoting hidden text", async (t) => {
	const { browser, select, field, save, edit, editor, selectedText } = await chat(t, [
		"Intro.\n\n<details>\n<summary>More info</summary>\n\nHidden text\n\n</details>\n\nEnd.",
	]);
	await browser.settled("[data-transcript-answer] details:not([open])");
	await select("[data-transcript-answer] [data-transcript-markdown]");
	await browser.type(field, "Visible words");
	await browser.click(save);
	await browser.settled(edit);
	await browser.reload();
	await browser.settled("[data-transcript-answer] details:not([open])");
	await browser.click(edit);
	await browser.settled(field);
	assert.doesNotMatch(await browser.text(editor), /unavailable|Hidden text/);
	assert.equal(((await selectedText()) as string[]).join(""), "Intro.More infoEnd.");
	assert.equal(
		await browser.evaluate('Array.from(CSS.highlights.get("rolandk-annotations") ?? [], String).join("")'),
		"Intro.More infoEnd.",
	);
});

it("keeps Escape available after tabbing past the last editor action", async (t) => {
	const { browser, paragraphs, field, save, select, editor, edit, clickPadding } = await chat(t, [
		"One\nTwo\nThree\nFour\nFive\nSix\nSeven",
	]);
	await select(paragraphs);
	await browser.type(field, "Cancel this");
	await browser.evaluate(`document.querySelector("${save}").focus()`);
	async function tab(modifiers: number) {
		for (const type of ["keyDown", "keyUp"]) {
			await browser.call("Input.dispatchKeyEvent", {
				type,
				key: "Tab",
				code: "Tab",
				windowsVirtualKeyCode: 9,
				modifiers,
			});
		}
	}
	await tab(0);
	assert.equal(await browser.evaluate(`document.activeElement === document.querySelector("${action(1)}")`), true);
	await tab(8);
	assert.equal(await browser.evaluate(`document.activeElement === document.querySelector("${save}")`), true);
	await browser.escape();
	await browser.wait(`!document.querySelector("${editor}")`);
	await review(browser);
	assert.equal(await browser.text(rows), "");
	await browser.escape();
	assert.equal(await browser.evaluate('document.activeElement.matches("[data-message]")'), true);

	await select(paragraphs);
	await browser.type(field, "Keep this");
	await browser.click(save);
	await browser.click(edit);
	await browser.settled(field);
	await tab(8);
	assert.equal(
		await browser.evaluate(
			`document.activeElement === document.querySelector("${editor} blockquote") && document.activeElement.scrollHeight > document.activeElement.clientHeight`,
		),
		true,
	);
	// Clicking the dialog padding must not strand keyboard focus on the document.
	await clickPadding();
	await browser.escape();
	assert.equal(await browser.text(editor), "");
	assert.equal(await browser.evaluate(`document.activeElement.matches("${edit}")`), true);
});

it("dismisses the phone toolbar with one tap on another paragraph", async (t) => {
	const { browser, select, paragraphs, field, tap } = await chat(t, ["First passage.\n\nNext passage."], PHONE);
	await toggleToolbar(browser, true);
	await select(paragraphs);
	await browser.settled(toolbar);
	assert.equal(await browser.evaluate(`document.querySelector("${field}") === null`), true);
	const { x, y, height } = await browser.box(`${paragraphs}:last-of-type`);
	await tap(x + 12, y + height / 2);
	await browser.wait("getSelection().isCollapsed");
	assert.equal(await browser.text(toolbar), "");
});

it("resumes unfinished comments from a phone selection without a keyboard", async (t) => {
	const { browser, select, paragraphs, field, tap } = await chat(t, undefined, PHONE);
	await select(paragraphs);
	await browser.type(field, "Resume this");
	await browser.click("[data-message]");
	await browser.reload();
	await browser.settled(paragraphs);
	await select(`${paragraphs}:last-of-type`);
	const button = `${toolbar} button[aria-label="Review annotations"]`;
	await browser.settled(button);
	const { x, y, width, height } = await browser.box(button);
	await tap(x + width / 2, y + height / 2);
	await browser.click(`${rows} button`);
	await browser.settled(field);
	assert.equal(await browser.evaluate(`document.querySelector("${field}").value`), "Resume this");
});

it("keeps the phone editor visible through keyboard dismissal and transcript swipes", async (t) => {
	const text = "A long sentence to read. ".repeat(6).trim();
	const reply = Array.from({ length: 12 }, (_, i) => `Paragraph ${i}. ${text}`).join("\n\n");
	const { browser, select, paragraphs, editor, field, save, edit, tap } = await chat(t, [reply], PHONE);
	await select(`${paragraphs}:last-of-type`);
	await browser.settled(field);
	assert.equal(await browser.evaluate(`document.activeElement.matches("${field}")`), true);
	await browser.call("Input.insertText", { text: "On the phone" });

	// Headless Chrome has no software keyboard. Shrink the viewport, then dismiss it.
	await browser.size({ ...PHONE, height: 220 });
	await browser.settled(field);
	const box = await browser.box(field);
	assert.ok(box.y >= 0 && box.y + box.height <= 220, "comment remains above the keyboard");
	// With no transcript exposed, tapping the quote must still let the keyboard go.
	const quote = await browser.box(`${editor} blockquote`);
	await tap(quote.x + 30, quote.y + quote.height / 2);
	await browser.wait(`document.activeElement.matches("${editor} blockquote")`);
	await browser.size(PHONE);
	await browser.settled(save);
	await browser.click(field);
	assert.equal(await browser.evaluate(`document.activeElement.matches("${field}")`), true);
	await browser.size({ ...PHONE, height: 480 });
	await browser.settled(save);

	// Tap the transcript to put the keyboard away without closing the editor.
	await tap(125, 120);
	await browser.wait(`!document.activeElement.matches("${field}")`);
	await browser.size(PHONE);
	await browser.settled(field);
	assert.equal(await browser.evaluate(`document.activeElement.matches("${field}")`), false);
	const scroll = 'document.querySelector("[data-transcript-scroller]").scrollTop';
	const start = await browser.evaluate(scroll);
	await browser.swipe(125, 110, 125, 210);
	await browser.wait(`${scroll} < ${start}`);
	assert.equal(await browser.evaluate(`document.querySelector("${field}")?.value`), "On the phone");
	await browser.click(save);
	await browser.settled(edit);
	assert.equal(await browser.text(`${edit} [data-annotation-comment]`), "On the phone");
	await browser.click("[data-composer-send]");
	await browser.wait('document.querySelector("[data-transcript-quoted]")');
	assert.equal(await browser.text("[data-transcript-quoted]"), `Paragraph 11. ${text}`);
	assert.match(await browser.text("[data-transcript-user]:has([data-transcript-quoted])"), /On the phone/);
});

it("keeps unfinished edits out of sends and resumes them from review", async (t) => {
	const { browser, field, paragraphs, select, pill, save, edit } = await chat(t);
	await select(paragraphs);
	await browser.type(field, "Keep this unfinished");
	await browser.click("[data-message]");
	await browser.wait('!document.querySelector("[data-annotation-popup]")');
	assert.equal(await browser.text(pill), "");
	await browser.reload();
	await review(browser);
	assert.match(await browser.text(rows), /Keep this unfinished/);
	await browser.click(`${rows} button`);
	await browser.settled(field);
	const value = () => browser.evaluate(`document.querySelector("${field}").value`);
	assert.equal(await value(), "Keep this unfinished");
	await browser.click(save);
	await browser.click(edit);
	await browser.settled(field);
	await browser.evaluate(`document.querySelector("${field}").select()`);
	await browser.call("Input.insertText", { text: "Unsent revision" });
	await browser.click("[data-message]");
	await review(browser);
	const contents = await browser.text(rows);
	assert.match(contents, /Keep this unfinished/);
	assert.match(contents, /Unsent revision/);
	await browser.escape();
	await browser.click("[data-composer-send]");
	await browser.wait('document.querySelector("[data-transcript-quoted]")');
	const sent = await browser.evaluate(
		'Array.from(document.querySelectorAll("[data-transcript-user]"),e=>e.innerText).at(-1)',
	);
	assert.match(String(sent), /Keep this unfinished/);
	assert.doesNotMatch(String(sent), /Unsent revision/);
	await review(browser);
	await browser.click(`${rows} button`);
	await browser.settled(field);
	assert.equal(await value(), "Unsent revision");
	await browser.escape();
	await review(browser);
	assert.equal(await browser.text(rows), "");
});

it("starts quotes on a fresh line without adding leading or duplicate breaks", async (t) => {
	const { browser, paragraphs, select } = await chat(t);
	async function quote() {
		await select(paragraphs);
		await browser.click(action(3));
		return browser.text("[data-message]");
	}
	const block = "> First passage.\n\n";
	assert.equal(await quote(), block);
	assert.equal(await quote(), block + block);
	await browser.call("Input.insertText", { text: "My reply" });
	assert.equal(await quote(), block + block + "My reply\n" + block);
});

it("offers draft-only shortcuts and lets the reader choose overlapping notes", async (t) => {
	const { browser, field, paragraphs, select, pill } = await chat(t);
	await toggleToolbar(browser, true);
	await browser.reload();
	await browser.settled(paragraphs);
	await select(paragraphs);
	await browser.settled(toolbar);
	assert.deepEqual(
		await browser.evaluate(`Array.from(document.querySelectorAll("${toolbar} button"),b=>b.textContent)`),
		["Annotate", "Copy", "Quote", "Explain this", "Why?", "Agree"],
	);
	assert.equal(await browser.evaluate(`!!document.querySelector("${field}")`), false);
	await browser.click(action(1));
	await browser.settled(field);
	await browser.escape();
	// Capture only writes from the Copy button. Never touch the system clipboard.
	await browser.evaluate(
		'Object.defineProperty(navigator.clipboard,"writeText",{value:async text=>{window.copied=text}})',
	);
	await select(paragraphs);
	await browser.click(action(2));
	assert.equal(await browser.evaluate("window.copied"), "First passage.");
	await select(paragraphs);
	await browser.click(action(3));
	assert.match(await browser.text("[data-message]"), /> First passage\./);
	for (const n of [4, 5, 6]) {
		await select(paragraphs);
		await browser.click(action(n));
		await browser.wait(`document.querySelectorAll("${pill}").length===${n - 3}`);
	}
	assert.equal(await browser.evaluate('document.querySelectorAll("[data-transcript-user]").length'), 1);
	const { x, y, height } = await browser.box(paragraphs);
	for (const type of ["mousePressed", "mouseReleased"]) {
		await browser.call("Input.dispatchMouseEvent", {
			type,
			x: x + 12,
			y: y + height / 2,
			button: "left",
			clickCount: 1,
		});
	}
	await browser.settled(rows);
	assert.equal(await browser.evaluate(`document.querySelectorAll("${rows}").length`), 3);
	assert.match(await browser.text(rows), /using a subagent/);
	await browser.click(`${rows}:nth-child(2) button`);
	await browser.settled(field);
	assert.equal(await browser.evaluate(`document.querySelector("${field}").value`), "Why?");
	await browser.escape();
	await review(browser);
	await browser.click(`${rows}:nth-child(2) button:last-child`);
	await browser.click("[data-annotation-actions] button:last-child");
	await browser.wait(`document.querySelectorAll("${pill}").length===2`);
	assert.deepEqual(
		await browser.evaluate(
			`Array.from(document.querySelectorAll("${pill} button:first-child"),b=>b.title).map(t=>t.split(" ")[0])`,
		),
		["Explain", "Agree"],
	);
});

it("scrolls to loaded passages but opens unloaded quotes without restoring the transcript", async (t) => {
	const script = ["Only this passage.", ...Array.from({ length: 18 }, (_, i) => `Later reply ${i}.`)];
	const { browser, paragraphs, select, field, save, edit, selectedText } = await chat(t, script);
	for (let i = 1; i < script.length; i++) {
		await browser.type("[data-message]", `Turn ${i}`);
		await browser.enter();
		await browser.wait(`document.querySelectorAll("[data-transcript-quote]").length===${i + 1}`);
	}
	await browser.evaluate(`document.querySelector("${paragraphs}").scrollIntoView()`);
	await select(paragraphs);
	await browser.type(field, "Return here");
	await browser.click(save);
	await browser.settled(edit);
	const scrollToEnd = () => browser.evaluate('document.querySelector("[data-transcript-scroller]").scrollTop=1e6');
	await scrollToEnd();
	await browser.wait(`document.querySelector("${paragraphs}").getBoundingClientRect().bottom < 0`);
	const originalPage = await browser.evaluate("performance.timeOrigin");
	await browser.click(edit);
	await browser.settled(field);
	assert.deepEqual(await selectedText(), ["Only this passage."]);
	assert.equal(
		await browser.evaluate(`(() => {
			const rect = CSS.highlights.get("rolandk-annotation-selection").values().next().value.getBoundingClientRect();
			const view = document.querySelector("[data-transcript-scroller]").getBoundingClientRect();
			return rect.top >= view.top && rect.bottom <= view.bottom;
		})()`),
		true,
	);
	assert.equal(await browser.evaluate("performance.timeOrigin"), originalPage);
	await browser.escape();
	await scrollToEnd();

	// After reopening a long conversation, Pi initially renders just its last rows.
	await browser.reload();
	await browser.settled(edit);
	assert.doesNotMatch(await browser.text("[data-transcript]"), /Only this passage/);
	const reopenedPage = await browser.evaluate("performance.timeOrigin");
	await browser.click(edit);
	await browser.settled(field);
	assert.equal(await browser.text("[data-annotation-editor] blockquote"), "Only this passage.");
	assert.equal(await browser.evaluate(`document.querySelector("${field}").value`), "Return here");
	assert.doesNotMatch(await browser.text("[data-transcript]"), /Only this passage/);
	assert.equal(await browser.evaluate("performance.timeOrigin"), reopenedPage);
});
