import crypto from "node:crypto";
import fs from "node:fs";
import {
	appendChatTurn,
	createOrder,
	isFirestoreConfigured,
	listOrders,
} from "./firestore.js";
import {
	buildHeavyTaskKeyboard,
	detectActionOrder,
	detectHeavyTask,
	generateYukiFlashReply,
} from "./yuki-ai.js";

const CATALOG_PATH = new URL("../data/repos-85.json", import.meta.url);
const CATALOG = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));

const BOT_TOKEN_PATTERN = /^\d{6,15}:[A-Za-z0-9_-]{25,80}$/;
const GITHUB_OWNER = process.env.GITHUB_OWNER || "Eugenewijaya";

export const YUKI_PROFILE = {
	name: "Miss Yuki",
	handle: "@Miss_Yuki_Antigravity_bot",
	owner: GITHUB_OWNER,
	tokenMode: "Ponytail 5 (full)",
	memoryPath: "~/.antigravity-memory/yuki-memory.md",
};

export const BOT_COMMANDS = [
	{ command: "start", description: "Mulai ngobrol dengan Yuki" },
	{ command: "brief", description: "Update singkat semua proyek kamu" },
	{ command: "projects", description: "Lihat daftar proyek GitHub terbaru" },
	{ command: "orders", description: "Cek antrean proyek & tugas Antigravity" },
	{ command: "project", description: "Cek detail proyek (/project nama)" },
	{ command: "plan", description: "Susun rencana kerja & pilihan model" },
	{ command: "model", description: "Bandingkan pilihan model kerja" },
	{ command: "memory", description: "Lihat catatan yang Yuki simpan" },
	{ command: "ponytail", description: "Atur mode hemat token" },
	{ command: "stack", description: "Lihat 85 repositori siap pakai" },
	{ command: "video", description: "Paket editing video & animasi" },
	{ command: "status", description: "Cek status koneksi 24/7" },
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
			tier: "Pro / Opus Thinking",
			economy: "Sedang (paling aman buat masalah rumit)",
			reason:
				"Soalnya ini nyentuh logika penting atau keamanan — lebih aman pakai model yang mikirnya dalam biar nggak bolak-balik revisi.",
			ponytailTip:
				"Tetap pakai Ponytail level full biar perubahannya kecil, bersih, dan ada tesnya.",
		};
	}
	if (
		/(ui|ux|desain|design|landing|video|motion|remotion|hyperframes|threejs|frontend|css|komponen|dashboard|fitur|halaman|bot)/.test(
			t,
		)
	) {
		return {
			tier: "Sonnet / Pro Standard",
			economy: "Seimbang antara rapi dan irit kuota",
			reason:
				"Pas banget buat bikin UI yang enak dilihat, animasi, atau fitur lintas file biar sekali jadi langsung rapi.",
			ponytailTip:
				"Biar nggak kelebihan gaya, Yuki pastikan tetap bersih tanpa kode mubazir.",
		};
	}
	return {
		tier: "Flash / Flash Lite",
		economy: "Super hemat (irit kuota sampai ~70%)",
		reason:
			"Buat cek status, cari file, ganti teks, atau tanya cepat nggak perlu model berat — yang ini kenceng dan hemat banget.",
		ponytailTip:
			"Kalau mau makin ringkas lagi, tinggal bilang pakai Ponytail ultra ya.",
	};
}

export function buildMainKeyboard() {
	return {
		inline_keyboard: [
			[
				{ text: "Update Proyek", callback_data: "cmd:brief" },
				{ text: "Semua Repo", callback_data: "cmd:projects" },
			],
			[
				{ text: "Saran Model", callback_data: "cmd:model" },
				{ text: "Bikin Rencana", callback_data: "cmd:plan" },
			],
			[
				{ text: "Ingatan Yuki", callback_data: "cmd:memory" },
				{ text: "Hemat Token", callback_data: "cmd:ponytail" },
			],
			[
				{ text: "Paket Video (18)", callback_data: "pillar:video" },
				{
					text: "Buka Web Studio",
					url: "https://antigravity-telebridge.vercel.app",
				},
			],
		],
	};
}

function buildModelAdvisorKeyboard() {
	return {
		inline_keyboard: [
			[
				{ text: "Kerjaan Ringan & Cepat", callback_data: "model:quick" },
				{ text: "Bikin UI / Fitur Baru", callback_data: "model:ui" },
			],
			[
				{ text: "Debug / Masalah Rumit", callback_data: "model:deep" },
				{ text: "Edit Video / Animasi", callback_data: "model:video" },
			],
			[{ text: "Balik ke Menu", callback_data: "cmd:start" }],
		],
	};
}

async function fetchJsonWithTimeout(url, timeoutMs = 4500) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const res = await fetch(url, {
			headers: {
				Accept: "application/vnd.github+json",
				"User-Agent": "antigravity-telebridge-miss-yuki",
			},
			signal: controller.signal,
		});
		if (!res.ok) {
			throw new Error(`GitHub API HTTP ${res.status}`);
		}
		return await res.json();
	} finally {
		clearTimeout(timer);
	}
}

