const STATE = {
	catalog: [],
	activePillar: "all",
	envTokenReady: false,
	botInfo: null,
	webhookUrl: `${window.location.origin}/api/telegram/webhook`,
};

const PILLARS = [
	["all", "Semua (85)"],
	["video", "Video & Motion (18)"],
	["antigravity", "Antigravity Native (11)"],
	["swe", "SWE Architect (17)"],
	["anti-slop", "Anti-Slop & SAST (12)"],
	["browser", "Browser Gratis (12)"],
	["cloud-qa", "Cloud & QA (15)"],
];

const PRESETS = {
	ping: "<b>Antigravity TeleBridge Terhubung</b>\n\nKoneksi Vercel Serverless Webhook 24/7 aktif dan siap digunakan tanpa biaya (<code>Rp 0 / Vercel Hobby</code>).",
	bootstrap:
		"<b>1-Line Global Cloud Bootstrap (100% Gratis)</b>\n\n<code>curl -fsSL https://raw.githubusercontent.com/Eugenewijaya/antigravity-autonomous-stack/main/scripts/remote-bootstrap.sh | GCP_ACCOUNT=evidhuang@gmail.com bash</code>",
	video:
		'<b>Top Video &amp; Motion Stack (100% Gratis)</b>\n• <a href="https://github.com/bangtutorial/bang-motion">bang-motion</a> — Single HTML motion graphics\n• <a href="https://github.com/heygen-com/hyperframes">HyperFrames</a> — HTML ke MP4 deterministik\n• <a href="https://github.com/yt-dlp/yt-dlp">yt-dlp</a> + <code>faster-whisper</code> + <code>FFmpeg</code>\n• <a href="https://github.com/kurbaitaev/ghost-editor">Ghost Editor</a> &amp; <a href="https://github.com/AgriciDaniel/claude-shorts">Claude Shorts</a>',
	free: "<b>Ringkasan Stack 100% Gratis Aktif</b>\n• 85 repositori terverifikasi (4.21M+★)\n• 9 MCP lokal tanpa API key (<code>free-forever.json</code>)\n• 6 Global Custom Skills Antigravity aktif lintas project",
};

const $ = (id) => document.getElementById(id);

function showToast(message, tone = "neutral") {
	const stack = $("toastStack");
	const el = document.createElement("div");
	el.className = "toast";
	el.dataset.tone = tone;
	el.textContent = message;
	stack.appendChild(el);
	setTimeout(() => {
		el.style.opacity = "0";
		el.style.transform = "translateY(4px)";
		el.style.transition = "opacity 0.2s ease, transform 0.2s ease";
		setTimeout(() => el.remove(), 220);
	}, 3400);
}

