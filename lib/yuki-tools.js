import fs from "node:fs";
import {
	addMemoryNote,
	clearPendingAction,
	createOrder,
	getAntigravityNodeStatus,
	getBridgeJob,
	getCloudSkill,
	getPendingAction,
	isFirestoreConfigured,
	listCloudSkills,
	listCollection,
	listOrders,
	loadGlobalContext,
	loadMemoryNotes,
	loadRuntimeConfig,
	saveRuntimeConfig,
	setPendingAction,
	submitBridgeJob,
} from "./firestore.js";

const CATALOG_PATH = new URL("../data/repos-85.json", import.meta.url);
const CATALOG = JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"));
const GITHUB_OWNER = process.env.GITHUB_OWNER || "Eugenewijaya";

export const ALLOWED_FREE_MODELS = [
	"gemini-4-hydrogen",
	"gemini-3.8-flash",
	"gemini-3.5-flash",
	"gemini-3.5-flash-lite",
	"gemini-3.1-flash-lite",
];

// Fallback in-memory pending actions for local unit tests without Firestore
const LOCAL_PENDING = new Map();

export function redactSecrets(input) {
	return String(input ?? "")
		.replace(/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b/g, "[REDACTED_GH]")
		.replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, "[REDACTED_GH_PAT]")
		.replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_GAPI]")
		.replace(/\b\d{6,15}:[A-Za-z0-9_-]{25,80}\b/g, "[REDACTED_TG]")
		.replace(/Bearer\s+[A-Za-z0-9._-]{20,}/gi, "Bearer [REDACTED]")
		.replace(
			/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
			"[REDACTED_KEY]",
		);
}

export function isOwnerChat(chatId, ownerEnv = process.env.OWNER_TELEGRAM_ID) {
	if (!ownerEnv) return true;
	const allowed = String(ownerEnv)
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
	if (allowed.length === 0) return true;
	return allowed.includes(String(chatId ?? "").trim());
}

async function fetchJson(
	url,
	{
		method = "GET",
		headers = {},
		body = null,
		timeoutMs = 5500,
		fetchImpl = fetch,
	} = {},
) {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const res = await fetchImpl(url, {
			method,
			headers,
			...(body ? { body: JSON.stringify(body) } : {}),
			signal: controller.signal,
		});
		const text = await res.text();
		let data = null;
		try {
			data = text ? JSON.parse(text) : null;
		} catch {
			data = { raw: text };
		}
		return { ok: res.ok, status: res.status, data };
	} finally {
		clearTimeout(timer);
	}
}

function githubHeaders(token = process.env.GITHUB_TOKEN) {
	const h = {
		Accept: "application/vnd.github+json",
		"User-Agent": "antigravity-telebridge-miss-yuki",
	};
	if (token) h.Authorization = `Bearer ${token.trim()}`;
	return h;
}

async function waitForBridgeJob(jobId, timeoutMs = 5500, opts = {}) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		await new Promise((r) => setTimeout(r, 450));
		const doc = await getBridgeJob(jobId, opts);
		if (doc && (doc.status === "done" || doc.status === "error")) {
			return doc;
		}
	}
	return null;
}

