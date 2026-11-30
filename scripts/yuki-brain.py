#!/usr/bin/env python3
"""Miss Yuki Global Cloud Brain Sync CLI (Antigravity <-> Telegram via Always-Free Firestore).

Uses active `gcloud auth print-access-token` (evidhuang@gmail.com) — zero static secrets on disk.
Commands:
  yuki-brain push-context              Push all GitHub repos (incl. private), Drive index, VM & memory to Firestore
  yuki-brain inbox                     Pull Telegram chat history & queued Antigravity project/task orders
  yuki-brain complete <orderId> [msg]  Mark a queued Antigravity order as done
"""

from __future__ import annotations

import json
import pathlib
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone

PROJECT_ID = "gen-lang-client-0278864005"
FS_BASE = f"https://firestore.googleapis.com/v1/projects/{PROJECT_ID}/databases/(default)/documents"
MEMORY_DIR = pathlib.Path.home() / ".antigravity-memory"
MEMORY_FILE = MEMORY_DIR / "yuki-memory.md"
INBOX_FILE = MEMORY_DIR / "telegram-inbox.md"


def get_token() -> str:
    res = subprocess.run(
        ["gcloud", "auth", "print-access-token"],
        capture_output=True,
        text=True,
        check=True,
    )
    return res.stdout.strip()


def to_fs(val):
    if val is None:
        return {"nullValue": None}
    if isinstance(val, bool):
        return {"booleanValue": val}
    if isinstance(val, int):
        return {"integerValue": str(val)}
    if isinstance(val, float):
        return {"doubleValue": val}
    if isinstance(val, str):
        return {"stringValue": val}
    if isinstance(val, list):
        return {"arrayValue": {"values": [to_fs(x) for x in val]}}
    if isinstance(val, dict):
        return {"mapValue": {"fields": {k: to_fs(v) for k, v in val.items() if v is not None}}}
    return {"stringValue": str(val)}


def from_fs(v):
    if not isinstance(v, dict):
        return None
    if "stringValue" in v:
        return v["stringValue"]
    if "integerValue" in v:
        return int(v["integerValue"])
    if "doubleValue" in v:
        return float(v["doubleValue"])
    if "booleanValue" in v:
        return bool(v["booleanValue"])
    if "nullValue" in v:
        return None
    if "timestampValue" in v:
        return v["timestampValue"]
    if "arrayValue" in v:
        return [from_fs(x) for x in v["arrayValue"].get("values", [])]
    if "mapValue" in v:
        return {k: from_fs(fv) for k, fv in v["mapValue"].get("fields", {}).items()}
    return None