async function fetchUserProjects(limit = 8, fetcher = fetchJsonWithTimeout) {
	try {
		const repos = await fetcher(
			`https://api.github.com/users/${encodeURIComponent(GITHUB_OWNER)}/repos?sort=pushed&per_page=${limit}`,
		);
		if (Array.isArray(repos)) {
			return { live: true, repos };
		}
	} catch {
		// Fall through to cached global map so bot never crashes on rate-limit
	}
	return {
		live: false,
		repos: [
			{
				name: "antigravity-telebridge",
				html_url: "https://github.com/Eugenewijaya/antigravity-telebridge",
				language: "JavaScript",
				pushed_at: "2026-11-30T05:01:00Z",
				description: "Telegram Bot 24/7 & Studio UI (Miss Yuki)",
			},
			{
				name: "antigravity-autonomous-stack",
				html_url:
					"https://github.com/Eugenewijaya/antigravity-autonomous-stack",
				language: "Shell",
				pushed_at: "2026-11-30T03:29:00Z",
				description: "Kumpulan 85 repositori terverifikasi untuk Antigravity",
			},
			{
				name: "outing-sci-2026",
				html_url: "https://github.com/Eugenewijaya/outing-sci-2026",
				language: "TypeScript",
				pushed_at: "2026-11-29T09:56:00Z",
				description: "Event Command Center (Next.js 15 + Google Sheets + PWA)",
			},
			{
				name: "spinyin-lyric",
				html_url: "https://github.com/Eugenewijaya/spinyin-lyric",
				language: "TypeScript",
				pushed_at: "2026-11-26T00:32:00Z",
				description: "Offline Mandarin-to-Pinyin Liquid Glass lyrics stage",
			},
			{
				name: "phantomcast",
				html_url: "https://github.com/Eugenewijaya/phantomcast",
				language: "Python",
				pushed_at: "2026-11-17T15:34:00Z",
				description: "Desktop Virtual Camera, AR Face Filters & VTuber Studio",
			},
		],
	};
}

async function renderProjectsReply(fetcher) {
	const { live, repos } = await fetchUserProjects(8, fetcher);
	const rows = repos.map((r, idx) => {
		const updated = r.pushed_at ? r.pushed_at.slice(0, 10) : "-";
		const lang = r.language || "Mixed";
		return `${idx + 1}. <a href="${escapeHtml(r.html_url)}"><b>${escapeHtml(r.name)}</b></a> (${escapeHtml(lang)}, update ${updated})`;
	});

	const kbRows = [];
	for (let i = 0; i < Math.min(repos.length, 6); i += 2) {
		const pair = repos.slice(i, i + 2).map((r) => ({
			text: `Cek ${r.name.slice(0, 18)}`,
			callback_data: `proj:${r.name}`,
		}));
		kbRows.push(pair);
	}
	kbRows.push([
		{ text: "Bikin Rencana", callback_data: "cmd:plan" },
		{ text: "Balik ke Menu", callback_data: "cmd:start" },
	]);

	return {
		text: [
			live
				? "Eh sebentar, tadi Yuki hampir lupa taruh catatan proyeknya—nah ketemu! Ini daftar proyek terbaru kamu di GitHub:"
				: "GitHub lagi agak lambat nih, jadi Yuki kasih daftar proyek terakhir yang udah Yuki catat dulu ya:",
			"",
			...rows,
			"",
			"Tinggal pencet salah satu tombol di bawah kalau mau lihat commit terakhirnya, atau ketik aja nama proyeknya langsung!",
		].join("\n"),
		parse_mode: "HTML",
		disable_web_page_preview: true,
		reply_markup: { inline_keyboard: kbRows },
	};
}

