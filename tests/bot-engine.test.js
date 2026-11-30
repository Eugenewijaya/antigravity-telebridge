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

test("/start greets as Miss Yuki with global interactive keyboard", async () => {
	const reply = await handleBotInput("/start", { mode: "simulator" });
	assert.equal(reply.parse_mode, "HTML");
	assert.match(reply.text, /Miss Yuki/);
	assert.match(reply.text, /Ponytail 5/);
	assert.ok(Array.isArray(reply.reply_markup?.inline_keyboard));
	assert.equal(reply.reply_markup.inline_keyboard.length, 4);
});

test("/projects and /project support live GitHub fetcher and graceful fallback", async () => {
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

	const listReply = await handleBotInput("/projects", { fetcher: mockFetcher });
	assert.match(listReply.text, /outing-sci-2026/);

	const detailReply = await handleBotInput("/project outing-sci-2026", {
		fetcher: mockFetcher,
	});
	assert.match(detailReply.text, /Laporan J\.A\.R\.V\.I\.S\./);
	assert.match(detailReply.text, /abcdef1/);

	const fallbackReply = await handleBotInput("/projects", {
		fetcher: async () => {
			throw new Error("rate limited");
		},
	});
	assert.match(fallbackReply.text, /antigravity-telebridge/);
});

test("/plan, /model, /memory, and /ponytail return interactive guidance", async () => {
	const plan = await handleBotInput("/plan audit security API login");
	assert.match(plan.text, /Pro \/ Opus Thinking/);
	assert.ok(plan.reply_markup.inline_keyboard.length >= 2);

	assert.equal(suggestModelForTask("rename file").tier, "Flash / Flash Lite");
	assert.equal(
		suggestModelForTask("desain ui landing page").tier,
		"Sonnet / Pro Standard",
	);

	const model = await handleBotInput("model:quick");
	assert.match(model.text, /Flash \/ Flash Lite/);

	const mem = await handleBotInput("/memory");
	assert.match(mem.text, /yuki-memory\.md/);

	const pony = await handleBotInput("/ponytail ultra");
	assert.match(pony.text, /ULTRA/);
});

test("/search and free-text search escape HTML safely", async () => {
	const found = await handleBotInput("/search hyperframes");
	assert.match(found.text, /heygen-com\/hyperframes/);

	const xssAttempt = await handleBotInput("/search <script>alert(1)</script>");
	assert.ok(!xssAttempt.text.includes("<script>"));
	assert.ok(xssAttempt.text.includes("&lt;script&gt;"));
});

test("/help lists all 12 commands and escapeHtml works", async () => {
	const help = await handleBotInput("/help");
	assert.equal(BOT_COMMANDS.length, 12);
	assert.match(help.text, /\/projects/);
	assert.match(help.text, /\/ponytail/);
	assert.equal(
		escapeHtml('<a href="x">&</a>'),
		"&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;",
	);
});
