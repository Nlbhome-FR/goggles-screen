"""Goggles Hub - serveur HTTP local et API.

Bibliothèque standard uniquement. Le serveur n'écoute que sur 127.0.0.1.
"""

from __future__ import annotations

import collections
import json
import os
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

import installer
from detect import displays, find_engines, machine_state

DEFAULT_PORT = 8730
LOG_CAPACITY = 500
_BASE_DIR = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
UI_DIR = _BASE_DIR / "ui"

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".ico": "image/x-icon",
    ".webp": "image/webp",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".txt": "text/plain; charset=utf-8",
}


class LogBuffer:
    """Tampon circulaire horodaté et thread-safe."""

    def __init__(self, capacity=LOG_CAPACITY):
        self._items = collections.deque(maxlen=capacity)
        self._lock = threading.Lock()
        self._seq = 0

    def add(self, message):
        text = str(message).rstrip("\r\n")
        if not text.strip():
            return
        stamp = time.strftime("%H:%M:%S")
        with self._lock:
            self._seq += 1
            self._items.append((self._seq, "[%s] %s" % (stamp, text)))

    def since(self, since):
        with self._lock:
            lines = [text for seq, text in self._items if seq > since]
            return lines, self._seq


CREATE_NEW_PROCESS_GROUP = 0x00000200
CREATE_NO_WINDOW = 0x08000000
CREATE_NEW_CONSOLE = 0x00000010


def _close_engine_windows(pid):
    """Envoie WM_CLOSE aux fenetres du moteur : c'est l'equivalent du Ctrl+C
    (le moteur sort avec le code 130 et coupe proprement le flux lunettes)."""
    if os.name != "nt":
        return 0
    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.WinDLL("user32", use_last_error=True)
        u_long = ctypes.c_ulong
        user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND,
                                                    ctypes.POINTER(u_long)]
        user32.GetWindowThreadProcessId.restype = u_long
        user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT,
                                        wintypes.WPARAM, wintypes.LPARAM]
        user32.PostMessageW.restype = wintypes.BOOL

        posted = [0]
        target = int(pid)

        @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
        def _callback(hwnd, _lparam):
            owner = u_long()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
            if owner.value == target:
                if user32.PostMessageW(hwnd, 0x0010, 0, 0):  # WM_CLOSE
                    posted[0] += 1
            return True

        user32.EnumWindows(_callback, 0)
        return posted[0]
    except Exception:
        return 0


