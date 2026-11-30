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

test("natural Indonesian chat works without slash commands and never mentions jarvis", async () => {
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
		handleBotInput("halo yuki"),
		handleBotInput("cek semua proyek dong", { fetcher: mockFetcher }),
		handleBotInput("cek outing-sci-2026", { fetcher: mockFetcher }),
		handleBotInput("bagusnya pakai model apa buat bikin UI?"),
		handleBotInput("bikin rencana tambah fitur ekspor PDF"),
		handleBotInput("apa aja yang kamu ingat?"),
		handleBotInput("hemat token dong"),
		handleBotInput("/brief", { fetcher: mockFetcher }),
		handleBotInput("/status"),
	]);

	for (const r of replies) {
		assert.equal(
			/j\.?a\.?r\.?v\.?i\.?s/i.test(r.text),
			false,
			`Found jarvis tag in: ${r.text}`,
		);
	}

	assert.match(replies[1].text, /Yuki di sini/);
	assert.match(replies[2].text, /outing-sci-2026/);
	assert.match(replies[3].text, /abcdef1/);
	assert.match(replies[4].text, /Sonnet \/ Pro Standard/);
	assert.match(replies[5].text, /rencana ringkas/i);
	assert.match(replies[6].text, /yuki-memory\.md/);
	assert.match(replies[7].text, /Ponytail 5/);
});

test("/search escapes HTML safely and suggestModelForTask classifies tiers", async () => {
	assert.equal(suggestModelForTask("rename file").tier, "Flash / Flash Lite");
	assert.equal(
		suggestModelForTask("audit keamanan login API").tier,
		"Pro / Opus Thinking",
	);

	const found = await handleBotInput("/search hyperframes");
	assert.match(found.text, /heygen-com\/hyperframes/);

	const xssAttempt = await handleBotInput("/search <script>alert(1)</script>");
	assert.ok(!xssAttempt.text.includes("<script>"));
	assert.ok(xssAttempt.text.includes("&lt;script&gt;"));
});

test("/help lists all 12 commands and escapeHtml works", async () => {
	const help = await handleBotInput("/help");
	assert.equal(BOT_COMMANDS.length, 12);
	assert.match(help.text, /chat santai/);
	assert.equal(
		escapeHtml('<a href="x">&</a>'),
		"&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;",
	);
});