export const YUKI_TOOL_DECLARATIONS = [
	{
		name: "list_installed_skills",
		description:
			"Cek jumlah pasti dan daftar lengkap semua skill, upstream pack, dan repo yang terpasang di mesin Antigravity Eugene (termasuk yang paling baru dipasang otomatis).",
		parameters: {
			type: "OBJECT",
			properties: {
				filter: {
					type: "STRING",
					description: "Opsional kata kunci untuk memfilter skill tertentu.",
				},
			},
		},
	},
	{
		name: "read_skill_playbook",
		description:
			"Baca instruksi lengkap dan cara pakai dari skill tertentu yang sudah dipelajari Yuki (misal: n8n-nod, stitch-skills, ffmpeg-skill, vibe-security-docs, animation-motion-skills, ponytail, video-editor-studio, anti-slop-guardrails, dll).",
		parameters: {
			type: "OBJECT",
			properties: {
				query: {
					type: "STRING",
					description: "Nama skill atau topik yang dicari.",
				},
			},
			required: ["query"],
		},
	},
	{
		name: "search_repo_stack",
		description:
			"Cari repo siap pakai di katalog 85-repo Antigravity Autonomous Stack (semua Rp 0).",
		parameters: {
			type: "OBJECT",
			properties: {
				query: {
					type: "STRING",
					description: "Kata kunci pencarian repo/tool.",
				},
			},
			required: ["query"],
		},
	},
	{
		name: "list_github_repos",
		description:
			"Lihat daftar repositori GitHub Eugene terbaru (termasuk repo private jika GITHUB_TOKEN atau Antigravity VM online).",
		parameters: {
			type: "OBJECT",
			properties: {
				limit: {
					type: "INTEGER",
					description: "Jumlah repo yang ditampilkan (default 12).",
				},
			},
		},
	},
	{
		name: "inspect_github_repo",
		description:
			"Cek detail repo GitHub Eugene (branch, 5 commit terakhir, open issues/PR) atau baca isi file tertentu di dalam repo tersebut.",
		parameters: {
			type: "OBJECT",
			properties: {
				repo: {
					type: "STRING",
					description:
						"Nama repo GitHub milik Eugene, misalnya outing-sci-2026.",
				},
				filePath: {
					type: "STRING",
					description:
						"Opsional path file di dalam repo yang ingin dibaca isinya, misal README.md atau package.json.",
				},
			},
			required: ["repo"],
		},
	},
	{
		name: "check_vercel_status",
		description:
			"Pantau status proyek & deployment Vercel milik Eugene secara live (termasuk status READY/ERROR dan URL produksi).",
		parameters: {
			type: "OBJECT",
			properties: {
				projectName: {
					type: "STRING",
					description:
						"Opsional nama proyek Vercel tertentu. Kosongkan untuk melihat daftar semua proyek Vercel.",
				},
			},
		},
	},
	{
		name: "check_antigravity_status",
		description:
			"Cek apakah mesin remote Antigravity Full-Access milik Eugene sedang ONLINE saat ini, beserta jumlah skill, repo lokal, dan konfigurasi model aktif Yuki.",
		parameters: {
			type: "OBJECT",
			properties: {},
		},
	},
	{
		name: "run_antigravity_read",
		description:
			"Jalankan pengecekan baca-saja (read-only) langsung di mesin Antigravity Eugene yang punya akses penuh ke Google Drive, Vercel CLI, GitHub CLI, workspace lokal, dan seluruh 1.600+ SKILL.md.",
		parameters: {
			type: "OBJECT",
			properties: {
				capability: {
					type: "STRING",
					description:
						"Pilih salah satu: drive_ls, drive_search, drive_read, workspace_status, read_local_file, deep_skill_search, vercel_live, gh_live.",
				},
				target: {
					type: "STRING",
					description:
						"Target opsional: nama repo, ID file Drive, path file lokal, atau proyek Vercel.",
				},
				query: {
					type: "STRING",
					description: "Kata kunci pencarian atau argumen tambahan.",
				},
			},
			required: ["capability"],
		},
	},
	{
		name: "remember_note",
		description:
			"Simpan catatan, aturan, domain, atau preferensi baru Eugene ke memori jangka panjang Yuki secara permanen (otomatis sinkron ke Firestore & Antigravity lokal).",
		parameters: {
			type: "OBJECT",
			properties: {
				note: {
					type: "STRING",
					description: "Isi hal yang perlu diingat Yuki.",
				},
				category: {
					type: "STRING",
					description: "Kategori singkat: project, preference, infra, general.",
				},
			},
			required: ["note"],
		},
	},
	{
		name: "list_memory_and_orders",
		description:
			"Lihat catatan memori tersimpan, antrean tugas Antigravity (yuki_orders), dan status job eksekusi terbaru.",
		parameters: {
			type: "OBJECT",
			properties: {},
		},
	},
	{
		name: "update_yuki_settings",
		description:
			"Ubah konfigurasi server Yuki secara live (model base gratis, thinkingLevel, atau level hemat token Ponytail). Hanya mendukung model gratis (Rp 0): gemini-4-hydrogen, gemini-3.8-flash, gemini-3.5-flash, gemini-3.5-flash-lite, gemini-3.1-flash-lite.",
		parameters: {
			type: "OBJECT",
			properties: {
				primaryModel: {
					type: "STRING",
					description: "Model base utama gratis yang diinginkan.",
				},
				thinkingLevel: {
					type: "STRING",
					description:
						"Level berpikir untuk Gemini 4 Hydrogen: LOW, MEDIUM, atau HIGH.",
				},
				ponytailLevel: {
					type: "STRING",
					description: "Level hemat token Ponytail: lite, full, atau ultra.",
				},
			},
		},
	},
	{
		name: "propose_write_action",
		description:
			"WAJIB dipanggil sebelum melakukan aksi tulis/eksekusi (buat repo baru, commit file, buka issue, redeploy Vercel, install skill/repo baru, jalankan tes/deploy, atau tugas coding berat di Antigravity). Menyimpan rencana supaya Eugene bisa konfirmasi dulu.",
		parameters: {
			type: "OBJECT",
			properties: {
				actionType: {
					type: "STRING",
					description:
						"Jenis aksi: create_repo, commit_file, create_issue, deploy_vercel, install_skill_or_repo, run_project_checks, antigravity_task, github_worker_task.",
				},
				title: {
					type: "STRING",
					description: "Judul singkat aksi yang akan dijalankan.",
				},
				target: {
					type: "STRING",
					description: "Nama repo/proyek/URL skill yang menjadi target.",
				},
				details: {
					type: "STRING",
					description: "Rincian singkat & konkret apa yang akan dilakukan.",
				},
				recommendedModel: {
					type: "STRING",
					description:
						"Saran model kerja: Gemini 4 Hydrogen (cepat), Sonnet / Pro (UI & fitur), atau Opus / Carbon Thinking (debug/arsitektur berat).",
				},
				payload: {
					type: "OBJECT",
					description:
						"Data tambahan opsional, misal { filePath, content, commitMessage, isPrivate, command }.",
				},
			},
			required: ["actionType", "title", "target", "details"],
		},
	},
	{
		name: "confirm_pending_action",
		description:
			"Jalankan atau batalkan aksi tulis/eksekusi yang sebelumnya sudah diusulkan lewat propose_write_action setelah Eugene menjawab setuju (misal 'oke', 'gas', 'lanjut') atau batal.",
		parameters: {
			type: "OBJECT",
			properties: {
				approved: {
					type: "BOOLEAN",
					description:
						"true jika Eugene menyetujui eksekusi, false jika dibatalkan.",
				},
				selectedModel: {
					type: "STRING",
					description: "Opsional model yang dipilih Eugene.",
				},
			},
			required: ["approved"],
		},
	},
];

