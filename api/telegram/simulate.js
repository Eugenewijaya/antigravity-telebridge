import { handleBotInput } from "../../lib/bot-engine.js";

export default async function handler(req, res) {
	if (req.method !== "POST") {
		return res.status(405).json({ ok: false, error: "Method not allowed" });
	}
	const body =
		typeof req.body === "string"
			? JSON.parse(req.body || "{}")
			: req.body || {};
	const input = String(body.input || "/start");
	const reply = await handleBotInput(input, {
		mode: "simulator",
		chatId: String(body.chatId || "web-simulator"),
		region: process.env.VERCEL_REGION || "vercel-hobby",
	});
	return res.status(200).json({
		ok: true,
		input,
		reply,
	});
}
