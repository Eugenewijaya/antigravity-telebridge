import crypto from "node:crypto";
import fs from "node:fs";

const CATALOG_PATH = new URL("../data/repos-85.json", import.meta.url);
const CATALOG = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));

const BOT_TOKEN_PATTERN = /^\d{6,15}:[A-Za-z0-9_-]{25,80}$/;
const GITHUB_OWNER = process.env.GITHUB_OWNER || "Eugenewijaya";

export const YUKI_PROFILE = {
	name: "Miss Yuki",
	handle: "@Miss_Yuki_Antigravity_bot",
	owner: GITHUB_OWNER,
	style:
		"Kawaii & sedikit ceroboh di permukaan, tajam ala J.A.R.V.I.S. di inti",
	tokenMode: "Ponytail 5 (full — hemat token & zero over-engineering)",
	memoryPath: "~/.antigravity-memory/yuki-memory.md",
	costRule: "100% Gratis (Rp 0 / Free-Only Default)",
};

export const BOT_COMMANDS = [
	{
		command: "start",
		description: "Sapa Miss Yuki & buka panel kendali global",
	},
	{
		command: "brief",
		description: "Laporan update lintas semua proyek remote Boss",
	},
	{
		command: "projects",
		description: "Pantau semua repo proyek GitHub Anda (live)",
	},
	{
		command: "project",
		description: "Inspeksi detail & commit terakhir (/project nama)",
	},
	{ command: "plan", description: "Buat planning + saran model (/plan tugas)" },
	{
		command: "model",
		description: "Saran pilihan model AI terbaik & hemat token",
	},
	{ command: "memory", description: "Cek Long-Term Memory global Miss Yuki" },
	{
		command: "ponytail",
		description: "Mode hemat token Ponytail 5 (lite/full/ultra)",
	},
	{
		command: "stack",
		description: "Katalog 85 repositori terverifikasi (6 pilar)",
	},
	{
		command: "video",
		description: "Paket Video Editing & Motion Graphics (18 repos)",
	},
	{
		command: "search",
		description: "Cari repo & perintah install (/search ffmpeg)",
	},
	{
		command: "status",
		description: "Status kesehatan Vercel 24/7 & mode Rp 0",
	},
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

export function suggestModelForTask(taskText = "") {
	const t = String(taskText).toLowerCase();
	if (
		/(arsitektur|architect|debug|bug|error|security|audit|sql|auth|migration|refactor besar|deploy|gcp|terraform|plan)/.test(
			t,
		)
	) {
		return {
			tier: "Pro / Opus Thinking",
			economy: "Sedang (pakai saat butuh akurasi tinggi)",
			reason:
				"Tugas menyentuh arsitektur, keamanan, atau edge case kritis — butuh penalaran dalam agar tidak bolak-balik revisi.",
			ponytailTip:
				"Aktifkan Ponytail level full agar diff tetap ramping dan setiap jalur berisiko punya test.",
		};
	}
	if (
		/(ui|ux|design|landing|video|motion|remotion|hyperframes|threejs|frontend|css|komponen|dashboard|bot)/.test(
			t,
		)
	) {
		return {
			tier: "Sonnet / Pro Standard",
			economy: "Seimbang (kualitas visual & kode optimal)",
			reason:
				"Cocok untuk UI craft anti-slop, animasi video, atau integrasi full-stack multi-file dengan hasil rapi dalam 1 iterasi.",
			ponytailTip:
				"Gabungkan dengan anti-slop-guardrails supaya UI bersih tanpa CSS bloat.",
		};
	}
	return {
		tier: "Flash / Flash Lite",
		economy: "Sangat Hemat (~70% lebih irit kuota token)",
		reason:
			"Untuk cek status, pencarian repo, rename, edit teks ringan, atau ringkas dokumen — cepat tanpa boros kuota.",
		ponytailTip:
			"Cocok dipasangkan dengan Ponytail level ultra untuk jawaban super padat.",
	};
}

export function buildMainKeyboard() {
	return {
		inline_keyboard: [
			[
				{ text: "Brief Semua Proyek", callback_data: "cmd:brief" },
				{ text: "List Proyek GitHub", callback_data: "cmd:projects" },
			],
			[
				{ text: "Saran Model AI", callback_data: "cmd:model" },
				{ text: "Long-Term Memory", callback_data: "cmd:memory" },
			],
			[
				{ text: "Mode Ponytail 5", callback_data: "cmd:ponytail" },
				{ text: "85-Repo Stack", callback_data: "cmd:stack" },
			],
			[
				{ text: "Video Studio (18)", callback_data: "pillar:video" },
				{
					text: "Web Studio Live",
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
				{ text: "Tugas Cepat & Hemat", callback_data: "model:quick" },
				{ text: "UI Craft / Full-Stack", callback_data: "model:ui" },
			],
			[
				{ text: "Arsitektur / Debug Berat", callback_data: "model:deep" },
				{ text: "Video & Motion Studio", callback_data: "model:video" },
			],
			[{ text: "Kembali ke Menu Miss Yuki", callback_data: "cmd:start" }],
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
				pushed_at: "2026-11-30T04:48:00Z",
				description: "24/7 Free Telegram Bot Webhook & Studio UI (Miss Yuki)",
			},
			{
				name: "antigravity-autonomous-stack",
				html_url:
					"https://github.com/Eugenewijaya/antigravity-autonomous-stack",
				language: "Shell",
				pushed_at: "2026-11-30T03:29:00Z",
				description:
					"85 verified GitHub repos mega-pack for Google Antigravity IDE",
			},
			{
				name: "outing-sci-2026",
				html_url: "https://github.com/Eugenewijaya/outing-sci-2026",
				language: "TypeScript",
				pushed_at: "2026-11-29T09:56:00Z",
				description:
					"Event Command Center (Next.js 15 + Google Sheets API + PWA)",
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
		return `${idx + 1}. <a href="${escapeHtml(r.html_url)}"><b>${escapeHtml(r.name)}</b></a> · <code>${escapeHtml(lang)}</code> (${updated})`;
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
		{ text: "Buat Plan Kerja", callback_data: "cmd:plan" },
		{ text: "Menu Utama", callback_data: "cmd:start" },
	]);

	return {
		text: [
			`<b>Pantauan Global Proyek Boss (${escapeHtml(GITHUB_OWNER)})</b>`,
			live
				? "Eh, catatan proyeknya nggak hilang kok! Ini daftar proyek terbaru yang Yuki tarik langsung dari GitHub:"
				: "GitHub API lagi agak malu-malu, jadi Yuki tampilkan peta proyek terakhir dari memori global ya Boss:",
			"",
			...rows,
			"",
			"Pilih tombol proyek di bawah untuk inspeksi commit terakhir, atau ketik <code>/project nama-repo</code>.",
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
			text: "Sebutkan nama proyeknya ya Boss! Contoh: <code>/project outing-sci-2026</code> atau ketik <code>/projects</code>.",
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
						return `• <code>${escapeHtml(sha)}</code> ${escapeHtml(msg)}`;
					})
				: ["• <i>Belum ada data commit publik.</i>"];

		const modelAdvice = suggestModelForTask(
			`${repo.name} ${repo.language || ""} ${repo.description || ""}`,
		);

		return {
			text: [
				`<b>Laporan J.A.R.V.I.S. — ${escapeHtml(repo.full_name)}</b>`,
				repo.description ? `<i>${escapeHtml(repo.description)}</i>` : "",
				"",
				`• Bahasa: <code>${escapeHtml(repo.language || "Mixed")}</code> · Branch: <code>${escapeHtml(repo.default_branch || "main")}</code>`,
				`• Update terakhir: <code>${escapeHtml((repo.pushed_at || "").slice(0, 10))}</code> · Open issues: <code>${repo.open_issues_count ?? 0}</code>`,
				"",
				"<b>3 Commit Terakhir:</b>",
				...commitLines,
				"",
				`<b>Saran Model Miss Yuki:</b> <code>${escapeHtml(modelAdvice.tier)}</code>`,
				`<i>${escapeHtml(modelAdvice.reason)}</i>`,
			]
				.filter((line) => line !== null)
				.join("\n"),
			parse_mode: "HTML",
			disable_web_page_preview: true,
			reply_markup: {
				inline_keyboard: [
					[
						{ text: "Buat Plan Proyek Ini", callback_data: `plan:${safeName}` },
						{ text: "Buka di GitHub", url: repo.html_url },
					],
					[
						{ text: "Semua Proyek", callback_data: "cmd:projects" },
						{ text: "Saran Model", callback_data: "cmd:model" },
					],
				],
			},
		};
	} catch {
		return {
			text: `Waduh Boss, Yuki tidak menemukan repo publik <code>${escapeHtml(GITHUB_OWNER)}/${escapeHtml(safeName)}</code> (mungkin private atau salah ketik nama). Coba cek daftar lewat <code>/projects</code> ya~`,
			parse_mode: "HTML",
		};
	}
}

async function renderBriefReply(fetcher) {
	const { repos } = await fetchUserProjects(4, fetcher);
	const recent = repos
		.slice(0, 4)
		.map(
			(r) =>
				`• <b>${escapeHtml(r.name)}</b> (update <code>${escapeHtml((r.pushed_at || "").slice(0, 10))}</code>)`,
		);

	return {
		text: [
			"<b>Briefing Harian Miss Yuki · Mode J.A.R.V.I.S.</b>",
			"E-eh bentar Boss, kopinya Yuki hampir tumpah—aman kok! Ini ringkasan sistem global Anda sekarang:",
			"",
			"<b>Proyek Paling Aktif:</b>",
			...recent,
			"",
			"<b>Kesehatan Stack Global:</b>",
			`• Katalog: <code>${CATALOG.total_repositories} repos</code> · Ponytail 5: <code>Aktif (full)</code>`,
			"• Cloud & Biaya: <code>Vercel Hobby + GCP evidhuang@gmail.com (Rp 0)</code>",
			"• Long-Term Memory: <code>~/.antigravity-memory/yuki-memory.md</code>",
			"",
			"<b>Saran Yuki:</b> Mau lanjut proyek yang mana dulu Boss? Pilih di bawah, kendali penuh tetap di tangan Anda!",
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
				"<b>Mode Planning Interaktif — Miss Yuki</b>",
				"Kasih tahu Yuki tugas apa yang mau dikerjakan, nanti Yuki susun rencana ringkas ala Ponytail 5 + saran modelnya sebelum Boss setujui.",
				"",
				"Contoh: <code>/plan tambah halaman analitik di outing-sci-2026</code>",
			].join("\n"),
			parse_mode: "HTML",
			reply_markup: {
				inline_keyboard: [
					[
						{
							text: "Contoh Plan Fitur UI",
							callback_data: "plan:refactor UI landing page agar anti-slop",
						},
						{
							text: "Contoh Plan Video",
							callback_data:
								"plan:buat video promo 30 detik dengan bang-motion",
						},
					],
					[{ text: "Saran Model AI", callback_data: "cmd:model" }],
				],
			},
		};
	}

	const model = suggestModelForTask(task);
	return {
		text: [
			`<b>Rencana Kerja Miss Yuki (Menunggu Persetujuan Boss)</b>`,
			`<b>Target:</b> ${escapeHtml(task)}`,
			"",
			"<b>1. Scope & Prinsip Ponytail 5:</b>",
			"• Cek kode & helper yang sudah ada dulu — nol abstraksi tambahan yang tidak diminta.",
			"• Buat diff terkecil yang tuntas + 1 tes verifikasi pada logika penting.",
			"• Pastikan biaya tetap <code>Rp 0</code> (skip layanan berbayar otomatis).",
			"",
			`<b>2. Rekomendasi Model dari Yuki:</b> <code>${escapeHtml(model.tier)}</code>`,
			`• Efisiensi: ${escapeHtml(model.economy)}`,
			`• Alasan: ${escapeHtml(model.reason)}`,
			`• Tip Ponytail: ${escapeHtml(model.ponytailTip)}`,
			"",
			"Bagaimana Boss — setuju kita eksekusi dengan rencana ini atau mau ubah mode/model dulu?",
		].join("\n"),
		parse_mode: "HTML",
		reply_markup: {
			inline_keyboard: [
				[
					{ text: "Setujui (Ponytail Full)", callback_data: "approve:full" },
					{ text: "Hemat Ekstra (Ultra)", callback_data: "approve:ultra" },
				],
				[
					{ text: "Cek Opsi Model Lain", callback_data: "cmd:model" },
					{ text: "Menu Utama", callback_data: "cmd:start" },
				],
			],
		},
	};
}