async function executeConfirmedAction(pending, selectedModel, ctx) {
	const fsOpts = { fetchImpl: ctx.fetchImpl };
	let payload = {};
	try {
		payload = JSON.parse(pending.payloadJson || "{}");
	} catch {
		payload = {};
	}
	const modelChoice =
		selectedModel || pending.recommendedModel || "gemini-4-hydrogen";
	const ghToken = process.env.GITHUB_TOKEN || "";
	const nodeStatus = ctx.useCloudStore
		? await getAntigravityNodeStatus(fsOpts)
		: { online: false };

	// 1. Direct GitHub API execution when GITHUB_TOKEN is available for fast repo/issue/file ops
	if (ghToken && pending.actionType === "create_repo") {
		const repoName = String(pending.target || "")
			.trim()
			.replace(/[^A-Za-z0-9._-]/g, "-");
		const res = await fetchJson("https://api.github.com/user/repos", {
			method: "POST",
			headers: {
				...githubHeaders(ghToken),
				"Content-Type": "application/json",
			},
			body: {
				name: repoName,
				description: pending.details.slice(0, 200),
				private: Boolean(payload.isPrivate),
				auto_init: true,
			},
			fetchImpl: ctx.fetchImpl,
		});
		if (res.ok) {
			return {
				executed: true,
				runner: "github-api",
				url: res.data?.html_url,
				summary: `Repo ${res.data?.full_name} berhasil dibuat langsung di GitHub.`,
			};
		}
	}

	if (ghToken && pending.actionType === "create_issue") {
		const repo = String(pending.target || "").replace(/[^A-Za-z0-9._-]/g, "");
		const res = await fetchJson(
			`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(repo)}/issues`,
			{
				method: "POST",
				headers: {
					...githubHeaders(ghToken),
					"Content-Type": "application/json",
				},
				body: {
					title: pending.title,
					body: pending.details,
				},
				fetchImpl: ctx.fetchImpl,
			},
		);
		if (res.ok) {
			return {
				executed: true,
				runner: "github-api",
				url: res.data?.html_url,
				summary: `Issue #${res.data?.number} berhasil dibuat di ${repo}.`,
			};
		}
	}

	if (
		ghToken &&
		pending.actionType === "commit_file" &&
		payload.filePath &&
		payload.content
	) {
		const repo = String(pending.target || "").replace(/[^A-Za-z0-9._-]/g, "");
		const pathClean = String(payload.filePath).replace(/^\/+/, "");
		const url = `https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(repo)}/contents/${pathClean}`;
		const existing = await fetchJson(url, {
			headers: githubHeaders(ghToken),
			fetchImpl: ctx.fetchImpl,
		});
		const res = await fetchJson(url, {
			method: "PUT",
			headers: {
				...githubHeaders(ghToken),
				"Content-Type": "application/json",
			},
			body: {
				message:
					payload.commitMessage || `chore: update ${pathClean} via Miss Yuki`,
				content: Buffer.from(String(payload.content), "utf8").toString(
					"base64",
				),
				...(existing.ok && existing.data?.sha
					? { sha: existing.data.sha }
					: {}),
			},
			fetchImpl: ctx.fetchImpl,
		});
		if (res.ok) {
			return {
				executed: true,
				runner: "github-api",
				url: res.data?.commit?.html_url,
				summary: `File ${pathClean} di ${repo} sudah di-commit.`,
			};
		}
	}

	// 2. Live Antigravity Full-Access Bridge (if Antigravity VM is ONLINE right now!)
	if (ctx.useCloudStore && nodeStatus.online) {
		const job = await submitBridgeJob(
			{
				mode: "execute",
				capability: pending.actionType,
				target: pending.target,
				query: JSON.stringify({
					title: pending.title,
					details: pending.details,
					payload,
				}),
				chatId: ctx.chatId,
				confirmedByOwner: true,
				notifyTelegram: true,
				recommendedModel: modelChoice,
			},
			fsOpts,
		);
		// Also log into yuki_orders for permanent audit trail
		const order = await createOrder(
			{
				type: pending.actionType === "create_repo" ? "new_project" : "task",
				projectName: pending.target || "global",
				spec: `${pending.title}: ${pending.details}`,
				recommendedModel: modelChoice,
				chatId: ctx.chatId,
			},
			fsOpts,
		);
		// Wait briefly in case it's a quick action (like create_repo / checks)
		const fastDone = job ? await waitForBridgeJob(job.id, 4500, fsOpts) : null;
		if (fastDone) {
			return {
				executed: fastDone.status === "done",
				runner: "antigravity-vm-live",
				jobId: job.id,
				orderId: order?.id,
				output: redactSecrets(fastDone.result || fastDone.error),
			};
		}
		return {
			executed: "running",
			runner: "antigravity-vm-live",
			jobId: job?.id,
			orderId: order?.id,
			summary:
				"Antigravity VM sedang ONLINE dan langsung mengeksekusi tugas ini di latar belakang. Hasil lengkapnya akan otomatis dikirim ke chat Telegram ini begitu selesai.",
		};
	}

	// 3. Opsi A Fallback: GitHub Actions Worker via repository_dispatch (if GITHUB_TOKEN is set)
	if (
		ghToken &&
		["github_worker_task", "run_project_checks", "antigravity_task"].includes(
			pending.actionType,
		)
	) {
		const dispatchRes = await fetchJson(
			`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/antigravity-telebridge/dispatches`,
			{
				method: "POST",
				headers: {
					...githubHeaders(ghToken),
					"Content-Type": "application/json",
				},
				body: {
					event_type: "yuki_execute",
					client_payload: {
						actionType: pending.actionType,
						target: pending.target,
						title: pending.title,
						details: pending.details,
						model: modelChoice,
					},
				},
				fetchImpl: ctx.fetchImpl,
			},
		);
		if (dispatchRes.ok) {
			return {
				executed: "dispatched",
				runner: "github-actions-worker",
				summary:
					"Antigravity VM lagi pause, jadi tugas ini langsung dikirim ke GitHub Actions Worker (Rp 0). Hasilnya akan masuk ke Telegram begitu selesai.",
			};
		}
	}

	// 4. Queue to Firestore so the instant Antigravity VM wakes up, yuki-brain daemon picks it up!
	let order = null;
	let job = null;
	if (ctx.useCloudStore) {
		order = await createOrder(
			{
				type: pending.actionType === "create_repo" ? "new_project" : "task",
				projectName: pending.target || "global",
				spec: `${pending.title}: ${pending.details}`,
				recommendedModel: modelChoice,
				chatId: ctx.chatId,
			},
			fsOpts,
		);
		job = await submitBridgeJob(
			{
				mode: "execute",
				capability: pending.actionType,
				target: pending.target,
				query: JSON.stringify({
					title: pending.title,
					details: pending.details,
					payload,
				}),
				chatId: ctx.chatId,
				confirmedByOwner: true,
				notifyTelegram: true,
				recommendedModel: modelChoice,
			},
			fsOpts,
		);
	}
	return {
		executed: "queued",
		runner: "antigravity-queue",
		orderId: order?.id || "local-queued",
		jobId: job?.id || null,
		summary:
			"Mesin Antigravity lagi tidur sekarang, jadi ordernya udah masuk antrean cloud (yuki_bridge_jobs + yuki_orders). Begitu VM Antigravity aktif lagi, daemon Yuki otomatis langsung jalanin dan kirim hasilnya ke sini.",
	};
}

