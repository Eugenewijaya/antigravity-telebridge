import { callTelegramApi, verifyWebhookSecret } from "../../lib/bot-engine.js";
import { sanitizeReplyForTelegram } from "../../lib/yuki-ai.js";

/**
 * Authenticated Antigravity Live Bridge / GitHub Actions Worker -> Telegram Owner push relay.
 * Protected by YUKI_BRIDGE_SECRET (timing-safe comparison) and strictly locked to OWNER_TELEGRAM_ID.
 */
export default async function handler(req, res) {
	if (req.method !== "POST") {
		return res.status(405).json({ ok: false, error: "Method not allowed" });
	}

	const expectedSecret = process.env.YUKI_BRIDGE_SECRET || "";
	const providedSecret = String(req.headers["x-yuki-bridge-secret"] || "");
	if (!expectedSecret || !verifyWebhookSecret(expectedSecret, providedSecret)) {
		return res
			.status(401)
			.json({ ok: false, error: "Unauthorized bridge request" });
	}

	const botToken = process.env.TELEGRAM_BOT_TOKEN || "";
	const ownerChatId = String(
		process.env.OWNER_TELEGRAM_ID || process.env.TELEGRAM_DEFAULT_CHAT_ID || "",
	)
		.split(",")[0]
		.trim();
	if (!botToken || !ownerChatId) {
		return res.status(503).json({
			ok: false,
			error: "TELEGRAM_BOT_TOKEN or OWNER_TELEGRAM_ID not configured.",
		});
	}

	const body =
		typeof req.body === "string"
			? JSON.parse(req.body || "{}")
			: req.body || {};
	const text = sanitizeReplyForTelegram(String(body.text || "").slice(0, 3800));
	if (!text) {
		return res
			.status(400)
			.json({ ok: false, error: "Empty notification text" });
	}

	try {
		const result = await callTelegramApi(botToken, "sendMessage", {
			chat_id: ownerChatId,
			text,
			parse_mode: "HTML",
			disable_web_page_preview: true,
		});
		return res.status(200).json({
			ok: true,
			messageId: result.message_id,
			chatId: ownerChatId,
		});
	} catch (err) {
		return res.status(502).json({ ok: false, error: err.message });
	}
}
