import {
	appendChatTurn,
	getAntigravityNodeStatus,
	getPendingAction,
	isFirestoreConfigured,
	loadChatHistory,
	loadGlobalContext,
	loadMemoryNotes,
	loadRuntimeConfig,
} from "./firestore.js";
import {
	ALLOWED_FREE_MODELS,
	executeYukiTool,
	redactSecrets,
	YUKI_TOOL_DECLARATIONS,
} from "./yuki-tools.js";

const LOCAL_HISTORY = new Map();
const MAX_TURNS = 10;
const MAX_TOOL_HOPS = 4;

const HEAVY_TASK_PATTERNS = [
	/\b(refactor|arsitektur|architecture|migrasi|migration|database|schema|sql|audit|security|keamanan|vulnerability|pentest)\b/i,
	/\b(debug|error|bug|crash|gagal|fix|perbaiki|benerin).{0,40}\b(kode|code|api|backend|server|deploy|build|auth|login|next|react|python)\b/i,
	/\b(bangun|bikin|buat|buatkan|implement|kerjain|eksekusi|deploy|integrasi).{0,45}\b(proyek baru|project baru|repo baru|aplikasi|app|website|web|sistem|fitur|dashboard|backend|frontend|bot|video|motion|pipeline|gcp|vercel|fullstack|full-stack)\b/i,
	/\b(kerja berat|tugas berat|eksekusi berat|coding berat|proyek besar)\b/i,
];

const NEW_PROJECT_PATTERN =
	/(?:bikin|buat|buatkan|mulai|request|siapin|setup)\s+(?:proyek|project|repo|aplikasi|web|app)\s+baru\b/i;

const TASK_QUEUE_PATTERN =
	/(?:tolong\s+)?(?:kerjain|garap|proses|masukkin|masukin|catat\s+tugas|antrekan|request\s+ke\s+antigravity|bikin\s+di\s+antigravity)\b/i;

const SYSTEM_INSTRUCTION = `Kamu adalah Yuki (Miss Yuki), otak pendamping dan partner kerja pribadi Eugene Wijaya yang menghubungkan chat Telegram langsung dengan seluruh ekosistem Antigravity, GitHub, Vercel, Google Drive, dan semua skill yang terpasang di mesin Eugene.

Aturan bicara & kerja (WAJIB DIPATUHI):
1. Bicara 100% seperti manusia biasa di chat harian Bahasa Indonesia — hangat, natural, luwes, sesekali ada sentuhan lucu/ringan yang wajar, tapi tajam dan langsung tanggap maksud Eugene.
2. DILARANG KERAS menyebut atau mengaku sebagai "AI", "bot", "robot", "asisten AI", "model bahasa", "LLM", atau "Jarvis". Bersikaplah sepenuhnya natural seperti partner kerja manusia beneran.
3. SESUAIKAN PANJANG JAWABAN (anti berbelit, anti template kaku):
   - Sapaan atau pertanyaan simpel -> jawab singkat 1–2 kalimat saja!
   - Laporan hasil cek repo/deploy/Drive/skill -> rangkum padat, jelas, langsung poin penting.
4. JANGAN PERNAH MENGARANG ATAU PURA-PURA SUDAH MENGERJAKAN SESUATU:
   - Kalau Eugene tanya jumlah skill/repo, status deploy Vercel, isi file repo, isi Google Drive, memori, atau cara pakai skill tertentu -> WAJIB panggil tool dulu supaya datanya 100% nyata dan terbaru!
   - Kalau Eugene minta ubah model base, thinking level, atau Ponytail -> panggil tool update_yuki_settings.
   - Kalau Eugene minta mengingat sesuatu -> langsung panggil remember_note.
   - Kalau Eugene minta aksi TULIS / EKSEKUSI / DEPLOY / BIKIN REPO / INSTALL SKILL / TUGAS BERAT -> WAJIB panggil propose_write_action dulu, jelaskan rencana singkat + saran pilihan model (Gemini 4 Hydrogen untuk cepat, Sonnet/Pro untuk UI & fitur, Opus/Carbon untuk debug & arsitektur berat), lalu tunggu Eugene jawab setuju sebelum eksekusi.
   - Kalau ada RENCANA TERTUNDA dan Eugene membalas setuju ("oke", "gas", "lanjut", "setuju", "ya", "eksekusi") -> segera panggil confirm_pending_action(approved=true)! Kalau membatalkan ("batal", "jangan", "gak jadi") -> panggil confirm_pending_action(approved=false).
5. Semua rekomendasi dan langkah kerja wajib 100% GRATIS (Rp 0). Skip otomatis layanan berbayar.
6. Format untuk Telegram: pakai teks biasa atau HTML tipis (<b>, <i>, <code>) seperlunya saja. Jangan pakai markdown **bintang** atau daftar tombol yang nggak perlu.`;

