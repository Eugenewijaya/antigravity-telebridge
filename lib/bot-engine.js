import crypto from "node:crypto";
import fs from "node:fs";
import {
	getAntigravityNodeStatus,
	isFirestoreConfigured,
	listCloudSkills,
	listOrders,
	loadGlobalContext,
	loadMemoryNotes,
	loadRuntimeConfig,
} from "./firestore.js";
import {
	buildConfirmActionKeyboard,
	buildHeavyTaskKeyboard,
	detectActionOrder,
	detectHeavyTask,
	runYukiAgentTurn,
} from "./yuki-ai.js";
import { executeYukiTool } from "./yuki-tools.js";

const CATALOG_PATH = new URL("../data/repos-85.json", import.meta.url);
const CATALOG = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));

const BOT_TOKEN_PATTERN = /^\d{6,15}:[A-Za-z0-9_-]{25,80}$/;
const GITHUB_OWNER = process.env.GITHUB_OWNER || "Eugenewijaya";

export const YUKI_PROFILE = {
	name: "Miss Yuki",
	handle: "@Miss_Yuki_Antigravity_bot",
	owner: GITHUB_OWNER,
	baseModel: "gemini-4-hydrogen",
	tokenMode: "Ponytail 5 (full)",
	memoryPath: "~/.antigravity-memory/yuki-memory.md",
};

export const BOT_COMMANDS = [
	{ command: "start", description: "Mulai ngobrol santai dengan Yuki" },
	{
		command: "status",
		description: "Cek koneksi Antigravity VM & model aktif",
	},
	{
		command: "skills",
		description: "Daftar skill & keahlian yang udah dipelajari",
	},
	{ command: "projects", description: "Lihat proyek GitHub terbaru" },
	{ command: "vercel", description: "Pantau status proyek Vercel" },
	{ command: "orders", description: "Cek antrean tugas & eksekusi cloud" },
	{ command: "plan", description: "Susun rencana kerja & pilihan model" },
	{
		command: "model",
		description: "Ganti / cek model base (Gemini 4 Hydrogen)",
	},
	{ command: "memory", description: "Lihat ingatan jangka panjang Yuki" },
	{ command: "ponytail", description: "Atur level hemat token Ponytail 5" },
	{ command: "stack", description: "Cari di katalog 85 repo gratis" },
	{ command: "help", description: "Pintasan cepat opsional" },
];

