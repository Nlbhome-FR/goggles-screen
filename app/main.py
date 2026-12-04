"""Goggles Hub - point d'entrée.

Démarre le serveur HTTP local dans un thread, ouvre le navigateur puis reste
vivant jusqu'à Ctrl+C.
"""

from __future__ import annotations

import argparse
import threading
import webbrowser

from server import default_port, make_server


def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        description="Goggles Hub - interface locale pour lunettes DJI."
    )
    parser.add_argument("--port", type=int, default=None,
                        help="port HTTP (défaut : 8730 ou GOGGLES_HUB_PORT)")
    parser.add_argument("--no-browser", action="store_true",
                        help="ne pas ouvrir le navigateur")
    return parser.parse_args(argv)


def start_server(requested_port=None):
    base = requested_port or default_port()
    last_error = None
    for offset in range(5):
        port = base + offset
        if port > 65535:
            break
        try:
            return make_server("127.0.0.1", port)
        except OSError as exc:
            last_error = exc
            print("Port %d occupé, essai du port suivant..." % port)
    raise SystemExit(
        "Impossible de démarrer Goggles Hub après 5 tentatives (%s)." % last_error
    )


def main(argv=None):
    args = parse_args(argv)
    server = start_server(args.port)
    address, port = server.server_address[0], server.server_address[1]
    url = "http://%s:%d" % (address, port)

    thread = threading.Thread(
        target=server.serve_forever, name="goggles-hub-http", daemon=True
    )
    thread.start()

    print("Goggles Hub : %s" % url)
    print("Appuyez sur Ctrl+C pour arrêter.")

    if not args.no_browser:
        try:
            webbrowser.open(url)
        except Exception:
            pass

    try:
        while thread.is_alive():
            thread.join(timeout=0.5)
    except KeyboardInterrupt:
        print("\nArrêt de Goggles Hub...")
    finally:
        try:
            server.hub.stop()
        except Exception:
            pass
        server.shutdown()
        server.server_close()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
