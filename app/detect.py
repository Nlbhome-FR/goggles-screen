"""Detection helpers for Goggles Hub (Windows first, graceful elsewhere)."""

from __future__ import annotations

import ctypes
import json
import os
import platform
import shutil
import subprocess
import sys
from dataclasses import dataclass, asdict
from pathlib import Path

IS_WINDOWS = sys.platform.startswith("win")
IS_MAC = sys.platform == "darwin"


def _run(cmd: list[str], timeout: float = 6.0) -> str:
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0) if IS_WINDOWS else 0)
        return (out.stdout or "") + (out.stderr or "")
    except Exception:
        return ""


# --------------------------------------------------------------------------
# Displays
# --------------------------------------------------------------------------

if IS_WINDOWS:
    class _DISPLAY_DEVICEW(ctypes.Structure):
        _fields_ = [
            ("cb", ctypes.c_ulong),
            ("DeviceName", ctypes.c_wchar * 32),
            ("DeviceString", ctypes.c_wchar * 128),
            ("StateFlags", ctypes.c_ulong),
            ("DeviceID", ctypes.c_wchar * 128),
            ("DeviceKey", ctypes.c_wchar * 128),
        ]

    class _POINTL(ctypes.Structure):
        _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]

    class _DEVMODEW(ctypes.Structure):
        _fields_ = [
            ("dmDeviceName", ctypes.c_wchar * 32),
            ("dmSpecVersion", ctypes.c_ushort),
            ("dmDriverVersion", ctypes.c_ushort),
            ("dmSize", ctypes.c_ushort),
            ("dmDriverExtra", ctypes.c_ushort),
            ("dmFields", ctypes.c_ulong),
            ("dmPosition", _POINTL),
            ("dmDisplayOrientation", ctypes.c_ulong),
            ("dmDisplayFixedOutput", ctypes.c_ulong),
            ("dmColor", ctypes.c_short),
            ("dmDuplex", ctypes.c_short),
            ("dmYResolution", ctypes.c_short),
            ("dmTTOption", ctypes.c_short),
            ("dmCollate", ctypes.c_short),
            ("dmFormName", ctypes.c_wchar * 32),
            ("dmLogPixels", ctypes.c_ushort),
            ("dmBitsPerPel", ctypes.c_ulong),
            ("dmPelsWidth", ctypes.c_ulong),
            ("dmPelsHeight", ctypes.c_ulong),
            ("dmDisplayFlags", ctypes.c_ulong),
            ("dmNup", ctypes.c_ulong),
            ("dmDisplayFrequency", ctypes.c_ulong),
        ]

    _ENUM_CURRENT_SETTINGS = 0xFFFFFFFF
    _ATTACHED = 0x00000001


def displays() -> list[dict]:
    """Active displays, ordered by their \\\\.\\DISPLAYn number (= sender --display index)."""
    if not IS_WINDOWS:
        return _displays_posix()
    user32 = ctypes.WinDLL("user32")  # type: ignore[attr-defined]
    result: list[dict] = []
    i = 0
    while True:
        dd = _DISPLAY_DEVICEW()
        dd.cb = ctypes.sizeof(dd)
        if not user32.EnumDisplayDevicesW(None, i, ctypes.byref(dd), 0):
            break
        i += 1
        if not (dd.StateFlags & _ATTACHED):
            continue
        dm = _DEVMODEW()
        dm.dmSize = ctypes.sizeof(dm)
        if not user32.EnumDisplaySettingsW(dd.DeviceName, _ENUM_CURRENT_SETTINGS, ctypes.byref(dm)):
            continue
        name = dd.DeviceName.replace("\\\\.\\", "")
        try:
            index = int(name.replace("DISPLAY", "")) - 1
        except ValueError:
            index = len(result)
        result.append({
            "index": index,
            "device": dd.DeviceName,
            "name": (dd.DeviceString or name).strip(),
            "width": int(dm.dmPelsWidth),
            "height": int(dm.dmPelsHeight),
            "refresh": int(dm.dmDisplayFrequency),
            "x": int(dm.dmPosition.x),
            "y": int(dm.dmPosition.y),
            "primary": bool(dm.dmPosition.x == 0 and dm.dmPosition.y == 0),
        })
    result.sort(key=lambda d: d["index"])
    return result


def _displays_posix() -> list[dict]:
    if IS_MAC:
        return []
    try:
        out = _run(["xrandr", "--current"], 4)
    except Exception:
        out = ""
    found, idx = [], 0
    for line in out.splitlines():
        if " connected" in line and "x" in line:
            parts = line.split()
            for p in parts:
                if "+" in p and "x" in p:
                    try:
                        res, _x, _y = p.split("+")
                        w, h = res.split("x")
                        rate = next((float(f.replace("*", "")) for f in parts if f.endswith("*")), 0.0)
                        found.append({"index": idx, "device": parts[0], "name": parts[0],
                                      "width": int(w), "height": int(h), "refresh": int(round(rate)),
                                      "x": int(_x), "y": int(_y), "primary": "primary" in line})
                        idx += 1
                        break
                    except Exception:
                        continue
    return found


