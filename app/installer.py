"""Installation des moteurs via les binaires de release GitHub.

Bibliothèque standard uniquement. Aucun secret, aucun token.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

USER_AGENT = "GogglesHub/0.2"
CACHE_TTL = 30 * 60
RETRY_DELAYS = (1.5, 3.0)
API_URL = "https://api.github.com/repos/%s/releases?per_page=20"

IS_WINDOWS = sys.platform.startswith("win")
IS_MAC = sys.platform == "darwin"

ENGINES = {
    "gogglesbridge": {
        "label": "Goggles Bridge",
        "repo": "Ammaar-Alam/goggles-bridge",
        "asset_pattern": {
            "windows": r"\.exe$",
            "macos": r"\.dmg$",
        },
        "site": "https://github.com/Ammaar-Alam/goggles-bridge/releases",
    },
    "shramko": {
        "label": "Shramko Goggles Link",
        "repo": "AndriiShramko/shramko-goggles-link",
        "asset_pattern": {
            "windows": r"\.exe$",
            "macos": r"\.dmg$",
        },
        "site": "https://gsfpv.flyreelstudio.eu/en/dji-goggles/",
    },
}

_cache = {}
_cache_lock = threading.Lock()


def _os_key():
    if IS_MAC:
        return "macos"
    if sys.platform.startswith("win"):
        return "windows"
    return "linux"


def _asset_regex(engine):
    patterns = engine.get("asset_pattern") or {}
    pattern = patterns.get(_os_key())
    if not pattern:
        return None
    try:
        return re.compile(pattern, re.IGNORECASE)
    except re.error:
        return None


def _friendly_error(exc):
    code = getattr(exc, "code", None)
    reason = getattr(exc, "reason", None)
    if code == 403:
        return "quota GitHub atteint (60 requêtes/heure), réessayez plus tard."
    if code == 404:
        return "dépôt GitHub introuvable."
    if isinstance(reason, socket.gaierror):
        return ("Pas d'accès à api.github.com — vérifiez la connexion "
                "ou le pare-feu")
    text = str(reason) if reason is not None else str(exc)
    lowered = text.lower()
    if ("getaddrinfo" in lowered or "name or service not known" in lowered
            or "temporary failure in name resolution" in lowered):
        return ("Pas d'accès à api.github.com — vérifiez la connexion "
                "ou le pare-feu")
    return text or exc.__class__.__name__


def _urlopen(request, timeout):
    attempts = len(RETRY_DELAYS) + 1
    last_error = None
    for attempt in range(attempts):
        try:
            return urllib.request.urlopen(request, timeout=timeout)
        except Exception as exc:
            last_error = exc
            if attempt < len(RETRY_DELAYS):
                time.sleep(RETRY_DELAYS[attempt])
    raise last_error


def _fetch(engine_key, refresh=False):
    now = time.time()
    with _cache_lock:
        cached = _cache.get(engine_key)
        if not refresh and cached and now - cached["time"] < CACHE_TTL:
            return cached["data"]

    engine = ENGINES[engine_key]
    url = API_URL % engine["repo"]
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/vnd.github+json",
        },
    )

    try:
        with _urlopen(request, timeout=15) as response:
            payload = json.loads(response.read().decode("utf-8"))
        if not isinstance(payload, list):
            raise ValueError("réponse GitHub inattendue")
    except Exception as exc:
        return {"error": _friendly_error(exc), "releases": [], "has_binary": False}

    regex = _asset_regex(engine)
    releases = []
    has_binary = False

    for item in payload:
        if not isinstance(item, dict):
            continue
        tag = item.get("tag_name") or item.get("name") or ""
        assets = []
        for asset in item.get("assets") or []:
            if not isinstance(asset, dict):
                continue
            name = asset.get("name") or ""
            assets.append({
                "name": name,
                "url": asset.get("browser_download_url") or "",
                "size": asset.get("size") or 0,
                "digest": asset.get("digest") or "",
            })
            if regex and regex.search(name):
                has_binary = True
        releases.append({
            "tag": tag,
            "name": item.get("name") or tag,
            "published_at": item.get("published_at") or "",
            "prerelease": bool(item.get("prerelease")),
            "assets": assets,
        })

    releases.sort(key=lambda release: release["published_at"] or "", reverse=True)
    data = {"releases": releases, "has_binary": has_binary}
    with _cache_lock:
        _cache[engine_key] = {"time": time.time(), "data": data}
    return data


def list_releases(engine_key, refresh=False):
    """Versions GitHub d'un moteur, avec le drapeau `has_binary`.

    En cas d'échec réseau, renvoie ``{"error": "..."}`` sans lever d'exception.
    """
    if engine_key not in ENGINES:
        return {
            "error": "Moteur inconnu : %s." % engine_key,
            "releases": [],
            "has_binary": False,
        }
    return _fetch(engine_key, refresh=refresh)


def _select_asset(release, regex):
    if not regex:
        return None
    for asset in release.get("assets") or []:
        if regex.search(asset.get("name") or ""):
            return asset
    return None


def install(engine_key, tag, log=None):
    """Télécharge, vérifie et lance l'installeur. Renvoie ``{ok, message}``."""
    if log is None:
        def log(_message):
            pass

    try:
        if engine_key not in ENGINES:
            return {"ok": False, "message": "Moteur inconnu : %s." % engine_key}

        engine = ENGINES[engine_key]
        tag = (tag or "").strip()
        if not tag:
            return {"ok": False, "message": "Aucune version sélectionnée."}

        log("Recherche de la version %s pour %s..." % (tag, engine["label"]))
        listing = list_releases(engine_key)
        if "error" in listing:
            message = "Catalogue indisponible : %s" % listing["error"]
            log(message)
            return {"ok": False, "message": message}

        release = None
        for candidate in listing.get("releases") or []:
            if candidate.get("tag") == tag or candidate.get("name") == tag:
                release = candidate
                break
        if release is None:
            message = "Version « %s » introuvable pour %s." % (tag, engine["label"])
            log(message)
            return {"ok": False, "message": message}

        regex = _asset_regex(engine)
        if regex is None:
            message = ("Aucun binaire %s pour cet OS : la version sélectionnée n'en publie pas."
                       % engine["label"])
            log(message)
            return {"ok": False, "message": message}

        asset = _select_asset(release, regex)
        if asset is None:
            message = ("Aucun binaire publié pour %s dans la version %s."
                       % (engine["label"], tag))
            log(message)
            return {"ok": False, "message": message}

        digest = (asset.get("digest") or "").strip().lower()
        if not digest.startswith("sha256:"):
            message = ("Digest SHA-256 absent pour %s : installation refusée par sécurité."
                       % (asset.get("name") or "l'installeur"))
            log(message)
            return {"ok": False, "message": message}

        expected = digest.split(":", 1)[1].strip()
        if not re.fullmatch(r"[0-9a-f]{64}", expected):
            message = "Digest SHA-256 invalide : installation refusée."
            log(message)
            return {"ok": False, "message": message}

        if not asset.get("url"):
            message = "Aucune URL de téléchargement pour cet installeur."
            log(message)
            return {"ok": False, "message": message}

        temp_dir = tempfile.mkdtemp(prefix="goggleshub-")
        filename = os.path.basename(asset.get("name") or "installer")
        target = os.path.join(temp_dir, filename or "installer")

        log("Téléchargement de %s..." % (asset.get("name") or filename))
        hasher = hashlib.sha256()
        request = urllib.request.Request(
            asset["url"], headers={"User-Agent": USER_AGENT}
        )
        try:
            with _urlopen(request, timeout=60) as response:
                with open(target, "wb") as handle:
                    while True:
                        chunk = response.read(128 * 1024)
                        if not chunk:
                            break
                        handle.write(chunk)
                        hasher.update(chunk)
        except Exception as exc:
            message = "Téléchargement impossible : %s" % exc
            log(message)
            return {"ok": False, "message": message}

        actual = hasher.hexdigest()
        if actual != expected:
            try:
                os.remove(target)
            except OSError:
                pass
            message = ("Échec de la vérification SHA-256 (attendu %s…, obtenu %s…). "
                       "Installation refusée." % (expected[:12], actual[:12]))
            log(message)
            return {"ok": False, "message": message}
        log("SHA-256 vérifié pour %s." % filename)

        if IS_MAC and target.lower().endswith(".dmg"):
            command = ["open", target]
        else:
            command = [target]

        log("Lancement de l'installeur...")
        try:
            subprocess.Popen(command, cwd=os.path.dirname(target) or None)
        except OSError as exc:
            message = "Impossible de lancer l'installeur : %s" % exc
            log(message)
            return {"ok": False, "message": message}

        return {"ok": True, "message": "Installeur lancé."}
    except Exception as exc:
        message = "Erreur d'installation : %s" % exc
        try:
            log(message)
        except Exception:
            pass
        return {"ok": False, "message": message}
