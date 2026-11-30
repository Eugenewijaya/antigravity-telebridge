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
import { clearChatHistory, detectHeavyTask } from "../lib/yuki-ai.js";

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

test("Flash conversational AI handles casual chat with fallback & strips jarvis", async () => {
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
								{
									text: "Halo juga! Lagi santai nih, mau bahas proyek apa hari ini? (bukan Jarvis kok)",
								},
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
	});

	assert.equal(attempts, 2);
	assert.match(reply.text, /Lagi santai nih/);
	assert.equal(/j\.?a\.?r\.?v\.?i\.?s/i.test(reply.text), false);
	assert.equal(reply.reply_markup, undefined);
});

test("heavy execution requests via Flash proactively offer model switch buttons", async () => {
	clearChatHistory("test-chat-2");
	assert.equal(detectHeavyTask("halo yuki lagi apa").isHeavy, false);
	assert.equal(
		detectHeavyTask("tolong refactor arsitektur database auth api").isHeavy,
		true,
	);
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
								text: "Oke, itu lumayan dalem nih karena nyentuh struktur auth dan database!",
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
		},
	);

	assert.match(heavyReply.text, /Flash/);
	assert.match(heavyReply.text, /Opus \/ Pro Thinking/);
	assert.ok(heavyReply.reply_markup?.inline_keyboard?.length === 2);

	const switchPro = await handleBotInput("switch:pro");
	assert.match(switchPro.text, /Sonnet \/ Pro Standard/);
});

test("natural Indonesian shortcuts work offline without API key", async () => {
	const mockFetcher = async (url) => {
		if (url.includes("/repos?")) {
			return [
				{
					name: "outing-sci-2026",
					html_url: "https://github.com/Eugenewijaya/outing-sci-2026",
					language: "TypeScript",
					pushed_at: "2026-11-29T09:56:00Z",
				},
			];
		}
		if (url.endsWith("/commits?per_page=3")) {
			return [{ sha: "abcdef12345", commit: { message: "feat: sync sheets" } }];
		}
		return {
			name: "outing-sci-2026",
			full_name: "Eugenewijaya/outing-sci-2026",
			html_url: "https://github.com/Eugenewijaya/outing-sci-2026",
			language: "TypeScript",
			default_branch: "main",
			pushed_at: "2026-11-29T09:56:00Z",
			open_issues_count: 1,
			description: "Event Command Center",
		};
	};

	const replies = await Promise.all([
		handleBotInput("/start"),
		handleBotInput("halo yuki", { geminiApiKey: "" }),
		handleBotInput("cek semua proyek dong", {
			fetcher: mockFetcher,
			geminiApiKey: "",
		}),
		handleBotInput("cek outing-sci-2026", {
			fetcher: mockFetcher,
			geminiApiKey: "",
		}),
		handleBotInput("bikin rencana tambah fitur ekspor PDF", {
			geminiApiKey: "",
		}),
		handleBotInput("apa aja yang kamu ingat?", { geminiApiKey: "" }),
		handleBotInput("hemat token dong", { geminiApiKey: "" }),
	]);

	for (const r of replies) {
		assert.equal(/j\.?a\.?r\.?v\.?i\.?s/i.test(r.text), false);
	}
	assert.match(replies[2].text, /outing-sci-2026/);
	assert.match(replies[3].text, /abcdef1/);
	assert.match(replies[4].text, /rencana ringkas/i);
	assert.match(replies[5].text, /yuki-memory\.md/);
});

test("/search escapes HTML safely and /help lists all 12 commands", async () => {
	assert.equal(suggestModelForTask("rename file").tier, "Flash / Flash Lite");
	const found = await handleBotInput("/search hyperframes");
	assert.match(found.text, /heygen-com\/hyperframes/);

	const xssAttempt = await handleBotInput("/search <script>alert(1)</script>");
	assert.ok(!xssAttempt.text.includes("<script>"));
	assert.ok(xssAttempt.text.includes("&lt;script&gt;"));

	const help = await handleBotInput("/help");
	assert.equal(BOT_COMMANDS.length, 12);
	assert.match(help.text, /chat santai/);
	assert.equal(
		escapeHtml('<a href="x">&</a>'),
		"&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;",
	);
});
