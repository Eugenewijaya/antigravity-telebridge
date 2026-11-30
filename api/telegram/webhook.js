import {
	callTelegramApi,
	handleBotInput,
	verifyWebhookSecret,
} from "../../lib/bot-engine.js";

export default async function handler(req, res) {
	if (req.method === "GET") {
		return res.status(200).json({
			ok: true,
			endpoint: "/api/telegram/webhook",
			ready: Boolean(process.env.TELEGRAM_BOT_TOKEN),
			secretProtected: Boolean(process.env.TELEGRAM_WEBHOOK_SECRET),
			hint: "Point Telegram setWebhook to this HTTPS URL via POST.",
		});
	}

	if (req.method !== "POST") {
		return res.status(405).json({ ok: false, error: "Method not allowed" });
	}

	const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET || "";
	const providedSecret = req.headers["x-telegram-bot-api-secret-token"] || "";
	if (!verifyWebhookSecret(expectedSecret, providedSecret)) {
		return res
			.status(401)
			.json({ ok: false, error: "Invalid webhook secret token" });
	}

	const botToken = process.env.TELEGRAM_BOT_TOKEN;
	if (!botToken) {
		return res.status(200).json({
			ok: true,
			skipped: true,
			reason:
				"TELEGRAM_BOT_TOKEN not configured on Vercel Environment Variables yet.",
		});
	}

	const update =
		typeof req.body === "string"
			? JSON.parse(req.body || "{}")
			: req.body || {};

	try {
		if (update.callback_query) {
			const cq = update.callback_query;
			const chatId = cq.message?.chat?.id;
			const reply = await handleBotInput(cq.data || "", {
				mode: "webhook",
				chatId,
			});
			await callTelegramApi(botToken, "answerCallbackQuery", {
				callback_query_id: cq.id,
			});
			if (chatId) {
				await callTelegramApi(botToken, "sendMessage", {
					chat_id: chatId,
					...reply,
				});
			}
			return res.status(200).json({ ok: true, handled: "callback_query" });
		}

		const msg = update.message || update.edited_message;
		if (msg?.chat?.id && typeof msg.text === "string") {
			// Show live "typing..." indicator immediately while tools run
			callTelegramApi(botToken, "sendChatAction", {
				chat_id: msg.chat.id,
				action: "typing",
			}).catch(() => {});

			const reply = await handleBotInput(msg.text, {
				mode: "webhook",
				chatId: msg.chat.id,
			});
			await callTelegramApi(botToken, "sendMessage", {
				chat_id: msg.chat.id,
				...reply,
			});
			return res.status(200).json({ ok: true, handled: "message" });
		}

		return res.status(200).json({ ok: true, handled: "ignored" });
	} catch (err) {
		console.error("[telegram-webhook] error:", err.message);
		// Always return 200 to Telegram so it does not retry-storm transient reply errors
		return res.status(200).json({ ok: false, error: err.message });
	}
}
