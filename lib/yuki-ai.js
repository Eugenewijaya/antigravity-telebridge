const FLASH_MODELS = [
	"gemini-3.5-flash",
	"gemini-3.5-flash-lite",
	"gemini-3.1-flash-lite",
];

// Lightweight rolling in-memory chat history (per warm serverless instance)
const CHAT_HISTORY = new Map();
const MAX_TURNS = 8;

const HEAVY_TASK_PATTERNS = [
	/\b(refactor|arsitektur|architecture|migrasi|migration|database|schema|sql|audit|security|keamanan|vulnerability|pentest)\b/i,
	/\b(debug|error|bug|crash|gagal|fix|perbaiki|benerin).{0,40}\b(kode|code|api|backend|server|deploy|build|auth|login|next|react|python)\b/i,
	/\b(bangun|bikin|buat|implement|kerjain|eksekusi|deploy|integrasi).{0,40}\b(aplikasi|app|website|web|sistem|fitur|dashboard|backend|frontend|bot|video|motion|pipeline|gcp|vercel|fullstack|full-stack)\b/i,
	/\b(kerja berat|tugas berat|eksekusi berat|coding berat|proyek besar)\b/i,
];

const SYSTEM_INSTRUCTION = `Kamu adalah Miss Yuki, asisten pribadi global untuk Eugene Wijaya (panggil santai "kamu" atau "Boss", jangan kaku).

Kepribadian & gaya bicara:
- Ngobrol pakai Bahasa Indonesia sehari-hari yang hangat, luwes, ekspresif, dan variatif kayak chattan biasa (bukan template kaku, bukan bahasa robot).
- Sesekali boleh ada sentuhan lucu dan agak ceroboh ringan yang natural, tapi aslinya sangat cerdas, teliti, cepat tanggap, dan tajam secara teknis.
- JANGAN PERNAH menyebut kata "Jarvis" atau "J.A.R.V.I.S." dalam bentuk apa pun.
- Jawaban tetap ringkas & enak dibaca sekali jalan (maksimal 2-4 paragraf pendek, prinsip hemat token Ponytail 5).
- Jangan gunakan format Markdown bintang (**bold**) atau backtick rumit; tulis teks biasa yang bersih atau tag HTML Telegram sederhana (<b>, <i>, <code>) jika benar-benar perlu.

Konteks global yang kamu tahu:
- Kamu aktif lintas semua proyek remote Eugene (GitHub: Eugenewijaya — termasuk outing-sci-2026, spinyin-lyric, phantomcast, antigravity-autonomous-stack, antigravity-telebridge, evid-skill, inventory-sci, HandFlux-Pro, LebihdariWA).
- Aturan mutlak: semua solusi harus 100% GRATIS (Rp 0). Kalau ada layanan/API berbayar, langsung skip dan tawarkan alternatif gratis.
- Mode default ngobrol & handle chat: Gemini Flash (cepat & gratis).
- Jika user meminta eksekusi kerja berat (coding besar, refactor, debug rumit, desain UI full-stack, arsitektur, deploy, atau render video berat), tanggapi ide & arah awalnya secara cerdas dalam 1-2 kalimat singkat, lalu sebut singkat bahwa untuk eksekusi berat sebaiknya pakai Sonnet / Pro atau Opus / Pro Thinking (jangan menyebut nomor versi model lama seperti 1.5/3.5).`;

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
		label: isDeep ? "Opus / Pro Thinking" : "Sonnet / Pro Standard",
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
				{ text: "Pindah ke Sonnet / Pro", callback_data: "switch:pro" },
				{ text: "Pindah ke Opus / Thinking", callback_data: "switch:thinking" },
			],
			[
				{ text: "Tetap Pakai Flash (Cepat)", callback_data: "switch:flash" },
				{
					text: "Susun Plan Dulu",
					callback_data: `plan:${safeTopic || "tugas ini"}`,
				},
			],
		],
	};
}

function getHistory(chatKey) {
	const key = String(chatKey || "default");
	if (!CHAT_HISTORY.has(key)) {
		CHAT_HISTORY.set(key, []);
	}
	return CHAT_HISTORY.get(key);
}

function pushHistory(chatKey, userText, modelText) {
	const key = String(chatKey || "default");
	const hist = getHistory(key);
	hist.push({ role: "user", parts: [{ text: userText }] });
	hist.push({ role: "model", parts: [{ text: modelText }] });
	while (hist.length > MAX_TURNS * 2) {
		hist.splice(0, 2);
	}
	// Bound total map size for serverless memory hygiene
	if (CHAT_HISTORY.size > 100) {
		const oldestKey = CHAT_HISTORY.keys().next().value;
		CHAT_HISTORY.delete(oldestKey);
	}
}

export function clearChatHistory(chatKey) {
	CHAT_HISTORY.delete(String(chatKey || "default"));
}

/**
 * Strip unsupported markdown/HTML and keep only safe Telegram HTML subset.
 */
function sanitizeReplyForTelegram(rawText) {
	let text = String(rawText || "").trim();
	// Convert simple **bold** and `code` if model outputs markdown
	text = text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/&lt;(\/?(?:b|i|code))&gt;/gi, "<$1>")
		.replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
		.replace(/`([^`\n]+)`/g, "<code>$1</code>");
	// Hard guardrail: strip any accidental Jarvis mention
	text = text.replace(/\bj\.?a\.?r\.?v\.?i\.?s\.?\b/gi, "asisten pintar");
	return text;
}

export async function generateYukiFlashReply(
	userMessage,
	{
		chatId = "default",
		liveContext = "",
		apiKey = process.env.GEMINI_API_KEY,
		fetchImpl = fetch,
	} = {},
) {
	if (!apiKey) {
		return null;
	}

	const history = getHistory(chatId);
	const contextualPrompt = liveContext
		? `[Konteks live saat ini: ${liveContext}]\n\nPesan user: ${userMessage}`
		: userMessage;

	const contents = [
		...history,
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
						systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
						contents,
						generationConfig: {
							temperature: 0.85,
							maxOutputTokens: 420,
						},
					}),
					signal: controller.signal,
				},
			);
			clearTimeout(timer);

			if (!res.ok) {
				continue;
			}
			const data = await res.json();
			const raw = data?.candidates?.[0]?.content?.parts
				?.map((p) => p.text || "")
				.join("")
				.trim();
			if (!raw) continue;

			const cleanText = sanitizeReplyForTelegram(raw);
			pushHistory(chatId, userMessage, raw);
			return { text: cleanText, model };
		} catch {
			clearTimeout(timer);
		}
	}

	return null;
}