export async function executeYukiTool(name, args = {}, ctx = {}) {
	const fetchImpl = ctx.fetchImpl || fetch;
	const useCloudStore =
		ctx.useCloudStore !== undefined
			? ctx.useCloudStore
			: isFirestoreConfigured();
	const fsOpts = { fetchImpl };
	const ownerOk = isOwnerChat(ctx.chatId, ctx.ownerTelegramId);

	const requireOwner = () => {
		if (!ownerOk) {
			return {
				error:
					"Akses ditolak: fitur ini dikunci khusus untuk akun Telegram pemilik (Eugene).",
			};
		}
		return null;
	};

	switch (name) {
		case "list_installed_skills": {
			const filter = String(args.filter || "")
				.trim()
				.toLowerCase();
			let cloudSkills = [];
			let globalCtx = null;
			if (useCloudStore) {
				[cloudSkills, globalCtx] = await Promise.all([
					listCloudSkills(50, fsOpts),
					loadGlobalContext(fsOpts),
				]);
			}
			const filtered = filter
				? cloudSkills.filter((s) =>
						`${s.name} ${s.description} ${s.category || ""}`
							.toLowerCase()
							.includes(filter),
					)
				: cloudSkills;
			return {
				activeGlobalSkillsCount: cloudSkills.length,
				upstreamSkillReposCount: globalCtx?.upstreamPacksCount || 25,
				totalSkillMarkdownFiles: globalCtx?.totalSkillDocs || 1631,
				curatedStackReposCount: CATALOG.total_repositories,
				skills: filtered.slice(0, 25).map((s) => ({
					name: s.name || s._id,
					description: String(s.description || "").slice(0, 160),
					source: s.source || "global",
				})),
				summaryText: globalCtx?.skillsSummary || "",
			};
		}

		case "read_skill_playbook": {
			const q = String(args.query || "")
				.trim()
				.toLowerCase();
			if (!q) return { error: "Query skill kosong." };
			if (useCloudStore) {
				const exact = await getCloudSkill(q, fsOpts);
				if (exact) {
					return {
						found: true,
						source: "cloud-skill-brain",
						name: exact.name || exact._id,
						description: exact.description,
						playbook: redactSecrets(
							String(exact.playbook || "").slice(0, 3500),
						),
					};
				}
				const all = await listCloudSkills(50, fsOpts);
				const match = all.find((s) =>
					`${s.name} ${s._id} ${s.description}`.toLowerCase().includes(q),
				);
				if (match) {
					return {
						found: true,
						source: "cloud-skill-brain",
						name: match.name || match._id,
						description: match.description,
						playbook: redactSecrets(
							String(match.playbook || "").slice(0, 3500),
						),
					};
				}
				// Try live Antigravity Bridge deep search across all 1,631 upstream SKILL.md files!
				if (ownerOk) {
					const status = await getAntigravityNodeStatus(fsOpts);
					if (status.online) {
						const job = await submitBridgeJob(
							{
								mode: "read",
								capability: "deep_skill_search",
								query: q,
								chatId: ctx.chatId,
								confirmedByOwner: true,
							},
							fsOpts,
						);
						const done = job
							? await waitForBridgeJob(job.id, 5500, fsOpts)
							: null;
						if (done?.status === "done") {
							return {
								found: true,
								source: "antigravity-vm-1631-index",
								playbook: redactSecrets(done.result),
							};
						}
					}
				}
			}
			// Fallback search in 85-repo catalog
			const catMatches = CATALOG.repositories
				.filter((r) =>
					`${r.full_name} ${r.summary} ${r.pillar}`.toLowerCase().includes(q),
				)
				.slice(0, 5);
			return {
				found: catMatches.length > 0,
				source: "catalog-85",
				matches: catMatches.map((r) => ({
					name: r.full_name,
					summary: r.summary,
					install: r.install_command,
				})),
			};
		}

		case "search_repo_stack": {
			const q = String(args.query || "")
				.trim()
				.toLowerCase();
			const matches = CATALOG.repositories
				.filter((r) =>
					`${r.full_name} ${r.pillar} ${r.pillar_slug} ${r.summary} ${r.install_command}`
						.toLowerCase()
						.includes(q),
				)
				.sort((a, b) => b.stars - a.stars)
				.slice(0, 8);
			return {
				totalMatched: matches.length,
				totalInCatalog: CATALOG.total_repositories,
				repos: matches.map((r) => ({
					name: r.full_name,
					pillar: r.pillar,
					stars: r.stars,
					summary: r.summary,
					install: r.install_command,
					url: r.url,
				})),
			};
		}

		case "list_github_repos": {
			const limit = Math.min(Math.max(Number(args.limit) || 12, 1), 30);
			const ghToken = ownerOk ? process.env.GITHUB_TOKEN || "" : "";
			const endpoint = ghToken
				? `https://api.github.com/user/repos?sort=pushed&per_page=${limit}&affiliation=owner`
				: `https://api.github.com/users/${encodeURIComponent(GITHUB_OWNER)}/repos?sort=pushed&per_page=${limit}`;
			const res = await fetchJson(endpoint, {
				headers: githubHeaders(ghToken),
				fetchImpl,
			});
			const globalCtx = useCloudStore ? await loadGlobalContext(fsOpts) : null;
			if (res.ok && Array.isArray(res.data)) {
				return {
					live: true,
					includesPrivateFromApi: Boolean(ghToken),
					repos: res.data.map((r) => ({
						name: r.name,
						private: Boolean(r.private),
						language: r.language || "Mixed",
						updated: (r.pushed_at || "").slice(0, 10),
						description: (r.description || "").slice(0, 100),
						url: r.html_url,
					})),
					syncedAllReposNote: !ghToken ? globalCtx?.reposSummary || "" : "",
				};
			}
			return {
				live: false,
				syncedReposSummary: globalCtx?.reposSummary || "",
			};
		}

		case "inspect_github_repo": {
			const repo = String(args.repo || "")
				.trim()
				.replace(/[^A-Za-z0-9._-]/g, "");
			if (!repo) return { error: "Nama repo tidak valid." };
			const ghToken = ownerOk ? process.env.GITHUB_TOKEN || "" : "";
			const headers = githubHeaders(ghToken);

			if (args.filePath) {
				const cleanPath = String(args.filePath).replace(/^\/+/, "");
				const fileRes = await fetchJson(
					`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(repo)}/contents/${cleanPath}`,
					{ headers, fetchImpl },
				);
				if (fileRes.ok && fileRes.data?.content) {
					const decoded = Buffer.from(fileRes.data.content, "base64").toString(
						"utf8",
					);
					return {
						repo,
						filePath: cleanPath,
						content: redactSecrets(decoded.slice(0, 3200)),
						truncated: decoded.length > 3200,
					};
				}
				// Fallback: ask live Antigravity Bridge to read local/gh file if VM is online
				if (ownerOk && useCloudStore) {
					const status = await getAntigravityNodeStatus(fsOpts);
					if (status.online) {
						const job = await submitBridgeJob(
							{
								mode: "read",
								capability: "read_local_file",
								target: `${repo}/${cleanPath}`,
								chatId: ctx.chatId,
								confirmedByOwner: true,
							},
							fsOpts,
						);
						const done = job
							? await waitForBridgeJob(job.id, 5000, fsOpts)
							: null;
						if (done?.status === "done") {
							return {
								repo,
								filePath: cleanPath,
								source: "antigravity-vm-live",
								content: redactSecrets(done.result),
							};
						}
					}
				}
				return {
					error: `File ${cleanPath} di ${repo} tidak bisa dibaca (HTTP ${fileRes.status} — mungkin repo private dan Antigravity VM sedang offline).`,
				};
			}

			const [meta, commits, issues] = await Promise.all([
				fetchJson(
					`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(repo)}`,
					{ headers, fetchImpl },
				),
				fetchJson(
					`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(repo)}/commits?per_page=5`,
					{ headers, fetchImpl },
				),
				fetchJson(
					`https://api.github.com/repos/${encodeURIComponent(GITHUB_OWNER)}/${encodeURIComponent(repo)}/issues?state=open&per_page=5`,
					{ headers, fetchImpl },
				),
			]);
			if (!meta.ok) {
				return {
					error: `Repo ${repo} belum bisa diakses lewat GitHub API (HTTP ${meta.status}).`,
				};
			}
			return {
				name: meta.data.name,
				private: Boolean(meta.data.private),
				description: meta.data.description,
				defaultBranch: meta.data.default_branch,
				language: meta.data.language,
				pushedAt: meta.data.pushed_at,
				openIssues: meta.data.open_issues_count,
				url: meta.data.html_url,
				recentCommits: Array.isArray(commits.data)
					? commits.data.map((c) => ({
							sha: String(c.sha || "").slice(0, 7),
							message: String(c.commit?.message || "").split("\n")[0],
							date: (c.commit?.author?.date || "").slice(0, 10),
						}))
					: [],
				openItems: Array.isArray(issues.data)
					? issues.data.map((i) => ({
							number: i.number,
							title: i.title,
							isPr: Boolean(i.pull_request),
						}))
					: [],
			};
		}

		case "check_vercel_status": {
			const denied = requireOwner();
			if (denied) return denied;
			const projectName = String(args.projectName || "").trim();
			const vercelToken = process.env.VERCEL_API_TOKEN || "";

			if (vercelToken) {
				const url = projectName
					? `https://api.vercel.com/v6/deployments?projectId=${encodeURIComponent(projectName)}&limit=5`
					: "https://api.vercel.com/v9/projects?limit=20";
				const res = await fetchJson(url, {
					headers: { Authorization: `Bearer ${vercelToken.trim()}` },
					fetchImpl,
				});
				if (res.ok) {
					if (projectName && Array.isArray(res.data?.deployments)) {
						return {
							live: true,
							source: "vercel-api",
							deployments: res.data.deployments.map((d) => ({
								uid: d.uid,
								state: d.state || d.readyState,
								url: d.url ? `https://${d.url}` : "",
								target: d.target || "preview",
								created: d.created ? new Date(d.created).toISOString() : "",
							})),
						};
					}
					if (Array.isArray(res.data?.projects)) {
						return {
							live: true,
							source: "vercel-api",
							projects: res.data.projects.map((p) => ({
								name: p.name,
								framework: p.framework || "static",
								updatedAt: p.updatedAt
									? new Date(p.updatedAt).toISOString().slice(0, 10)
									: "",
							})),
						};
					}
				}
			}

			// Fallback 1: Live Antigravity Bridge running `vercel` CLI!
			if (useCloudStore) {
				const status = await getAntigravityNodeStatus(fsOpts);
				if (status.online) {
					const job = await submitBridgeJob(
						{
							mode: "read",
							capability: "vercel_live",
							target: projectName,
							chatId: ctx.chatId,
							confirmedByOwner: true,
						},
						fsOpts,
					);
					const done = job
						? await waitForBridgeJob(job.id, 5500, fsOpts)
						: null;
					if (done?.status === "done") {
						return {
							live: true,
							source: "antigravity-vm-vercel-cli",
							output: redactSecrets(done.result),
						};
					}
				}
				const globalCtx = await loadGlobalContext(fsOpts);
				if (globalCtx?.vercelSummary) {
					return {
						live: false,
						source: "firestore-synced-snapshot",
						syncedAt: globalCtx.updatedAt,
						projectsSummary: globalCtx.vercelSummary,
					};
				}
			}
			return {
				live: false,
				note: "Belum ada snapshot Vercel. Aktifkan Antigravity VM atau pasang VERCEL_API_TOKEN untuk cek live.",
			};
		}

		case "check_antigravity_status": {
			const denied = requireOwner();
			if (denied) return denied;
			if (!useCloudStore) {
				return { online: false, note: "Cloud Firestore belum aktif." };
			}
			const [nodeStatus, runtimeCfg, globalCtx] = await Promise.all([
				getAntigravityNodeStatus(fsOpts),
				loadRuntimeConfig(fsOpts),
				loadGlobalContext(fsOpts),
			]);
			return {
				antigravityVmOnline: nodeStatus.online,
				lastHeartbeatSecondsAgo: nodeStatus.lastSeenSec,
				hostname: nodeStatus.node?.hostname || "antigravity-vm",
				activeSkillsCount:
					nodeStatus.node?.activeSkillsCount ||
					globalCtx?.activeSkillsCount ||
					0,
				totalSkillDocs:
					nodeStatus.node?.totalSkillDocs || globalCtx?.totalSkillDocs || 1631,
				localRepos: nodeStatus.node?.localRepos || [],
				runtimeModel: runtimeCfg.primaryModel,
				thinkingLevel: runtimeCfg.thinkingLevel,
				ponytailLevel: runtimeCfg.ponytailLevel,
			};
		}

		case "run_antigravity_read": {
			const denied = requireOwner();
			if (denied) return denied;
			const allowedCaps = new Set([
				"drive_ls",
				"drive_search",
				"drive_read",
				"workspace_status",
				"read_local_file",
				"deep_skill_search",
				"vercel_live",
				"gh_live",
			]);
			const cap = String(args.capability || "").trim();
			if (!allowedCaps.has(cap)) {
				return { error: `Capability read tidak dikenal: ${cap}` };
			}
			if (!useCloudStore) {
				return { error: "Cloud bridge butuh Firestore aktif." };
			}
			const status = await getAntigravityNodeStatus(fsOpts);
			if (!status.online) {
				const globalCtx = await loadGlobalContext(fsOpts);
				return {
					online: false,
					message:
						"Mesin Antigravity sedang pause/tidur, jadi aku pakai data sinkronisasi terakhir dulu ya.",
					cachedDrive: cap.startsWith("drive")
						? globalCtx?.driveSummary
						: undefined,
					cachedVercel:
						cap === "vercel_live" ? globalCtx?.vercelSummary : undefined,
					cachedRepos: cap === "gh_live" ? globalCtx?.reposSummary : undefined,
				};
			}
			const job = await submitBridgeJob(
				{
					mode: "read",
					capability: cap,
					target: String(args.target || ""),
					query: String(args.query || ""),
					chatId: ctx.chatId,
					confirmedByOwner: true,
				},
				fsOpts,
			);
			const done = job ? await waitForBridgeJob(job.id, 5800, fsOpts) : null;
			if (done) {
				return {
					online: true,
					status: done.status,
					output: redactSecrets(done.result || done.error || "(kosong)"),
				};
			}
			return {
				online: true,
				status: "timeout_waiting",
				jobId: job?.id,
				message:
					"Antigravity VM lagi memproses, coba tanyakan ulang beberapa detik lagi kalau belum masuk.",
			};
		}

		case "remember_note": {
			const denied = requireOwner();
			if (denied) return denied;
			const note = String(args.note || "").trim();
			if (!note) return { error: "Catatan kosong." };
			if (!useCloudStore) {
				return { saved: true, localOnly: true, note };
			}
			const saved = await addMemoryNote(
				note,
				args.category || "general",
				fsOpts,
			);
			return {
				saved: true,
				entry: saved,
				note: "Sudah tersimpan permanen di memori cloud dan otomatis disinkronkan ke Antigravity.",
			};
		}

		case "list_memory_and_orders": {
			const denied = requireOwner();
			if (denied) return denied;
			if (!useCloudStore) {
				return { notes: [], orders: [], recentJobs: [] };
			}
			const [notes, orders, jobs] = await Promise.all([
				loadMemoryNotes(fsOpts),
				listOrders(8, fsOpts),
				listCollection("yuki_bridge_jobs", 8, fsOpts),
			]);
			const sortedJobs = jobs
				.sort((a, b) =>
					String(b.createdAt || "").localeCompare(String(a.createdAt || "")),
				)
				.slice(0, 6);
			return {
				memoryNotes: notes.slice(-15),
				orders: orders.map((o) => ({
					id: o.id,
					type: o.type,
					projectName: o.projectName,
					status: o.status,
					spec: String(o.spec || "").slice(0, 120),
					model: o.recommendedModel,
				})),
				recentBridgeJobs: sortedJobs.map((j) => ({
					id: j.id,
					capability: j.capability,
					target: j.target,
					status: j.status,
					updatedAt: j.updatedAt,
				})),
			};
		}

		case "update_yuki_settings": {
			const denied = requireOwner();
			if (denied) return denied;
			const patch = {};
			if (args.primaryModel) {
				const reqModel = String(args.primaryModel).trim().toLowerCase();
				const normalized = reqModel
					.replace(/^gemini[\s_-]*4[\s_-]*hydrogen$/i, "gemini-4-hydrogen")
					.replace(/^hydrogen$/i, "gemini-4-hydrogen")
					.replace(/^flash[\s_-]*lite$/i, "gemini-3.5-flash-lite");
				if (!ALLOWED_FREE_MODELS.includes(normalized)) {
					return {
						updated: false,
						error: `Model '${args.primaryModel}' tidak ada di daftar gratis Rp 0. Pilihan yang aktif & gratis: ${ALLOWED_FREE_MODELS.join(", ")}.`,
					};
				}
				patch.primaryModel = normalized;
			}
			if (args.thinkingLevel) {
				const lvl = String(args.thinkingLevel).trim().toUpperCase();
				if (["LOW", "MEDIUM", "HIGH"].includes(lvl)) {
					patch.thinkingLevel = lvl;
				}
			}
			if (args.ponytailLevel) {
				const pl = String(args.ponytailLevel).trim().toLowerCase();
				if (["lite", "full", "ultra"].includes(pl)) {
					patch.ponytailLevel = pl;
				}
			}
			if (!useCloudStore) {
				return { updated: true, config: patch, localOnly: true };
			}
			const updated = await saveRuntimeConfig(patch, fsOpts);
			return { updated: true, config: updated };
		}

		case "propose_write_action": {
			const denied = requireOwner();
			if (denied) return denied;
			const action = {
				actionType: String(args.actionType || "antigravity_task"),
				title: String(args.title || "Eksekusi tugas"),
				target: String(args.target || "global"),
				details: String(args.details || ""),
				recommendedModel: String(
					args.recommendedModel || "Gemini 4 Hydrogen / Sonnet",
				),
				payload: args.payload || {},
			};
			if (useCloudStore) {
				await setPendingAction(ctx.chatId || "default", action, fsOpts);
			} else {
				LOCAL_PENDING.set(String(ctx.chatId || "default"), {
					...action,
					payloadJson: JSON.stringify(action.payload || {}),
				});
			}
			if (ctx.meta) {
				ctx.meta.proposedAction = action;
			}
			return {
				pendingSaved: true,
				needsConfirmation: true,
				action,
				instruction:
					"Tunjukkan rencana singkat ini + saran model ke Eugene dengan bahasa santai, lalu tunggu konfirmasi 'gas/oke' sebelum dieksekusi.",
			};
		}

		case "confirm_pending_action": {
			const denied = requireOwner();
			if (denied) return denied;
			const chatKey = String(ctx.chatId || "default");
			const pending = useCloudStore
				? await getPendingAction(chatKey, fsOpts)
				: LOCAL_PENDING.get(chatKey) || null;
			if (!pending) {
				return {
					ok: false,
					message:
						"Nggak ada rencana tertunda yang perlu dikonfirmasi sekarang.",
				};
			}
			if (useCloudStore) {
				await clearPendingAction(chatKey, fsOpts);
			} else {
				LOCAL_PENDING.delete(chatKey);
			}
			if (!args.approved) {
				return {
					ok: true,
					cancelled: true,
					message: `Oke, rencana "${pending.title}" dibatalkan ya.`,
				};
			}
			return executeConfirmedAction(pending, args.selectedModel, {
				...ctx,
				fetchImpl,
				useCloudStore,
			});
		}

		default:
			return { error: `Tool tidak dikenal: ${name}` };
	}
}