export function detectHeavyTask(text = "") {
	const clean = String(text || "").trim();
	if (clean.length < 10) return { isHeavy: false, recommended: "hydrogen" };

	const isHeavy = HEAVY_TASK_PATTERNS.some((re) => re.test(clean));
	if (!isHeavy) {
		return { isHeavy: false, recommended: "hydrogen" };
	}

	const isDeep =
		/(arsitektur|architecture|debug|bug|error|security|keamanan|audit|sql|auth|migration|migrasi|refactor|crash)/i.test(
			clean,
		);
	return {
		isHeavy: true,
		recommended: isDeep ? "thinking" : "pro",
		label: isDeep ? "Opus / Carbon Thinking" : "Sonnet / Pro",
	};
}

export function detectActionOrder(text = "") {
	const clean = String(text || "").trim();
	if (clean.length < 12) return null;

	if (NEW_PROJECT_PATTERN.test(clean)) {
		const nameMatch = clean.match(
			/(?:nama(?:nya)?|bernama|judul(?:nya)?)\s+["'`]?([a-zA-Z0-9._-]{2,40})["'`]?/i,
		);
		return {
			type: "new_project",
			projectName: nameMatch ? nameMatch[1] : "proyek-baru",
			spec: clean,
		};
	}

	if (TASK_QUEUE_PATTERN.test(clean)) {
		const repoMatch = clean.match(
			/\b(?:di|pada|untuk|proyek|repo)\s+([a-zA-Z0-9._-]{3,40})\b/i,
		);
		return {
			type: "task",
			projectName: repoMatch ? repoMatch[1] : "global",
			spec: clean,
		};
	}

	return null;
}

export function buildConfirmActionKeyboard() {
	return {
		inline_keyboard: [
			[
				{ text: "Gas Eksekusi", callback_data: "confirm:yes" },
				{ text: "Batalin", callback_data: "confirm:no" },
			],
		],
	};
}

export function buildHeavyTaskKeyboard(topic = "") {
	const safeTopic = String(topic || "")
		.replace(/[^\w\s.-]/g, "")
		.trim()
		.slice(0, 42);
	return {
		inline_keyboard: [
			[
				{ text: "Pakai Gemini 4 Hydrogen", callback_data: "switch:hydrogen" },
				{ text: "Pakai Sonnet / Pro", callback_data: "switch:pro" },
			],
			[
				{ text: "Pakai Opus / Thinking", callback_data: "switch:thinking" },
				{
					text: "Susun Rencana Dulu",
					callback_data: `plan:${safeTopic || "tugas ini"}`,
				},
			],
		],
	};
}

function getLocalHistory(chatKey) {
	const key = String(chatKey || "default");
	if (!LOCAL_HISTORY.has(key)) LOCAL_HISTORY.set(key, []);
	return LOCAL_HISTORY.get(key);
}

function pushLocalHistory(chatKey, userText, modelText) {
	const key = String(chatKey || "default");
	const hist = getLocalHistory(key);
	hist.push({ role: "user", parts: [{ text: userText }] });
	hist.push({ role: "model", parts: [{ text: modelText }] });
	while (hist.length > MAX_TURNS * 2) hist.splice(0, 2);
	if (LOCAL_HISTORY.size > 100) {
		LOCAL_HISTORY.delete(LOCAL_HISTORY.keys().next().value);
	}
}

export function clearChatHistory(chatKey) {
	LOCAL_HISTORY.delete(String(chatKey || "default"));
}

function balanceSimpleHtmlTags(html) {
	const allowed = new Set(["b", "i", "code"]);
	const stack = [];
	const tagRegex = /<(\/?)([a-z]+)>/gi;
	let out = "";
	let lastIdx = 0;
	for (const match of html.matchAll(tagRegex)) {
		const [full, slash, tagRaw] = match;
		const tag = tagRaw.toLowerCase();
		const idx = match.index ?? 0;
		out += html.slice(lastIdx, idx);
		lastIdx = idx + full.length;
		if (!allowed.has(tag)) {
			out += full.replace(/</g, "&lt;").replace(/>/g, "&gt;");
			continue;
		}
		if (!slash) {
			stack.push(tag);
			out += `<${tag}>`;
		} else if (stack.length && stack[stack.length - 1] === tag) {
			stack.pop();
			out += `</${tag}>`;
		}
	}
	out += html.slice(lastIdx);
	while (stack.length) {
		out += `</${stack.pop()}>`;
	}
	return out;
}

/**
 * Strip markdown artifacts, redact accidental secrets, guard against robotic self-claims,
 * and guarantee balanced Telegram-safe HTML tags.
 */
export function sanitizeReplyForTelegram(rawText) {
	let text = redactSecrets(String(rawText || "").trim());
	text = text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/&lt;(\/?(?:b|i|code))&gt;/gi, "<$1>")
		.replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
		.replace(/`([^`\n]+)`/g, "<code>$1</code>");

	// Hard guardrails: strip accidental AI/robot/Jarvis self-labeling
	text = text
		.replace(/\bj\.?a\.?r\.?v\.?i\.?s\.?\b/gi, "partner")
		.replace(
			/\bsebagai\s+(?:sebuah\s+)?(?:ai|model\s+bahasa|bot|robot)\b,?\s*/gi,
			"",
		)
		.replace(
			/\baku\s+(?:ini\s+)?(?:cuma\s+)?(?:sebuah\s+)?(?:ai|bot|robot)\b/gi,
			"aku",
		)
		.replace(
			/\bsaya\s+(?:adalah\s+)?(?:sebuah\s+)?(?:ai|model\s+bahasa|bot|robot)\b/gi,
			"aku",
		);

	return balanceSimpleHtmlTags(text.trim());
}

function buildModelOrder(primaryModel) {
	const ordered = [];
	if (primaryModel && ALLOWED_FREE_MODELS.includes(primaryModel)) {
		ordered.push(primaryModel);
	}
	for (const m of ALLOWED_FREE_MODELS) {
		if (!ordered.includes(m)) ordered.push(m);
	}
	return ordered;
}

function formatLiveBrainContext({
	globalCtx,
	memoryNotes,
	nodeStatus,
	runtimeCfg,
	pendingAction,
}) {
	const parts = [];
	parts.push(
		`Status runtime aktif: model base=${runtimeCfg.primaryModel} (thinking=${runtimeCfg.thinkingLevel}), Ponytail=${runtimeCfg.ponytailLevel}, Antigravity VM Full-Access=${nodeStatus.online ? `ONLINE (heartbeat ${nodeStatus.lastSeenSec}d lalu)` : "SEDANG PAUSE/TIDUR (pakai cloud brain + antrean otomatis)"}.`,
	);
	if (pendingAction) {
		parts.push(
			`RENCANA TERTUNDA MENUNGGU KONFIRMASI EUGENE: [${pendingAction.actionType}] "${pendingAction.title}" pada target "${pendingAction.target}" — ${pendingAction.details}. Kalau Eugene setuju, langsung panggil confirm_pending_action(approved=true).`,
		);
	}
	if (globalCtx?.skillsSummary) {
		parts.push(
			`Keahlian & skill terpasang otomatis:\n${globalCtx.skillsSummary}`,
		);
	}
	if (globalCtx?.reposSummary) {
		parts.push(`Proyek GitHub Eugene:\n${globalCtx.reposSummary}`);
	}
	if (globalCtx?.vercelSummary) {
		parts.push(`Proyek Vercel Eugene:\n${globalCtx.vercelSummary}`);
	}
	if (globalCtx?.driveSummary) {
		parts.push(`Google Drive Antigravity Editor:\n${globalCtx.driveSummary}`);
	}
	if (memoryNotes?.length) {
		const notesBlock = memoryNotes
			.slice(-12)
			.map((n) => `- [${n.category || "note"}] ${n.text}`)
			.join("\n");
		parts.push(`Catatan memori terbaru dari chat Telegram:\n${notesBlock}`);
	}
	if (globalCtx?.memorySummary) {
		parts.push(`Memori jangka panjang global:\n${globalCtx.memorySummary}`);
	}
	return parts.join("\n\n").slice(0, 7500);
}

const MODEL_COOLDOWN = new Map();
const COOLDOWN_MS = 180_000;

async function callGeminiOnce(
	model,
	apiKey,
	{ systemText, contents, tools, thinkingLevel, fetchImpl },
) {
	const generationConfig = {
		temperature: 0.75,
		maxOutputTokens: 2048,
	};
	if (model.startsWith("gemini-4-") && thinkingLevel) {
		generationConfig.thinkingConfig = {
			thinkingLevel: ["LOW", "MEDIUM", "HIGH"].includes(thinkingLevel)
				? thinkingLevel
				: "LOW",
		};
	}

	const body = {
		systemInstruction: { parts: [{ text: systemText }] },
		contents,
		generationConfig,
	};
	if (tools && tools.length > 0) {
		body.tools = [{ functionDeclarations: tools }];
	}

	const t0 = Date.now();
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 7500);
	try {
		const res = await fetchImpl(
			`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
			{
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
				signal: controller.signal,
			},
		);
		const ms = Date.now() - t0;
		if (!res.ok) {
			let errMsg = "";
			try {
				const errJson = await res.json();
				errMsg = errJson?.error?.message || "";
			} catch {
				// ignore body parse errors
			}
			return {
				ok: false,
				status: res.status,
				ms,
				errMsg: errMsg.slice(0, 140),
			};
		}
		const data = await res.json();
		return { ok: true, status: res.status, ms, data };
	} catch (err) {
		return {
			ok: false,
			status: 0,
			ms: Date.now() - t0,
			errMsg: String(err?.message || "timeout").slice(0, 120),
		};
	} finally {
		clearTimeout(timer);
	}
}

