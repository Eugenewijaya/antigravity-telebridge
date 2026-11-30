import { BOT_COMMANDS, getCatalog } from "../lib/bot-engine.js";

export default function handler(req, res) {
	if (req.method !== "GET") {
		return res.status(405).json({ ok: false, error: "Method not allowed" });
	}
	const catalog = getCatalog();
	const host = req.headers["x-forwarded-host"] || req.headers.host || "";
	const proto = req.headers["x-forwarded-proto"] || "https";
	const origin = host ? `${proto}://${host}` : "";

	return res.status(200).json({
		ok: true,
		service: "antigravity-telebridge",
		runtime: "vercel-serverless",
		region: process.env.VERCEL_REGION || "local",
		envConfigured: {
			botToken: Boolean(process.env.TELEGRAM_BOT_TOKEN),
			webhookSecret: Boolean(process.env.TELEGRAM_WEBHOOK_SECRET),
			geminiApi: Boolean(process.env.GEMINI_API_KEY),
			cloudMemory: Boolean(process.env.FIREBASE_SA_JSON),
			ownerLocked: Boolean(process.env.OWNER_TELEGRAM_ID),
			bridgeNotify: Boolean(process.env.YUKI_BRIDGE_SECRET),
			githubApi: Boolean(process.env.GITHUB_TOKEN),
			vercelApi: Boolean(process.env.VERCEL_API_TOKEN),
		},
		baseModel: "gemini-4-hydrogen",
		webhookUrl: origin
			? `${origin}/api/telegram/webhook`
			: "/api/telegram/webhook",
		catalog: {
			totalRepositories: catalog.total_repositories,
			totalStars: catalog.total_stars,
			verifiedAt: catalog.verified_at,
		},
		commandsCount: BOT_COMMANDS.length,
		costTier: "Free Forever (Vercel Hobby + Telegram Bot API)",
		timestamp: new Date().toISOString(),
	});
}
