#!/usr/bin/env python3
"""Miss Yuki Global Auto-Learning Brain & Antigravity Full-Access Live Bridge Daemon.

Uses active `gcloud auth print-access-token` (evidhuang@gmail.com) and local authorized
Antigravity CLIs (`gh`, `gdrive`, `vercel`, `git`, `ffmpeg`, `biome`, `skills`) — zero token copying.

Commands:
  yuki-brain learn [--notify] [--quiet]  Auto-harvest ALL installed skills (1,600+), repos, Vercel, Drive -> Firestore & local brain
  yuki-brain daemon                      Run 24/7 Antigravity Full-Access Bridge + real-time auto-learn watcher
  yuki-brain push-context                Alias for `learn`
  yuki-brain inbox                       Pull Telegram chat history & queued orders
  yuki-brain complete <orderId> [msg]    Mark a queued order as done
  yuki-brain status                      Show local daemon, skills count, and Firestore sync status
"""

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import re
import shutil
import socket
import subprocess
import sys
import time
from datetime import UTC, datetime

import requests

PROJECT_ID = "gen-lang-client-0278864005"
FS_HOST = "firestore.googleapis.com"
FS_PREFIX = f"/v1/projects/{PROJECT_ID}/databases/(default)/documents"
DRIVE_HUB_ID = "1ke7UfXe9NP7bP3H1aEgDkZRicWy6Scz1"
TELEBRIDGE_HOST = "antigravity-telebridge.vercel.app"
TELEBRIDGE_NOTIFY_PATH = "/api/telegram/notify"
ALLOWED_HTTPS_HOSTS = {FS_HOST, TELEBRIDGE_HOST}

HOME = pathlib.Path.home()
MEMORY_DIR = HOME / ".antigravity-memory"
MEMORY_FILE = MEMORY_DIR / "yuki-memory.md"
INBOX_FILE = MEMORY_DIR / "telegram-inbox.md"
SKILLS_INDEX_FILE = MEMORY_DIR / "yuki-skills-index.json"
SKILLS_STATE_FILE = MEMORY_DIR / ".skills-state.json"
BRIDGE_SECRET_FILE = MEMORY_DIR / ".bridge-secret"
PID_FILE = MEMORY_DIR / ".yuki-daemon.pid"
SUPERVISOR_PID_FILE = MEMORY_DIR / ".yuki-supervisor.pid"
DAEMON_LOG_FILE = MEMORY_DIR / "yuki-daemon.log"
YUKI_SKILL_FILE = HOME / ".gemini" / "skills" / "miss-yuki-assistant" / "SKILL.md"

WORKSPACE_REPOS_DIR = HOME / "Eugenewijaya"
ACTIVE_SKILL_DIRS = [
    HOME / ".gemini" / "skills",
    HOME / ".agents" / "skills",
]
UPSTREAM_SKILLS_DIR = HOME / ".gemini" / "antigravity" / "skills" / "upstream"
WATCH_DIRS = [
    HOME / ".gemini" / "skills",
    HOME / ".agents" / "skills",
    UPSTREAM_SKILLS_DIR,
    WORKSPACE_REPOS_DIR,
]
ALLOWED_READ_ROOTS = [
    WORKSPACE_REPOS_DIR,
    MEMORY_DIR,
    HOME / ".gemini" / "skills",
    HOME / ".agents" / "skills",
    UPSTREAM_SKILLS_DIR,
]
BLOCKED_NAME_PATTERNS = re.compile(
    r"(\.env|\.bridge-secret|secret|token|credential|auth\.json|\.pem$|\.key$|id_rsa)",
    re.IGNORECASE,
)

_TOKEN_CACHE = {"token": "", "expires": 0.0}


