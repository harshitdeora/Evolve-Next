"""Repository connection — validation, metadata and workspace preparation.

Supports:
- bundled demo repositories (`demo:dataforge`) — the authorised demonstration repo,
- public GitHub repositories via the REST API (no token needed for public
  metadata; a GITHUB_TOKEN is used automatically when configured).
Private repositories are detected and reported honestly as
`private-unsupported` unless a token with access is configured.

A repository URL never grants write permission: runs execute against an
immutable local snapshot; nothing is pushed without explicit authorisation.
"""
from __future__ import annotations

import hashlib
import json
import shutil
import urllib.request
from pathlib import Path
from typing import Optional

from . import db
from .config import DEMO_REPOS_DIR, WORKSPACES_DIR

GH_API = "https://api.github.com"
USER_AGENT = {"User-Agent": "EVOLVE-NightShift/1.0"}


def _token() -> Optional[str]:
    import os
    return os.environ.get("GITHUB_TOKEN") or os.environ.get("EVOLVE_GITHUB_TOKEN")


def _gh(path: str, timeout: float = 8.0) -> tuple[int, dict | list | None]:
    req = urllib.request.Request(f"{GH_API}{path}", headers=dict(USER_AGENT))
    tok = _token()
    if tok:
        req.add_header("Authorization", f"Bearer {tok}")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, None
    except Exception:
        return 0, None


def detect_demo_key(url: str) -> Optional[str]:
    if url.startswith("demo:"):
        key = url.split(":", 1)[1].strip()
        if (DEMO_REPOS_DIR / key).exists():
            return key
    return None


def _demo_language(key: str) -> str:
    return "Python"


def analyze(url: str) -> dict:
    url = (url or "").strip()
    if not url:
        return {"ok": False, "url": url, "error": {"code": "empty_url",
                "message": "Repository URL is required"}}
    demo_key = detect_demo_key(url)
    if demo_key:
        readme = (DEMO_REPOS_DIR / demo_key / "README.md").read_text(encoding="utf-8")
        return {
            "ok": True, "url": url, "name": demo_key,
            "description": readme.splitlines()[0].strip("# ").strip()
            if readme else "Bundled demo repository",
            "language": _demo_language(demo_key),
            "default_branch": "main",
            "branches": ["main"],
            "latest_commit": {
                "sha": f"demo-{hashlib.sha256(demo_key.encode()).hexdigest()[:10]}",
                "message": "bundled authorised demo snapshot",
                "date": None,
            },
            "capabilities": {"python": True, "pytest": True, "workload": True},
            "source": "demo", "access": "demo", "demo_key": demo_key,
        }

    if "github.com" not in url:
        return {"ok": False, "url": url, "error": {
            "code": "unsupported_host",
            "message": "Only GitHub repositories or demo: keys are supported "
                       "in this deployment (e.g. demo:dataforge)"}}
    parts = url.rstrip("/").split("github.com/")[-1].split("/")
    if len(parts) < 2:
        return {"ok": False, "url": url, "error": {
            "code": "malformed_url",
            "message": "Expected https://github.com/{owner}/{repo}"}}
    owner, repo = parts[0], parts[1].removesuffix(".git")
    status, data = _gh(f"/repos/{owner}/{repo}")
    if status == 404:
        return {"ok": False, "url": url, "error": {
            "code": "not_found", "message": f"Repository {owner}/{repo} not found "
            "(private repos need a configured GITHUB_TOKEN)"}}
    if status == 0:
        return {"ok": False, "url": url, "error": {
            "code": "network_unreachable",
            "message": "GitHub API is unreachable from this environment"}}
    if status != 200 or not isinstance(data, dict):
        return {"ok": False, "url": url, "error": {
            "code": "api_error", "message": f"GitHub API returned HTTP {status}"}}
    private = bool(data.get("private"))
    branches: list[str] = []
    bstatus, bdata = _gh(f"/repos/{owner}/{repo}/branches?per_page=30")
    if bstatus == 200 and isinstance(bdata, list):
        branches = [b.get("name", "") for b in bdata if b.get("name")]
    commit = data.get("pushed_at")
    return {
        "ok": True, "url": url, "name": f"{owner}/{repo}",
        "description": data.get("description") or "",
        "language": data.get("language") or "Unknown",
        "default_branch": data.get("default_branch") or "main",
        "branches": branches or [data.get("default_branch") or "main"],
        "latest_commit": {
            "sha": (data.get("pushed_at") or "")[:0] or None,
            "message": "latest push at " + (commit or "unknown"),
            "date": commit,
        },
        "capabilities": {
            "python": (data.get("language") == "Python"),
            "pytest": data.get("language") == "Python",
            "workload": data.get("language") == "Python",
        },
        "source": "github",
        "access": "private-unsupported" if private else "public",
        "demo_key": None,
    }


def prepare_workspace(url: str, branch: str | None, run_id: str) -> dict:
    """Create the isolated immutable snapshot the run will execute against."""
    dest = WORKSPACES_DIR / run_id
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    demo_key = detect_demo_key(url)
    sha = None
    if demo_key:
        src = DEMO_REPOS_DIR / demo_key
        for item in src.iterdir():
            if item.name in {".git", "__pycache__"} or item.suffix == ".pyc":
                continue
            if item.is_dir():
                shutil.copytree(item, dest / item.name,
                                ignore=shutil.ignore_patterns("__pycache__"))
            else:
                shutil.copy2(item, dest / item.name)
        sha = f"demo-{hashlib.sha256(demo_key.encode()).hexdigest()[:10]}"
    else:
        parts = url.rstrip("/").split("github.com/")[-1].split("/")
        owner, repo = parts[0], parts[1].removesuffix(".git")
        ref = branch or "main"
        # fetch snapshot tarball (public)
        req = urllib.request.Request(
            f"https://codeload.github.com/{owner}/{repo}/tar.gz/refs/heads/{ref}",
            headers=dict(USER_AGENT))
        tok = _token()
        if tok:
            req.add_header("Authorization", f"Bearer {tok}")
        import tarfile
        import io
        with urllib.request.urlopen(req, timeout=60) as resp:
            buf = io.BytesIO(resp.read())
        with tarfile.open(fileobj=buf, mode="r:gz") as tar:
            for member in tar.getmembers():
                if member.isdir():
                    continue
                name = Path(member.name)
                rel = Path(*name.parts[1:]) if len(name.parts) > 1 else name
                if any(p in {".git"} for p in rel.parts):
                    continue
                target = dest / rel
                target.parent.mkdir(parents=True, exist_ok=True)
                with tar.extractfile(member) as fsrc, open(target, "wb") as fdst:
                    shutil.copyfileobj(fsrc, fdst)
        _s, info = _gh(f"/repos/{owner}/{repo}/commits/{ref}")
        if isinstance(info, dict):
            sha = info.get("sha")
    # record the snapshot fingerprint
    h = hashlib.sha256()
    for p in sorted(dest.rglob("*")):
        if p.is_file() and "__pycache__" not in p.parts:
            h.update(str(p.relative_to(dest)).encode())
            h.update(p.read_bytes())
    (dest / ".evolve").mkdir(exist_ok=True)
    (dest / ".evolve" / "snapshot.json").write_text(json.dumps({
        "url": url, "branch": branch or "main", "commit_sha": sha,
        "fingerprint": h.hexdigest()[:16],
        "created_at": db.utcnow(),
    }, indent=2))
    return {"workspace": str(dest), "commit_sha": sha,
            "fingerprint": h.hexdigest()[:16]}