function fmtStars(n) {
	return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

function formatTime() {
	return new Date().toLocaleTimeString("id-ID", {
		hour: "2-digit",
		minute: "2-digit",
	});
}

/**
 * Safely render Telegram subset HTML (<b>, <i>, <code>, <a href="https://...">)
 * without ever trusting arbitrary DOM markup.
 */
function renderSafeTelegramHtml(container, htmlText) {
	const parser = new DOMParser();
	const doc = parser.parseFromString(
		`<div>${String(htmlText ?? "")}</div>`,
		"text/html",
	);
	const root = doc.body.firstElementChild;
	const allowedTags = new Set([
		"B",
		"STRONG",
		"I",
		"EM",
		"CODE",
		"PRE",
		"A",
		"BR",
	]);

	function cloneSafe(node) {
		if (node.nodeType === Node.TEXT_NODE) {
			return document.createTextNode(node.textContent || "");
		}
		if (node.nodeType !== Node.ELEMENT_NODE) {
			return document.createDocumentFragment();
		}
		const tag = node.tagName.toUpperCase();
		if (!allowedTags.has(tag)) {
			const frag = document.createDocumentFragment();
			for (const child of node.childNodes) {
				frag.appendChild(cloneSafe(child));
			}
			return frag;
		}
		const el = document.createElement(tag.toLowerCase());
		if (tag === "A") {
			const href = node.getAttribute("href") || "";
			if (/^https?:\/\//i.test(href)) {
				el.setAttribute("href", href);
				el.setAttribute("target", "_blank");
				el.setAttribute("rel", "noopener noreferrer");
			}
		}
		for (const child of node.childNodes) {
			el.appendChild(cloneSafe(child));
		}
		return el;
	}

	if (root) {
		for (const child of root.childNodes) {
			container.appendChild(cloneSafe(child));
		}
	}
}

function getToken() {
	return $("inputBotToken").value.trim();
}

async function callBridge(action, extra = {}) {
	const headers = { "Content-Type": "application/json" };
	const token = getToken();
	if (token) {
		headers["x-bot-token"] = token;
	}
	const res = await fetch("/api/telegram/bridge", {
		method: "POST",
		headers,
		body: JSON.stringify({ action, ...extra }),
	});
	const data = await res.json();
	if (!res.ok || !data.ok) {
		throw new Error(data.error || `Permintaan gagal (${res.status})`);
	}
	return data;
}

function updateGlobalStatus(state, label) {
	const el = $("globalStatus");
	el.dataset.state = state;
	$("globalStatusLabel").textContent = label;
}

function setLoading(button, isLoading, loadingText) {
	if (isLoading) {
		button.dataset.prevLabel = button.textContent;
		button.textContent = loadingText;
		button.disabled = true;
	} else {
		button.textContent = button.dataset.prevLabel || button.textContent;
		button.disabled = false;
	}
}

/* ---------- Navigation & Theme ---------- */
function switchView(viewName) {
	const map = {
		bridge: ["tabBridge", "viewBridge"],
		simulator: ["tabSimulator", "viewSimulator"],
		catalog: ["tabCatalog", "viewCatalog"],
	};
	for (const [key, [tabId, panelId]] of Object.entries(map)) {
		$(tabId).classList.toggle("is-active", key === viewName);
		$(panelId).classList.toggle("is-visible", key === viewName);
	}
}

function initTheme() {
	const saved = localStorage.getItem("ag_telebridge_theme");
	if (saved === "dark" || saved === "light") {
		document.documentElement.dataset.theme = saved;
	}
	$("btnThemeToggle").addEventListener("click", () => {
		const next =
			document.documentElement.dataset.theme === "dark" ? "light" : "dark";
		document.documentElement.dataset.theme = next;
		localStorage.setItem("ag_telebridge_theme", next);
	});
}

/* ---------- Health & Initialization ---------- */
async function loadHealth() {
	try {
		const res = await fetch("/api/health");
		const data = await res.json();
		if (!data.ok) return;

		STATE.webhookUrl = data.webhookUrl;
		STATE.envTokenReady = Boolean(data.envConfigured?.botToken);

		$("teleEndpoint").textContent = data.webhookUrl.replace(/^https?:\/\//, "");
		$("webhookUrlDisplay").textContent = data.webhookUrl;
		$("teleCatalog").textContent =
			`${data.catalog.totalRepositories} Repos · ${(data.catalog.totalStars / 1e6).toFixed(2)}M★`;

		if (STATE.envTokenReady) {
			$("teleEnvToken").textContent = "Terkonfigurasi (24/7)";
			$("teleEnvToken").classList.add("is-good");
			$("tokenEnvHint").textContent =
				"TELEGRAM_BOT_TOKEN sudah aktif di Vercel Environment Variables. Anda dapat langsung menekan 'Verifikasi Bot' tanpa mengetik token lagi.";
			updateGlobalStatus("connected", "Vercel Env Aktif");
		} else {
			$("teleEnvToken").textContent = "Belum Diset (Mode UI)";
		}
	} catch {
		$("teleEnvToken").textContent = "Mode Offline / Lokal";
	}
}

/* ---------- Bridge & Webhook Actions ---------- */
function bindBridgeEvents() {
	const savedToken = sessionStorage.getItem("ag_tb_token");
	const savedChatId = localStorage.getItem("ag_tb_chat_id");
	const savedSecret = sessionStorage.getItem("ag_tb_secret");
	if (savedToken) $("inputBotToken").value = savedToken;
	if (savedChatId) $("inputChatId").value = savedChatId;
	if (savedSecret) $("inputSecretToken").value = savedSecret;

	$("inputBotToken").addEventListener("input", () => {
		sessionStorage.setItem("ag_tb_token", $("inputBotToken").value.trim());
	});
	$("inputChatId").addEventListener("input", () => {
		localStorage.setItem("ag_tb_chat_id", $("inputChatId").value.trim());
	});
	$("inputSecretToken").addEventListener("input", () => {
		sessionStorage.setItem("ag_tb_secret", $("inputSecretToken").value.trim());
	});

	$("btnToggleToken").addEventListener("click", () => {
		const input = $("inputBotToken");
		const hidden = input.type === "password";
		input.type = hidden ? "text" : "password";
		$("btnToggleToken").textContent = hidden ? "Sembunyikan" : "Tampilkan";
	});

	$("btnGenSecret").addEventListener("click", () => {
		const bytes = new Uint8Array(24);
		crypto.getRandomValues(bytes);
		const secret = Array.from(bytes, (b) =>
			b.toString(16).padStart(2, "0"),
		).join("");
		$("inputSecretToken").value = secret;
		sessionStorage.setItem("ag_tb_secret", secret);
		showToast("Secret token kriptografis 48-karakter dibuat.", "success");
	});

	$("btnVerifyBot").addEventListener("click", async () => {
		const btn = $("btnVerifyBot");
		setLoading(btn, true, "Memverifikasi...");
		try {
			const data = await callBridge("verify");
			STATE.botInfo = data.bot;
			const banner = $("botIdentityBanner");
			banner.classList.add("is-visible");
			$("botUsername").textContent = `@${data.bot.username}`;
			$("botMetaDetail").textContent =
				` (${data.bot.first_name} · ID ${data.bot.id})`;
			$("botWebhookBadge").textContent = data.webhook.url
				? "Webhook Aktif"
				: "Webhook Belum Aktif";
			$("simBotTitle").textContent =
				`${data.bot.first_name} (@${data.bot.username})`;
			updateGlobalStatus("connected", `@${data.bot.username}`);
			showToast(`Bot @${data.bot.username} berhasil diverifikasi!`, "success");
		} catch (err) {
			showToast(err.message, "error");
		} finally {
			setLoading(btn, false);
		}
	});

	$("btnRegisterCommands").addEventListener("click", async () => {
		const btn = $("btnRegisterCommands");
		setLoading(btn, true, "Menyinkronkan...");
		try {
			const data = await callBridge("setCommands");
			showToast(
				`${data.commandsRegistered} menu perintah bot berhasil didaftarkan di Telegram.`,
				"success",
			);
		} catch (err) {
			showToast(err.message, "error");
		} finally {
			setLoading(btn, false);
		}
	});

	$("btnActivateWebhook").addEventListener("click", async () => {
		const btn = $("btnActivateWebhook");
		setLoading(btn, true, "Mengaktifkan...");
		try {
			const secretToken = $("inputSecretToken").value.trim();
			const data = await callBridge("setWebhook", {
				webhookUrl: STATE.webhookUrl,
				secretToken,
			});
			$("botWebhookBadge").textContent = "Webhook Aktif 24/7";
			updateGlobalStatus("connected", "Webhook 24/7 Aktif");
			showToast(
				`Webhook aktif di ${data.webhook.url} + ${data.commandsRegistered} perintah terdaftar.`,
				"success",
			);
		} catch (err) {
			showToast(err.message, "error");
		} finally {
			setLoading(btn, false);
		}
	});

	$("btnDeleteWebhook").addEventListener("click", async () => {
		const btn = $("btnDeleteWebhook");
		setLoading(btn, true, "Memutuskan...");
		try {
			await callBridge("deleteWebhook");
			$("botWebhookBadge").textContent = "Webhook Nonaktif";
			updateGlobalStatus("standby", "Webhook Nonaktif");
			showToast("Webhook berhasil diputuskan dari Telegram.", "neutral");
		} catch (err) {
			showToast(err.message, "error");
		} finally {
			setLoading(btn, false);
		}
	});

	$("btnDetectChat").addEventListener("click", async () => {
		const btn = $("btnDetectChat");
		setLoading(btn, true, "Mendeteksi...");
		try {
			const data = await callBridge("detectChat");
			if (!data.chats.length) {
				showToast(
					"Belum ada pesan masuk. Kirim /start ke bot Anda di Telegram lalu coba lagi.",
					"neutral",
				);
				return;
			}
			const first = data.chats[0];
			$("inputChatId").value = String(first.id);
			localStorage.setItem("ag_tb_chat_id", String(first.id));
			showToast(`Chat ID terdeteksi: ${first.title} (${first.id})`, "success");
		} catch (err) {
			showToast(err.message, "error");
		} finally {
			setLoading(btn, false);
		}
	});

	$("btnSendDispatch").addEventListener("click", async () => {
		const btn = $("btnSendDispatch");
		const chatId = $("inputChatId").value.trim();
		const text = $("inputDispatchText").value.trim();
		setLoading(btn, true, "Mengirim...");
		try {
			const data = await callBridge("sendMessage", { chatId, text });
			showToast(
				`Pesan terkirim ke Telegram (message_id #${data.messageId}).`,
				"success",
			);
		} catch (err) {
			showToast(err.message, "error");
		} finally {
			setLoading(btn, false);
		}
	});

	$("btnPreviewInSim").addEventListener("click", () => {
		const text = $("inputDispatchText").value.trim() || PRESETS.ping;
		switchView("simulator");
		appendBotBubble({ text, parse_mode: "HTML" });
		showToast("Pratinjau pesan ditampilkan di Bot Simulator.", "neutral");
	});

	document.querySelectorAll(".preset-chip").forEach((chip) => {
		chip.addEventListener("click", () => {
			$("inputDispatchText").value = PRESETS[chip.dataset.preset] || "";
		});
	});

	$("btnCopyWebhook").addEventListener("click", async () => {
		await navigator.clipboard.writeText(STATE.webhookUrl);
		showToast("URL Webhook HTTPS disalin ke clipboard.", "success");
	});

	$("btnCopyCli").addEventListener("click", async () => {
		await navigator.clipboard.writeText($("vercelCliSnippet").textContent);
		showToast("Perintah Vercel CLI disalin ke clipboard.", "success");
	});

	$("inputDispatchText").value = PRESETS.ping;
}

/* ---------- Interactive Bot Simulator ---------- */
function appendUserBubble(text) {
	const stream = $("chatStream");
	const wrap = document.createElement("div");
	wrap.className = "bubble-wrap is-user";

	const bubble = document.createElement("div");
	bubble.className = "bubble";
	bubble.textContent = text;

	const time = document.createElement("div");
	time.className = "bubble-time";
	time.textContent = formatTime();

	wrap.append(bubble, time);
	stream.appendChild(wrap);
	stream.scrollTop = stream.scrollHeight;
}

function appendBotBubble(reply) {
	const stream = $("chatStream");
	const wrap = document.createElement("div");
	wrap.className = "bubble-wrap is-bot";

	const bubble = document.createElement("div");
	bubble.className = "bubble";
	renderSafeTelegramHtml(bubble, reply.text || "");

	wrap.appendChild(bubble);

	if (reply.reply_markup?.inline_keyboard?.length) {
		const kb = document.createElement("div");
		kb.className = "tg-inline-kb";
		for (const row of reply.reply_markup.inline_keyboard) {
			const rowEl = document.createElement("div");
			rowEl.className = "tg-kb-row";
			for (const btnDef of row) {
				if (btnDef.url && /^https?:\/\//i.test(btnDef.url)) {
					const link = document.createElement("a");
					link.className = "tg-kb-btn";
					link.href = btnDef.url;
					link.target = "_blank";
					link.rel = "noopener noreferrer";
					link.textContent = `${btnDef.text} ↗`;
					rowEl.appendChild(link);
				} else if (btnDef.callback_data) {
					const b = document.createElement("button");
					b.type = "button";
					b.className = "tg-kb-btn";
					b.textContent = btnDef.text;
					b.addEventListener("click", () =>
						runSimulatorInput(btnDef.callback_data, btnDef.text),
					);
					rowEl.appendChild(b);
				}
			}
			kb.appendChild(rowEl);
		}
		wrap.appendChild(kb);
	}

	const time = document.createElement("div");
	time.className = "bubble-time";
	time.textContent = formatTime();
	wrap.appendChild(time);

	stream.appendChild(wrap);
	stream.scrollTop = stream.scrollHeight;
}

async function runSimulatorInput(input, displayLabel = null) {
	appendUserBubble(displayLabel || input);
	try {
		const res = await fetch("/api/telegram/simulate", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ input }),
		});
		const data = await res.json();
		if (!data.ok) throw new Error(data.error || "Simulator error");
		appendBotBubble(data.reply);
	} catch (err) {
		appendBotBubble({ text: `<b>Error Simulator:</b> ${err.message}` });
	}
}