async function renderSingleProjectReply(
	repoNameRaw,
	fetcher = fetchJsonWithTimeout,
) {
	const safeName = String(repoNameRaw || "")
		.trim()
		.replace(/[^A-Za-z0-9._-]/g, "");
	if (!safeName) {
		return {
			text: "Mau cek proyek yang mana nih? Ketik aja namanya langsung, misalnya <code>cek outing-sci-2026</code>.",
			parse_mode: "HTML",
		};
	}

	try {
		const [repo, commits] = await Promise.all([
			fetcher(
				`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(safeName)}`,
			),
			fetcher(
				`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(safeName)}/commits?per_page=3`,
			).catch(() => []),
		]);

		const commitLines =
			Array.isArray(commits) && commits.length
				? commits.map((c) => {
						const sha = String(c.sha || "").slice(0, 7);
						const msg = String(c.commit?.message || "")
							.split("\n")[0]
							.slice(0, 72);
						return `• <code>${escapeHtml(sha)}</code> — ${escapeHtml(msg)}`;
					})
				: ["• <i>Belum ada commit publik yang kebaca.</i>"];

		const modelAdvice = suggestModelForTask(
			`${repo.name} ${repo.language || ""} ${repo.description || ""}`,
		);

		return {
			text: [
				`Oke, ini kabar terbaru dari <b>${escapeHtml(repo.name)}</b>:`,
				repo.description ? `<i>${escapeHtml(repo.description)}</i>` : "",
				"",
				`• Pakai <code>${escapeHtml(repo.language || "Mixed")}</code> (branch <code>${escapeHtml(repo.default_branch || "main")}</code>)`,
				`• Terakhir disentuh: ${escapeHtml((repo.pushed_at || "").slice(0, 10))} · Open issues: ${repo.open_issues_count ?? 0}`,
				"",
				"<b>3 perubahan terakhir:</b>",
				...commitLines,
				"",
				`Kalau mau lanjut ngoding proyek ini, Yuki saranin pakai <b>${escapeHtml(modelAdvice.tier)}</b>. ${escapeHtml(modelAdvice.reason)}`,
			]
				.filter((line) => line !== null)
				.join("\n"),
			parse_mode: "HTML",
			disable_web_page_preview: true,
			reply_markup: {
				inline_keyboard: [
					[
						{
							text: "Bikin Rencana Proyek Ini",
							callback_data: `plan:lanjut pengembangan ${safeName}`,
						},
						{ text: "Buka di GitHub", url: repo.html_url },
					],
					[
						{ text: "Lihat Semua Proyek", callback_data: "cmd:projects" },
						{ text: "Saran Model", callback_data: "cmd:model" },
					],
				],
			},
		};
	} catch {
		return {
			text: `Waduh, Yuki nggak nemu repo publik bernama <code>${escapeHtml(safeName)}</code> nih (mungkin private atau salah ketik). Coba klik tombol di bawah buat lihat daftar proyekmu ya~`,
			parse_mode: "HTML",
			reply_markup: {
				inline_keyboard: [
					[{ text: "Lihat Semua Proyek", callback_data: "cmd:projects" }],
				],
			},
		};
	}
}

async function renderBriefReply(fetcher) {
	const { repos } = await fetchUserProjects(4, fetcher);
	const recent = repos
		.slice(0, 4)
		.map(
			(r) =>
				`• <b>${escapeHtml(r.name)}</b> (terakhir update ${escapeHtml((r.pushed_at || "").slice(0, 10))})`,
		);

	return {
		text: [
			"Eh bentar, tadi kopi Yuki hampir kesenggol—aman kok! Ini update singkat proyek-proyek kamu hari ini:",
			"",
			...recent,
			"",
			`Semua setup global aman, mode hemat token <b>Ponytail 5</b> aktif, dan semuanya jalan <b>gratis (Rp 0)</b>.`,
			"",
			"Mau lanjut pegang proyek yang mana dulu? Bilang aja santai, nanti Yuki bantu siapin rencananya!",
		].join("\n"),
		parse_mode: "HTML",
		disable_web_page_preview: true,
		reply_markup: buildMainKeyboard(),
	};
}

function renderPlanReply(taskRaw) {
	const task = String(taskRaw || "").trim();
	if (!task) {
		return {
			text: [
				"Yuk, kasih tahu aja kamu lagi pengen ngerjain apa!",
				"Nanti Yuki bikinin rencana singkat + kasih saran model yang paling pas dan irit kuota sebelum kita mulai.",
				"",
				'Contohnya langsung chat biasa aja: <i>"bikin rencana tambah fitur ekspor PDF di outing-sci-2026"</i>',
			].join("\n"),
			parse_mode: "HTML",
			reply_markup: {
				inline_keyboard: [
					[
						{
							text: "Contoh: Rapihin UI",
							callback_data: "plan:rapihin desain UI landing page biar bersih",
						},
						{
							text: "Contoh: Bikin Video",
							callback_data:
								"plan:bikin video promo 30 detik pakai bang-motion",
						},
					],
					[{ text: "Saran Pilih Model", callback_data: "cmd:model" }],
				],
			},
		};
	}

	const model = suggestModelForTask(task);
	return {
		text: [
			`Oke, Yuki udah susun rencana ringkas buat: <b>${escapeHtml(task)}</b>`,
			"",
			"<b>Rencana mainnya (biar cepat & hemat token):</b>",
			"1. Cek dulu kode yang sudah ada supaya kita pakai ulang yang bisa dipakai, nggak bikin file kebanyakan.",
			"2. Kerjain perubahan sekecil mungkin yang langsung beres + tambahin 1 tes singkat biar aman.",
			"3. Semua tetap di jalur <b>Rp 0</b> (kalau ada yang berbayar otomatis kita skip).",
			"",
			`<b>Saran model dari Yuki:</b> <b>${escapeHtml(model.tier)}</b> (${escapeHtml(model.economy)})`,
			`${escapeHtml(model.reason)}`,
			"",
			"Gimana, cocok nggak rencananya? Keputusan tetap di kamu ya — mau lanjut pakai ini atau ganti model dulu?",
		].join("\n"),
		parse_mode: "HTML",
		reply_markup: {
			inline_keyboard: [
				[
					{ text: "Gas, Pakai Rencana Ini", callback_data: "approve:full" },
					{ text: "Bikin Lebih Hemat Lagi", callback_data: "approve:ultra" },
				],
				[
					{ text: "Lihat Opsi Model Lain", callback_data: "cmd:model" },
					{ text: "Balik ke Menu", callback_data: "cmd:start" },
				],
			],
		},
	};
}

