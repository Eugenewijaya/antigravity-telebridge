import crypto from "node:crypto";
import fs from "node:fs";

const CATALOG_PATH = new URL("../data/repos-85.json", import.meta.url);
const CATALOG = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));

const BOT_TOKEN_PATTERN = /^\d{6,15}:[A-Za-z0-9_-]{25,80}$/;

export const BOT_COMMANDS = [
	{
		command: "start",
		description: "Menu utama & tombol cepat Antigravity Stack",
	},
	{
		command: "stack",
		description: "Ringkasan 6 pilar (85 repositori terverifikasi)",
	},
	{
		command: "video",
		description: "Paket Video Editing & Motion Graphics (18 repos)",
	},
	{
		command: "swe",
		description: "Paket Software Engineering & AST Graph (17 repos)",
	},
	{
		command: "antislop",
		description: "Paket Anti-Slop UI, Humanizer & Security (12 repos)",
	},
	{
		command: "browser",
		description: "Paket Browser Automation & Scraping Gratis (12 repos)",
	},
	{
		command: "cloud",
		description: "Paket QA, Testing & Deploy Vercel/GCP (15 repos)",
	},
	{
		command: "native",
		description: "Plugin Native Google Antigravity IDE (11 repos)",
	},
	{
		command: "search",
		description: "Cari repositori berdasarkan kata kunci (/search ffmpeg)",
	},
	{
		command: "bootstrap",
		description: "Skrip 1-baris setup global cloud gratis",
	},
	{
		command: "status",
		description: "Status webhook Vercel 24/7 & free-tier health",
	},
	{ command: "help", description: "Daftar lengkap perintah bot" },
];

export const PILLAR_INDEX = {
	video: {
		slug: "video",
		label: "Video Editing & Motion Graphics",
		command: "/video",
	},
	antigravity: {
		slug: "antigravity",
		label: "Native Antigravity Plugins",
		command: "/native",
	},
	swe: {
		slug: "swe",
		label: "Software Engineering & Architecture",
		command: "/swe",
	},
	"anti-slop": {
		slug: "anti-slop",
		label: "Anti-Slop Guardrails & Craft",
		command: "/antislop",
	},
	browser: {
		slug: "browser",
		label: "Browser & Web Scraping",
		command: "/browser",
	},
	"cloud-qa": {
		slug: "cloud-qa",
		label: "Debugging, Testing & Cloud Deploy",
		command: "/cloud",
	},
};

export function getCatalog() {
	return CATALOG;
}

