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
import {
	executeYukiTool,
	isOwnerChat,
	redactSecrets,
} from "../lib/yuki-tools.js";

test("catalog loads all 85 verified repositories", () => {
	const catalog = getCatalog();
	assert.equal(catalog.total_repositories, 85);
	assert.equal(catalog.repositories.length, 85);
});

test("Firestore value converter round-trips nested objects and arrays cleanly", () => {
	const sample = {
		chatId: "1899093247",
		count: 3,
		active: true,
		messages: [{ role: "user", text: "halo" }],
	};
	const converted = fromFsValue(toFsValue(sample));
	assert.deepEqual(converted, sample);
});

test("bot token validation, webhook secret, owner lock, and secret redaction stay strict", () => {
	assert.equal(
		isValidBotToken("123456789:AAH_valid_Token-1234567890abcdef"),
		true,
	);
	assert.equal(isValidBotToken("http://evil.local/foo"), false);
	assert.equal(verifyWebhookSecret("sec-123", "sec-123"), true);
	assert.equal(verifyWebhookSecret("sec-123", "wrong"), false);

	assert.equal(isOwnerChat("1899093247", "1899093247"), true);
	assert.equal(isOwnerChat("999999", "1899093247"), false);

	const scrubbed = redactSecrets(
		"Token ghp_abcdefghijklmnopqrstuvwxyz123456 and AIzaSyDummyKey1234567890abcd",
	);
	assert.equal(scrubbed.includes("ghp_"), false);
	assert.equal(scrubbed.includes("AIza"), false);
});

test("sanitizer strips accidental AI/robot/Jarvis claims and balances unclosed HTML tags", () => {
	const cleaned = sanitizeReplyForTelegram(
		"Sebagai AI, aku ini cuma bot Jarvis yang siap bantu **kamu** dan <b>Ant",
	);
	assert.equal(/sebagai\s+ai/i.test(cleaned), false);
	assert.equal(/jarvis/i.test(cleaned), false);
	assert.match(cleaned, /<b>kamu<\/b>/);
	assert.match(cleaned, /<b>Ant<\/b>$/);
});

test("Gemini 4 Hydrogen primary model executes multi-hop function calling preserving thoughtSignature", async () => {
	clearChatHistory("test-agent-1");
	const calls = [];
	const mockAiFetch = async (url, init) => {
		const payload = JSON.parse(init.body);
		calls.push({ url, payload });
		if (calls.length === 1) {
			assert.match(url, /models\/gemini-4-hydrogen:generateContent/);
			assert.equal(
				payload.generationConfig.thinkingConfig.thinkingLevel,
				"LOW",
			);
			assert.ok(payload.tools?.[0]?.functionDeclarations?.length >= 10);
			return {
				ok: true,
				status: 200,
				json: async () => ({
					candidates: [
						{
							content: {
								role: "model",
								parts: [
									{ thought: true, text: "Check stack first" },
									{
										functionCall: {
											name: "search_repo_stack",
											args: { query: "ffmpeg" },
										},
										thoughtSignature: "sig_abc_123",
									},
								],
							},
						},
					],
				}),
			};
		}
		// Verify thoughtSignature was preserved verbatim on hop 2
		const modelTurn = payload.contents.find(
			(c) =>
				c.role === "model" &&
				c.parts?.some((p) => p.thoughtSignature === "sig_abc_123"),
		);
		assert.ok(
			modelTurn,
			"must preserve Gemini 4 thoughtSignature across tool hops",
		);
		return {
			ok: true,
			status: 200,
			json: async () => ({
				candidates: [
					{
						content: {
							role: "model",
							parts: [
								{
									text: "Udah aku cek — paket FFmpeg siap dipakai langsung buat potong video dan render gratis!",
								},
							],
						},
					},
				],
			}),
		};
	};

	// Phrase that previously got hijacked by regex ("cek proyek...") now goes straight to LLM agent!
	const reply = await handleBotInput("cek repo ffmpeg dong yuki", {
		chatId: "1899093247",
		ownerTelegramId: "1899093247",
		geminiApiKey: "fake-key-for-unit-test",
		aiFetch: mockAiFetch,
		useCloudStore: false,
	});

	assert.equal(calls.length, 2);
	assert.match(reply.text, /FFmpeg/);
	assert.equal(reply.reply_markup, undefined);
});

