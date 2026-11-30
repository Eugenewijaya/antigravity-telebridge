import assert from "node:assert/strict";
import test from "node:test";
import {
	BOT_COMMANDS,
	escapeHtml,
	getCatalog,
	handleBotInput,
	isValidBotToken,
	suggestModelForTask,
	verifyWebhookSecret,
} from "../lib/bot-engine.js";
import { fromFsValue, toFsValue } from "../lib/firestore.js";
import {
	clearChatHistory,
	detectActionOrder,
	detectHeavyTask,
	sanitizeReplyForTelegram,
} from "../lib/yuki-ai.js";

test("catalog loads all 85 verified repositories", () => {
	const catalog = getCatalog();
	assert.equal(catalog.total_repositories, 85);
	assert.equal(catalog.repositories.length, 85);
});

test("Firestore value converter round-trips nested objects and arrays cleanly", () => {
	const sample = {
		chatId: "12345",
		count: 3,
		active: true,
		messages: [{ role: "user", text: "halo" }],
	};
	const converted = fromFsValue(toFsValue(sample));
	assert.deepEqual(converted, sample);
});

test("bot token validation and webhook secret checks stay strict", () => {
	assert.equal(
		isValidBotToken("123456789:AAH_valid_Token-1234567890abcdef"),
		true,
	);
	assert.equal(isValidBotToken("http://evil.local/foo"), false);
	assert.equal(verifyWebhookSecret("sec-123", "sec-123"), true);
	assert.equal(verifyWebhookSecret("sec-123", "wrong"), false);
});

test("sanitizer strips accidental AI/robot/Jarvis self-claims", () => {
	const cleaned = sanitizeReplyForTelegram(
		"Sebagai AI, aku ini cuma bot Jarvis yang siap bantu **kamu**!",
	);
	assert.equal(/sebagai\s+ai/i.test(cleaned), false);
	assert.equal(/jarvis/i.test(cleaned), false);
	assert.match(cleaned, /<b>kamu<\/b>/);
});

test("Flash conversational AI handles casual chat with fallback cleanly", async () => {
	clearChatHistory("test-chat-1");
	let attempts = 0;
	const mockAiFetch = async () => {
		attempts += 1;
		if (attempts === 1) {
			return { ok: false, status: 503, json: async () => ({}) };
		}
		return {
			ok: true,
			status: 200,
			json: async () => ({
				candidates: [
					{
						content: {
							parts: [
								{ text: "Halo! Lagi santai nih, ada yang mau diberesin?" },
							],
						},
					},
				],
			}),
		};
	};

	const reply = await handleBotInput("lagi ngapain yuki?", {
		chatId: "test-chat-1",
		geminiApiKey: "fake-key-for-unit-test",
		aiFetch: mockAiFetch,
		useCloudStore: false,
	});

	assert.equal(attempts, 2);
	assert.match(reply.text, /Lagi santai nih/);
	assert.equal(reply.reply_markup, undefined);
});

test("new project request detects order and offers model choice buttons", async () => {
	const parsed = detectActionOrder(
		"bikin proyek baru namanya kasir-kopi buat aplikasi POS kafe gratis",
	);
	assert.equal(parsed.type, "new_project");
	assert.equal(parsed.projectName, "kasir-kopi");

	const reply = await handleBotInput(
		"bikin proyek baru namanya kasir-kopi buat aplikasi POS kafe gratis",
		{ useCloudStore: false, geminiApiKey: "" },
	);
	assert.match(reply.text, /kasir-kopi/);
	assert.match(reply.text, /antrean Antigravity/);
	assert.ok(reply.reply_markup?.inline_keyboard?.length === 2);
});

test("heavy execution requests proactively offer model switch buttons", async () => {
	clearChatHistory("test-chat-2");
	assert.equal(detectHeavyTask("halo yuki").isHeavy, false);
	assert.equal(
		detectHeavyTask("tolong refactor arsitektur database auth api").recommended,
		"thinking",
	);

	const mockAiFetch = async () => ({
		ok: true,
		status: 200,
		json: async () => ({
			candidates: [
				{
					content: {
						parts: [
							{
								text: "Oke, itu lumayan dalem sih karena nyentuh struktur auth dan database.",
							},
						],
					},
				},
			],
		}),
	});

	const heavyReply = await handleBotInput(
		"tolong refactor arsitektur database auth di backend",
		{
			chatId: "test-chat-2",
			geminiApiKey: "fake-key-for-unit-test",
			aiFetch: mockAiFetch,
			useCloudStore: false,
		},
	);

	assert.match(heavyReply.text, /Opus \/ Pro Thinking/);
	assert.ok(heavyReply.reply_markup?.inline_keyboard?.length === 2);

	const switchPro = await handleBotInput("switch:pro");
	assert.match(switchPro.text, /Sonnet \/ Pro/);
});

test("/help lists all 12 commands including /orders and escapeHtml works", async () => {
	assert.equal(suggestModelForTask("rename file").tier, "Flash / Flash Lite");
	const help = await handleBotInput("/help");
	assert.equal(BOT_COMMANDS.length, 12);
	assert.match(help.text, /\/orders/);
	assert.equal(
		escapeHtml('<a href="x">&</a>'),
		"&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;",
	);
});