function renderModelReply(category = "") {
	const presets = {
		quick: {
			title: "Tugas Cepat & Hemat Kuota",
			pick: "Flash / Flash Lite",
			detail:
				"Cocok untuk baca log, cari file, rename, edit copy, dan tanya cepat. Menghemat hingga ~70% kuota token harian Boss!",
		},
		ui: {
			title: "UI/UX Craft & Full-Stack Feature",
			pick: "Sonnet / Pro Standard",
			detail:
				"Paling pas buat desain anti-slop, komponen responsif, dan integrasi API multi-file dalam sekali jalan tanpa perlu revisi berkali-kali.",
		},
		deep: {
			title: "Arsitektur, Debugging Rumit & Audit Security",
			pick: "Opus / Pro Thinking",
			detail:
				"Pakai saat menangani race condition, migrasi database, arsitektur lintas layanan, atau audit kerentanan agar nol bug tersembunyi.",
		},
		video: {
			title: "Video Editing & Motion Graphics Studio",
			pick: "Sonnet / Pro + FFmpeg/bang-motion Lokal",
			detail:
				"Model menulis kode HTML/Remotion/FFmpeg yang deterministik, lalu render dijalankan 100% gratis di CPU VM lokal.",
		},
	};

	if (category && presets[category]) {
		const p = presets[category];
		return {
			text: [
				`<b>Saran Model Miss Yuki — ${escapeHtml(p.title)}</b>`,
				`• Pilihan Utama: <code>${escapeHtml(p.pick)}</code>`,
				`• Kenapa: ${escapeHtml(p.detail)}`,
				"• Bonus Hemat: Gabungkan dengan <code>/ponytail full</code> supaya output tetap padat & langsung tuntas.",
				"",
				"Keputusan tetap di tangan Boss — mau coba kategori lain atau langsung bikin <code>/plan</code>?",
			].join("\n"),
			parse_mode: "HTML",
			reply_markup: buildModelAdvisorKeyboard(),
		};
	}

	return {
		text: [
			"<b>Interactive Model Advisor — Miss Yuki</b>",
			"Hehe, biar kuota token Boss nggak cepat habis tapi hasil tetap kelas atas, pilih jenis pekerjaan yang mau Boss kerjakan sekarang:",
			"",
			"• <b>Ringan / Cepat:</b> <code>Flash / Flash Lite</code>",
			"• <b>UI Craft / Full-Stack:</b> <code>Sonnet / Pro</code>",
			"• <b>Arsitektur / Debug Berat:</b> <code>Opus / Pro Thinking</code>",
			"",
			"Atau langsung ketik <code>/plan &lt;deskripsi tugas&gt;</code> biar Yuki analisa otomatis!",
		].join("\n"),
		parse_mode: "HTML",
		reply_markup: buildModelAdvisorKeyboard(),
	};
}