export function escapeHtml(str) {
	return String(str ?? "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

export function formatStars(n) {
	if (n >= 1000) {
		return `${(n / 1000).toFixed(1)}k`;
	}
	return String(n);
}

export function isValidBotToken(token) {
	return typeof token === "string" && BOT_TOKEN_PATTERN.test(token.trim());
}

export function verifyWebhookSecret(expectedSecret, providedSecret) {
	if (!expectedSecret) {
		return true;
	}
	if (!providedSecret || typeof providedSecret !== "string") {
		return false;
	}
	const expectedBuf = Buffer.from(expectedSecret, "utf8");
	const providedBuf = Buffer.from(providedSecret, "utf8");
	if (expectedBuf.length !== providedBuf.length) {
		return false;
	}
	return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function buildMainKeyboard() {
	return {
		inline_keyboard: [
			[
				{ text: "Video Studio (18)", callback_data: "pillar:video" },
				{ text: "SWE Architect (17)", callback_data: "pillar:swe" },
			],
			[
				{ text: "Anti-Slop & SAST (12)", callback_data: "pillar:anti-slop" },
				{ text: "Browser Gratis (12)", callback_data: "pillar:browser" },
			],
			[
				{ text: "Cloud & QA (15)", callback_data: "pillar:cloud-qa" },
				{
					text: "Antigravity Native (11)",
					callback_data: "pillar:antigravity",
				},
			],
			[
				{ text: "1-Line Cloud Bootstrap", callback_data: "cmd:bootstrap" },
				{
					text: "Live 85-Repo Catalog",
					url: "https://eugenewijaya.github.io/antigravity-autonomous-stack/",
				},
			],
		],
	};
}

function renderPillarReply(pillarSlug) {
	const meta = PILLAR_INDEX[pillarSlug];
	if (!meta) {
		return {
			text: "Pilar tidak ditemukan. Ketik <code>/stack</code> untuk melihat semua kategori.",
			parse_mode: "HTML",
		};
	}

	const items = CATALOG.repositories
		.filter((r) => r.pillar_slug === pillarSlug)
		.sort((a, b) => b.stars - a.stars);

	const top = items.slice(0, 8);
	const rows = top.map(
		(r, i) =>
			`${i + 1}. <a href="${escapeHtml(r.url)}"><b>${escapeHtml(r.full_name)}</b></a> (${formatStars(r.stars)}★ · <code>${escapeHtml(r.type)}</code>)\n   ${escapeHtml(r.summary)}\n   <code>${escapeHtml(r.install_command)}</code>`,
	);

	const moreNote =
		items.length > top.length
			? `\n<i>+${items.length - top.length} repositori lain tersedia via</i> <code>/search ${escapeHtml(pillarSlug)}</code>`
			: "";

	return {
		text: `<b>${escapeHtml(meta.label)}</b> (${items.length} Repos Terverifikasi)\n\n${rows.join("\n\n")}${moreNote}`,
		parse_mode: "HTML",
		disable_web_page_preview: true,
		reply_markup: {
			inline_keyboard: [
				[
					{ text: "Kembali ke Menu Utama", callback_data: "cmd:start" },
					{
						text: "Buka Katalog Web",
						url: "https://eugenewijaya.github.io/antigravity-autonomous-stack/",
					},
				],
			],
		},
	};
}

function renderSearchReply(queryRaw) {
	const query = queryRaw.trim().toLowerCase();
	if (!query) {
		return {
			text: "Masukkan kata kunci setelah perintah.\nContoh: <code>/search ffmpeg</code>, <code>/search playwright</code>, atau <code>/search unslop</code>.",
			parse_mode: "HTML",
		};
	}

	const matches = CATALOG.repositories
		.filter((r) => {
			const hay =
				`${r.full_name} ${r.pillar} ${r.pillar_slug} ${r.type} ${r.summary} ${r.install_command}`.toLowerCase();
			return hay.includes(query);
		})
		.sort((a, b) => b.stars - a.stars);

	if (matches.length === 0) {
		return {
			text: `Tidak ada hasil untuk <code>${escapeHtml(queryRaw.trim())}</code>.\nCoba kata kunci lain seperti <code>video</code>, <code>mcp</code>, <code>gcp</code>, <code>whisper</code>, atau <code>playwright</code>.`,
			parse_mode: "HTML",
		};
	}

	const top = matches.slice(0, 6);
	const rows = top.map(
		(r) =>
			`• <a href="${escapeHtml(r.url)}"><b>${escapeHtml(r.full_name)}</b></a> (${formatStars(r.stars)}★)\n  ${escapeHtml(r.summary)}\n  <code>${escapeHtml(r.install_command)}</code>`,
	);

	return {
		text: `<b>Hasil Pencarian:</b> <code>${escapeHtml(queryRaw.trim())}</code> (${matches.length} ditemukan)\n\n${rows.join("\n\n")}`,
		parse_mode: "HTML",
		disable_web_page_preview: true,
	};
}

export function handleBotInput(rawInput, context = {}) {
	const input = String(rawInput ?? "").trim();
	const region = context.region || process.env.VERCEL_REGION || "vercel-edge";
	const mode = context.mode || "webhook";

	if (input.startsWith("pillar:")) {
		return renderPillarReply(input.slice("pillar:".length));
	}
	if (input === "cmd:start") {
		return handleBotInput("/start", context);
	}
	if (input === "cmd:bootstrap") {
		return handleBotInput("/bootstrap", context);
	}

	const normalized = input.replace(/^\/([a-zA-Z0-9_]+)@[A-Za-z0-9_]+/, "/$1");
	const [cmdRaw, ...rest] = normalized.split(/\s+/);
	const cmd = (cmdRaw || "").toLowerCase();
	const arg = rest.join(" ").trim();

	switch (cmd) {
		case "/start":
			return {
				text: [
					"<b>Antigravity TeleBridge · Aktif 24/7</b>",
					"",
					`Terhubung ke katalog <b>${CATALOG.total_repositories} repositori terverifikasi</b> (${CATALOG.total_stars.toLocaleString("en-US")}+★) untuk Google Antigravity IDE — 100% gratis di Vercel Hobby.`,
					"",
					"Pilih pilar di tombol bawah atau ketik <code>/search &lt;kata kunci&gt;</code> untuk mencari repo &amp; perintah instalasinya.",
				].join("\n"),
				parse_mode: "HTML",
				reply_markup: buildMainKeyboard(),
			};

		case "/stack": {
			const counts = Object.values(PILLAR_INDEX).map((p) => {
				const count = CATALOG.repositories.filter(
					(r) => r.pillar_slug === p.slug,
				).length;
				return `• <b>${escapeHtml(p.label)}</b> — ${count} repos (${p.command})`;
			});
			return {
				text: [
					`<b>Antigravity Autonomous Stack (${CATALOG.total_repositories} Repos)</b>`,
					"",
					...counts,
					"",
					"Ketik perintah di sebelah kanan atau tekan tombol di bawah.",
				].join("\n"),
				parse_mode: "HTML",
				reply_markup: buildMainKeyboard(),
			};
		}

		case "/video":
			return renderPillarReply("video");
		case "/native":
			return renderPillarReply("antigravity");
		case "/swe":
			return renderPillarReply("swe");
		case "/antislop":
			return renderPillarReply("anti-slop");
		case "/browser":
			return renderPillarReply("browser");
		case "/cloud":
			return renderPillarReply("cloud-qa");

		case "/search":
			return renderSearchReply(arg);

		case "/bootstrap":
			return {
				text: [
					"<b>1-Line Global Remote Cloud Bootstrap (100% Gratis)</b>",
					"",
					"<code>curl -fsSL https://raw.githubusercontent.com/Eugenewijaya/antigravity-autonomous-stack/main/scripts/remote-bootstrap.sh | GCP_ACCOUNT=evidhuang@gmail.com bash</code>",
					"",
					"<b>Tautan Penting:</b>",
					'• <a href="https://github.com/Eugenewijaya/antigravity-autonomous-stack">GitHub Repo (85 Repos)</a>',
					'• <a href="https://eugenewijaya.github.io/antigravity-autonomous-stack/">Interactive Catalog Builder</a>',
					'• <a href="https://drive.google.com/drive/folders/1ke7UfXe9NP7bP3H1aEgDkZRicWy6Scz1">Google Drive: Antigravity Editor</a>',
				].join("\n"),
				parse_mode: "HTML",
				disable_web_page_preview: true,
			};

		case "/status":
		case "/ping":
			return {
				text: [
					"<b>TeleBridge Status: ONLINE</b>",
					`• Mode: <code>${escapeHtml(mode)}</code>`,
					`• Region: <code>${escapeHtml(region)}</code>`,
					`• Katalog: <code>${CATALOG.total_repositories} repos</code> (verified ${escapeHtml(CATALOG.verified_at)})`,
					"• Biaya: <code>Rp 0 / Vercel Hobby Free Tier</code>",
					`• Timestamp: <code>${new Date().toISOString()}</code>`,
				].join("\n"),
				parse_mode: "HTML",
			};

		case "/help": {
			const list = BOT_COMMANDS.map(
				(c) => `<code>/${c.command}</code> — ${escapeHtml(c.description)}`,
			);
			return {
				text: `<b>Daftar Perintah Antigravity TeleBridge</b>\n\n${list.join("\n")}`,
				parse_mode: "HTML",
			};
		}

		default:
			if (input && !input.startsWith("/")) {
				return renderSearchReply(input);
			}
			return {
				text: `Perintah <code>${escapeHtml(cmd || input)}</code> belum dikenali.\nKetik <code>/help</code> untuk melihat daftar perintah, atau langsung ketik kata kunci (misalnya <code>ffmpeg</code>) untuk mencari di 85 repositori.`,
				parse_mode: "HTML",
			};
	}
}

export async function callTelegramApi(token, method, payload = {}) {
	if (!isValidBotToken(token)) {
		throw new Error(
			"Format token bot Telegram tidak valid (harus seperti 123456789:ABCdef...).",
		);
	}
	const safeMethod = String(method).replace(/[^a-zA-Z0-9_]/g, "");
	const endpoint = `https://api.telegram.org/bot${token.trim()}/${safeMethod}`;
	const response = await fetch(endpoint, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	});
	const data = await response.json();
	if (!response.ok || !data.ok) {
		const err = new Error(
			data.description || `Telegram API error (${response.status})`,
		);
		err.statusCode = response.status;
		err.telegram = data;
		throw err;
	}
	return data.result;
}
