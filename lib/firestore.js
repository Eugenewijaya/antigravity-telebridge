import crypto from "node:crypto";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/datastore";

let cachedToken = { accessToken: "", expiresAt: 0 };
let cachedGlobalContext = { data: null, expiresAt: 0 };

function parseServiceAccount(rawJson = process.env.FIREBASE_SA_JSON) {
	if (!rawJson) return null;
	try {
		const sa = typeof rawJson === "string" ? JSON.parse(rawJson) : rawJson;
		if (!sa?.project_id || !sa?.client_email || !sa?.private_key) return null;
		return sa;
	} catch {
		return null;
	}
}

export function isFirestoreConfigured(rawJson = process.env.FIREBASE_SA_JSON) {
	return Boolean(parseServiceAccount(rawJson));
}

function base64Url(input) {
	const buf = Buffer.isBuffer(input)
		? input
		: Buffer.from(String(input), "utf8");
	return buf
		.toString("base64")
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/g, "");
}

async function getAccessToken(sa, fetchImpl = fetch) {
	const now = Math.floor(Date.now() / 1000);
	if (cachedToken.accessToken && cachedToken.expiresAt > now + 120) {
		return cachedToken.accessToken;
	}

	const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
	const claim = base64Url(
		JSON.stringify({
			iss: sa.client_email,
			scope: SCOPE,
			aud: TOKEN_URL,
			iat: now,
			exp: now + 3600,
		}),
	);
	const signingInput = `${header}.${claim}`;
	const signer = crypto.createSign("RSA-SHA256");
	signer.update(signingInput);
	const signature = base64Url(signer.sign(sa.private_key));
	const assertion = `${signingInput}.${signature}`;

	const res = await fetchImpl(TOKEN_URL, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${assertion}`,
	});
	const data = await res.json();
	if (!res.ok || !data.access_token) {
		throw new Error(data.error_description || `OAuth failed (${res.status})`);
	}
	cachedToken = {
		accessToken: data.access_token,
		expiresAt: now + (data.expires_in || 3600),
	};
	return cachedToken.accessToken;
}

// Compact Firestore Value <-> JS conversion
export function toFsValue(val) {
	if (val === null || val === undefined) return { nullValue: null };
	if (typeof val === "boolean") return { booleanValue: val };
	if (typeof val === "number") {
		return Number.isInteger(val)
			? { integerValue: String(val) }
			: { doubleValue: val };
	}
	if (typeof val === "string") return { stringValue: val };
	if (Array.isArray(val)) {
		return { arrayValue: { values: val.map(toFsValue) } };
	}
	if (typeof val === "object") {
		const fields = {};
		for (const [k, v] of Object.entries(val)) {
			if (v !== undefined) fields[k] = toFsValue(v);
		}
		return { mapValue: { fields } };
	}
	return { stringValue: String(val) };
}

export function fromFsValue(v) {
	if (!v || typeof v !== "object") return null;
	if ("stringValue" in v) return v.stringValue;
	if ("integerValue" in v) return Number(v.integerValue);
	if ("doubleValue" in v) return Number(v.doubleValue);
	if ("booleanValue" in v) return Boolean(v.booleanValue);
	if ("nullValue" in v) return null;
	if ("timestampValue" in v) return v.timestampValue;
	if ("arrayValue" in v) {
		return (v.arrayValue.values || []).map(fromFsValue);
	}
	if ("mapValue" in v) {
		const out = {};
		for (const [k, fv] of Object.entries(v.mapValue.fields || {})) {
			out[k] = fromFsValue(fv);
		}
		return out;
	}
	return null;
}

function docFromResponse(doc) {
	if (!doc?.fields) return null;
	const out = {};
	for (const [k, v] of Object.entries(doc.fields)) {
		out[k] = fromFsValue(v);
	}
	if (doc.name) {
		out._id = doc.name.split("/").pop();
	}
	return out;
}

async function fsRequest(
	path,
	{ method = "GET", body = null, saRaw, fetchImpl = fetch } = {},
) {
	const sa = parseServiceAccount(saRaw);
	if (!sa) return null;
	const token = await getAccessToken(sa, fetchImpl);
	const base = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents`;
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), 5000);
	try {
		const res = await fetchImpl(`${base}/${path}`, {
			method,
			headers: {
				Authorization: `Bearer ${token}`,
				...(body ? { "Content-Type": "application/json" } : {}),
			},
			...(body ? { body: JSON.stringify(body) } : {}),
			signal: controller.signal,
		});
		if (res.status === 404) return null;
		if (!res.ok) {
			throw new Error(`Firestore HTTP ${res.status}`);
		}
		return await res.json();
	} finally {
		clearTimeout(timer);
	}
}

