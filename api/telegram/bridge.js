import {
	BOT_COMMANDS,
	callTelegramApi,
	isValidBotToken,
	verifyWebhookSecret,
} from "../../lib/bot-engine.js";

function resolveToken(req, body) {
	const headerToken = req.headers["x-bot-token"];
	if (typeof headerToken === "string" && headerToken.trim()) {
		return { token: headerToken.trim(), fromServerEnv: false };
	}
	if (typeof body?.botToken === "string" && body.botToken.trim()) {
		return { token: body.botToken.trim(), fromServerEnv: false };
	}
	return { token: process.env.TELEGRAM_BOT_TOKEN || "", fromServerEnv: true };
}

export default async function handler(req, res) {
	if (req.method !== "POST") {
		return res.status(405).json({ ok: false, error: "Method not allowed" });
	}

	const body =
		typeof req.body === "string"
			? JSON.parse(req.body || "{}")
			: req.body || {};
	const action = String(body.action || "");
	const { token, fromServerEnv } = resolveToken(req, body);

	if (!token) {
		return res.status(400).json({
			ok: false,
			error:
				"Masukkan Bot Token dari @BotFather atau atur TELEGRAM_BOT_TOKEN di Vercel Environment Variables.",
		});
	}

	if (!isValidBotToken(token)) {
		return res.status(400).json({
			ok: false,
			error:
				"Format token tidak valid. Contoh format dari @BotFather: 123456789:AAH...",
		});
	}

	if (fromServerEnv && action !== "verify") {
		const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET || "";
		const providedSecret = String(
			req.headers["x-webhook-secret"] || body.secretToken || "",
		).trim();
		if (
			!expectedSecret ||
			!verifyWebhookSecret(expectedSecret, providedSecret)
		) {
			return res.status(401).json({
				ok: false,
				error:
					"Aksi ini dilindungi. Masukkan Bot Token atau Webhook Secret Token Anda untuk menjalankan perubahan dari Web UI.",
			});
		}
	}

	const host = req.headers["x-forwarded-host"] || req.headers.host || "";
	const proto = req.headers["x-forwarded-proto"] || "https";
	const defaultWebhookUrl = host
		? `${proto}://${host}/api/telegram/webhook`
		: "";

	try {
		switch (action) {
			case "verify": {
				const [me, webhookInfo] = await Promise.all([
					callTelegramApi(token, "getMe"),
					callTelegramApi(token, "getWebhookInfo"),
				]);
				return res.status(200).json({
					ok: true,
					bot: {
						id: me.id,
						first_name: me.first_name,
						username: me.username,
						can_join_groups: me.can_join_groups,
						supports_inline_queries: me.supports_inline_queries,
					},
					webhook: {
						url: webhookInfo.url || "",
						pending_update_count: webhookInfo.pending_update_count || 0,
						last_error_message: webhookInfo.last_error_message || null,
						max_connections: webhookInfo.max_connections || 40,
					},
				});
			}

			case "setWebhook": {
				const webhookUrl = String(body.webhookUrl || defaultWebhookUrl).trim();
				if (!webhookUrl.startsWith("https://")) {
					return res.status(400).json({
						ok: false,
						error:
							"Webhook Telegram wajib menggunakan URL HTTPS publik (misalnya URL Vercel Anda).",
					});
				}
				const payload = {
					url: webhookUrl,
					allowed_updates: ["message", "callback_query"],
				};
				const secretToken = String(
					body.secretToken || process.env.TELEGRAM_WEBHOOK_SECRET || "",
				).trim();
				if (secretToken) {
					if (!/^[A-Za-z0-9_-]{8,256}$/.test(secretToken)) {
						return res.status(400).json({
							ok: false,
							error:
								"Secret token hanya boleh berisi huruf, angka, _ atau - (8–256 karakter).",
						});
					}
					payload.secret_token = secretToken;
				}
				await callTelegramApi(token, "setWebhook", payload);
				await callTelegramApi(token, "setMyCommands", {
					commands: BOT_COMMANDS,
				});
				const info = await callTelegramApi(token, "getWebhookInfo");
				return res.status(200).json({
					ok: true,
					webhook: {
						url: info.url || webhookUrl,
						pending_update_count: info.pending_update_count || 0,
						last_error_message: info.last_error_message || null,
					},
					commandsRegistered: BOT_COMMANDS.length,
				});
			}

			case "deleteWebhook": {
				await callTelegramApi(token, "deleteWebhook", {
					drop_pending_updates: false,
				});
				return res.status(200).json({ ok: true, deleted: true });
			}

			case "setCommands": {
				await callTelegramApi(token, "setMyCommands", {
					commands: BOT_COMMANDS,
				});
				return res
					.status(200)
					.json({ ok: true, commandsRegistered: BOT_COMMANDS.length });
			}

			case "detectChat": {
				// Note: getUpdates only returns chats when webhook is not active.
				const info = await callTelegramApi(token, "getWebhookInfo");
				if (info.url) {
					return res.status(409).json({
						ok: false,
						error:
							"Webhook sedang aktif, sehingga getUpdates tidak bisa membaca pesan. Kirim /start ke bot lalu cek chat ID lewat @userinfobot, atau nonaktifkan webhook sementara untuk deteksi otomatis.",
					});
				}
				const updates = await callTelegramApi(token, "getUpdates", {
					limit: 10,
				});
				const chatsMap = new Map();
				for (const upd of updates) {
					const chat = upd.message?.chat || upd.callback_query?.message?.chat;
					if (chat?.id) {
						chatsMap.set(chat.id, {
							id: chat.id,
							type: chat.type,
							title:
								chat.title ||
								[chat.first_name, chat.last_name].filter(Boolean).join(" ") ||
								chat.username ||
								String(chat.id),
							username: chat.username || null,
						});
					}
				}
				return res.status(200).json({
					ok: true,
					chats: Array.from(chatsMap.values()),
				});
			}

			case "sendMessage": {
				const chatId = String(
					body.chatId || process.env.TELEGRAM_DEFAULT_CHAT_ID || "",
				).trim();
				const text = String(body.text || "").trim();
				if (!chatId) {
					return res.status(400).json({
						ok: false,
						error: "Masukkan Telegram Chat ID tujuan terlebih dahulu.",
					});
				}
				if (!text) {
					return res
						.status(400)
						.json({ ok: false, error: "Pesan tidak boleh kosong." });
				}
				const result = await callTelegramApi(token, "sendMessage", {
					chat_id: chatId,
					text,
					parse_mode: body.parseMode === "plain" ? undefined : "HTML",
					disable_web_page_preview: Boolean(body.disablePreview),
				});
				return res.status(200).json({
					ok: true,
					messageId: result.message_id,
					chatId: result.chat?.id,
					date: result.date,
				});
			}

			default:
				return res
					.status(400)
					.json({ ok: false, error: `Aksi tidak dikenal: ${action}` });
		}
	} catch (err) {
		return res
			.status(err.statusCode && err.statusCode < 500 ? err.statusCode : 502)
			.json({
				ok: false,
				error: err.message,
			});
	}
}