function renderMemoryReply() {
	return {
		text: [
			"<b>Global Long-Term Memory — Miss Yuki</b>",
			"Tenang Boss, memori Yuki disimpan <b>global di luar folder editor</b> jadi ikut terbawa di semua proyek remote Anda:",
			"",
			`• File Memori VM: <code>${escapeHtml(YUKI_PROFILE.memoryPath)}</code>`,
			"• Backup Cloud: Google Drive <b>Antigravity Editor</b> (<code>yuki-memory.md</code>)",
			"• Preferensi Inti: <code>100% Gratis (Rp 0)</code> · Akun GCP <code>evidhuang@gmail.com</code>",
			"• Gaya Kerja: <code>Ponytail 5 (full)</code> + Anti-Slop UI + Planning interaktif sebelum eksekusi",
			"• Kendali Penuh: Semua keputusan besar & pemilihan model selalu menunggu persetujuan Boss.",
			"",
			"Setiap kali Boss memberi preferensi baru di Antigravity Remote Cloud, Yuki akan aktif mencatatnya ke memori global!",
		].join("\n"),
		parse_mode: "HTML",
		reply_markup: {
			inline_keyboard: [
				[
					{
						text: "Buka Folder Drive Hub",
						url: "https://drive.google.com/drive/folders/1ke7UfXe9NP7bP3H1aEgDkZRicWy6Scz1",
					},
					{ text: "Lihat Proyek Aktif", callback_data: "cmd:projects" },
				],
				[{ text: "Kembali ke Menu Utama", callback_data: "cmd:start" }],
			],
		},
	};
}

