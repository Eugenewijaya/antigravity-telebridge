import { handleBotInput, verifyWebhookSecret } from "../../lib/bot-engine.js";

export default async function handler(req, res) {
	if (req.method !== "POST") {
		return res.status(405).json({ ok: false, error: "Method not allowed" });
	}
	const body =
		typeof req.body === "string"
			? JSON.parse(req.body || "{}")
			: req.body || {};
	const input = String(body.input || "/start");

	// Prevent owner impersonation from the public web simulator:
	// only honor custom/owner chatId when authenticated with YUKI_BRIDGE_SECRET.
	const bridgeSecret = process.env.YUKI_BRIDGE_SECRET || "";
	const providedSecret = String(req.headers["x-yuki-bridge-secret"] || "");
	const isAuthedBridge =
		Boolean(bridgeSecret) && verifyWebhookSecret(bridgeSecret, providedSecret);
	const safeChatId = isAuthedBridge
		? String(body.chatId || "web-simulator")
		: "web-simulator";

	const diagnostics = isAuthedBridge ? {} : null;
	const reply = await handleBotInput(input, {
		mode: "simulator",
		chatId: safeChatId,
		region: process.env.VERCEL_REGION || "vercel-hobby",
		...(diagnostics ? { diagnostics } : {}),
	});
	return res.status(200).json({
		ok: true,
		input,
		reply,
		...(diagnostics ? { diagnostics } : {}),
	});
}