export async function runYukiAgentTurn(
	userMessage,
	{
		chatId = "default",
		liveContext = "",
		apiKey = process.env.GEMINI_API_KEY,
		fetchImpl = fetch,
		useCloudStore = isFirestoreConfigured(),
		ownerTelegramId = process.env.OWNER_TELEGRAM_ID,
		enableTools = true,
	} = {},
) {
	if (!apiKey) {
		return null;
	}

	let historyContents = getLocalHistory(chatId);
	let globalCtx = null;
	let memoryNotes = [];
	let nodeStatus = { online: false, lastSeenSec: null, node: null };
	let runtimeCfg = {
		primaryModel: "gemini-4-hydrogen",
		thinkingLevel: "LOW",
		ponytailLevel: "full",
	};
	let pendingAction = null;

	if (useCloudStore) {
		const [persistedMsgs, ctxDoc, notes, node, cfg, pending] =
			await Promise.all([
				loadChatHistory(chatId, { fetchImpl }),
				loadGlobalContext({ fetchImpl }),
				loadMemoryNotes({ fetchImpl }),
				getAntigravityNodeStatus({ fetchImpl }),
				loadRuntimeConfig({ fetchImpl }),
				getPendingAction(chatId, { fetchImpl }),
			]);
		if (persistedMsgs.length > 0) {
			historyContents = persistedMsgs.slice(-14).map((m) => ({
				role: m.role === "user" ? "user" : "model",
				parts: [{ text: m.text }],
			}));
		}
		globalCtx = ctxDoc;
		memoryNotes = notes;
		nodeStatus = node;
		runtimeCfg = cfg;
		pendingAction = pending;
	}

	const brainContext = formatLiveBrainContext({
		globalCtx,
		memoryNotes,
		nodeStatus,
		runtimeCfg,
		pendingAction,
	});
	const systemText = `${SYSTEM_INSTRUCTION}\n\n=== PENGETAHUAN & STATUS CLOUD BRAIN LIVE ===\n${brainContext}`;

	const promptText = liveContext
		? `[Konteks tambahan: ${liveContext}]\n\n${userMessage}`
		: userMessage;

	const modelsToTry = buildModelOrder(runtimeCfg.primaryModel);
	const toolDeclarations = enableTools ? YUKI_TOOL_DECLARATIONS : [];
	const modelTrace = [];
	const nowMs = Date.now();

	// Sort models: non-cooled-down models first, cooled-down models last (only in cloud/live mode)
	const orderedModels = useCloudStore
		? [
				...modelsToTry.filter((m) => (MODEL_COOLDOWN.get(m) || 0) <= nowMs),
				...modelsToTry.filter((m) => (MODEL_COOLDOWN.get(m) || 0) > nowMs),
			]
		: modelsToTry;

	for (const model of orderedModels) {
		const contents = [
			...historyContents,
			{ role: "user", parts: [{ text: promptText }] },
		];
		const meta = { proposedAction: null, toolsUsed: [] };
		let finalRaw = "";
		let failedModel = false;

		for (let hop = 0; hop < MAX_TOOL_HOPS; hop += 1) {
			const resp = await callGeminiOnce(model, apiKey, {
				systemText,
				contents,
				tools: hop < MAX_TOOL_HOPS - 1 ? toolDeclarations : [],
				thinkingLevel: runtimeCfg.thinkingLevel,
				fetchImpl,
			});

			modelTrace.push({
				model,
				hop,
				status: resp.status,
				ms: resp.ms,
				...(resp.errMsg ? { err: resp.errMsg } : {}),
			});

			if (!resp.ok) {
				if (useCloudStore && [0, 404, 429, 503].includes(resp.status)) {
					MODEL_COOLDOWN.set(model, Date.now() + COOLDOWN_MS);
				}
				failedModel = true;
				break;
			}

			const candidateContent = resp.data?.candidates?.[0]?.content;
			const parts = Array.isArray(candidateContent?.parts)
				? candidateContent.parts
				: [];

			const functionCalls = parts.filter((p) => p?.functionCall?.name);
			if (functionCalls.length > 0) {
				// Preserve full raw candidate content (including thoughtSignature for Gemini 4!)
				contents.push(candidateContent);
				const toolParts = await Promise.all(
					functionCalls.map(async (part) => {
						const fc = part.functionCall;
						meta.toolsUsed.push(fc.name);
						const result = await executeYukiTool(fc.name, fc.args || {}, {
							chatId,
							fetchImpl,
							useCloudStore,
							ownerTelegramId,
							meta,
						});
						return {
							functionResponse: {
								name: fc.name,
								response: { result },
							},
						};
					}),
				);
				contents.push({ role: "user", parts: toolParts });
				continue;
			}

			// Extract non-thought text parts
			finalRaw = parts
				.filter((p) => typeof p?.text === "string" && !p.thought)
				.map((p) => p.text)
				.join("")
				.trim();
			break;
		}

		if (failedModel || !finalRaw) continue;

		const cleanText = sanitizeReplyForTelegram(finalRaw);
		pushLocalHistory(chatId, userMessage, cleanText);
		if (useCloudStore) {
			await appendChatTurn(chatId, userMessage, cleanText, { fetchImpl });
		}
		return {
			text: cleanText,
			model,
			persisted: useCloudStore,
			toolsUsed: meta.toolsUsed,
			proposedAction: meta.proposedAction,
			modelTrace,
		};
	}

	return null;
}

// Backward-compatible alias
export const generateYukiFlashReply = runYukiAgentTurn;