function renderPonytailReply(level = "full") {
	const descriptions = {
		lite: "<b>Level LITE:</b> Bangun persis yang diminta Boss, lalu sebutkan opsi lebih kecil dalam 1 baris agar Boss bisa pilih.",
		full: "<b>Level FULL (Default Aktif):</b> Diff terkecil yang tuntas, pakai stdlib/kode eksisting, nol boilerplate, 98% jalur berisiko tetap dites (-45% token, -53% baris kode).",
		ultra:
			"<b>Level ULTRA:</b> Selain hemat ekstrem, Yuki akan proaktif mempertanyakan fitur yang kurang perlu sebelum menulis 1 baris kode pun.",
	};
	const activeDesc = descriptions[level] || descriptions.full;

	return {
		text: [
			"<b>Ponytail 5 Token-Saving Mode (`DietrichGebert/ponytail`)</b>",
			'<i>"The best code is the code you never wrote."</i>',
			"",
			activeDesc,
			"",
			"<b>Yang TIDAK PERNAH dipotong Yuki:</b> validasi batas keamanan, error handling anti-hilang data, aksesibilitas, dan tes inti.",
		].join("\n"),
		parse_mode: "HTML",
		reply_markup: {
			inline_keyboard: [
				[
					{ text: "Lite", callback_data: "ponytail:lite" },
					{ text: "Full (Default)", callback_data: "ponytail:full" },
					{ text: "Ultra", callback_data: "ponytail:ultra" },
				],
				[{ text: "Kembali ke Menu Utama", callback_data: "cmd:start" }],
			],
		},
	};
}