function renderModelReply(category = "") {
	const presets = {
		quick: {
			title: "Kerjaan Ringan & Cepat",
			pick: "Flash / Flash Lite",
			detail:
				"Buat cek log, cari file, edit kata-kata, atau tanya cepat — ngebut dan irit kuota sampai ~70%.",
		},
		ui: {
			title: "Bikin UI / Fitur Baru",
			pick: "Sonnet / Pro Standard",
			detail:
				"Paling enak buat desain tampilan yang rapi dan ngerjain fitur lintas file supaya sekali jadi tanpa revisi berulang.",
		},
		deep: {
			title: "Debug / Masalah Rumit",
			pick: "Opus / Pro Thinking",
			detail:
				"Baru keluarin yang ini kalau lagi beresin bug pelik, arsitektur besar, atau cek keamanan biar nggak ada yang kelewat.",
		},
		video: {
			title: "Edit Video & Animasi",
			pick: "Sonnet / Pro + FFmpeg / bang-motion",
			detail:
				"Modelnya bantu tulis kode animasi atau perintah potong video yang presisi, lalu proses rendernya jalan gratis di VM kamu.",
		},
	};

	if (category && presets[category]) {
		const p = presets[category];
		return {
			text: [
				`Buat <b>${escapeHtml(p.title)}</b>, Yuki saranin pilih <b>${escapeHtml(p.pick)}</b> ya!`,
				"",
				`${escapeHtml(p.detail)}`,
				"Kalau digabung sama mode <b>Ponytail full</b>, hasilnya tetap tajam tapi jauh lebih hemat token.",
				"",
				"Mau cek kategori lain atau langsung kita bikin rencana kerjanya?",
			].join("\n"),
			parse_mode: "HTML",
			reply_markup: buildModelAdvisorKeyboard(),
		};
	}

	return {
		text: [
			"Biar kuota kamu nggak cepat habis tapi hasil tetap maksimal, ini panduan gampang pilih model dari Yuki:",
			"",
			"• <b>Ringan & cepat:</b> pakai <b>Flash / Flash Lite</b>",
			"• <b>UI bagus & fitur baru:</b> pakai <b>Sonnet / Pro</b>",
			"• <b>Debug berat & arsitektur:</b> pakai <b>Opus / Pro Thinking</b>",
			"",
			"Lagi mau ngerjain apa sekarang? Pencet aja tombol di bawah atau ceritain langsung tugasnya!",
		].join("\n"),
		parse_mode: "HTML",
		reply_markup: buildModelAdvisorKeyboard(),
	};
}

function renderMemoryReply() {
	return {
		text: [
			"Tenang, Yuki nggak gampang lupa kok! Semua ingatan jangka panjang Yuki disimpan global (di luar folder editor mana pun) jadi selalu kebawa di semua proyek remote kamu:",
			"",
			"• <b>Aturan wajib:</b> semuanya harus 100% gratis (Rp 0), yang berbayar otomatis di-skip.",
			"• <b>Akun cloud:</b> GitHub <code>Eugenewijaya</code>, Vercel <code>eugenewijaya</code>, GCP/Drive <code>evidhuang@gmail.com</code>.",
			"• <b>Gaya kerja:</b> hemat token pakai Ponytail 5, UI rapi anti-slop, selalu bikin rencana + kasih saran model dulu.",
			"• <b>Lokasi memori:</b> <code>~/.antigravity-memory/yuki-memory.md</code> (udah dibackup ke Google Drive juga).",
			"",
			"Kalau ada kebiasaan baru yang mau Yuki ingat, tinggal bilang aja pas lagi kerja bareng di Antigravity ya!",
		].join("\n"),
		parse_mode: "HTML",
		reply_markup: {
			inline_keyboard: [
				[
					{
						text: "Buka Folder Drive",
						url: "https://drive.google.com/drive/folders/1ke7UfXe9NP7bP3H1aEgDkZRicWy6Scz1",
					},
					{ text: "Lihat Proyek", callback_data: "cmd:projects" },
				],
				[{ text: "Balik ke Menu", callback_data: "cmd:start" }],
			],
		},
	};
}

