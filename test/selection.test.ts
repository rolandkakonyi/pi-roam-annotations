import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	DESKTOP,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";

it("keeps editable passage annotations in the draft until one send", async (t) => {
	// The test server rejects plugin roots containing its own built-ins under node_modules.
	const plugin = await mkdtemp(join(tmpdir(), "add-to-chat-"));
	t.after(() => rm(plugin, { recursive: true, force: true }));
	for (const file of ["plugin.json", "plugin.ts", "web.tsx", "annotations.css", "annotations.ts", "passages.ts"])
		await cp(file, join(plugin, file));
	const page = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
	t.after(() => page.close(context));
	const store = await thingsStore(page.server.host, context);
	const provider = await testModelProvider(
		page.server,
		{
			workspace: store.pi,
			by: page.as,
			script: ["First passage.\n\nselected words"],
		},
		context,
	);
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
	const { browser } = page;
	await browser.type("[data-message]", "Answer");
	await browser.enter();
	await browser.wait('document.querySelector("[data-transcript-quote]")');
	await browser.type("[data-message]", "Draft");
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
	await select("[data-transcript-user]");
	assert.equal(await browser.text(editor), "");
	await select(paragraphs);
	await browser.settled(field);
	assert.deepEqual(await selectedText(), ["First passage."]);
	await browser.escape();
	await browser.wait(`!document.querySelector("${editor}")`);
	assert.deepEqual(await selectedText(), []);
	assert.equal(await browser.text("[data-message]"), "Draft");

	// Drag across just the second paragraph, including the click generated on release.
	const { x, y, width, height } = await browser.box(`${paragraphs}:last-of-type`);
	const at = { y: y + height / 2, button: "left", clickCount: 1 };
	await browser.call("Input.dispatchMouseEvent", { ...at, type: "mousePressed", x: x + 1, buttons: 1 });
	await browser.call("Input.dispatchMouseEvent", { ...at, type: "mouseMoved", x: x + width - 1, buttons: 1 });
	await browser.call("Input.dispatchMouseEvent", { ...at, type: "mouseReleased", x: x + width - 1 });
	await browser.settled(field);
	assert.equal(await browser.text(`${editor} blockquote`), "selected words");
	assert.equal(
		await browser.evaluate(`(() => {
		const clipboardData = new DataTransfer();
		document.activeElement.dispatchEvent(new ClipboardEvent("copy", {clipboardData, bubbles: true, cancelable: true}));
		return clipboardData.getData("text/plain");
	})()`),
		"selected words",
	);
	await browser.type(field, "Please explain this bit.");
	assert.deepEqual(await selectedText(), ["selected words"]);
	await browser.click(save);
	await browser.settled(edit);
	assert.deepEqual(await selectedText(), []);
	assert.equal(await browser.text(edit), "Please explain …");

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
	await browser.click(edit);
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
	await browser.wait(`document.querySelector("${edit}").textContent === "Revised"`);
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
	assert.equal(await browser.text(edit), "Remove me");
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