function renderPillarReply(pillarSlug) {
	const meta = PILLAR_INDEX[pillarSlug];
	if (!meta) {
		return {
			text: "Pilar tidak ditemukan Boss~ Ketik <code>/stack</code> untuk melihat semua kategori ya.",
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
			? `\n<i>+${items.length - top.length} repo lain tersedia via</i> <code>/search ${escapeHtml(pillarSlug)}</code>`
			: "";

	return {
		text: `<b>${escapeHtml(meta.label)}</b> (${items.length} Repos Terverifikasi)\n\n${rows.join("\n\n")}${moreNote}`,
		parse_mode: "HTML",
		disable_web_page_preview: true,
		reply_markup: {
			inline_keyboard: [
				[
					{ text: "Menu Miss Yuki", callback_data: "cmd:start" },
					{
						text: "Katalog Web Live",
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
			text: "Ketik kata kunci setelah perintah ya Boss~ Contoh: <code>/search ffmpeg</code>, <code>/search ponytail</code>, atau <code>/search unslop</code>.",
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
				`Hmm, Yuki sudah bongkar semua 85 laci repo tapi belum ketemu <code>${escapeHtml(queryRaw.trim())}</code> nih Boss~`,
				"",
				`Kalau ini tugas baru yang mau dikerjakan, Yuki bisa langsung susunkan rencananya (saran model awal: <code>${escapeHtml(model.tier)}</code>). Mau dibuatkan planning-nya?`,
			].join("\n"),
			parse_mode: "HTML",
			reply_markup: {
				inline_keyboard: [
					[
						{
							text: "Buatkan Plan Sekarang",
							callback_data: `plan:${queryRaw.trim().slice(0, 48)}`,
						},
						{ text: "Cek Semua Proyek", callback_data: "cmd:projects" },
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
		text: `<b>Hasil Pencarian Yuki:</b> <code>${escapeHtml(queryRaw.trim())}</code> (${matches.length} ditemukan)\n\n${rows.join("\n\n")}`,
		parse_mode: "HTML",
		disable_web_page_preview: true,
	};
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
	if (input.startsWith("approve:")) {
		const lvl = input.slice("approve:".length);
		return {
			text: [
				`<b>Siap Boss! Plan disetujui dengan Ponytail <code>${escapeHtml(lvl)}</code>.</b>`,
				"Buka sesi Antigravity Remote Cloud di proyek mana saja — skill global <code>miss-yuki-assistant</code> &amp; <code>ponytail</code> sudah aktif tanpa perlu masuk folder editor!",
				"",
				"Ketik <code>/brief</code> kapan saja kalau mau cek update proyek berikutnya ya~",
			].join("\n"),
			parse_mode: "HTML",
			reply_markup: buildMainKeyboard(),
		};
	}
	if (input.startsWith("cmd:")) {
		return handleBotInput(`/${input.slice("cmd:".length)}`, context);
	}

	const normalized = input.replace(/^\/([a-zA-Z0-9_]+)@[A-Za-z0-9_]+/, "/$1");
	const [cmdRaw, ...rest] = normalized.split(/\s+/);
	const cmd = (cmdRaw || "").toLowerCase();
	const arg = rest.join(" ").trim();

	switch (cmd) {
		case "/start":
			return {
				text: [
					"<b>Halo Boss! Miss Yuki siap bertugas~ ✨</b>",
					"Eh bentar, kacamata Yuki miring—nah beres! Meski kadang agak ceroboh, sistem inti J.A.R.V.I.S. Yuki sudah online <b>24/7 global</b> untuk memantau semua proyek remote Anda.",
					"",
					`• Mode hemat token: <code>Ponytail 5 (full)</code>`,
					`• Katalog siap pakai: <b>${CATALOG.total_repositories} repositori terverifikasi</b>`,
					"• Kendali penuh: Yuki kasih <i>planning</i> &amp; <i>saran model</i>, keputusan akhir tetap di Boss!",
					"",
					"Mau mulai dari mana hari ini?",
				].join("\n"),
				parse_mode: "HTML",
				reply_markup: buildMainKeyboard(),
			};

		case "/brief":
		case "/update":
			return renderBriefReply(fetcher);

		case "/projects":
			return renderProjectsReply(fetcher);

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
				return `• <b>${escapeHtml(p.label)}</b> — ${count} repos (${p.command})`;
			});
			return {
				text: [
					`<b>Antigravity Autonomous Stack (${CATALOG.total_repositories} Repos)</b>`,
					"",
					...counts,
					"",
					"Pilih tombol kategori atau ketik <code>/search &lt;kata kunci&gt;</code> ya Boss!",
				].join("\n"),
				parse_mode: "HTML",
				reply_markup: {
					inline_keyboard: [
						[
							{ text: "Video Studio (18)", callback_data: "pillar:video" },
							{ text: "SWE Architect (17)", callback_data: "pillar:swe" },
						],
						[
							{ text: "Anti-Slop (12)", callback_data: "pillar:anti-slop" },
							{ text: "Browser Gratis (12)", callback_data: "pillar:browser" },
						],
						[
							{ text: "Cloud & QA (15)", callback_data: "pillar:cloud-qa" },
							{
								text: "Antigravity Native (11)",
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
					"<b>1-Line Global Remote Cloud Bootstrap (100% Gratis)</b>",
					"",
					"<code>curl -fsSL https://raw.githubusercontent.com/Eugenewijaya/antigravity-autonomous-stack/main/scripts/remote-bootstrap.sh | GCP_ACCOUNT=evidhuang@gmail.com bash</code>",
					"",
					"<b>Tautan Global Boss:</b>",
					'• <a href="https://github.com/Eugenewijaya/antigravity-autonomous-stack">GitHub 85-Repo Stack</a>',
					'• <a href="https://eugenewijaya.github.io/antigravity-autonomous-stack/">Interactive 85-Repo Catalog</a>',
					'• <a href="https://drive.google.com/drive/folders/1ke7UfXe9NP7bP3H1aEgDkZRicWy6Scz1">Google Drive: Antigravity Editor</a>',
				].join("\n"),
				parse_mode: "HTML",
				disable_web_page_preview: true,
			};

		case "/status":
		case "/ping":
			return {
				text: [
					"<b>Status Sistem Miss Yuki: ONLINE 24/7</b>",
					`• Persona: <code>${escapeHtml(YUKI_PROFILE.name)} (J.A.R.V.I.S. Core)</code>`,
					`• Hemat Token: <code>${escapeHtml(YUKI_PROFILE.tokenMode)}</code>`,
					`• Mode / Region: <code>${escapeHtml(mode)}</code> · <code>${escapeHtml(region)}</code>`,
					`• Katalog: <code>${CATALOG.total_repositories} repos</code> · Global Memory aktif`,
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
				text: `<b>Menu Kendali Global Miss Yuki</b>\n\n${list.join("\n")}\n\n<i>Tip: Kirim teks biasa apa saja untuk cari repo atau langsung minta dibuatkan planning!</i>`,
				parse_mode: "HTML",
			};
		}

		default:
			if (input && !input.startsWith("/")) {
				return renderSearchReply(input);
			}
			return {
				text: `Eh, perintah <code>${escapeHtml(cmd || input)}</code> belum ada di buku catatan Yuki nih Boss~ Ketik <code>/help</code> untuk lihat semua tombol kendali ya!`,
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