function renderPonytailReply(level = "full") {
	const descriptions = {
		lite: "<b>Mode Lite:</b> Yuki bikin persis yang kamu minta, lalu bisikin alternatif yang lebih simpel dalam 1 kalimat biar kamu bisa pilih.",
		full: "<b>Mode Full (Aktif):</b> Yuki selalu cari cara paling ringkas yang langsung beres — tanpa kode berlebih, hemat token ~45%, tapi validasi keamanan & tes nggak pernah dipotong.",
		ultra:
			"<b>Mode Ultra:</b> Hemat maksimal! Sebelum nulis kode, Yuki bakal jujur nanya dulu bagian mana yang sebenernya nggak usah dibikin.",
	};
	const activeDesc = descriptions[level] || descriptions.full;

	return {
		text: [
			"<b>Mode Hemat Token (Ponytail 5)</b>",
			"Prinsipnya simpel: kode terbaik itu kode yang nggak perlu kita tulis kalau memang ada cara lebih bersih.",
			"",
			activeDesc,
			"",
			"Mau pakai level yang mana? Pencet aja di bawah ya!",
		].join("\n"),
		parse_mode: "HTML",
		reply_markup: {
			inline_keyboard: [
				[
					{ text: "Lite", callback_data: "ponytail:lite" },
					{ text: "Full (Default)", callback_data: "ponytail:full" },
					{ text: "Ultra", callback_data: "ponytail:ultra" },
				],
				[{ text: "Balik ke Menu", callback_data: "cmd:start" }],
			],
		},
	};
}