test("model fallback seamlessly falls back to Flash when Gemini 4 Hydrogen returns 503", async () => {
	clearChatHistory("test-fallback-1");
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
		chatId: "test-fallback-1",
		geminiApiKey: "fake-key-for-unit-test",
		aiFetch: mockAiFetch,
		useCloudStore: false,
	});

	assert.equal(attempts, 2);
	assert.match(reply.text, /Lagi santai nih/);
	assert.equal(reply.reply_markup, undefined);
});

test("write action requires owner confirmation and blocks non-owner chats", async () => {
	clearChatHistory("test-confirm-owner");
	// Non-owner blocked
	const blocked = await executeYukiTool(
		"propose_write_action",
		{
			actionType: "create_repo",
			title: "Buat repo baru",
			target: "kasir-kopi",
			details: "POS gratis",
		},
		{ chatId: "777777", ownerTelegramId: "1899093247", useCloudStore: false },
	);
	assert.match(blocked.error, /Akses ditolak/);

	// Owner proposal via Gemini tool loop attaches clean 2-button confirm keyboard
	let hop = 0;
	const mockAiFetch = async () => {
		hop += 1;
		if (hop === 1) {
			return {
				ok: true,
				status: 200,
				json: async () => ({
					candidates: [
						{
							content: {
								role: "model",
								parts: [
									{
										functionCall: {
											name: "propose_write_action",
											args: {
												actionType: "create_repo",
												title: "Buat repo kasir-kopi",
												target: "kasir-kopi",
												details: "Aplikasi POS kafe Rp 0",
												recommendedModel: "Sonnet / Pro",
											},
										},
									},
								],
							},
						},
					],
				}),
			};
		}
		return {
			ok: true,
			status: 200,
			json: async () => ({
				candidates: [
					{
						content: {
							role: "model",
							parts: [
								{
									text: "Oke, aku siapin repo kasir-kopi (saran model: Sonnet / Pro). Gas aku eksekusi sekarang?",
								},
							],
						},
					},
				],
			}),
		};
	};

	const proposalReply = await handleBotInput("bikin repo kasir-kopi ya", {
		chatId: "1899093247",
		ownerTelegramId: "1899093247",
		geminiApiKey: "fake-key",
		aiFetch: mockAiFetch,
		useCloudStore: false,
	});
	assert.equal(proposalReply.reply_markup?.inline_keyboard?.[0]?.length, 2);
	assert.equal(
		proposalReply.reply_markup.inline_keyboard[0][0].callback_data,
		"confirm:yes",
	);

	// Cancel callback clears pending cleanly
	const cancelReply = await handleBotInput("confirm:no", {
		chatId: "1899093247",
		ownerTelegramId: "1899093247",
		useCloudStore: false,
	});
	assert.match(cancelReply.text, /dibatalkan/i);
});

test("runtime settings allow Gemini 4 Hydrogen and reject paid/unknown models", async () => {
	const okRes = await executeYukiTool(
		"update_yuki_settings",
		{ primaryModel: "gemini 4 hydrogen", thinkingLevel: "MEDIUM" },
		{
			chatId: "1899093247",
			ownerTelegramId: "1899093247",
			useCloudStore: false,
		},
	);
	assert.equal(okRes.updated, true);
	assert.equal(okRes.config.primaryModel, "gemini-4-hydrogen");
	assert.equal(okRes.config.thinkingLevel, "MEDIUM");

	const badRes = await executeYukiTool(
		"update_yuki_settings",
		{ primaryModel: "gemini-4-carbon-paid" },
		{
			chatId: "1899093247",
			ownerTelegramId: "1899093247",
			useCloudStore: false,
		},
	);
	assert.equal(badRes.updated, false);
	assert.match(badRes.error, /Rp 0/);
});

test("offline helpers, /status, /help (12 commands), and escapeHtml work cleanly", async () => {
	assert.equal(detectHeavyTask("halo yuki").isHeavy, false);
	assert.equal(
		detectHeavyTask("tolong refactor arsitektur database auth api").recommended,
		"thinking",
	);
	assert.equal(
		detectActionOrder("bikin proyek baru namanya kasir-kopi buat POS")
			.projectName,
		"kasir-kopi",
	);
	assert.equal(
		suggestModelForTask("rename file").tier,
		"Gemini 4 Hydrogen (Gratis)",
	);
	const help = await handleBotInput("/help", { useCloudStore: false });
	assert.equal(BOT_COMMANDS.length, 12);
	assert.match(help.text, /\/skills/);
	assert.match(help.text, /\/vercel/);
	const status = await handleBotInput("/status", { useCloudStore: false });
	assert.match(status.text, /gemini-4-hydrogen/);
	assert.equal(
		escapeHtml('<a href="x">&</a>'),
		"&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;",
	);
});