def redact_secrets(text: str) -> str:
    s = str(text or "")
    s = re.sub(r"\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b", "[REDACTED_GH]", s)
    s = re.sub(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b", "[REDACTED_GH_PAT]", s)
    s = re.sub(r"\bAIza[0-9A-Za-z_-]{20,}\b", "[REDACTED_GAPI]", s)
    s = re.sub(r"\b\d{6,15}:[A-Za-z0-9_-]{25,80}\b", "[REDACTED_TG]", s)
    s = re.sub(r"Bearer\s+[A-Za-z0-9._-]{20,}", "Bearer [REDACTED]", s, flags=re.I)
    return s


def get_token() -> str:
    now = time.time()
    if _TOKEN_CACHE["token"] and _TOKEN_CACHE["expires"] > now + 60:
        return _TOKEN_CACHE["token"]
    res = subprocess.run(
        ["gcloud", "auth", "print-access-token"],
        capture_output=True,
        text=True,
        check=True,
        timeout=15,
    )
    tok = res.stdout.strip()
    _TOKEN_CACHE["token"] = tok
    _TOKEN_CACHE["expires"] = now + 2400
    return tok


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
        return {
            "mapValue": {
                "fields": {k: to_fs(v) for k, v in val.items() if v is not None}
            }
        }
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


def doc_to_dict(doc: dict | None) -> dict | None:
    if not doc or "fields" not in doc:
        return None
    out = {k: from_fs(v) for k, v in doc.get("fields", {}).items()}
    if "name" in doc:
        out["_id"] = doc["name"].split("/")[-1]
    return out


def https_json(
    host: str,
    path: str,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    payload: dict | None = None,
    timeout: int = 12,
) -> tuple[int, dict | None]:
    if host not in ALLOWED_HTTPS_HOSTS:
        raise ValueError(f"Disallowed HTTPS host: {host}")
    resp = requests.request(
        method,
        f"https://{host}{path}",
        headers=headers,
        json=payload,
        timeout=timeout,
    )
    raw = resp.text or ""
    parsed = resp.json() if raw.strip().startswith(("{", "[")) else None
    return resp.status_code, parsed


def fs_call(path: str, method: str = "GET", payload: dict | None = None, timeout: int = 12):
    token = get_token()
    status, data = https_json(
        FS_HOST,
        f"{FS_PREFIX}/{path}",
        method=method,
        headers={"Authorization": f"Bearer {token}"},
        payload=payload,
        timeout=timeout,
    )
    if status == 404:
        return None
    if status >= 400:
        raise RuntimeError(f"Firestore HTTP {status}: {data}")
    return data if data is not None else {}


def fs_patch(path: str, fields_dict: dict):
    return fs_call(
        path,
        method="PATCH",
        payload={"fields": {k: to_fs(v) for k, v in fields_dict.items() if v is not None}},
    )


def run_opt(cmd: list[str], cwd: pathlib.Path | None = None, timeout: int = 12) -> tuple[int, str]:
    try:
        res = subprocess.run(
            cmd,
            cwd=str(cwd) if cwd else None,
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
        out = (res.stdout or "") + ("\n" + res.stderr if res.stderr and res.returncode != 0 else "")
        return res.returncode, out.strip()
    except subprocess.TimeoutExpired:
        return 124, "Command timed out"
    except Exception as exc:
        return 1, str(exc)


def notify_telegram(text: str) -> bool:
    if not BRIDGE_SECRET_FILE.exists():
        return False
    secret = BRIDGE_SECRET_FILE.read_text(encoding="utf-8").strip()
    if not secret:
        return False
    try:
        status, _ = https_json(
            TELEBRIDGE_HOST,
            TELEBRIDGE_NOTIFY_PATH,
            method="POST",
            headers={"X-Yuki-Bridge-Secret": secret},
            payload={"text": redact_secrets(text)[:3600]},
            timeout=12,
        )
        return 200 <= status < 300
    except Exception:
        return False


def parse_skill_frontmatter(md_text: str, fallback_name: str) -> tuple[str, str, str]:
    name = fallback_name
    desc = ""
    body = md_text
    if md_text.startswith("---"):
        parts = md_text.split("---", 2)
        if len(parts) >= 3:
            fm = parts[1]
            body = parts[2].strip()
            m_name = re.search(r"^name:\s*['\"]?(.+?)['\"]?\s*$", fm, re.M)
            m_desc = re.search(r"^description:\s*['\"]?(.+?)['\"]?\s*$", fm, re.M)
            if m_name:
                name = m_name.group(1).strip()
            if m_desc:
                desc = m_desc.group(1).strip()
    if not desc:
        for ln in body.splitlines():
            clean = ln.strip().lstrip("#").strip()
            if len(clean) > 20:
                desc = clean[:220]
                break
    return name, desc, body


def scan_all_skills_and_repos() -> dict:
    active_skills: dict[str, dict] = {}
    for base in ACTIVE_SKILL_DIRS:
        if not base.exists():
            continue
        for skill_md in sorted(base.glob("*/SKILL.md")):
            slug = skill_md.parent.name
            if slug in active_skills:
                continue  # prefer ~/.gemini/skills over ~/.agents/skills
            try:
                raw = skill_md.read_text(encoding="utf-8", errors="replace")
            except Exception:
                continue
            name, desc, body = parse_skill_frontmatter(raw, slug)
            active_skills[slug] = {
                "slug": slug,
                "name": name,
                "description": desc[:320],
                "source": str(base.relative_to(HOME)),
                "path": str(skill_md),
                "playbook": body[:3600],
            }

    upstream_packs: list[dict] = []
    deep_index: list[dict] = []
    if UPSTREAM_SKILLS_DIR.exists():
        for pack_dir in sorted(UPSTREAM_SKILLS_DIR.iterdir()):
            if not pack_dir.is_dir():
                continue
            skill_files = sorted(pack_dir.rglob("SKILL.md"))
            upstream_packs.append(
                {
                    "pack": pack_dir.name,
                    "repo": pack_dir.name.replace("__", "/"),
                    "skillCount": len(skill_files),
                }
            )
            for sf in skill_files:
                try:
                    head = sf.read_text(encoding="utf-8", errors="replace")[:900]
                except Exception:
                    continue
                sname, sdesc, _ = parse_skill_frontmatter(head, sf.parent.name)
                deep_index.append(
                    {
                        "name": sname,
                        "description": sdesc[:200],
                        "pack": pack_dir.name,
                        "path": str(sf),
                    }
                )

    local_repos: list[dict] = []
    if WORKSPACE_REPOS_DIR.exists():
        for repo_dir in sorted(WORKSPACE_REPOS_DIR.iterdir()):
            if not (repo_dir.is_dir() and (repo_dir / ".git").exists()):
                continue
            _, branch = run_opt(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=repo_dir, timeout=5)
            _, last_commit = run_opt(["git", "log", "-1", "--pretty=format:%h %s"], cwd=repo_dir, timeout=5)
            local_repos.append(
                {
                    "name": repo_dir.name,
                    "branch": branch or "main",
                    "lastCommit": last_commit[:100],
                }
            )

    cli_tools = [
        tool
        for tool in [
            "gh", "gdrive", "vercel", "gcloud", "ffmpeg", "yt-dlp",
            "biome", "ruff", "semgrep", "uv", "node", "python3", "skills", "agent-browser",
        ]
        if shutil.which(tool)
    ]

    return {
        "activeSkills": list(active_skills.values()),
        "upstreamPacks": upstream_packs,
        "deepIndex": deep_index,
        "totalSkillDocs": len(active_skills) + len(deep_index),
        "localRepos": local_repos,
        "cliTools": cli_tools,
    }


def compute_watch_fingerprint() -> str:
    h = hashlib.sha256()
    for root in WATCH_DIRS:
        if not root.exists():
            continue
        try:
            entries = sorted(root.iterdir(), key=lambda p: p.name)
        except Exception:
            continue
        for p in entries:
            try:
                st = p.stat()
                h.update(f"{p.name}:{int(st.st_mtime)}".encode())
                sm = p / "SKILL.md"
                if sm.exists():
                    h.update(f":{int(sm.stat().st_mtime)}".encode())
            except Exception:
                continue
    return h.hexdigest()[:20]


def update_marker_block(path: pathlib.Path, start_tag: str, end_tag: str, block_body: str) -> None:
    if not path.exists():
        return
    content = path.read_text(encoding="utf-8")
    wrapped = f"{start_tag}\n{block_body.strip()}\n{end_tag}"
    pattern = re.compile(re.escape(start_tag) + r"[\s\S]*?" + re.escape(end_tag))
    if pattern.search(content):
        updated = pattern.sub(wrapped, content, count=1)
    else:
        updated = content.rstrip() + "\n\n" + wrapped + "\n"
    if updated != content:
        path.write_text(updated, encoding="utf-8")


def sync_telegram_notes_to_local_memory() -> None:
    doc = doc_to_dict(fs_call("yuki_memory/notes"))
    if not doc or not isinstance(doc.get("items"), list):
        return
    lines = [
        f"- [{item.get('category', 'note')}] ({str(item.get('createdAt', ''))[:10]}) {item.get('text', '')}"
        for item in doc["items"][-20:]
        if item.get("text")
    ]
    if lines:
        update_marker_block(
            MEMORY_FILE,
            "<!-- YUKI-TELEGRAM-NOTES:START -->",
            "<!-- YUKI-TELEGRAM-NOTES:END -->",
            "## Catatan Terbaru dari Chat Telegram (Auto-Synced)\n" + "\n".join(lines),
        )


def cmd_learn(notify: bool = False, quiet: bool = False) -> dict:
    MEMORY_DIR.mkdir(parents=True, exist_ok=True)
    scan = scan_all_skills_and_repos()

    # Load previous skill state to detect newly installed skills/packs automatically
    prev_state = {}
    if SKILLS_STATE_FILE.exists():
        try:
            prev_state = json.loads(SKILLS_STATE_FILE.read_text(encoding="utf-8"))
        except Exception:
            prev_state = {}
    prev_active = set(prev_state.get("activeSlugs", []))
    prev_packs = set(prev_state.get("upstreamPacks", []))

    cur_active = [s["slug"] for s in scan["activeSkills"]]
    cur_packs = [p["pack"] for p in scan["upstreamPacks"]]
    new_active = sorted(set(cur_active) - prev_active)
    new_packs = sorted(set(cur_packs) - prev_packs)

    # Save local full searchable index (all 1,631+ SKILL.md files!)
    SKILLS_INDEX_FILE.write_text(
        json.dumps(
            {
                "updatedAt": datetime.now(UTC).isoformat(),
                "activeSkillsCount": len(scan["activeSkills"]),
                "upstreamPacksCount": len(scan["upstreamPacks"]),
                "totalSkillDocs": scan["totalSkillDocs"],
                "activeSkills": [
                    {k: v for k, v in s.items() if k != "playbook"}
                    for s in scan["activeSkills"]
                ],
                "upstreamPacks": scan["upstreamPacks"],
                "deepIndex": scan["deepIndex"],
                "localRepos": scan["localRepos"],
                "cliTools": scan["cliTools"],
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    # Build concise summaries for Firestore + local Antigravity skill awareness
    skill_roster_lines = [
        f"- `{s['name']}`: {s['description'][:130]}" for s in scan["activeSkills"]
    ]
    top_packs = ", ".join(
        f"{p['repo']} ({p['skillCount']})"
        for p in sorted(scan["upstreamPacks"], key=lambda x: x["skillCount"], reverse=True)[:12]
    )
    skills_summary = (
        f"Total terpasang di mesin Antigravity: {len(scan['activeSkills'])} global skills aktif, "
        f"{len(scan['upstreamPacks'])} repo skill upstream ({scan['totalSkillDocs']} file SKILL.md), "
        f"dan 85 repo stack kurasi.\n"
        f"Skill aktif:\n" + "\n".join(skill_roster_lines) + "\n"
        f"Top upstream skill packs: {top_packs}\n"
        f"CLI aktif: {', '.join(scan['cliTools'])}"
    )

    # Auto-update Miss Yuki's own global Antigravity SKILL.md & memory so she knows all skills without prompt!
    auto_md = (
        f"## Keahlian Terpasang Otomatis (Auto-Learned: {len(scan['activeSkills'])} Active Skills · "
        f"{len(scan['upstreamPacks'])} Upstream Packs · {scan['totalSkillDocs']} SKILL.md)\n"
        + "\n".join(skill_roster_lines)
        + f"\n- **Upstream Packs:** {top_packs}"
    )
    update_marker_block(
        YUKI_SKILL_FILE,
        "<!-- YUKI-AUTO-SKILLS:START -->",
        "<!-- YUKI-AUTO-SKILLS:END -->",
        auto_md,
    )
    update_marker_block(
        MEMORY_FILE,
        "<!-- YUKI-AUTO-SKILLS:START -->",
        "<!-- YUKI-AUTO-SKILLS:END -->",
        auto_md,
    )

    # Pull live GitHub repos, Google Drive Hub, and Vercel projects via local full-access CLIs
    _, repos_raw = run_opt(
        ["gh", "repo", "list", "--limit", "60", "--json", "name,isPrivate,description,updatedAt"],
        timeout=12,
    )
    repos_lines = []
    if repos_raw:
        try:
            repos = sorted(json.loads(repos_raw), key=lambda r: r.get("updatedAt", ""), reverse=True)
            for r in repos[:35]:
                vis = "private" if r.get("isPrivate") else "public"
                desc = (r.get("description") or "").strip()[:80]
                upd = (r.get("updatedAt") or "")[:10]
                repos_lines.append(f"- {r['name']} ({vis}, {upd}){': ' + desc if desc else ''}")
        except Exception:
            pass

    _, drive_raw = run_opt(["gdrive", "readonly", "ls", DRIVE_HUB_ID], timeout=12)
    drive_lines = [ln.strip() for ln in drive_raw.splitlines()[2:] if ln.strip()][:22]

    _, vercel_raw = run_opt(["vercel", "projects", "ls"], timeout=12)
    vercel_lines = [
        ln.strip()
        for ln in vercel_raw.splitlines()
        if "vercel.app" in ln or "\t" in ln or "Paused" in ln
    ][:20]

    # Sync Telegram notes -> local memory before reading memorySummary
    try:
        sync_telegram_notes_to_local_memory()
    except Exception:
        pass

    mem_text = MEMORY_FILE.read_text(encoding="utf-8")[:2400] if MEMORY_FILE.exists() else ""
    now_iso = datetime.now(UTC).isoformat()

    # Upload every active skill playbook to Firestore yuki_skills/<slug>
    for s in scan["activeSkills"]:
        safe_slug = re.sub(r"[^a-z0-9._-]", "-", s["slug"].lower())
        fs_patch(
            f"yuki_skills/{safe_slug}",
            {
                "name": s["name"],
                "description": s["description"],
                "source": s["source"],
                "playbook": s["playbook"],
                "updatedAt": now_iso,
            },
        )

    # Upload unified global context to Firestore yuki_context/global
    fs_patch(
        "yuki_context/global",
        {
            "updatedAt": now_iso,
            "activeSkillsCount": len(scan["activeSkills"]),
            "upstreamPacksCount": len(scan["upstreamPacks"]),
            "totalSkillDocs": scan["totalSkillDocs"],
            "skillsSummary": skills_summary[:3200],
            "reposSummary": "\n".join(repos_lines)[:2500],
            "vercelSummary": "\n".join(vercel_lines)[:1800],
            "driveSummary": "\n".join(drive_lines)[:1800],
            "memorySummary": mem_text,
            "vmSummary": (
                f"Antigravity Full-Access VM ({socket.gethostname()}): "
                f"{len(scan['activeSkills'])} active skills, {scan['totalSkillDocs']} SKILL.md, "
                f"{len(scan['localRepos'])} local repos, CLI: {', '.join(scan['cliTools'])}."
            ),
        },
    )

    SKILLS_STATE_FILE.write_text(
        json.dumps(
            {
                "fingerprint": compute_watch_fingerprint(),
                "activeSlugs": cur_active,
                "upstreamPacks": cur_packs,
                "updatedAt": now_iso,
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    if notify and (new_active or new_packs) and prev_state:
        added = new_active + [p.replace("__", "/") for p in new_packs]
        notify_telegram(
            f"Eh, aku baru lihat kamu pasang keahlian/repo baru: <b>{', '.join(added[:6])}</b>. "
            f"Udah langsung aku pelajari otomatis ya (total sekarang {len(cur_active)} skill aktif & {scan['totalSkillDocs']} playbook SKILL.md)!"
        )

    if not quiet:
        print(
            f"LEARN_SYNC_OK: {len(scan['activeSkills'])} active skills, "
            f"{len(scan['upstreamPacks'])} upstream packs ({scan['totalSkillDocs']} SKILL.md), "
            f"{len(repos_lines)} GitHub repos, {len(vercel_lines)} Vercel projects, {len(drive_lines)} Drive files"
        )
    return scan


def safe_resolve_allowed_path(raw_target: str) -> pathlib.Path | None:
    if not raw_target:
        return None
    if BLOCKED_NAME_PATTERNS.search(raw_target):
        return None
    candidate = pathlib.Path(raw_target).expanduser()
    if not candidate.is_absolute():
        candidate = WORKSPACE_REPOS_DIR / raw_target
    try:
        resolved = candidate.resolve()
    except Exception:
        return None
    if BLOCKED_NAME_PATTERNS.search(str(resolved)):
        return None
    for root in ALLOWED_READ_ROOTS:
        try:
            resolved.relative_to(root.resolve())
            return resolved
        except ValueError:
            continue
    return None


def search_deep_skills(query: str) -> str:
    q = query.strip().lower()
    if not q:
        return "Query kosong."
    if not SKILLS_INDEX_FILE.exists():
        cmd_learn(quiet=True)
    idx = json.loads(SKILLS_INDEX_FILE.read_text(encoding="utf-8"))
    matches = []
    for item in idx.get("activeSkills", []):
        hay = f"{item.get('name', '')} {item.get('description', '')}".lower()
        if q in hay:
            matches.append((3, item["name"], item["description"], item["path"]))
    for item in idx.get("deepIndex", []):
        hay = f"{item.get('name', '')} {item.get('pack', '')} {item.get('description', '')}".lower()
        if q in hay:
            score = 2 if q in item.get("name", "").lower() else 1
            matches.append((score, f"{item['pack']} / {item['name']}", item["description"], item["path"]))
    matches.sort(key=lambda x: x[0], reverse=True)
    if not matches:
        return f"Belum ketemu skill yang cocok dengan '{query}' dari {idx.get('totalSkillDocs', 0)} SKILL.md."
    top = matches[0]
    p = pathlib.Path(top[3])
    snippet = p.read_text(encoding="utf-8", errors="replace")[:2200] if p.exists() else top[2]
    others = "\n".join(f"- {m[1]}: {m[2][:90]}" for m in matches[1:6])
    return f"=== {top[1]} ===\n{snippet}\n\nSkill terkait lain:\n{others}" if others else f"=== {top[1]} ===\n{snippet}"


def execute_bridge_job(job: dict) -> tuple[str, str]:
    cap = str(job.get("capability", "")).strip()
    target = str(job.get("target", "")).strip()
    query = str(job.get("query", "")).strip()
    confirmed = bool(job.get("confirmedByOwner"))

    # --- READ-ONLY FULL-ACCESS CAPABILITIES ---
    if cap == "drive_ls":
        folder_id = re.sub(r"[^A-Za-z0-9_-]", "", target) or DRIVE_HUB_ID
        rc, out = run_opt(["gdrive", "readonly", "ls", folder_id], timeout=12)
        return ("done" if rc == 0 else "error"), out[:3000]

    if cap == "drive_search":
        rc, out = run_opt(["gdrive", "readonly", "search", "--name-contains", query or target], timeout=12)
        return ("done" if rc == 0 else "error"), out[:3000]

    if cap == "drive_read":
        file_id = re.sub(r"[^A-Za-z0-9_-]", "", target or query)
        if not file_id:
            return "error", "ID file Google Drive tidak diberikan."
        tmp_out = pathlib.Path("/tmp/yuki-drive-export.md")
        rc, out = run_opt(["gdrive", "readonly", "export", file_id, str(tmp_out), "--format", "md"], timeout=15)
        if rc == 0 and tmp_out.exists():
            text = tmp_out.read_text(encoding="utf-8", errors="replace")[:3200]
            tmp_out.unlink(missing_ok=True)
            return "done", text
        rc2, info = run_opt(["gdrive", "readonly", "info", file_id], timeout=12)
        return ("done" if rc2 == 0 else "error"), (info or out)[:2500]

    if cap == "vercel_live":
        if target:
            safe_proj = re.sub(r"[^A-Za-z0-9._-]", "", target)
            rc, out = run_opt(["vercel", "ls", safe_proj], timeout=12)
        else:
            rc, out = run_opt(["vercel", "projects", "ls"], timeout=12)
        return ("done" if rc == 0 else "error"), out[:3000]

    if cap == "gh_live":
        q_low = (query or "").lower()
        safe_repo = re.sub(r"[^A-Za-z0-9._/-]", "", target)
        if safe_repo and "/" not in safe_repo:
            safe_repo = f"Eugenewijaya/{safe_repo}"
        if "pr" in q_low and safe_repo:
            rc, out = run_opt(["gh", "pr", "list", "-R", safe_repo, "--limit", "8"], timeout=12)
        elif "issue" in q_low and safe_repo:
            rc, out = run_opt(["gh", "issue", "list", "-R", safe_repo, "--limit", "8"], timeout=12)
        elif "run" in q_low and safe_repo:
            rc, out = run_opt(["gh", "run", "list", "-R", safe_repo, "--limit", "6"], timeout=12)
        else:
            rc, out = run_opt(["gh", "repo", "list", "--limit", "25"], timeout=12)
        return ("done" if rc == 0 else "error"), out[:3000]

    if cap == "workspace_status":
        lines = []
        if WORKSPACE_REPOS_DIR.exists():
            for d in sorted(WORKSPACE_REPOS_DIR.iterdir()):
                if not (d.is_dir() and (d / ".git").exists()):
                    continue
                _, st = run_opt(["git", "status", "-sb"], cwd=d, timeout=5)
                _, log = run_opt(["git", "log", "-2", "--oneline"], cwd=d, timeout=5)
                lines.append(f"[{d.name}]\n{st}\n{log}")
        return "done", ("\n\n".join(lines) or "Belum ada repo lokal di workspace.")[:3000]

    if cap == "read_local_file":
        resolved = safe_resolve_allowed_path(target or query)
        if not resolved or not resolved.is_file():
            return "error", f"File tidak ditemukan atau di luar folder aman: {target or query}"
        text = resolved.read_text(encoding="utf-8", errors="replace")[:3200]
        return "done", text

    if cap == "deep_skill_search":
        return "done", search_deep_skills(query or target)[:3200]

    # --- OWNER-CONFIRMED WRITE / EXECUTION CAPABILITIES ---
    if not confirmed:
        return "error", "Aksi eksekusi ditolak karena belum dikonfirmasi pemilik."

    parsed_q = {}
    try:
        parsed_q = json.loads(query) if query.startswith("{") else {"details": query}
    except Exception:
        parsed_q = {"details": query}
    payload = parsed_q.get("payload") or {}

    if cap == "install_skill_or_repo":
        raw_ref = target or payload.get("repo") or parsed_q.get("details", "")
        m = re.search(r"(?:github\.com/)?([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)", raw_ref)
        if not m:
            return "error", f"Format repo GitHub tidak dikenali: {raw_ref}"
        owner_repo = m.group(1).removesuffix(".git")
        folder_name = owner_repo.replace("/", "__")
        dest = UPSTREAM_SKILLS_DIR / folder_name
        UPSTREAM_SKILLS_DIR.mkdir(parents=True, exist_ok=True)
        if dest.exists():
            rc, out = run_opt(["git", "-C", str(dest), "pull", "--ff-only"], timeout=30)
        else:
            rc, out = run_opt(
                ["git", "clone", "--depth", "1", f"https://github.com/{owner_repo}.git", str(dest)],
                timeout=45,
            )
        if rc != 0:
            return "error", f"Gagal clone {owner_repo}: {out[:600]}"
        # If top-level SKILL.md exists, auto-register into ~/.gemini/skills/<repo_name>
        repo_short = owner_repo.split("/")[-1].lower()
        if (dest / "SKILL.md").exists():
            skill_dest = HOME / ".gemini" / "skills" / repo_short
            skill_dest.mkdir(parents=True, exist_ok=True)
            shutil.copy2(dest / "SKILL.md", skill_dest / "SKILL.md")
        scan = cmd_learn(notify=False, quiet=True)
        return (
            "done",
            f"Repo {owner_repo} berhasil dipasang ke Antigravity & langsung aku pelajari! "
            f"Total sekarang: {len(scan['activeSkills'])} active skills & {scan['totalSkillDocs']} playbook SKILL.md.",
        )

    if cap == "run_project_checks":
        safe_repo = re.sub(r"[^A-Za-z0-9._-]", "", target)
        repo_dir = WORKSPACE_REPOS_DIR / safe_repo
        if not repo_dir.is_dir():
            return "error", f"Repo lokal '{safe_repo}' tidak ditemukan di {WORKSPACE_REPOS_DIR}."
        rc_t, out_t = run_opt(["npm", "test"], cwd=repo_dir, timeout=45)
        rc_l, out_l = run_opt(["npm", "run", "lint"], cwd=repo_dir, timeout=30)
        return (
            "done" if rc_t == 0 and rc_l == 0 else "error",
            f"[{safe_repo}] npm test (rc={rc_t}):\n{out_t[-1000:]}\n\nlint (rc={rc_l}):\n{out_l[-600:]}",
        )

    if cap == "create_repo":
        safe_name = re.sub(r"[^A-Za-z0-9._-]", "-", target).strip("-")
        if not safe_name:
            return "error", "Nama repo baru tidak valid."
        vis_flag = "--private" if payload.get("isPrivate") else "--public"
        desc = str(parsed_q.get("details") or parsed_q.get("title") or "Created via Miss Yuki")[:160]
        rc, out = run_opt(
            ["gh", "repo", "create", f"Eugenewijaya/{safe_name}", vis_flag, "--description", desc, "--add-readme"],
            timeout=25,
        )
        if rc == 0:
            run_opt(
                ["git", "clone", f"https://github.com/Eugenewijaya/{safe_name}.git", str(WORKSPACE_REPOS_DIR / safe_name)],
                timeout=30,
            )
            cmd_learn(notify=False, quiet=True)
            return "done", f"Repo baru Eugenewijaya/{safe_name} berhasil dibuat & di-clone ke Antigravity!\n{out}"
        return "error", f"Gagal membuat repo {safe_name}: {out}"

    if cap == "deploy_vercel":
        safe_repo = re.sub(r"[^A-Za-z0-9._-]", "", target)
        repo_dir = WORKSPACE_REPOS_DIR / safe_repo
        if not repo_dir.is_dir():
            return "error", f"Repo lokal '{safe_repo}' belum ada di workspace Antigravity."
        rc, out = run_opt(["vercel", "--prod", "--yes"], cwd=repo_dir, timeout=90)
        if rc == 0:
            cmd_learn(notify=False, quiet=True)
            return "done", f"Deploy production {safe_repo} beres!\n{out[-800:]}"
        return "error", f"Deploy {safe_repo} gagal:\n{out[-800:]}"

    # Generic antigravity_task / fallback: sync inbox + learn so Antigravity agent has it immediately
    cmd_inbox(quiet=True)
    return (
        "done",
        f"Tugas '{parsed_q.get('title', cap)}' untuk {target or 'global'} udah tercatat dan disinkronkan langsung ke Antigravity workspace kamu.",
    )


def send_heartbeat(scan: dict | None = None) -> None:
    if scan is None:
        idx = {}
        if SKILLS_INDEX_FILE.exists():
            try:
                idx = json.loads(SKILLS_INDEX_FILE.read_text(encoding="utf-8"))
            except Exception:
                idx = {}
        active_cnt = idx.get("activeSkillsCount", 13)
        upstream_cnt = idx.get("upstreamPacksCount", 25)
        total_docs = idx.get("totalSkillDocs", 1631)
        local_repos = [r["name"] for r in idx.get("localRepos", [])]
    else:
        active_cnt = len(scan["activeSkills"])
        upstream_cnt = len(scan["upstreamPacks"])
        total_docs = scan["totalSkillDocs"]
        local_repos = [r["name"] for r in scan["localRepos"]]

    fs_patch(
        "yuki_nodes/antigravity-vm",
        {
            "status": "online",
            "hostname": socket.gethostname(),
            "lastSeenAt": datetime.now(UTC).isoformat(),
            "activeSkillsCount": active_cnt,
            "upstreamPacksCount": upstream_cnt,
            "totalSkillDocs": total_docs,
            "localRepos": local_repos,
        },
    )


def process_queued_bridge_jobs() -> int:
    res = fs_call("yuki_bridge_jobs?pageSize=15") or {}
    docs = [doc_to_dict(d) for d in res.get("documents", [])]
    queued = [d for d in docs if d and d.get("status") == "queued"]
    queued.sort(key=lambda x: str(x.get("createdAt", "")))

    processed = 0
    for job in queued[:4]:
        job_id = job.get("id") or job.get("_id")
        if not job_id:
            continue
        now_iso = datetime.now(UTC).isoformat()
        fs_patch(
            f"yuki_bridge_jobs/{job_id}",
            {**{k: v for k, v in job.items() if not k.startswith("_")}, "status": "running", "updatedAt": now_iso},
        )
        try:
            status, output = execute_bridge_job(job)
        except Exception as exc:
            status, output = "error", str(exc)

        clean_out = redact_secrets(output)[:3400]
        fin_iso = datetime.now(UTC).isoformat()
        fs_patch(
            f"yuki_bridge_jobs/{job_id}",
            {
                **{k: v for k, v in job.items() if not k.startswith("_")},
                "status": status,
                "result": clean_out if status == "done" else "",
                "error": clean_out if status != "done" else "",
                "updatedAt": fin_iso,
            },
        )
        if job.get("notifyTelegram"):
            icon = "✅" if status == "done" else "⚠️"
            notify_telegram(
                f"{icon} <b>Selesai dieksekusi di Antigravity</b> ({job.get('capability')})\n\n{clean_out[:1600]}"
            )
        processed += 1
    return processed


def live_pid(pid_file: pathlib.Path, marker: str) -> int | None:
    """Return PID from pid_file only if that process is alive AND really is ours (guards against PID reuse after VM restore)."""
    try:
        pid = int(pid_file.read_text(encoding="utf-8").strip())
        cmdline = pathlib.Path(f"/proc/{pid}/cmdline").read_bytes().replace(b"\0", b" ").decode("utf-8", "ignore")
        return pid if "yuki-brain" in cmdline and marker in cmdline else None
    except Exception:
        return None


def cmd_ensure(quiet: bool = False) -> None:
    """Start a detached supervisor (survives shell/turn exit) if daemon is not already running. Cheap: no network."""
    if live_pid(PID_FILE, "daemon") or live_pid(SUPERVISOR_PID_FILE, "supervise"):
        if not quiet:
            print("Yuki Antigravity bridge already running.")
        return
    MEMORY_DIR.mkdir(parents=True, exist_ok=True)
    with DAEMON_LOG_FILE.open("a", encoding="utf-8") as log:
        subprocess.Popen(  # noqa: S603 - fixed argv: this interpreter + this script
            [sys.executable, str(pathlib.Path(__file__).resolve()), "supervise"],
            stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True, close_fds=True,
        )
    if not quiet:
        print(f"Yuki Antigravity bridge started (log: {DAEMON_LOG_FILE}).")


def cmd_supervise() -> None:
    """Keep the daemon alive forever: restart it 5s after any crash."""
    if live_pid(SUPERVISOR_PID_FILE, "supervise"):
        return
    SUPERVISOR_PID_FILE.write_text(str(os.getpid()), encoding="utf-8")
    script = str(pathlib.Path(__file__).resolve())
    try:
        while True:
            if not live_pid(PID_FILE, "daemon"):
                print(f"[yuki-supervisor] {datetime.now(UTC).isoformat()} starting daemon", flush=True)
                subprocess.run([sys.executable, script, "daemon"], check=False)  # noqa: S603 - fixed argv
            time.sleep(5)
    finally:
        SUPERVISOR_PID_FILE.unlink(missing_ok=True)


def cmd_daemon() -> None:
    MEMORY_DIR.mkdir(parents=True, exist_ok=True)
    # Prevent duplicate daemon instances
    old_pid = live_pid(PID_FILE, "daemon")
    if old_pid:
        print(f"Yuki Antigravity daemon already running (PID {old_pid}).")
        return
    PID_FILE.write_text(str(os.getpid()), encoding="utf-8")

    print(f"[yuki-daemon] Starting Antigravity Full-Access Bridge + Auto-Learn Watcher (PID {os.getpid()})", flush=True)
    scan = None
    try:
        send_heartbeat()
        scan = cmd_learn(notify=False, quiet=False)
        send_heartbeat(scan)
    except Exception as exc:
        print(f"[yuki-daemon] startup error (continuing, will retry on next heartbeat): {exc}", file=sys.stderr, flush=True)
    last_fp = compute_watch_fingerprint()
    last_hb = time.time()

    try:
        while True:
            try:
                process_queued_bridge_jobs()
            except Exception as exc:
                print(f"[yuki-daemon] job poll error: {exc}", file=sys.stderr, flush=True)

            now = time.time()
            if now - last_hb >= 15:
                try:
                    cur_fp = compute_watch_fingerprint()
                    if cur_fp != last_fp:
                        print("[yuki-daemon] Detected new/updated skill or repo -> auto-learning...", flush=True)
                        scan = cmd_learn(notify=True, quiet=False)
                        last_fp = cur_fp
                    send_heartbeat(scan)
                    last_hb = now
                except Exception as exc:
                    print(f"[yuki-daemon] heartbeat/watch error: {exc}", file=sys.stderr, flush=True)
                    last_hb = now

            time.sleep(0.7)
    finally:
        PID_FILE.unlink(missing_ok=True)


def cmd_inbox(quiet: bool = False) -> None:
    orders_res = fs_call("yuki_orders?pageSize=20") or {}
    chats_res = fs_call("yuki_chats?pageSize=10") or {}

    orders = [doc_to_dict(d) for d in orders_res.get("documents", [])]
    orders = [o for o in orders if o]
    orders.sort(key=lambda x: str(x.get("createdAt", "")), reverse=True)

    chats = [doc_to_dict(d) for d in chats_res.get("documents", [])]
    chats = [c for c in chats if c]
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
    if not quiet:
        print(report)


def cmd_complete(order_id: str, note: str = "Selesai dikerjakan di Antigravity") -> None:
    doc = fs_call(f"yuki_orders/{order_id}")
    if not doc:
        print(f"Order tidak ditemukan: {order_id}", file=sys.stderr)
        sys.exit(1)
    fields = doc.get("fields", {})
    fields["status"] = to_fs("done")
    fields["resultNote"] = to_fs(note)
    fields["updatedAt"] = to_fs(datetime.now(UTC).isoformat())
    fs_call(f"yuki_orders/{order_id}", method="PATCH", payload={"fields": fields})
    notify_telegram(f"✅ Tugas <code>{order_id}</code> selesai dikerjakan di Antigravity:\n{note}")
    print(f"ORDER_DONE: {order_id}")


def cmd_status() -> None:
    pid = live_pid(PID_FILE, "daemon")
    idx = json.loads(SKILLS_INDEX_FILE.read_text(encoding="utf-8")) if SKILLS_INDEX_FILE.exists() else {}
    print(json.dumps({
        "daemonRunning": bool(pid),
        "pid": pid,
        "supervisorPid": live_pid(SUPERVISOR_PID_FILE, "supervise"),
        "activeSkills": idx.get("activeSkillsCount", 0),
        "upstreamPacks": idx.get("upstreamPacksCount", 0),
        "totalSkillDocs": idx.get("totalSkillDocs", 0),
        "bridgeSecretConfigured": BRIDGE_SECRET_FILE.exists(),
        "lastLearnedAt": idx.get("updatedAt"),
    }, indent=2))


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: yuki-brain <learn|daemon|ensure|supervise|push-context|inbox|complete|status>", file=sys.stderr)
        return 1
    cmd = sys.argv[1]
    flags = set(sys.argv[2:])
    if cmd in ("learn", "push-context"):
        cmd_learn(notify="--notify" in flags, quiet="--quiet" in flags)
    elif cmd == "daemon":
        cmd_daemon()
    elif cmd == "ensure":
        cmd_ensure(quiet="--quiet" in flags)
    elif cmd == "supervise":
        cmd_supervise()
    elif cmd == "inbox":
        cmd_inbox(quiet="--quiet" in flags)
    elif cmd == "complete" and len(sys.argv) >= 3:
        cmd_complete(sys.argv[2], " ".join(sys.argv[3:]) or "Selesai dikerjakan di Antigravity")
    elif cmd == "status":
        cmd_status()
    else:
        print(f"Unknown command: {cmd}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