function initSimulator() {
	$("simForm").addEventListener("submit", (e) => {
		e.preventDefault();
		const val = $("simInput").value.trim();
		if (!val) return;
		$("simInput").value = "";
		runSimulatorInput(val);
	});

	$("btnResetSim").addEventListener("click", () => {
		$("chatStream").innerHTML = "";
		runSimulatorInput("/start");
	});

	document.querySelectorAll("#simCommandList .cmd-item").forEach((item) => {
		item.addEventListener("click", () => runSimulatorInput(item.dataset.cmd));
	});

	runSimulatorInput("/start");
}

/* ---------- 85-Repo Dispatch Library ---------- */
async function loadCatalog() {
	try {
		const res = await fetch("/api/catalog");
		const data = await res.json();
		if (data.ok && Array.isArray(data.repositories)) {
			STATE.catalog = data.repositories;
			renderPillarPills();
			renderCatalogGrid();
		}
	} catch {
		showToast("Gagal memuat katalog 85 repositori.", "error");
	}
}

function renderPillarPills() {
	const host = $("catalogPillars");
	host.innerHTML = "";
	for (const [slug, label] of PILLARS) {
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = `pillar-pill ${STATE.activePillar === slug ? "is-active" : ""}`;
		btn.textContent = label;
		btn.addEventListener("click", () => {
			STATE.activePillar = slug;
			renderPillarPills();
			renderCatalogGrid();
		});
		host.appendChild(btn);
	}
}