class Hub:
    """État partagé : journal, processus du moteur, validation des demandes."""

    def __init__(self, ui_dir=UI_DIR):
        self.ui_dir = Path(ui_dir)
        self.log = LogBuffer(LOG_CAPACITY)
        self._lock = threading.Lock()
        self._proc = None
        self._engine_label = ""
        self.log.add("Goggles Hub démarré.")

    def is_running(self):
        with self._lock:
            return self._proc is not None and self._proc.poll() is None

    def start(self, payload):
        if not isinstance(payload, dict):
            return {"ok": False, "message": "Requête invalide."}

        engine_key = str(payload.get("engine", "")).strip()
        headtrack = bool(payload.get("headtrack", False))
        try:
            display_index = int(payload.get("display"))
            fps = int(payload.get("fps"))
            mbit = int(round(float(payload.get("mbit", 50))))
        except (TypeError, ValueError):
            return {"ok": False, "message": "Paramètres invalides."}

        if fps not in (50, 100):
            message = "La fréquence doit être 50 ou 100 Hz."
            self.log.add("Refusé : " + message)
            return {"ok": False, "message": message}

        mbit = max(20, min(100, mbit))

        with self._lock:
            if self._proc is not None and self._proc.poll() is None:
                message = "Un moteur est déjà en cours d'exécution."
                self.log.add("Refusé : " + message)
                return {"ok": False, "message": message}

            try:
                engines = {engine.key: engine for engine in find_engines()}
            except Exception:
                engines = {}

            engine = engines.get(engine_key)
            if engine is None:
                message = "Moteur inconnu : %s." % (engine_key or "(vide)")
                self.log.add("Refusé : " + message)
                return {"ok": False, "message": message}

            if not engine.found or not engine.path:
                message = ("Moteur « %s » introuvable sur cette machine. "
                           "Installez-le puis relancez Goggles Hub." % engine.label)
                self.log.add("Refusé : " + message)
                return {"ok": False, "message": message}

            if not os.path.isfile(engine.path):
                message = ("Le fichier du moteur « %s » est introuvable : %s."
                           % (engine.label, engine.path))
                self.log.add("Refusé : " + message)
                return {"ok": False, "message": message}

            try:
                available_displays = displays()
            except Exception:
                available_displays = []

            if display_index not in [d.get("index") for d in available_displays]:
                message = ("L'écran #%d n'existe pas. Choisissez un écran source disponible."
                           % display_index)
                self.log.add("Refusé : " + message)
                return {"ok": False, "message": message}

            try:
                flags = 0
                startup = None
                if os.name == "nt":
                    # Console dediee mais cachee : le moteur garde une console
                    # (indispensable pour couper le flux proprement au WM_CLOSE).
                    flags = CREATE_NEW_PROCESS_GROUP | CREATE_NEW_CONSOLE
                    startup = subprocess.STARTUPINFO()
                    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
                    startup.wShowWindow = 0
                proc = subprocess.Popen(
                    [engine.path],
                    creationflags=flags,
                    startupinfo=startup,
                    cwd=os.path.dirname(engine.path) or None,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    bufsize=1,
                    errors="replace",
                )
            except OSError as exc:
                message = "Impossible de lancer %s : %s." % (engine.label, exc)
                self.log.add("Erreur : " + message)
                return {"ok": False, "message": message}

            self._proc = proc
            self._engine_label = engine.label
            self.log.add(
                "Démarrage de %s (écran #%d, %d Hz, %d Mbit/s, head tracking %s)."
                % (engine.label, display_index, fps, mbit, "actif" if headtrack else "inactif")
            )
            thread = threading.Thread(
                target=self._pump, args=(proc, engine.label), name="goggles-hub-engine", daemon=True
            )
            thread.start()

        return {"ok": True, "message": "Démarrage de %s." % engine.label}

    def _kill_stray_engines(self):
        """Tue les moteurs lancés hors de Goggles Hub (à la main ou restés actifs)."""
        if os.name != "nt":
            return 0
        try:
            found = find_engines()
        except Exception:
            return 0
        count = 0
        for engine in found:
            if not engine.found or not engine.path:
                continue
            image = os.path.basename(engine.path)
            try:
                completed = subprocess.run(
                    ["taskkill", "/IM", image, "/T", "/F"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=15,
                    check=False,
                )
                if completed.returncode == 0:
                    count += 1
            except Exception:
                pass
        return count

    def stop(self):
        with self._lock:
            proc = self._proc
            if proc is None or proc.poll() is not None:
                self._proc = None
                stray = None
            else:
                stray = True
            label = self._engine_label or "Le moteur"

        if stray is None:
            # Aucun moteur démarré par l'application : on cherche quand même un
            # moteur lancé à la main (ou un flux resté actif) et on le coupe.
            killed = self._kill_stray_engines()
            if killed:
                self.log.add("Moteur lancé hors Goggles Hub arrêté.")
                return {"ok": True,
                        "message": "Moteur lancé hors Goggles Hub arrêté."}
            self.log.add("Aucun moteur en cours.")
            return {"ok": False, "message": "Aucun moteur n'est en cours d'exécution."}

        self.log.add("Arrêt de %s demandé..." % label)
        pid = getattr(proc, "pid", None)
        stopped = False
        if pid:
            sent = _close_engine_windows(pid)
            if sent:
                self.log.add("Fermeture propre demandée au moteur (%d fenêtre(s))." % sent)
                try:
                    proc.wait(timeout=15)
                    stopped = True
                except subprocess.TimeoutExpired:
                    self.log.add("Le moteur ne répond pas, arrêt forcé.")
        if not stopped and pid and os.name == "nt":
            try:
                subprocess.run(
                    ["taskkill", "/PID", str(pid), "/T", "/F"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=15,
                    check=False,
                )
                stopped = True
            except Exception:
                stopped = False
        if not stopped:
            try:
                proc.terminate()
            except Exception:
                pass
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            try:
                proc.kill()
            except Exception:
                pass
        except Exception:
            pass

        with self._lock:
            if self._proc is proc:
                self._proc = None
            self._engine_label = ""
        self.log.add("%s arrêté." % label)
        return {"ok": True, "message": "Moteur arrêté."}

    def runtime(self):
        """État d'exécution du moteur, ajouté à /api/state."""
        with self._lock:
            proc = self._proc
            label = self._engine_label or ""
            running = proc is not None and proc.poll() is None
            pid = proc.pid if proc is not None else None
        return {"running": running, "engine_label": label,
                "pid": pid if running else None}

    def shutdown(self):
        with self._lock:
            proc = self._proc
        if proc is not None and proc.poll() is None:
            try:
                proc.terminate()
            except Exception:
                pass

    def catalog(self, refresh=False):
        try:
            engines = {engine.key: engine for engine in find_engines()}
        except Exception:
            engines = {}

        items = []
        for key, meta in installer.ENGINES.items():
            info = engines.get(key)
            listing = installer.list_releases(key, refresh=refresh)
            item = {
                "key": key,
                "label": meta.get("label", key),
                "installed": bool(info and info.found),
                "path": info.path if info else "",
                "site": meta.get("site", ""),
                "has_binary": bool(listing.get("has_binary", False)),
                "releases": listing.get("releases", []),
            }
            if "error" in listing:
                item["error"] = listing["error"]
            items.append(item)
        return {"ok": True, "engines": items}

    def install(self, payload):
        if not isinstance(payload, dict):
            return {"ok": False, "message": "Requête invalide."}

        engine_key = str(payload.get("engine", "")).strip()
        tag = str(payload.get("tag", "")).strip()
        if engine_key not in installer.ENGINES:
            return {"ok": False, "message": "Moteur inconnu : %s." % (engine_key or "(vide)")}
        if not tag:
            return {"ok": False, "message": "Aucune version sélectionnée."}

        label = installer.ENGINES[engine_key].get("label", engine_key)
        self.log.add("Installation de %s (%s) demandée." % (label, tag))
        thread = threading.Thread(
            target=self._install_worker,
            args=(engine_key, tag),
            name="goggles-hub-install",
            daemon=True,
        )
        thread.start()
        return {"ok": True, "message": "Installation de %s lancée." % label}

    def _install_worker(self, engine_key, tag):
        result = installer.install(engine_key, tag, self.log.add)
        if not result.get("ok"):
            self.log.add("Installation échouée : %s"
                         % (result.get("message") or "erreur inconnue"))
            return

        self.log.add("Installation lancée, vérification de la détection...")
        for _ in range(10):
            time.sleep(3)
            try:
                engines = {engine.key: engine for engine in find_engines()}
            except Exception:
                engines = {}
            found = engines.get(engine_key)
            if found is not None and found.found:
                self.log.add("Détection : %s est maintenant installé (%s)."
                             % (found.label, found.path))
                return
        self.log.add("Détection : le moteur n'est pas encore visible. "
                     "Relancez Goggles Hub après l'installation.")

    def _pump(self, proc, label):
        try:
            if proc.stdout is not None:
                for line in proc.stdout:
                    self.log.add(line)
        except Exception:
            pass
        finally:
            try:
                code = proc.wait()
            except Exception:
                code = None
            with self._lock:
                if self._proc is proc:
                    self._proc = None
                    self._engine_label = ""
            if code is None:
                self.log.add("%s s'est arrêté." % label)
            else:
                self.log.add("%s s'est arrêté (code %s)." % (label, code))


class HubServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = os.name != "nt"

    def __init__(self, address, handler, hub):
        super().__init__(address, handler)
        self.hub = hub


class HubHandler(BaseHTTPRequestHandler):
    server_version = "GogglesHub/1.0"

    @property
    def hub(self):
        return self.server.hub

    def log_message(self, fmt, *args):
        pass

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/":
            self._serve_file(self.hub.ui_dir / "index.html")
        elif path == "/api/state":
            try:
                snapshot = machine_state()
                snapshot.update(self.hub.runtime())
                self._json(snapshot)
            except Exception as exc:
                self.hub.log.add("Erreur d'état : %s" % exc)
                self._json({"ok": False, "message": "Impossible de lire l'état."}, status=500)
        elif path == "/api/log":
            query = parse_qs(parsed.query)
            try:
                since = int(query.get("since", ["0"])[0])
            except (TypeError, ValueError):
                since = 0
            lines, nxt = self.hub.log.since(max(0, since))
            self._json({"lines": lines, "next": nxt})
        elif path == "/api/health":
            self._json({"ok": True})
        elif path == "/api/catalog":
            query = parse_qs(parsed.query)
            refresh = query.get("refresh", ["0"])[0].lower() in ("1", "true", "yes", "on")
            try:
                self._json(self.hub.catalog(refresh=refresh))
            except Exception as exc:
                self.hub.log.add("Erreur de catalogue : %s" % exc)
                self._json({"ok": False, "error": "Impossible de lire le catalogue.",
                            "engines": []}, status=500)
        elif path.startswith("/ui/"):
            self._serve_static(path[len("/ui/"):])
        else:
            self._error(404, "Not found")

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/api/start":
            payload = self._read_json()
            if payload is None:
                self._json({"ok": False, "message": "Corps JSON invalide."}, status=400)
                return
            self._json(self.hub.start(payload))
        elif path == "/api/install":
            payload = self._read_json()
            if payload is None:
                self._json({"ok": False, "message": "Corps JSON invalide."}, status=400)
                return
            self._json(self.hub.install(payload))
        elif path == "/api/stop":
            self._json(self.hub.stop())
        else:
            self._error(404, "Not found")

    def _read_json(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except (TypeError, ValueError):
            return None
        if length <= 0 or length > 65536:
            return None
        try:
            raw = self.rfile.read(length)
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return None

    def _serve_static(self, relative):
        relative = unquote(relative)
        if not relative or relative.endswith("/"):
            self._error(404, "Not found")
            return
        base = self.hub.ui_dir.resolve()
        try:
            candidate = (base / relative).resolve()
            if os.path.commonpath([str(base), str(candidate)]) != str(base):
                self._error(403, "Forbidden")
                return
        except (OSError, ValueError):
            self._error(403, "Forbidden")
            return
        self._serve_file(candidate)

    def _serve_file(self, file_path):
        try:
            file_path = Path(file_path).resolve()
            if not file_path.is_file():
                self._error(404, "Not found")
                return
            data = file_path.read_bytes()
        except OSError:
            self._error(404, "Not found")
            return

        content_type = CONTENT_TYPES.get(file_path.suffix.lower(), "application/octet-stream")
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _json(self, obj, status=200):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _error(self, status, message):
        data = message.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass


def default_port():
    raw = os.environ.get("GOGGLES_HUB_PORT", "")
    try:
        port = int(raw)
        if 1 <= port <= 65535:
            return port
    except (TypeError, ValueError):
        pass
    return DEFAULT_PORT


def make_server(host="127.0.0.1", port=None):
    if port is None:
        port = default_port()
    hub = Hub(UI_DIR)
    return HubServer((host, int(port)), HubHandler, hub)


if __name__ == "__main__":
    server = make_server()
    address, port = server.server_address[0], server.server_address[1]
    print("Goggles Hub : http://%s:%d" % (address, port))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.hub.shutdown()
        server.shutdown()
        server.server_close()