function renderPillarReply(pillarSlug) {
	const meta = PILLAR_INDEX[pillarSlug];
	if (!meta) {
		return {
			text: "Eh, kategori itu belum ada deh. Coba lihat daftar lengkapnya lewat tombol Stack ya!",
			parse_mode: "HTML",
		};
	}

	const items = CATALOG.repositories
		.filter((r) => r.pillar_slug === pillarSlug)
		.sort((a, b) => b.stars - a.stars);

	const top = items.slice(0, 8);
	const rows = top.map(
		(r, i) =>
			`${i + 1}. <a href="${escapeHtml(r.url)}"><b>${escapeHtml(r.full_name)}</b></a> (${formatStars(r.stars)}★)\n   ${escapeHtml(r.summary)}\n   <code>${escapeHtml(r.install_command)}</code>`,
	);

	const moreNote =
		items.length > top.length
			? `\n<i>Masih ada ${items.length - top.length} repo lagi — ketik aja kata kunci yang kamu cari ya!</i>`
			: "";

	return {
		text: `<b>${escapeHtml(meta.label)}</b> (${items.length} repo siap pakai)\n\n${rows.join("\n\n")}${moreNote}`,
		parse_mode: "HTML",
		disable_web_page_preview: true,
		reply_markup: {
			inline_keyboard: [
				[
					{ text: "Balik ke Menu", callback_data: "cmd:start" },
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
			text: "Mau cari repo apa nih? Langsung ketik aja kata kuncinya, misalnya <code>ffmpeg</code>, <code>playwright</code>, atau <code>unslop</code>.",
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
		const model = suggestModelForTask(queryRaw);
		return {
			text: [
				`Hmm, Yuki udah cek semua 85 repo tapi belum nemu yang cocok sama <b>${escapeHtml(queryRaw.trim())}</b> nih.`,
				"",
				`Kalau itu hal baru yang mau kita kerjain bareng, Yuki saranin pakai <b>${escapeHtml(model.tier)}</b>. Mau langsung Yuki bikinin rencana kerjanya?`,
			].join("\n"),
			parse_mode: "HTML",
			reply_markup: {
				inline_keyboard: [
					[
						{
							text: "Bikinin Rencananya",
							callback_data: `plan:${queryRaw.trim().slice(0, 48)}`,
						},
						{ text: "Cek Proyek Aku", callback_data: "cmd:projects" },
					],
				],
			},
		};
	}

	const top = matches.slice(0, 6);
	const rows = top.map(
		(r) =>
			`• <a href="${escapeHtml(r.url)}"><b>${escapeHtml(r.full_name)}</b></a> (${formatStars(r.stars)}★)\n  ${escapeHtml(r.summary)}\n  <code>${escapeHtml(r.install_command)}</code>`,
	);

	return {
		text: `Ketemu ${matches.length} repo buat <b>${escapeHtml(queryRaw.trim())}</b>:\n\n${rows.join("\n\n")}`,
		parse_mode: "HTML",
		disable_web_page_preview: true,
	};
}

/**
 * Natural Indonesian conversational router so Boss can just chat normally
 * without memorizing slash commands.
 */
async function renderOrdersReply(opts = {}) {
	if (!isFirestoreConfigured(opts.saRaw)) {
		return {
			text: "Antrean cloud belum terhubung di environment ini.",
			parse_mode: "HTML",
		};
	}
	const orders = await listOrders(6, opts);
	if (!orders.length) {
		return {
			text: 'Antrean proyek & tugas di Antigravity masih kosong kok. Kalau mau bikin proyek baru, tinggal chat aja misalnya: <i>"bikin proyek baru namanya kasir-kopi buat POS kafe"</i>.',
			parse_mode: "HTML",
		};
	}

	const rows = orders.map((o, i) => {
		const icon = o.status === "done" ? "✅" : "🟡";
		const tag = o.type === "new_project" ? "Proyek Baru" : "Tugas";
		return `${i + 1}. ${icon} <b>${escapeHtml(o.projectName || "global")}</b> (${tag} · <code>${escapeHtml(o.status)}</code>)\n   ${escapeHtml(String(o.spec || "").slice(0, 95))}\n   <code>${escapeHtml(o.id)}</code> · saran: ${escapeHtml(o.recommendedModel || "Sonnet / Pro")}`;
	});

	return {
		text: `<b>Antrean Proyek &amp; Tugas Antigravity</b>\n\n${rows.join("\n\n")}\n\nBegitu kamu buka Antigravity, semua yang masih <code>queued</code> langsung kebaca dan siap dieksekusi.`,
		parse_mode: "HTML",
	};
}

async function handleNaturalChat(text, context) {
	const low = text.toLowerCase().trim();
	const fetcher = context.fetcher || fetchJsonWithTimeout;
	const heavy = detectHeavyTask(text);
	const actionOrder = detectActionOrder(text);
	const useCloud =
		context.useCloudStore !== undefined
			? context.useCloudStore
			: isFirestoreConfigured();

	// 1. Check orders / Antigravity queue
	if (
		/(antrean|antrian|inbox|daftar tugas|proyek yang diminta|order)/.test(low)
	) {
		return renderOrdersReply({ fetchImpl: context.aiFetch || fetch });
	}

	// 2. Real project / task request -> save directly to shared Firestore queue for Antigravity!
	if (actionOrder) {
		const modelAdvice = suggestModelForTask(text);
		let savedOrder = null;
		if (useCloud) {
			savedOrder = await createOrder(
				{
					type: actionOrder.type,
					projectName: actionOrder.projectName,
					spec: actionOrder.spec,
					recommendedModel: modelAdvice.tier,
					chatId: context.chatId || "",
				},
				{ fetchImpl: context.aiFetch || fetch },
			);
			await appendChatTurn(
				context.chatId || "default",
				text,
				`Siap, ${actionOrder.type === "new_project" ? "proyek baru" : "tugas"} ${actionOrder.projectName} udah masuk antrean Antigravity (${savedOrder?.id || "ok"}).`,
				{ fetchImpl: context.aiFetch || fetch },
			);
		}

		const kindLabel =
			actionOrder.type === "new_project"
				? `proyek baru <b>${escapeHtml(actionOrder.projectName)}</b>`
				: `tugas untuk <b>${escapeHtml(actionOrder.projectName)}</b>`;

		const idNote = savedOrder
			? ` (ID <code>${escapeHtml(savedOrder.id)}</code>)`
			: "";

		return {
			text: [
				`Oke, siap! ${kindLabel}${idNote} udah aku masukin ke antrean Antigravity dan langsung kebaca begitu kamu buka workspace remote kamu.`,
				"",
				`Karena ini pengerjaan serius, nanti pas eksekusi mau tetap ringan atau naik ke <b>${escapeHtml(modelAdvice.tier)}</b>?`,
			].join("\n"),
			parse_mode: "HTML",
			reply_markup: buildHeavyTaskKeyboard(actionOrder.spec),
		};
	}

	// 3. Check specific project by phrasing ("cek outing-sci-2026")
	const projMatch = low.match(
		/(?:cek|lihat|status|update|kabar)\s+(?:proyek|project|repo)?\s*([a-z0-9][a-z0-9._-]{2,40})$/,
	);
	if (
		projMatch &&
		![
			"semua",
			"proyek",
			"project",
			"repo",
			"dong",
			"ya",
			"yuk",
			"bot",
		].includes(projMatch[1])
	) {
		return renderSingleProjectReply(projMatch[1], fetcher);
	}

	// 4. Fast live-data shortcuts
	if (
		/(update|brief|laporan|ringkasan|kabar).*(proyek|project|repo|hari ini)/.test(
			low,
		)
	) {
		return renderBriefReply(fetcher);
	}
	if (
		/(semua proyek|daftar proyek|list proyek|proyek apa|cek proyek|cek repo|lihat repo)/.test(
			low,
		)
	) {
		return renderProjectsReply(fetcher);
	}
	if (
		/(?:(?:apa|kamu|yuki|global|cek|lihat).*(?:inget|ingat|memori|memory)|(?:inget|ingat|memori|memory).*(?:apa|kamu|yuki|global))/.test(
			low,
		)
	) {
		return renderMemoryReply();
	}
	if (/^(hemat token|irit token|ponytail|pony tail)/.test(low)) {
		return renderPonytailReply("full");
	}
	if (
		/^(bikin rencana|buat rencana|rencana|plan)\b/.test(low) &&
		low.length < 140
	) {
		const cleaned = text
			.replace(
				/^(bikin rencana|buat rencana|rencana|plan)\s*(buat|untuk)?\s*/i,
				"",
			)
			.trim();
		return renderPlanReply(cleaned);
	}

	// 5. Real conversational chat (human brevity + full synced Antigravity context + persistent history)
	const aiReply = await generateYukiFlashReply(text, {
		chatId: context.chatId || "default",
		liveContext: heavy.isHeavy
			? `Eugene bahas pekerjaan cukup berat (saran eksekusi: ${heavy.label}). Tanggapi ringkas & natural 1-2 kalimat tanpa mengaku AI/model/bot, lalu bilang kalau mau dieksekusi berat bisa pilih tingkatannya lewat tombol di bawah.`
			: "Chat santai/pertanyaan simpel. Jawab singkat 1-2 kalimat natural seperti manusia biasa, jangan berbelit dan jangan mengaku AI/bot.",
		apiKey:
			context.geminiApiKey !== undefined
				? context.geminiApiKey
				: process.env.GEMINI_API_KEY,
		fetchImpl: context.aiFetch || fetch,
		useCloudStore: useCloud,
	});

	if (aiReply) {
		if (heavy.isHeavy) {
			return {
				text: `${aiReply.text}\n\n<i>Buat pengerjaan ini, mau tetap mode ringan atau pindah ke <b>${escapeHtml(heavy.label)}</b>?</i>`,
				parse_mode: "HTML",
				reply_markup: buildHeavyTaskKeyboard(text),
			};
		}
		return {
			text: aiReply.text,
			parse_mode: "HTML",
		};
	}

	// Deterministic offline fallback
	if (
		/^(halo|hai|hi|hey|pagi|siang|sore|malam|yuki|miss yuki|p|tes|test|apa kabar|lagi apa)\b/.test(
			low,
		) &&
		low.length < 48
	) {
		return {
			text: "Halo! Ada yang bisa aku bantu sekarang?",
			parse_mode: "HTML",
		};
	}

	if (
		/(saran model|pilih model|model apa|pake model|pakai model|rekomendasi model)/.test(
			low,
		)
	) {
		return renderModelReply();
	}

	if (heavy.isHeavy) {
		return {
			text: `Oke kebaca! Karena ini lumayan berat, biar rapi mau tetap mode ringan atau naik ke <b>${escapeHtml(heavy.label)}</b>?`,
			parse_mode: "HTML",
			reply_markup: buildHeavyTaskKeyboard(text),
		};
	}

	return renderSearchReply(text);
}

export async function handleBotInput(rawInput, context = {}) {
	const input = String(rawInput ?? "").trim();
	const region = context.region || process.env.VERCEL_REGION || "vercel-edge";
	const mode = context.mode || "webhook";
	const fetcher = context.fetcher || fetchJsonWithTimeout;

	// Callback query routing
	if (input.startsWith("pillar:")) {
		return renderPillarReply(input.slice("pillar:".length));
	}
	if (input.startsWith("proj:")) {
		return renderSingleProjectReply(input.slice("proj:".length), fetcher);
	}
	if (input.startsWith("plan:")) {
		return renderPlanReply(input.slice("plan:".length));
	}
	if (input.startsWith("model:")) {
		return renderModelReply(input.slice("model:".length));
	}
	if (input.startsWith("ponytail:")) {
		return renderPonytailReply(input.slice("ponytail:".length));
	}
	if (input.startsWith("switch:")) {
		const choice = input.slice("switch:".length);
		const labels = {
			flash: {
				name: "Mode Ringan (Flash)",
				note: "Siap, kita lanjut cepat & irit di Flash ya.",
			},
			pro: {
				name: "Sonnet / Pro",
				note: "Sip, dicatat — pas buka Antigravity nanti tinggal pilih Sonnet / Pro biar hasil UI & fiturnya langsung rapi.",
			},
			thinking: {
				name: "Opus / Pro Thinking",
				note: "Oke, pas buka Antigravity nanti pilih Opus / Pro Thinking buat eksekusi beratnya ya — konteks & antreannya udah aku siapin.",
			},
		};
		const picked = labels[choice] || labels.flash;
		return {
			text: `<b>${escapeHtml(picked.name)}</b>\n${escapeHtml(picked.note)}`,
			parse_mode: "HTML",
		};
	}
	if (input.startsWith("approve:")) {
		const lvl = input.slice("approve:".length);
		return {
			text: [
				`Siap, deal ya! Kita jalan pakai mode hemat <b>Ponytail ${escapeHtml(lvl)}</b>.`,
				"Pas kamu buka Antigravity di proyek mana aja, semua skill global & ingatan Yuki udah langsung nyambung tanpa perlu masuk folder editor.",
				"",
				"Kalau mau cek update proyek lain, tinggal chat biasa aja ke sini ya~",
			].join("\n"),
			parse_mode: "HTML",
			reply_markup: buildMainKeyboard(),
		};
	}
	if (input.startsWith("cmd:")) {
		return handleBotInput(`/${input.slice("cmd:".length)}`, context);
	}

	// Natural human chat (no leading slash)
	if (input && !input.startsWith("/")) {
		return handleNaturalChat(input, context);
	}

	const normalized = input.replace(/^\/([a-zA-Z0-9_]+)@[A-Za-z0-9_]+/, "/$1");
	const [cmdRaw, ...rest] = normalized.split(/\s+/);
	const cmd = (cmdRaw || "").toLowerCase();
	const arg = rest.join(" ").trim();

	switch (cmd) {
		case "/start":
			return {
				text: [
					"Halo! Aku <b>Miss Yuki</b>~ ✨",
					"Eh sebentar, kacamata Yuki agak miring—nah beres! Maaf ya kalau kadang agak ceroboh, tapi urusan mantau semua proyek remote kamu, Yuki selalu siap dan teliti kok.",
					"",
					"Kamu nggak perlu hafalin perintah aneh-aneh. Langsung aja chat biasa kayak ngobrol — misalnya:",
					'• <i>"cek semua proyek dong"</i>',
					'• <i>"bagusnya pakai model apa buat bikin UI?"</i>',
					'• <i>"bikin rencana tambah fitur baru di outing-sci-2026"</i>',
					"",
					"Atau klik tombol gampang di bawah ini ya!",
				].join("\n"),
				parse_mode: "HTML",
				reply_markup: buildMainKeyboard(),
			};

		case "/brief":
		case "/update":
			return renderBriefReply(fetcher);

		case "/projects":
			return renderProjectsReply(fetcher);

		case "/orders":
		case "/inbox":
			return renderOrdersReply({ fetchImpl: context.aiFetch || fetch });

		case "/project":
			return renderSingleProjectReply(arg, fetcher);

		case "/plan":
			return renderPlanReply(arg);

		case "/model":
		case "/suggest":
			return renderModelReply(arg);

		case "/memory":
			return renderMemoryReply();

		case "/ponytail":
			return renderPonytailReply(arg || "full");

		case "/stack": {
			const counts = Object.values(PILLAR_INDEX).map((p) => {
				const count = CATALOG.repositories.filter(
					(r) => r.pillar_slug === p.slug,
				).length;
				return `• <b>${escapeHtml(p.label)}</b> — ${count} repo (${p.command})`;
			});
			return {
				text: [
					`Ini ringkasan <b>${CATALOG.total_repositories} repositori</b> yang udah kita siapin:`,
					"",
					...counts,
					"",
					"Pencet kategori di bawah atau langsung ketik kata kunci yang kamu cari ya!",
				].join("\n"),
				parse_mode: "HTML",
				reply_markup: {
					inline_keyboard: [
						[
							{ text: "Video Studio (18)", callback_data: "pillar:video" },
							{ text: "SWE & Arsitektur (17)", callback_data: "pillar:swe" },
						],
						[
							{ text: "Anti-Slop (12)", callback_data: "pillar:anti-slop" },
							{ text: "Browser Gratis (12)", callback_data: "pillar:browser" },
						],
						[
							{ text: "Cloud & QA (15)", callback_data: "pillar:cloud-qa" },
							{
								text: "Plugin Antigravity (11)",
								callback_data: "pillar:antigravity",
							},
						],
					],
				},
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
					"Ini 1 baris perintah buat pasang semua setup global gratis di mesin remote mana pun:",
					"",
					"<code>curl -fsSL https://raw.githubusercontent.com/Eugenewijaya/antigravity-autonomous-stack/main/scripts/remote-bootstrap.sh | GCP_ACCOUNT=evidhuang@gmail.com bash</code>",
					"",
					"<b>Tautan cepat kamu:</b>",
					'• <a href="https://github.com/Eugenewijaya/antigravity-autonomous-stack">GitHub 85-Repo Stack</a>',
					'• <a href="https://eugenewijaya.github.io/antigravity-autonomous-stack/">Katalog Web Interaktif</a>',
					'• <a href="https://drive.google.com/drive/folders/1ke7UfXe9NP7bP3H1aEgDkZRicWy6Scz1">Google Drive: Antigravity Editor</a>',
				].join("\n"),
				parse_mode: "HTML",
				disable_web_page_preview: true,
			};

		case "/status":
		case "/ping":
			return {
				text: [
					"Yuki online 24/7 dan semuanya sehat kok! ✅",
					`• Server: Vercel Serverless (<code>${escapeHtml(region)}</code> · mode <code>${escapeHtml(mode)}</code>)`,
					`• Hemat token: <b>${escapeHtml(YUKI_PROFILE.tokenMode)}</b>`,
					`• Katalog: ${CATALOG.total_repositories} repo · Memori global aktif`,
					"• Biaya: <b>Rp 0 (Gratis Selamanya)</b>",
				].join("\n"),
				parse_mode: "HTML",
			};

		case "/help": {
			const list = BOT_COMMANDS.map(
				(c) => `<code>/${c.command}</code> — ${escapeHtml(c.description)}`,
			);
			return {
				text: `Kamu bisa langsung chat santai tanpa kode aneh-aneh, atau pakai pintasan cepat ini:\n\n${list.join("\n")}`,
				parse_mode: "HTML",
			};
		}

		default:
			return {
				text: `Eh, Yuki belum kenal pintasan <code>${escapeHtml(cmd || input)}</code> nih. Chat biasa aja pakai bahasa santai atau ketik <code>/help</code> buat lihat pintasan cepatnya ya!`,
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
