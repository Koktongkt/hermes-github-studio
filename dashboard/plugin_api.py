"""Authenticated GitHub REST adapter for the GitHub Studio desktop plugin."""

from __future__ import annotations

import json
import html
import re
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable

from fastapi import APIRouter, HTTPException

router = APIRouter()

_API = "https://api.github.com"
_REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
_CACHE: dict[str, tuple[float, Any]] = {}
_CACHE_LOCK = threading.Lock()
_TOKEN: tuple[float, str] | None = None
_TOKEN_LOCK = threading.Lock()


def _gh_token() -> str:
    global _TOKEN
    with _TOKEN_LOCK:
        if _TOKEN and _TOKEN[0] > time.time():
            return _TOKEN[1]
        gh = shutil.which("gh")
        if not gh:
            raise RuntimeError("GitHub CLI is not installed. Install gh and run `gh auth login`.")
        proc = subprocess.run(
            [gh, "auth", "token"],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        token = proc.stdout.strip()
        if proc.returncode != 0 or not token:
            message = proc.stderr.strip() or "GitHub CLI is not authenticated. Run `gh auth login`."
            raise RuntimeError(message)
        _TOKEN = (time.time() + 300, token)
        return token


def _github(path: str, params: dict[str, Any] | None = None) -> Any:
    query = urllib.parse.urlencode(params or {}, doseq=True)
    url = f"{_API}{path}{'?' + query if query else ''}"
    request = urllib.request.Request(
        url,
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {_gh_token()}",
            "User-Agent": "Hermes-GitHub-Studio/1.0",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        try:
            payload = json.loads(exc.read().decode("utf-8"))
            detail = payload.get("message", str(exc))
        except Exception:
            detail = str(exc)
        raise RuntimeError(f"GitHub API {exc.code}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"GitHub API unavailable: {exc.reason}") from exc


def _github_all(path: str, params: dict[str, Any] | None = None, max_pages: int = 20) -> list[Any]:
    base = dict(params or {})
    base["per_page"] = 100
    items: list[Any] = []
    for page in range(1, max_pages + 1):
        payload = _github(path, {**base, "page": page})
        if not isinstance(payload, list):
            raise RuntimeError("GitHub paginated endpoint returned an unexpected response")
        items.extend(payload)
        if len(payload) < 100:
            break
    return items


def _github_text(path: str, accept: str) -> str:
    request = urllib.request.Request(
        f"{_API}{path}",
        headers={
            "Accept": accept,
            "Authorization": f"Bearer {_gh_token()}",
            "User-Agent": "Hermes-GitHub-Studio/1.0",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return response.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"GitHub API {exc.code}: {exc.reason}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"GitHub API unavailable: {exc.reason}") from exc


def _graphql(query: str) -> dict[str, Any]:
    request = urllib.request.Request(
        f"{_API}/graphql",
        data=json.dumps({"query": query}).encode("utf-8"),
        method="POST",
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {_gh_token()}",
            "Content-Type": "application/json",
            "User-Agent": "Hermes-GitHub-Studio/1.0",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except (urllib.error.HTTPError, urllib.error.URLError) as exc:
        raise RuntimeError(f"GitHub GraphQL unavailable: {exc}") from exc
    if payload.get("errors"):
        raise RuntimeError(payload["errors"][0].get("message", "GitHub GraphQL error"))
    return payload.get("data") or {}


def _contributions(login: str, year: int, refresh: bool = False) -> dict[str, Any]:
    def load() -> dict[str, Any]:
        url = (
            f"https://github.com/users/{urllib.parse.quote(login)}/contributions"
            f"?from={year}-01-01&to={year}-12-31"
        )
        request = urllib.request.Request(
            url,
            headers={"Accept": "text/html", "User-Agent": "Mozilla/5.0 Hermes-GitHub-Studio/1.0"},
        )
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                markup = response.read().decode("utf-8")
        except (urllib.error.HTTPError, urllib.error.URLError) as exc:
            raise RuntimeError(f"GitHub contribution calendar unavailable: {exc}") from exc

        cells = re.findall(
            r'data-date="(\d{4}-\d{2}-\d{2})"[^>]*data-level="([0-4])"[^>]*>.*?'
            r'<tool-tip[^>]*>(.*?)</tool-tip>',
            markup,
            flags=re.DOTALL,
        )
        days = []
        for date, level, tooltip in cells:
            text = html.unescape(re.sub(r"<[^>]+>", "", tooltip)).strip()
            count_match = re.search(r"([\d,]+) contribution", text)
            days.append(
                {
                    "date": date,
                    "level": int(level),
                    "count": int(count_match.group(1).replace(",", "")) if count_match else 0,
                    "label": text,
                }
            )
        total_match = re.search(r"([\d,]+)\s+contributions?\s+in\s+" + str(year), markup)
        total = int(total_match.group(1).replace(",", "")) if total_match else sum(day["count"] for day in days)
        return {"login": login, "year": year, "total": total, "days": days}

    return _cached(f"contributions:{login}:{year}", 600, load, refresh)


def _cached(key: str, ttl: int, loader: Callable[[], Any], refresh: bool = False) -> Any:
    if not refresh:
        with _CACHE_LOCK:
            hit = _CACHE.get(key)
            if hit and hit[0] > time.time():
                return hit[1]
    value = loader()
    with _CACHE_LOCK:
        _CACHE[key] = (time.time() + ttl, value)
    return value


def _repo(repo: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": repo.get("id"),
        "name": repo.get("name", ""),
        "full_name": repo.get("full_name", ""),
        "description": repo.get("description") or "",
        "url": repo.get("html_url", ""),
        "visibility": repo.get("visibility", "private" if repo.get("private") else "public"),
        "private": bool(repo.get("private")),
        "fork": bool(repo.get("fork")),
        "archived": bool(repo.get("archived")),
        "language": repo.get("language"),
        "stars": repo.get("stargazers_count", 0),
        "forks": repo.get("forks_count", 0),
        "watchers": repo.get("subscribers_count", repo.get("watchers_count", 0)),
        "open_issues": repo.get("open_issues_count", 0),
        "default_branch": repo.get("default_branch", ""),
        "updated_at": repo.get("updated_at"),
        "pushed_at": repo.get("pushed_at"),
        "created_at": repo.get("created_at"),
        "topics": repo.get("topics") or [],
        "license": (repo.get("license") or {}).get("spdx_id"),
        "size_kb": repo.get("size", 0),
        "homepage": repo.get("homepage") or "",
    }


def _activity(event: dict[str, Any]) -> dict[str, Any]:
    kind = event.get("type", "Event")
    repo_name = (event.get("repo") or {}).get("name", "")
    payload = event.get("payload") or {}
    summary = kind.removesuffix("Event")
    target = repo_name
    url = f"https://github.com/{repo_name}" if repo_name else "https://github.com"

    if kind == "PushEvent":
        count = len(payload.get("commits") or []) or payload.get("size") or payload.get("distinct_size")
        branch = (payload.get("ref") or "").removeprefix("refs/heads/")
        if count:
            summary = f"Pushed {count} commit{'s' if count != 1 else ''}{' to ' + branch if branch else ''}"
        else:
            summary = f"Pushed{' to ' + branch if branch else ' commits'}"
    elif kind == "PullRequestEvent":
        pr = payload.get("pull_request") or {}
        summary = f"{str(payload.get('action', 'updated')).capitalize()} pull request #{pr.get('number', '')}"
        target = pr.get("title") or repo_name
        url = pr.get("html_url") or url
    elif kind == "IssuesEvent":
        issue = payload.get("issue") or {}
        summary = f"{str(payload.get('action', 'updated')).capitalize()} issue #{issue.get('number', '')}"
        target = issue.get("title") or repo_name
        url = issue.get("html_url") or url
    elif kind == "IssueCommentEvent":
        issue = payload.get("issue") or {}
        summary = f"Commented on #{issue.get('number', '')}"
        target = issue.get("title") or repo_name
        url = (payload.get("comment") or {}).get("html_url") or issue.get("html_url") or url
    elif kind == "CreateEvent":
        ref_type = payload.get("ref_type", "repository")
        ref = payload.get("ref")
        summary = f"Created {ref_type}{' ' + str(ref) if ref else ''}"
    elif kind == "DeleteEvent":
        summary = f"Deleted {payload.get('ref_type', 'ref')} {payload.get('ref', '')}".strip()
    elif kind == "WatchEvent":
        summary = "Starred a repository"
    elif kind == "ForkEvent":
        summary = "Forked a repository"
        url = (payload.get("forkee") or {}).get("html_url") or url
    elif kind == "ReleaseEvent":
        release = payload.get("release") or {}
        summary = f"{str(payload.get('action', 'published')).capitalize()} release {release.get('tag_name', '')}".strip()
        url = release.get("html_url") or url

    return {
        "id": event.get("id"),
        "type": kind,
        "summary": summary,
        "target": target,
        "repo": repo_name,
        "url": url,
        "created_at": event.get("created_at"),
        "public": event.get("public", True),
    }


def _overview(refresh: bool = False) -> dict[str, Any]:
    def load() -> dict[str, Any]:
        with ThreadPoolExecutor(max_workers=4) as pool:
            profile_future = pool.submit(_github, "/user")
            stars_future = pool.submit(
                _graphql,
                "query { viewer { starredRepositories { totalCount } } }",
            )
            repos_future = pool.submit(
                _github_all,
                "/user/repos",
                {
                    "per_page": 100,
                    "sort": "updated",
                    "direction": "desc",
                    "affiliation": "owner",
                },
            )
            profile = profile_future.result()
            login = profile.get("login", "")
            events_future = pool.submit(_github, f"/users/{urllib.parse.quote(login)}/events", {"per_page": 40})
            repos_raw = repos_future.result()
            try:
                starred = stars_future.result()["viewer"]["starredRepositories"]["totalCount"]
            except (RuntimeError, KeyError, TypeError):
                starred = 0
            try:
                events_raw = events_future.result()
                activity_error = None
            except RuntimeError as exc:
                events_raw = []
                activity_error = str(exc)

        repos = [_repo(item) for item in repos_raw]
        return {
            "profile": {
                "login": profile.get("login", ""),
                "name": profile.get("name") or profile.get("login", ""),
                "avatar_url": profile.get("avatar_url", ""),
                "html_url": profile.get("html_url", ""),
                "bio": profile.get("bio") or "",
                "company": profile.get("company") or "",
                "location": profile.get("location") or "",
                "followers": profile.get("followers", 0),
                "following": profile.get("following", 0),
                "public_repos": profile.get("public_repos", 0),
            },
            "repos": repos,
            "activity": [_activity(item) for item in events_raw],
            "stats": {
                "total_repos": len(repos),
                "private_repos": sum(1 for item in repos if item["private"]),
                "public_repos": sum(1 for item in repos if not item["private"]),
                "starred": starred,
                "stars_received": sum(
                    item["stars"] for item in repos if item["full_name"].startswith(f"{login}/")
                ),
                "forks": sum(item["forks"] for item in repos),
            },
            "activity_error": activity_error,
            "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }

    return _cached("overview", 60, load, refresh)


def _repo_detail(full_name: str, refresh: bool = False) -> dict[str, Any]:
    if not _REPO_RE.fullmatch(full_name):
        raise ValueError("Repository must be in owner/name format")
    owner, name = full_name.split("/", 1)
    safe = f"{urllib.parse.quote(owner)}/{urllib.parse.quote(name)}"

    def load() -> dict[str, Any]:
        with ThreadPoolExecutor(max_workers=6) as pool:
            repo_future = pool.submit(_github, f"/repos/{safe}")
            languages_future = pool.submit(_github, f"/repos/{safe}/languages")
            commits_future = pool.submit(_github, f"/repos/{safe}/commits", {"per_page": 8})
            pulls_future = pool.submit(_github, f"/repos/{safe}/pulls", {"state": "open", "per_page": 8})
            contents_future = pool.submit(_github, f"/repos/{safe}/contents")
            readme_future = pool.submit(_github_text, f"/repos/{safe}/readme", "application/vnd.github.html+json")
            repo = _repo(repo_future.result())
            partial_errors: list[str] = []
            try:
                languages = languages_future.result()
            except RuntimeError as exc:
                languages, partial_errors = {}, [str(exc)]
            try:
                commits_raw = commits_future.result()
            except RuntimeError as exc:
                commits_raw, partial_errors = [], [*partial_errors, str(exc)]
            try:
                pulls_raw = pulls_future.result()
            except RuntimeError as exc:
                pulls_raw, partial_errors = [], [*partial_errors, str(exc)]
            try:
                contents_raw = contents_future.result()
            except RuntimeError as exc:
                contents_raw, partial_errors = [], [*partial_errors, str(exc)]
            try:
                readme_html = readme_future.result()
                readme_html = re.sub(r"<(script|style)\b[^>]*>.*?</\1>", "", readme_html, flags=re.IGNORECASE | re.DOTALL)
                readme_html = re.sub(r"\s+on[a-z]+\s*=\s*(['\"]).*?\1", "", readme_html, flags=re.IGNORECASE | re.DOTALL)
            except RuntimeError:
                readme_html = ""

        commits = []
        for item in commits_raw:
            commit = item.get("commit") or {}
            author = commit.get("author") or {}
            commits.append(
                {
                    "sha": (item.get("sha") or "")[:7],
                    "message": (commit.get("message") or "").splitlines()[0],
                    "author": ((item.get("author") or {}).get("login") or author.get("name") or "unknown"),
                    "date": author.get("date"),
                    "url": item.get("html_url", ""),
                }
            )
        pulls = [
            {
                "number": item.get("number"),
                "title": item.get("title", ""),
                "author": ((item.get("user") or {}).get("login") or "unknown"),
                "updated_at": item.get("updated_at"),
                "draft": bool(item.get("draft")),
                "url": item.get("html_url", ""),
            }
            for item in pulls_raw
        ]
        contents = sorted(
            [
                {
                    "name": item.get("name", ""),
                    "path": item.get("path", ""),
                    "type": item.get("type", "file"),
                    "size": item.get("size", 0),
                    "url": item.get("html_url", ""),
                }
                for item in contents_raw
            ],
            key=lambda item: (item["type"] != "dir", item["name"].lower()),
        )
        return {
            "repo": repo,
            "languages": languages,
            "commits": commits,
            "pulls": pulls,
            "contents": contents,
            "readme_html": readme_html,
            "partial_errors": partial_errors,
            "fetched_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }

    return _cached(f"repo:{full_name}", 120, load, refresh)


@router.post("/refresh")
def refresh() -> dict[str, Any]:
    with _CACHE_LOCK:
        cleared = len(_CACHE)
        _CACHE.clear()
    return {"ok": True, "cleared": cleared}


@router.get("/health")
def health() -> dict[str, Any]:
    try:
        profile = _github("/user")
        return {"ok": True, "login": profile.get("login"), "auth": "gh-cli"}
    except RuntimeError as exc:
        return {"ok": False, "error": str(exc), "auth": "gh-cli"}


@router.get("/overview")
def overview(refresh: bool = False) -> dict[str, Any]:
    try:
        return _overview(refresh)
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/repo/{owner}/{name}")
def repo_detail(owner: str, name: str, refresh: bool = False) -> dict[str, Any]:
    try:
        return _repo_detail(f"{owner}/{name}", refresh)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/contributions")
def contributions(year: int | None = None, refresh: bool = False) -> dict[str, Any]:
    current_year = int(time.strftime("%Y", time.gmtime()))
    selected_year = year or current_year
    if selected_year < 2008 or selected_year > current_year:
        raise HTTPException(status_code=400, detail="Contribution year is out of range")
    try:
        profile = _github("/user")
        return _contributions(profile.get("login", ""), selected_year, refresh)
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
