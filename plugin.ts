import { bool, plugin } from "@earendil-works/pi-roam/v1";

export const addToChatPlugin = plugin("rolandk.quote");

export const toolbarFirst = addToChatPlugin.preference<boolean>("toolbar-first", {
	version: 1,
	schema: bool(),
	default: false,
});