export const PILLAR_INDEX = {
	video: {
		slug: "video",
		label: "Video Editing & Motion Graphics",
		command: "/video",
	},
	antigravity: {
		slug: "antigravity",
		label: "Plugin Native Antigravity",
		command: "/native",
	},
	swe: {
		slug: "swe",
		label: "Software Engineering & Arsitektur",
		command: "/swe",
	},
	"anti-slop": {
		slug: "anti-slop",
		label: "Anti-Slop UI & Keamanan",
		command: "/antislop",
	},
	browser: {
		slug: "browser",
		label: "Browser & Web Scraping",
		command: "/browser",
	},
	"cloud-qa": {
		slug: "cloud-qa",
		label: "Testing & Deploy Vercel/GCP",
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

export function suggestModelForTask(taskText = "") {
	const t = String(taskText).toLowerCase();
	if (
		/(arsitektur|architect|debug|bug|error|security|keamanan|audit|sql|auth|migration|refactor besar|deploy|gcp|terraform|rumit|berat)/.test(
			t,
		)
	) {
		return {
			tier: "Opus / Carbon Thinking",
			economy: "Dalam (paling aman buat masalah rumit)",
			reason:
				"Menyentuh arsitektur/keamanan atau bug pelik — lebih aman pakai penalaran dalam biar sekali beres.",
			ponytailTip: "Tetap pakai Ponytail full biar diff-nya rapi dan teruji.",
		};
	}
	if (
		/(ui|ux|desain|design|landing|video|motion|remotion|hyperframes|threejs|frontend|css|komponen|dashboard|fitur|halaman|bot|stitch)/.test(
			t,
		)
	) {
		return {
			tier: "Sonnet / Pro Standard",
			economy: "Seimbang antara rapi & hemat kuota",
			reason:
				"Enak buat desain UI, animasi, atau fitur lintas file supaya langsung bersih.",
			ponytailTip: "Tanpa kode mubazir dan tetap lolos anti-slop.",
		};
	}
	return {
		tier: "Gemini 4 Hydrogen (Gratis)",
		economy: "Cepat, cerdas & Rp 0",
		reason:
			"Pas banget buat obrolan harian, pantau repo/Vercel/Drive, dan eksekusi cepat.",
		ponytailTip: "Bisa naik ke thinking MEDIUM kalau tugasnya agak panjang.",
	};
}

export function buildMainKeyboard() {
	return {
		inline_keyboard: [
			[
				{ text: "Cek Status Mesin", callback_data: "cmd:status" },
				{ text: "Skill Terpasang", callback_data: "cmd:skills" },
			],
			[
				{ text: "Semua Repo", callback_data: "cmd:projects" },
				{ text: "Status Vercel", callback_data: "cmd:vercel" },
			],
		],
	};
}

function renderPillarReply(pillarSlug) {
	const meta = PILLAR_INDEX[pillarSlug];
	if (!meta) {
		return {
			text: "Kategori itu belum ada. Coba ketik /stack buat lihat semua pilar.",
			parse_mode: "HTML",
		};
	}
	const items = CATALOG.repositories
		.filter((r) => r.pillar_slug === pillarSlug)
		.sort((a, b) => b.stars - a.stars)
		.slice(0, 8);
	const rows = items.map(
		(r, i) =>
			`${i + 1}. <a href="${escapeHtml(r.url)}"><b>${escapeHtml(r.full_name)}</b></a> (${formatStars(r.stars)}★) — ${escapeHtml(r.summary)}`,
	);
	return {
		text: `<b>${escapeHtml(meta.label)}</b>\n\n${rows.join("\n")}`,
		parse_mode: "HTML",
		disable_web_page_preview: true,
	};
}

async function renderStatusCommand(context) {
	const useCloud =
		context.useCloudStore !== undefined
			? context.useCloudStore
			: isFirestoreConfigured();
	const fsOpts = { fetchImpl: context.aiFetch || fetch };
	let nodeInfo = { online: false, lastSeenSec: null, node: null };
	let cfg = {
		primaryModel: "gemini-4-hydrogen",
		thinkingLevel: "LOW",
		ponytailLevel: "full",
	};
	let globalCtx = null;
	if (useCloud) {
		[nodeInfo, cfg, globalCtx] = await Promise.all([
			getAntigravityNodeStatus(fsOpts),
			loadRuntimeConfig(fsOpts),
			loadGlobalContext(fsOpts),
		]);
	}
	const vmLine = nodeInfo.online
		? `🟢 <b>Antigravity Full-Access VM:</b> ONLINE (heartbeat ${nodeInfo.lastSeenSec}d lalu)`
		: `🟡 <b>Antigravity Full-Access VM:</b> Sedang pause (cloud brain tetap 24/7 + antrean aktif)`;
	const skillsTotal =
		nodeInfo.node?.totalSkillDocs || globalCtx?.totalSkillDocs || 1631;
	const activeSkills =
		nodeInfo.node?.activeSkillsCount || globalCtx?.activeSkillsCount || 13;

	return {
		text: [
			"<b>Status Miss Yuki Cloud Brain</b>",
			vmLine,
			`• <b>Model Base:</b> <code>${escapeHtml(cfg.primaryModel)}</code> (thinking: <code>${escapeHtml(cfg.thinkingLevel)}</code>)`,
			`• <b>Keahlian Terpelajari:</b> ${activeSkills} global skills · ${skillsTotal} playbook SKILL.md · ${CATALOG.total_repositories} repo stack`,
			`• <b>Hemat Token:</b> Ponytail 5 (<code>${escapeHtml(cfg.ponytailLevel)}</code>) · <b>Biaya:</b> Rp 0`,
		].join("\n"),
		parse_mode: "HTML",
	};
}

async function renderSkillsCommand(context) {
	const useCloud =
		context.useCloudStore !== undefined
			? context.useCloudStore
			: isFirestoreConfigured();
	const fsOpts = { fetchImpl: context.aiFetch || fetch };
	if (!useCloud) {
		return {
			text: `Katalog lokal memuat ${CATALOG.total_repositories} repo stack. Hubungkan Firestore untuk melihat daftar skill live dari mesin Antigravity.`,
			parse_mode: "HTML",
		};
	}
	const [skills, globalCtx] = await Promise.all([
		listCloudSkills(30, fsOpts),
		loadGlobalContext(fsOpts),
	]);
	const listLines = skills.slice(0, 18).map((s) => {
		const desc = String(s.description || "").slice(0, 88);
		return `• <b>${escapeHtml(s.name || s._id)}</b> — ${escapeHtml(desc)}`;
	});
	const totalDocs = globalCtx?.totalSkillDocs || 1631;
	const upstreamCount = globalCtx?.upstreamPacksCount || 25;
	return {
		text: [
			`<b>Otak Keahlian Yuki (Auto-Sync dari Antigravity)</b>`,
			`Total terpasang: <b>${skills.length} skill aktif</b>, <b>${upstreamCount} repo upstream</b> (${totalDocs} file SKILL.md), dan <b>${CATALOG.total_repositories} repo stack</b>.`,
			"",
			...(listLines.length
				? listLines
				: ["• Jalankan <code>yuki-brain learn</code> untuk sync pertama."]),
			"",
			"Kalau kamu pasang repo/skill baru di mesin Antigravity, aku otomatis langsung mempelajarinya tanpa perlu diprompt.",
		].join("\n"),
		parse_mode: "HTML",
	};
}

async function renderOrdersCommand(context) {
	const useCloud =
		context.useCloudStore !== undefined
			? context.useCloudStore
			: isFirestoreConfigured();
	if (!useCloud) {
		return {
			text: "Antrean cloud belum aktif di environment ini.",
			parse_mode: "HTML",
		};
	}
	const orders = await listOrders(8, { fetchImpl: context.aiFetch || fetch });
	if (!orders.length) {
		return {
			text: "Antrean tugas masih kosong kok. Langsung chat biasa aja kalau ada yang mau aku kerjain.",
			parse_mode: "HTML",
		};
	}
	const rows = orders.map((o, i) => {
		const icon = o.status === "done" ? "✅" : "🟡";
		return `${i + 1}. ${icon} <b>${escapeHtml(o.projectName || "global")}</b> (<code>${escapeHtml(o.status)}</code>)\n   ${escapeHtml(String(o.spec || "").slice(0, 110))}`;
	});
	return {
		text: `<b>Antrean Tugas &amp; Proyek</b>\n\n${rows.join("\n\n")}`,
		parse_mode: "HTML",
	};
}

async function renderMemoryCommand(context) {
	const useCloud =
		context.useCloudStore !== undefined
			? context.useCloudStore
			: isFirestoreConfigured();
	const notes = useCloud
		? await loadMemoryNotes({ fetchImpl: context.aiFetch || fetch })
		: [];
	const noteLines = notes
		.slice(-10)
		.map(
			(n) => `• [${escapeHtml(n.category || "note")}] ${escapeHtml(n.text)}`,
		);
	return {
		text: [
			"<b>Ingatan Aktif Yuki</b>",
			"Semua catatan tersimpan global (Firestore + <code>~/.antigravity-memory/yuki-memory.md</code> + Drive).",
			"",
			...(noteLines.length
				? noteLines
				: [
						"• Belum ada catatan tambahan dari chat — tinggal bilang aja kalau mau aku inget sesuatu.",
					]),
		].join("\n"),
		parse_mode: "HTML",
	};
}

/**
 * Pure LLM-First conversational handler:
 * Zero rigid regex hijackers — every human message flows directly to Gemini 4 Hydrogen
 * with native function calling across Skills, GitHub, Vercel, Drive & Antigravity Bridge.
 */
async function handleNaturalChat(text, context) {
	const useCloud =
		context.useCloudStore !== undefined
			? context.useCloudStore
			: isFirestoreConfigured();
	const fetchImpl = context.aiFetch || fetch;
	const apiKey =
		context.geminiApiKey !== undefined
			? context.geminiApiKey
			: process.env.GEMINI_API_KEY;

	const agentReply = await runYukiAgentTurn(text, {
		chatId: context.chatId || "default",
		apiKey,
		fetchImpl,
		useCloudStore: useCloud,
		ownerTelegramId:
			context.ownerTelegramId !== undefined
				? context.ownerTelegramId
				: process.env.OWNER_TELEGRAM_ID,
	});

	if (agentReply) {
		if (context.diagnostics) {
			context.diagnostics.model = agentReply.model;
			context.diagnostics.toolsUsed = agentReply.toolsUsed;
			context.diagnostics.modelTrace = agentReply.modelTrace;
		}
		const response = {
			text: agentReply.text,
			parse_mode: "HTML",
			disable_web_page_preview: true,
		};
		// Only show clean 2-button confirmation if Yuki explicitly proposed a mutating action
		if (agentReply.proposedAction) {
			response.reply_markup = buildConfirmActionKeyboard();
		}
		return response;
	}

	// Offline / missing-API-key deterministic fallback only
	const actionOrder = detectActionOrder(text);
	if (actionOrder) {
		const advice = suggestModelForTask(text);
		return {
			text: `Oke, aku catat buat <b>${escapeHtml(actionOrder.projectName)}</b> (antrean Antigravity). Karena ini pengerjaan serius, mau pakai <b>${escapeHtml(advice.tier)}</b>?`,
			parse_mode: "HTML",
			reply_markup: buildHeavyTaskKeyboard(actionOrder.spec),
		};
	}

	const heavy = detectHeavyTask(text);
	if (heavy.isHeavy) {
		return {
			text: `Kebaca — ini lumayan dalam. Biar hasilnya sekali jadi, mau pakai <b>${escapeHtml(heavy.label)}</b>?`,
			parse_mode: "HTML",
			reply_markup: buildHeavyTaskKeyboard(text),
		};
	}

	return {
		text: "Halo! Lagi agak seret koneksinya ke otak utama sebentar, coba ulangi pesannya sekali lagi ya.",
		parse_mode: "HTML",
	};
}

export async function handleBotInput(rawInput, context = {}) {
	const input = String(rawInput ?? "").trim();
	const useCloud =
		context.useCloudStore !== undefined
			? context.useCloudStore
			: isFirestoreConfigured();
	const fetchImpl = context.aiFetch || fetch;
	const toolCtx = {
		chatId: context.chatId || "default",
		fetchImpl,
		useCloudStore: useCloud,
		ownerTelegramId:
			context.ownerTelegramId !== undefined
				? context.ownerTelegramId
				: process.env.OWNER_TELEGRAM_ID,
	};

	// Real action callbacks (zero fake placeholders!)
	if (input === "confirm:yes" || input === "confirm:no") {
		const approved = input === "confirm:yes";
		const res = await executeYukiTool(
			"confirm_pending_action",
			{ approved },
			toolCtx,
		);
		if (res.error) {
			return { text: escapeHtml(res.error), parse_mode: "HTML" };
		}
		if (res.cancelled) {
			return { text: escapeHtml(res.message), parse_mode: "HTML" };
		}
		const detail =
			res.output || res.summary || res.message || "Sip, udah diproses!";
		const link = res.url ? `\n${escapeHtml(res.url)}` : "";
		return {
			text: `${escapeHtml(detail)}${link}`,
			parse_mode: "HTML",
			disable_web_page_preview: true,
		};
	}

	if (input.startsWith("switch:")) {
		const choice = input.slice("switch:".length);
		const modelMap = {
			hydrogen: { primaryModel: "gemini-4-hydrogen", thinkingLevel: "LOW" },
			flash: { primaryModel: "gemini-3.5-flash-lite", thinkingLevel: "LOW" },
			pro: { primaryModel: "gemini-4-hydrogen", thinkingLevel: "MEDIUM" },
			thinking: { primaryModel: "gemini-4-hydrogen", thinkingLevel: "HIGH" },
		};
		const setting = modelMap[choice] || modelMap.hydrogen;
		const res = await executeYukiTool("update_yuki_settings", setting, toolCtx);
		if (res.error) {
			return { text: escapeHtml(res.error), parse_mode: "HTML" };
		}
		return {
			text: `Sip, udah aku pindahin ke <code>${escapeHtml(setting.primaryModel)}</code> (thinking: <code>${escapeHtml(setting.thinkingLevel)}</code>).`,
			parse_mode: "HTML",
		};
	}

	if (input.startsWith("ponytail:")) {
		const lvl = input.slice("ponytail:".length);
		const res = await executeYukiTool(
			"update_yuki_settings",
			{ ponytailLevel: lvl },
			toolCtx,
		);
		if (res.error) {
			return { text: escapeHtml(res.error), parse_mode: "HTML" };
		}
		return {
			text: `Oke, mode hemat token Ponytail 5 sekarang di level <b>${escapeHtml(lvl)}</b>.`,
			parse_mode: "HTML",
		};
	}

	if (input.startsWith("pillar:")) {
		return renderPillarReply(input.slice("pillar:".length));
	}
	if (input.startsWith("cmd:")) {
		return handleBotInput(`/${input.slice("cmd:".length)}`, context);
	}
	if (input.startsWith("plan:")) {
		const topic = input.slice("plan:".length).trim();
		return handleNaturalChat(
			`Buatkan rencana kerja singkat dan saran model untuk: ${topic}`,
			context,
		);
	}

	// Natural human conversation (ALL non-slash messages go directly to Agent Loop!)
	if (input && !input.startsWith("/")) {
		return handleNaturalChat(input, context);
	}

	// Optional slash command shortcuts
	const normalized = input.replace(/^\/([a-zA-Z0-9_]+)@[A-Za-z0-9_]+/, "/$1");
	const [cmdRaw, ...rest] = normalized.split(/\s+/);
	const cmd = (cmdRaw || "").toLowerCase();
	const arg = rest.join(" ").trim();

	switch (cmd) {
		case "/start":
			return {
				text: "Halo Eugene! Aku udah nyambung ke mesin Antigravity, semua skill terbaru kamu, GitHub, Vercel, sama Drive. Langsung chat biasa aja kayak ngobrol — mau cek atau kerjain apa hari ini?",
				parse_mode: "HTML",
			};

		case "/status":
		case "/ping":
			return renderStatusCommand(context);

		case "/skills":
			return renderSkillsCommand(context);

		case "/orders":
		case "/inbox":
			return renderOrdersCommand(context);

		case "/memory":
			return renderMemoryCommand(context);

		case "/projects":
			return handleNaturalChat(
				"Kasih ringkasan cepat daftar proyek GitHub aku yang terbaru",
				context,
			);

		case "/vercel":
			return handleNaturalChat(
				arg
					? `Cek status deployment Vercel untuk proyek ${arg}`
					: "Cek status semua proyek Vercel aku sekarang",
				context,
			);

		case "/plan":
			return handleNaturalChat(
				arg
					? `Susun rencana singkat dan saran model untuk: ${arg}`
					: "Aku mau bikin rencana kerja baru, tanya dulu aku lagi mau kerjain apa.",
				context,
			);

		case "/model":
		case "/suggest":
			if (arg) {
				return handleNaturalChat(`Atur model base kamu ke ${arg}`, context);
			}
			return renderStatusCommand(context);

		case "/ponytail":
			if (["lite", "full", "ultra"].includes(arg.toLowerCase())) {
				return handleBotInput(`ponytail:${arg.toLowerCase()}`, context);
			}
			return {
				text: "Mode hemat token Ponytail 5 aktif. Pilih level kalau mau ganti:",
				parse_mode: "HTML",
				reply_markup: {
					inline_keyboard: [
						[
							{ text: "Lite", callback_data: "ponytail:lite" },
							{ text: "Full", callback_data: "ponytail:full" },
							{ text: "Ultra", callback_data: "ponytail:ultra" },
						],
					],
				},
			};

		case "/stack":
			return {
				text: `Ada <b>${CATALOG.total_repositories} repo gratis</b> di stack Antigravity. Chat aja butuh tool apa, atau pilih kategori:`,
				parse_mode: "HTML",
				reply_markup: {
					inline_keyboard: [
						[
							{ text: "Video Studio", callback_data: "pillar:video" },
							{ text: "SWE & Arsitektur", callback_data: "pillar:swe" },
						],
						[
							{ text: "Anti-Slop", callback_data: "pillar:anti-slop" },
							{ text: "Cloud & QA", callback_data: "pillar:cloud-qa" },
						],
					],
				},
			};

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

		case "/help": {
			const list = BOT_COMMANDS.map(
				(c) => `<code>/${c.command}</code> — ${escapeHtml(c.description)}`,
			);
			return {
				text: `Kamu bisa langsung chat biasa tanpa perintah apa pun. Kalau mau pintasan cepat:\n\n${list.join("\n")}`,
				parse_mode: "HTML",
			};
		}

		default:
			return handleNaturalChat(input.replace(/^\//, ""), context);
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