# --------------------------------------------------------------------------
# GPU / encoders
# --------------------------------------------------------------------------

def gpus() -> list[str]:
    if IS_WINDOWS:
        out = _run(["powershell", "-NoProfile", "-Command",
                    "(Get-CimInstance Win32_VideoController).Name"], 10)
        return [l.strip() for l in out.splitlines() if l.strip()]
    if IS_MAC:
        out = _run(["system_profiler", "SPDisplaysDataType"], 10)
        return [l.split(":", 1)[1].strip() for l in out.splitlines() if "Chipset Model" in l]
    out = _run(["sh", "-c", "lspci | grep -iE 'vga|3d'"], 6)
    return [l.strip() for l in out.splitlines() if l.strip()]


def encoders() -> list[str]:
    """Hardware encoders ffmpeg reports as available."""
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        return []
    out = _run([ffmpeg, "-hide_banner", "-encoders"], 8)
    names = [n for n in ("h264_nvenc", "h264_amf", "h264_qsv", "h264_videotoolbox", "libx264") if n in out]
    return names


# --------------------------------------------------------------------------
# Goggles
# --------------------------------------------------------------------------

DJI_VID = "2CA3"  # DJI USB vendor id


def goggles() -> list[dict]:
    if not IS_WINDOWS:
        return _goggles_posix()
    script = (
        "Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId -match 'VID_2CA3' } | "
        "ForEach-Object { $_.FriendlyName + '|' + $_.InstanceId }"
    )
    out = _run(["powershell", "-NoProfile", "-Command", script], 12)
    found = []
    for line in out.splitlines():
        line = line.strip()
        if "|" not in line:
            continue
        name, instance = line.split("|", 1)
        found.append({"name": name.strip(), "id": instance.strip()})
    return found


def _goggles_posix() -> list[dict]:
    if IS_MAC:
        out = _run(["sh", "-c", "system_profiler SPUSBDataType 2>/dev/null | grep -i -A2 dji"], 8)
    else:
        out = _run(["sh", "-c", "lsusb 2>/dev/null | grep -i -E '2ca3|dji'"], 6)
    return [{"name": l.strip(), "id": ""} for l in out.splitlines() if l.strip()]


# --------------------------------------------------------------------------
# Engines (senders) present on the machine
# --------------------------------------------------------------------------

@dataclass
class EngineInfo:
    key: str
    label: str
    models: list[str]
    found: bool
    path: str
    kind: str  # "gui" | "cli"
    note: str


def find_engines() -> list[EngineInfo]:
    engines: list[EngineInfo] = []
    local = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData/Local"))
    prog = Path(os.environ.get("PROGRAMFILES", "C:/Program Files"))

    shramko = None
    for cand in (local / "Programs" / "ShramkoGogglesLink" / "ShramkoGogglesLink.exe",
                 local / "ShramkoGogglesLink" / "ShramkoGogglesLink.exe",
                 prog / "ShramkoGogglesLink" / "ShramkoGogglesLink.exe"):
        if cand.is_file():
            shramko = cand
            break
    engines.append(EngineInfo(
        key="shramko", label="Shramko Goggles Link", models=["Goggles 3"],
        found=shramko is not None, path=str(shramko or ""), kind="gui",
        note="Goggles 3 uniquement — application officielle du projet, réglages dans l'onglet Picture.",
    ))

    gb = None
    for cand in (local / "Programs" / "Goggles Bridge" / "GogglesBridge.exe",
                 prog / "Goggles Bridge" / "GogglesBridge.exe",
                 prog / "goggles-bridge" / "goggles_bridge.exe"):
        if cand.is_file():
            gb = cand
            break
    engines.append(EngineInfo(
        key="gogglesbridge", label="Goggles Bridge", models=["Goggles 2", "Goggles Integra"],
        found=gb is not None, path=str(gb or ""), kind="gui",
        note="Goggles 2 / Integra — mode DJI Virtual Flight, sans modification des lunettes.",
    ))
    return engines


# --------------------------------------------------------------------------
# Snapshot
# --------------------------------------------------------------------------

def machine_state() -> dict:
    return {
        "os": platform.system(),
        "os_release": platform.release(),
        "arch": platform.machine(),
        "python": platform.python_version(),
        "wildcard": True,
        "displays": displays(),
        "gpus": gpus(),
        "encoders": encoders(),
        "goggles": goggles(),
        "engines": [asdict(e) for e in find_engines()],
    }


if __name__ == "__main__":
    print(json.dumps(machine_state(), indent=2, ensure_ascii=False))