export async function loadGlobalContext(opts = {}) {
	const now = Date.now();
	if (
		!opts.bypassCache &&
		cachedGlobalContext.data &&
		cachedGlobalContext.expiresAt > now
	) {
		return cachedGlobalContext.data;
	}
	try {
		const doc = await fsRequest("yuki_context/global", opts);
		const parsed = docFromResponse(doc);
		if (parsed) {
			cachedGlobalContext = { data: parsed, expiresAt: now + 120_000 };
		}
		return parsed;
	} catch {
		return cachedGlobalContext.data;
	}
}

export async function loadChatHistory(chatId, opts = {}) {
	const safeId = String(chatId || "default").replace(/[^A-Za-z0-9_-]/g, "_");
	try {
		const doc = await fsRequest(`yuki_chats/${safeId}`, opts);
		const parsed = docFromResponse(doc);
		return Array.isArray(parsed?.messages) ? parsed.messages : [];
	} catch {
		return [];
	}
}

export async function appendChatTurn(chatId, userText, yukiText, opts = {}) {
	const safeId = String(chatId || "default").replace(/[^A-Za-z0-9_-]/g, "_");
	try {
		const existing = await loadChatHistory(safeId, opts);
		const nowIso = new Date().toISOString();
		const updated = [
			...existing,
			{ role: "user", text: String(userText).slice(0, 1000), at: nowIso },
			{ role: "yuki", text: String(yukiText).slice(0, 1500), at: nowIso },
		].slice(-24);

		await fsRequest(`yuki_chats/${safeId}`, {
			...opts,
			method: "PATCH",
			body: {
				fields: {
					chatId: toFsValue(String(chatId)),
					updatedAt: toFsValue(nowIso),
					messages: toFsValue(updated),
				},
			},
		});
		return true;
	} catch {
		return false;
	}
}

export async function createOrder(order, opts = {}) {
	const id = `ord_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
	const nowIso = new Date().toISOString();
	const record = {
		id,
		type: order.type || "task", // "new_project" | "task"
		projectName: String(order.projectName || "").slice(0, 80),
		spec: String(order.spec || "").slice(0, 1200),
		recommendedModel: String(order.recommendedModel || "Sonnet / Pro"),
		chatId: String(order.chatId || ""),
		status: "queued",
		createdAt: nowIso,
		updatedAt: nowIso,
	};

	const saved = await fsRequest(`yuki_orders/${id}`, {
		...opts,
		method: "PATCH",
		body: {
			fields: Object.fromEntries(
				Object.entries(record).map(([k, v]) => [k, toFsValue(v)]),
			),
		},
	});
	return saved ? record : null;
}

export async function listOrders(limit = 8, opts = {}) {
	try {
		const res = await fsRequest(`yuki_orders?pageSize=${limit}`, opts);
		const docs = Array.isArray(res?.documents) ? res.documents : [];
		return docs
			.map(docFromResponse)
			.filter(Boolean)
			.sort((a, b) =>
				String(b.createdAt || "").localeCompare(String(a.createdAt || "")),
			)
			.slice(0, limit);
	} catch {
		return [];
	}
}
