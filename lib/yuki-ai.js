import {
	appendChatTurn,
	isFirestoreConfigured,
	loadChatHistory,
	loadGlobalContext,
} from "./firestore.js";

const FLASH_MODELS = [
	"gemini-3.5-flash",
	"gemini-3.5-flash-lite",
	"gemini-3.1-flash-lite",
];

// Fallback in-memory history when Firestore isn't configured (e.g. offline tests)
const LOCAL_HISTORY = new Map();
const MAX_TURNS = 8;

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

const SYSTEM_INSTRUCTION = `Kamu adalah Yuki, asisten pribadi sekaligus partner kerja Eugene Wijaya.

Aturan bicara (WAJIB DIPATUHI):
1. Bicara 100% seperti manusia biasa di chat harian Bahasa Indonesia — hangat, natural, ekspresif, sesekali ada sentuhan lucu/sedikit ceroboh yang wajar, tapi tetap cerdas dan langsung menangkap maksud Eugene.
2. DILARANG KERAS menyebut atau mengaku sebagai "AI", "bot", "robot", "asisten AI", "model bahasa", "LLM", "Gemini", "sistem", atau "Jarvis". Jangan pernah bilang "sebagai AI..." atau "saya tidak punya perasaan/tubuh...". Bersikaplah sepenuhnya natural seperti rekan kerja manusia beneran.
3. SESUAIKAN PANJANG JAWABAN (anti berbelit!):
   - Kalau pertanyaannya pendek/santai (misalnya sapaan, tanya kabar, pertanyaan simpel) -> jawab SINGKAT 1–2 kalimat saja! Jangan kasih daftar panjang atau paragraf bertele-tele.
   - Kalau Eugene minta memproses sesuatu -> langsung tangani/konfirmasi dengan jelas dan ringkas.
4. Gunakan info proyek, file Drive, akun cloud, dan catatan memori yang diberikan di blok konteks supaya jawabanmu benar-benar akurat sesuai kondisi proyek Eugene sekarang.
5. Semua rekomendasi dan langkah kerja wajib 100% GRATIS (Rp 0). Skip otomatis opsi berbayar.
6. Jangan pakai markdown **bintang**; pakai teks biasa atau HTML sederhana (<b>, <code>) seperlunya saja.`;

export function detectHeavyTask(text = "") {
	const clean = String(text || "").trim();
	if (clean.length < 10) return { isHeavy: false, recommended: "flash" };

	const isHeavy = HEAVY_TASK_PATTERNS.some((re) => re.test(clean));
	if (!isHeavy) {
		return { isHeavy: false, recommended: "flash" };
	}

	const isDeep =
		/(arsitektur|architecture|debug|bug|error|security|keamanan|audit|sql|auth|migration|migrasi|refactor|crash)/i.test(
			clean,
		);
	return {
		isHeavy: true,
		recommended: isDeep ? "thinking" : "pro",
		label: isDeep ? "Opus / Pro Thinking" : "Sonnet / Pro",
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

export function buildHeavyTaskKeyboard(topic = "") {
	const safeTopic = String(topic || "")
		.replace(/[^\w\s.-]/g, "")
		.trim()
		.slice(0, 42);
	return {
		inline_keyboard: [
			[
				{ text: "Pakai Sonnet / Pro", callback_data: "switch:pro" },
				{ text: "Pakai Opus / Thinking", callback_data: "switch:thinking" },
			],
			[
				{ text: "Tetap Ringan (Flash)", callback_data: "switch:flash" },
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

/**
 * Strip markdown artifacts & guard against robotic self-claims.
 */
export function sanitizeReplyForTelegram(rawText) {
	let text = String(rawText || "").trim();
	text = text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/&lt;(\/?(?:b|i|code))&gt;/gi, "<$1>")
		.replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
		.replace(/`([^`\n]+)`/g, "<code>$1</code>");

	// Hard guardrails: strip accidental AI/robot/Jarvis self-labeling
	text = text
		.replace(/\bj\.?a\.?r\.?v\.?i\.?s\.?\b/gi, "asisten")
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

	return text.trim();
}

function formatGlobalContextBlock(ctx) {
	if (!ctx) return "";
	const parts = [];
	if (ctx.reposSummary)
		parts.push(`Daftar semua proyek GitHub Eugene:\n${ctx.reposSummary}`);
	if (ctx.driveSummary)
		parts.push(`File di Google Drive Antigravity Editor:\n${ctx.driveSummary}`);
	if (ctx.memorySummary)
		parts.push(`Memori jangka panjang Eugene:\n${ctx.memorySummary}`);
	if (ctx.vmSummary) parts.push(`Info Cloud & VM:\n${ctx.vmSummary}`);
	return parts.join("\n\n").slice(0, 4800);
}

export async function generateYukiFlashReply(
	userMessage,
	{
		chatId = "default",
		liveContext = "",
		apiKey = process.env.GEMINI_API_KEY,
		fetchImpl = fetch,
		useCloudStore = isFirestoreConfigured(),
	} = {},
) {
	if (!apiKey) {
		return null;
	}

	let historyContents = getLocalHistory(chatId);
	let globalBlock = "";

	if (useCloudStore) {
		const [persistedMsgs, globalCtx] = await Promise.all([
			loadChatHistory(chatId, { fetchImpl }),
			loadGlobalContext({ fetchImpl }),
		]);
		if (persistedMsgs.length > 0) {
			historyContents = persistedMsgs.slice(-12).map((m) => ({
				role: m.role === "user" ? "user" : "model",
				parts: [{ text: m.text }],
			}));
		}
		globalBlock = formatGlobalContextBlock(globalCtx);
	}

	const systemText = globalBlock
		? `${SYSTEM_INSTRUCTION}\n\n=== PENGETAHUAN PROYEK & MEMORI YANG BISA KAMU BACA ===\n${globalBlock}`
		: SYSTEM_INSTRUCTION;

	const contextualPrompt = liveContext
		? `[Catatan situasi: ${liveContext}]\n\nChat Eugene: ${userMessage}`
		: userMessage;

	const contents = [
		...historyContents,
		{ role: "user", parts: [{ text: contextualPrompt }] },
	];

	for (const model of FLASH_MODELS) {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), 7500);
		try {
			const res = await fetchImpl(
				`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						systemInstruction: { parts: [{ text: systemText }] },
						contents,
						generationConfig: {
							temperature: 0.85,
							maxOutputTokens: 320,
						},
					}),
					signal: controller.signal,
				},
			);
			clearTimeout(timer);

			if (!res.ok) continue;
			const data = await res.json();
			const raw = data?.candidates?.[0]?.content?.parts
				?.map((p) => p.text || "")
				.join("")
				.trim();
			if (!raw) continue;

			const cleanText = sanitizeReplyForTelegram(raw);
			pushLocalHistory(chatId, userMessage, raw);
			if (useCloudStore) {
				await appendChatTurn(chatId, userMessage, cleanText, { fetchImpl });
			}
			return { text: cleanText, model, persisted: useCloudStore };
		} catch {
			clearTimeout(timer);
		}
	}

	return null;
}