def fs_call(path: str, method: str = "GET", payload: dict | None = None):
    token = get_token()
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        f"{FS_BASE}/{path}",
        data=data,
        method=method,
        headers={
            "Authorization": f"Bearer {token}",
            **({"Content-Type": "application/json"} if data else {}),
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def run_opt(cmd: list[str]) -> str:
    res = subprocess.run(cmd, capture_output=True, text=True)
    return res.stdout.strip() if res.returncode == 0 else ""


def cmd_push_context() -> None:
    repos_raw = run_opt(
        ["gh", "repo", "list", "--limit", "60", "--json", "name,isPrivate,description,updatedAt"]
    )
    repos_lines = []
    if repos_raw:
        repos = sorted(json.loads(repos_raw), key=lambda r: r.get("updatedAt", ""), reverse=True)
        for r in repos[:35]:
            vis = "private" if r.get("isPrivate") else "public"
            desc = (r.get("description") or "").strip()[:80]
            upd = (r.get("updatedAt") or "")[:10]
            repos_lines.append(f"- {r['name']} ({vis}, {upd}){': ' + desc if desc else ''}")

    drive_raw = run_opt(["gdrive", "readonly", "ls", "1ke7UfXe9NP7bP3H1aEgDkZRicWy6Scz1"])
    drive_lines = [ln.strip() for ln in drive_raw.splitlines()[2:] if ln.strip()][:20]

    mem_text = MEMORY_FILE.read_text(encoding="utf-8")[:2200] if MEMORY_FILE.exists() else ""
    vm_summary = (
        "Antigravity Remote Cloud VM: Ubuntu 24.04 LTS, 2 vCPU Xeon, 7.8GiB RAM, 81GB disk free, CPU-only. "
        "Akun aktif: GitHub Eugenewijaya, Vercel eugenewijaya (Hobby Rp 0), GCP evidhuang@gmail.com (gen-lang-client-0278864005, billingEnabled=false), "
        "Drive Hub: Antigravity Editor (shared writer ke evidhuang@gmail.com)."
    )

    now_iso = datetime.now(timezone.utc).isoformat()
    payload = {
        "fields": {
            "updatedAt": to_fs(now_iso),
            "reposSummary": to_fs("\n".join(repos_lines)),
            "driveSummary": to_fs("\n".join(drive_lines)),
            "memorySummary": to_fs(mem_text),
            "vmSummary": to_fs(vm_summary),
        }
    }
    fs_call("yuki_context/global", method="PATCH", payload=payload)
    print(f"SYNCED_CONTEXT_OK: {len(repos_lines)} repos (incl. private), {len(drive_lines)} Drive files -> Firestore yuki_context/global")


def cmd_inbox() -> None:
    orders_res = fs_call("yuki_orders?pageSize=20") or {}
    chats_res = fs_call("yuki_chats?pageSize=10") or {}

    orders = []
    for doc in orders_res.get("documents", []):
        item = {k: from_fs(v) for k, v in doc.get("fields", {}).items()}
        item["_id"] = doc["name"].split("/")[-1]
        orders.append(item)
    orders.sort(key=lambda x: str(x.get("createdAt", "")), reverse=True)

    chats = []
    for doc in chats_res.get("documents", []):
        item = {k: from_fs(v) for k, v in doc.get("fields", {}).items()}
        item["_id"] = doc["name"].split("/")[-1]
        chats.append(item)
    chats.sort(key=lambda x: str(x.get("updatedAt", "")), reverse=True)

    lines = ["# Telegram Inbox & Chat History Sync (Auto-synced from Cloud Firestore)\n"]
    lines.append("## Queued & Recent Project/Task Orders")
    if not orders:
        lines.append("- (Belum ada antrean proyek/tugas dari Telegram)")
    else:
        for o in orders[:10]:
            lines.append(
                f"- [{o.get('status', '?')}] `{o.get('id', o['_id'])}` ({o.get('type')}) **{o.get('projectName')}** — {o.get('spec')} *(model: {o.get('recommendedModel')})*"
            )

    lines.append("\n## Recent Telegram Chat History")
    if not chats:
        lines.append("- (Belum ada riwayat chat tersimpan di cloud)")
    else:
        for c in chats[:5]:
            lines.append(f"\n### Chat `{c.get('chatId', c['_id'])}` (updated: {c.get('updatedAt', '-')})")
            for m in (c.get("messages") or [])[-10:]:
                speaker = "Eugene" if m.get("role") == "user" else "Yuki"
                lines.append(f"- **{speaker}:** {m.get('text', '')}")

    MEMORY_DIR.mkdir(parents=True, exist_ok=True)
    report = "\n".join(lines) + "\n"
    INBOX_FILE.write_text(report, encoding="utf-8")
    print(report)


def cmd_complete(order_id: str, note: str = "Selesai dikerjakan di Antigravity") -> None:
    doc = fs_call(f"yuki_orders/{order_id}")
    if not doc:
        print(f"Order tidak ditemukan: {order_id}", file=sys.stderr)
        sys.exit(1)
    fields = doc.get("fields", {})
    fields["status"] = to_fs("done")
    fields["resultNote"] = to_fs(note)
    fields["updatedAt"] = to_fs(datetime.now(timezone.utc).isoformat())
    fs_call(f"yuki_orders/{order_id}", method="PATCH", payload={"fields": fields})
    print(f"ORDER_DONE: {order_id}")


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: yuki-brain <push-context|inbox|complete>", file=sys.stderr)
        return 1
    cmd = sys.argv[1]
    if cmd == "push-context":
        cmd_push_context()
    elif cmd == "inbox":
        cmd_inbox()
    elif cmd == "complete" and len(sys.argv) >= 3:
        cmd_complete(sys.argv[2], " ".join(sys.argv[3:]) or "Selesai dikerjakan di Antigravity")
    else:
        print(f"Unknown command: {cmd}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
