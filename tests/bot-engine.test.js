import assert from "node:assert/strict";
import test from "node:test";
import {
	BOT_COMMANDS,
	escapeHtml,
	getCatalog,
	handleBotInput,
	isValidBotToken,
	verifyWebhookSecret,
} from "../lib/bot-engine.js";

test("catalog loads all 85 verified repositories", () => {
	const catalog = getCatalog();
	assert.equal(catalog.total_repositories, 85);
	assert.equal(catalog.repositories.length, 85);
});

test("bot token validation blocks malformed and SSRF strings", () => {
	assert.equal(
		isValidBotToken("123456789:AAH_valid_Token-1234567890abcdef"),
		true,
	);
	assert.equal(isValidBotToken("http://evil.local/foo"), false);
	assert.equal(isValidBotToken("12345:../secret"), false);
	assert.equal(isValidBotToken(""), false);
});

test("webhook secret verification uses strict constant-time equality", () => {
	assert.equal(verifyWebhookSecret("", ""), true);
	assert.equal(verifyWebhookSecret("my-super-secret", "my-super-secret"), true);
	assert.equal(verifyWebhookSecret("my-super-secret", "wrong-secret"), false);
	assert.equal(verifyWebhookSecret("my-super-secret", ""), false);
});

test("/start returns welcome message with inline keyboard", () => {
	const reply = handleBotInput("/start", { mode: "simulator" });
	assert.equal(reply.parse_mode, "HTML");
	assert.match(reply.text, /85 repositori terverifikasi/);
	assert.ok(Array.isArray(reply.reply_markup?.inline_keyboard));
	assert.equal(reply.reply_markup.inline_keyboard.length, 4);
});

test("pillar commands and callback queries return matching repositories", () => {
	const videoCmd = handleBotInput("/video");
	assert.match(videoCmd.text, /Video Editing/);
	assert.match(videoCmd.text, /yt-dlp\/yt-dlp/);

	const videoCb = handleBotInput("pillar:video");
	assert.equal(videoCb.text, videoCmd.text);

	const sweCmd = handleBotInput("/swe");
	assert.match(sweCmd.text, /obra\/superpowers/);
});

test("/search and free-text search find verified repos safely", () => {
	const found = handleBotInput("/search hyperframes");
	assert.match(found.text, /heygen-com\/hyperframes/);

	const freeText = handleBotInput("bang-motion");
	assert.match(freeText.text, /bangtutorial\/bang-motion/);

	const xssAttempt = handleBotInput("/search <script>alert(1)</script>");
	assert.ok(!xssAttempt.text.includes("<script>"));
	assert.ok(xssAttempt.text.includes("&lt;script&gt;"));
});

test("/help lists all registered commands and escapeHtml escapes special chars", () => {
	const help = handleBotInput("/help");
	assert.equal(BOT_COMMANDS.length, 12);
	assert.match(help.text, /\/bootstrap/);
	assert.equal(
		escapeHtml('<a href="x">&</a>'),
		"&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;",
	);
});