async function dispatchRepoToTelegram(repo, btn) {
	const msg = [
		`<b>${repo.full_name}</b> (${fmtStars(repo.stars)}★ · <code>${repo.type}</code>)`,
		`${repo.summary}`,
		"",
		`<b>Install:</b> <code>${repo.install_command}</code>`,
		`<a href="${repo.url}">Buka di GitHub</a>`,
	].join("\n");

	const chatId = $("inputChatId").value.trim();
	const hasAuth = Boolean(getToken() || STATE.envTokenReady);

	if (hasAuth && chatId) {
		setLoading(btn, true, "Mengirim...");
		try {
			await callBridge("sendMessage", {
				chatId,
				text: msg,
				disablePreview: true,
			});
			showToast(`${repo.full_name} dikirim ke Telegram!`, "success");
		} catch (err) {
			showToast(err.message, "error");
		} finally {
			setLoading(btn, false);
		}
		return;
	}

	// Fallback: load directly into composer & guide user
	$("inputDispatchText").value = msg;
	switchView("bridge");
	$("inputChatId").focus();
	showToast(
		"Kartu repo dimuat ke Composer. Isi Bot Token & Chat ID lalu klik 'Kirim ke Telegram'.",
		"neutral",
	);
}

function renderCatalogGrid() {
	const q = $("catalogSearch").value.trim().toLowerCase();
	const typeVal = $("catalogType").value;
	const sortVal = $("catalogSort").value;

	const items = STATE.catalog.filter((r) => {
		if (STATE.activePillar !== "all" && r.pillar_slug !== STATE.activePillar)
			return false;
		if (typeVal !== "all" && !r.type.includes(typeVal)) return false;
		if (q) {
			const hay =
				`${r.full_name} ${r.pillar} ${r.type} ${r.summary} ${r.install_command}`.toLowerCase();
			if (!hay.includes(q)) return false;
		}
		return true;
	});

	if (sortVal === "stars") items.sort((a, b) => b.stars - a.stars);
	else if (sortVal === "name")
		items.sort((a, b) => a.full_name.localeCompare(b.full_name));
	else items.sort((a, b) => a.id - b.id);

	const grid = $("catalogGrid");
	grid.innerHTML = "";

	if (!items.length) {
		const empty = document.createElement("div");
		empty.className = "inline-note";
		empty.textContent =
			"Tidak ada repositori yang cocok dengan filter pencarian Anda.";
		grid.appendChild(empty);
		return;
	}

	for (const r of items) {
		const card = document.createElement("article");
		card.className = "repo-card";

		const top = document.createElement("div");
		top.className = "repo-top";

		const nameLink = document.createElement("a");
		nameLink.className = "repo-name";
		nameLink.href = r.url;
		nameLink.target = "_blank";
		nameLink.rel = "noopener noreferrer";
		nameLink.textContent = `#${r.id} ${r.full_name}`;

		const stars = document.createElement("span");
		stars.className = "repo-stars";
		stars.textContent = `★ ${fmtStars(r.stars)}`;
		top.append(nameLink, stars);

		const meta = document.createElement("div");
		meta.className = "repo-meta";
		const tagType = document.createElement("span");
		tagType.className = "repo-tag is-type";
		tagType.textContent = r.type;
		const tagPillar = document.createElement("span");
		tagPillar.className = "repo-tag";
		tagPillar.textContent = r.pillar;
		const tagLic = document.createElement("span");
		tagLic.className = "repo-tag";
		tagLic.textContent = r.license;
		meta.append(tagType, tagPillar, tagLic);

		const desc = document.createElement("p");
		desc.className = "repo-desc";
		desc.textContent = r.summary;

		const cmd = document.createElement("div");
		cmd.className = "repo-cmd";
		cmd.title = r.install_command;
		cmd.textContent = r.install_command;

		const actions = document.createElement("div");
		actions.className = "repo-actions";

		const btnCopy = document.createElement("button");
		btnCopy.type = "button";
		btnCopy.className = "btn btn-secondary btn-sm";
		btnCopy.textContent = "Salin Perintah";
		btnCopy.addEventListener("click", async () => {
			await navigator.clipboard.writeText(r.install_command);
			showToast(`Perintah instalasi ${r.full_name} disalin.`, "success");
		});

		const btnTg = document.createElement("button");
		btnTg.type = "button";
		btnTg.className = "btn btn-primary btn-sm";
		btnTg.textContent = "Kirim ke Telegram";
		btnTg.addEventListener("click", () => dispatchRepoToTelegram(r, btnTg));

		actions.append(btnCopy, btnTg);
		card.append(top, meta, desc, cmd, actions);
		grid.appendChild(card);
	}
}

/* ---------- Boot ---------- */
function init() {
	initTheme();
	document.querySelectorAll(".nav-tab").forEach((tab) => {
		tab.addEventListener("click", () => switchView(tab.dataset.view));
	});
	$("catalogSearch").addEventListener("input", renderCatalogGrid);
	$("catalogType").addEventListener("change", renderCatalogGrid);
	$("catalogSort").addEventListener("change", renderCatalogGrid);

	bindBridgeEvents();
	loadHealth();
	initSimulator();
	loadCatalog();
}

init();
