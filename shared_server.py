#!/usr/bin/env python3
"""Local shared-workspace server for the low-carbon operations calculator."""

from __future__ import annotations

import argparse
import hmac
import json
import os
import shutil
import socket
import subprocess
import threading
import time
from datetime import datetime
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse


BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
STATE_FILE = DATA_DIR / "shared_workspace.json"
PLATFORM_CONNECTION_FILE = DATA_DIR / "platform_connection.json"
CONFIG_FILE = BASE_DIR / "shared_config.json"
LOCAL_CONFIG_FILE = BASE_DIR / "shared_config.local.json"
MAX_BODY_BYTES = 8 * 1024 * 1024


def load_platform_connection() -> dict[str, Any]:
    if not PLATFORM_CONNECTION_FILE.exists():
        return {}
    try:
        with PLATFORM_CONNECTION_FILE.open("r", encoding="utf-8") as handle:
            data = json.load(handle)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def save_platform_connection(data: dict[str, Any]) -> None:
    PLATFORM_CONNECTION_FILE.parent.mkdir(parents=True, exist_ok=True)
    temporary = PLATFORM_CONNECTION_FILE.with_suffix(".tmp")
    with temporary.open("w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, separators=(",", ":"))
    os.replace(temporary, PLATFORM_CONNECTION_FILE)
    try:
        os.chmod(PLATFORM_CONNECTION_FILE, 0o600)
    except OSError:
        pass


def run_platform_connector(payload: dict[str, Any]) -> dict[str, Any]:
    node = shutil.which("node")
    if not node:
        raise RuntimeError("未找到 Node.js，无法连接运营平台")
    script = BASE_DIR / "platform_connector.mjs"
    try:
        completed = subprocess.run(
            [node, str(script)],
            input=json.dumps(payload, ensure_ascii=False),
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=60,
            cwd=str(BASE_DIR),
            check=False,
        )
    except subprocess.TimeoutExpired as error:
        raise RuntimeError("连接运营平台超时") from error
    output = (completed.stdout or "").strip()
    try:
        parsed = json.loads(output)
    except ValueError as error:
        detail = (completed.stderr or output or "未知错误").strip()
        raise RuntimeError(f"平台连接器返回异常：{detail[:300]}") from error
    if not parsed.get("ok"):
        raise RuntimeError(parsed.get("error") or "平台连接失败")
    return parsed["result"]


def load_config() -> dict[str, Any]:
    defaults = {
        "invite_code": "",
        "admin_password": "",
        "host": "0.0.0.0",
        "port": 8765,
    }
    for config_file in (CONFIG_FILE, LOCAL_CONFIG_FILE):
        if config_file.exists():
            with config_file.open("r", encoding="utf-8") as handle:
                saved = json.load(handle)
            defaults.update(saved)
    # 凭证仅从环境变量读取，避免明文落入代码库。
    defaults["invite_code"] = os.environ.get(
        "LOW_CARBON_INVITE_CODE", defaults.get("invite_code", "")
    )
    defaults["admin_password"] = os.environ.get(
        "LOW_CARBON_ADMIN_PASSWORD", defaults.get("admin_password", "")
    )
    return defaults


def empty_workspace() -> dict[str, Any]:
    return {
        "revision": 0,
        "initialized": False,
        "state": {},
        "updated_at": datetime.now().isoformat(timespec="seconds"),
    }


class SharedWorkspace:
    def __init__(self, file_path: Path):
        self.file_path = file_path
        self.lock = threading.RLock()
        self.clients: dict[str, float] = {}
        file_path.parent.mkdir(parents=True, exist_ok=True)
        self.data = self._read()

    def _read(self) -> dict[str, Any]:
        if not self.file_path.exists():
            return empty_workspace()
        try:
            with self.file_path.open("r", encoding="utf-8") as handle:
                data = json.load(handle)
            if not isinstance(data.get("state"), dict):
                data["state"] = {}
            data["revision"] = int(data.get("revision", 0))
            data["initialized"] = bool(data.get("initialized", False))
            return data
        except (OSError, ValueError, TypeError):
            return empty_workspace()

    def _write(self) -> None:
        self.file_path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.file_path.with_suffix(".tmp")
        with temporary.open("w", encoding="utf-8") as handle:
            json.dump(self.data, handle, ensure_ascii=False, separators=(",", ":"))
        os.replace(temporary, self.file_path)

    def snapshot(self, client_id: str | None = None) -> dict[str, Any]:
        with self.lock:
            if client_id:
                self.clients[client_id] = time.time()
            cutoff = time.time() - 12
            self.clients = {
                key: seen for key, seen in self.clients.items() if seen >= cutoff
            }
            return {
                "revision": self.data["revision"],
                "initialized": self.data["initialized"],
                "state": self.data["state"],
                "active_users": len(self.clients),
                "updated_at": self.data.get("updated_at"),
            }

    def initialize(self, state: dict[str, Any]) -> dict[str, Any]:
        with self.lock:
            if self.data["initialized"]:
                return self.snapshot()
            self.data = {
                "revision": self.data["revision"] + 1,
                "initialized": True,
                "state": state,
                "updated_at": datetime.now().isoformat(timespec="seconds"),
            }
            self._write()
            return self.snapshot()

    def patch(self, patches: list[dict[str, Any]]) -> dict[str, Any]:
        with self.lock:
            state = self.data["state"]
            for patch in patches:
                path = patch.get("path")
                if not isinstance(path, list) or not path:
                    continue
                apply_patch(state, path, patch)
            self.data["revision"] += 1
            self.data["initialized"] = True
            self.data["updated_at"] = datetime.now().isoformat(timespec="seconds")
            self._write()
            return self.snapshot()

    def reset(self, state: dict[str, Any] | None = None) -> dict[str, Any]:
        with self.lock:
            self.data = {
                "revision": self.data["revision"] + 1,
                "initialized": True,
                "state": state if isinstance(state, dict) else {},
                "updated_at": datetime.now().isoformat(timespec="seconds"),
            }
            self._write()
            return self.snapshot()


def apply_patch(state: dict[str, Any], path: list[Any], patch: dict[str, Any]) -> None:
    current: Any = state
    for index, part in enumerate(path[:-1]):
        next_part = path[index + 1]
        if isinstance(current, list):
            position = int(part)
            while len(current) <= position:
                current.append({} if isinstance(next_part, str) else [])
            if current[position] is None:
                current[position] = {} if isinstance(next_part, str) else []
            current = current[position]
        else:
            key = str(part)
            if key not in current or not isinstance(current[key], (dict, list)):
                current[key] = {} if isinstance(next_part, str) else []
            current = current[key]

    final_part = path[-1]
    if patch.get("delete"):
        if isinstance(current, list):
            position = int(final_part)
            if 0 <= position < len(current):
                current.pop(position)
        elif isinstance(current, dict):
            current.pop(str(final_part), None)
        return

    if isinstance(current, list):
        position = int(final_part)
        while len(current) <= position:
            current.append(None)
        current[position] = patch.get("value")
    else:
        current[str(final_part)] = patch.get("value")


class SharedRequestHandler(SimpleHTTPRequestHandler):
    server_version = "LowCarbonShared/1.0"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    @property
    def workspace(self) -> SharedWorkspace:
        return self.server.workspace  # type: ignore[attr-defined]

    @property
    def config(self) -> dict[str, Any]:
        return self.server.config  # type: ignore[attr-defined]

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, max-age=0")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def list_directory(self, path):
        self.send_error(HTTPStatus.NOT_FOUND)
        return None

    def log_message(self, fmt: str, *args) -> None:
        print(f"[{self.log_date_time_string()}] {fmt % args}")

    def send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def invite_valid(self) -> bool:
        code = self.headers.get("X-Invite-Code", "")
        return hmac.compare_digest(
            code.strip(), str(self.config["invite_code"])
        )

    def client_id(self) -> str | None:
        value = self.headers.get("X-Client-ID", "").strip()
        return value[:100] if value else None

    def read_json(self) -> dict[str, Any] | None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY_BYTES:
            self.send_json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "invalid_body"})
            return None
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            self.send_json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "invalid_json"})
            return None
        if not isinstance(payload, dict):
            self.send_json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "invalid_payload"})
            return None
        return payload

    def require_invite(self) -> bool:
        if self.invite_valid():
            return True
        self.send_json(HTTPStatus.UNAUTHORIZED, {"ok": False, "error": "invalid_invite"})
        return False

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path == "/api/info":
            self.send_json(
                HTTPStatus.OK,
                {
                    "ok": True,
                    "service": "low-carbon-shared-workspace",
                    "version": 1,
                },
            )
            return
        if path == "/api/state":
            if not self.require_invite():
                return
            self.send_json(
                HTTPStatus.OK,
                {"ok": True, **self.workspace.snapshot(self.client_id())},
            )
            return
        if path == "/api/platform/status":
            if not self.require_invite():
                return
            connection = load_platform_connection()
            self.send_json(
                HTTPStatus.OK,
                {
                    "ok": True,
                    "connected": bool(connection.get("token")),
                    "baseUrl": connection.get("baseUrl")
                    or "http://59.110.233.128:8898/api",
                    "company": connection.get("company"),
                },
            )
            return
        super().do_GET()

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        if path == "/api/initialize":
            if not self.require_invite():
                return
            payload = self.read_json()
            if payload is None:
                return
            state = payload.get("state")
            if not isinstance(state, dict):
                self.send_json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "invalid_state"})
                return
            result = self.workspace.initialize(state)
            self.send_json(HTTPStatus.OK, {"ok": True, **result})
            return

        if path == "/api/patch":
            if not self.require_invite():
                return
            payload = self.read_json()
            if payload is None:
                return
            patches = payload.get("patches")
            if not isinstance(patches, list):
                self.send_json(HTTPStatus.BAD_REQUEST, {"ok": False, "error": "invalid_patches"})
                return
            result = self.workspace.patch(patches[:2000])
            self.send_json(HTTPStatus.OK, {"ok": True, **result})
            return

        if path == "/api/platform/connect":
            if not self.require_invite():
                return
            payload = self.read_json()
            if payload is None:
                return
            token = str(payload.get("token") or "").strip()
            base_url = str(
                payload.get("baseUrl")
                or "http://59.110.233.128:8898/api"
            ).strip()
            if not token:
                self.send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"ok": False, "error": "missing_token"},
                )
                return
            try:
                result = run_platform_connector(
                    {
                        "action": "test",
                        "token": token,
                        "baseUrl": base_url,
                    }
                )
                save_platform_connection(
                    {
                        "token": token,
                        "baseUrl": base_url,
                        "company": result.get("company"),
                        "connectedAt": datetime.now().isoformat(
                            timespec="seconds"
                        ),
                    }
                )
                self.send_json(
                    HTTPStatus.OK,
                    {"ok": True, "connected": True, "result": result},
                )
            except Exception as error:
                self.send_json(
                    HTTPStatus.BAD_GATEWAY,
                    {"ok": False, "error": str(error)},
                )
            return

        if path == "/api/platform/sync":
            if not self.require_invite():
                return
            payload = self.read_json()
            if payload is None:
                return
            connection = load_platform_connection()
            token = str(connection.get("token") or "").strip()
            if not token:
                self.send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"ok": False, "error": "platform_not_connected"},
                )
                return
            try:
                result = run_platform_connector(
                    {
                        "action": "syncHistory",
                        "token": token,
                        "baseUrl": connection.get("baseUrl"),
                        "quarter": payload.get("quarter"),
                        "raceId": payload.get("raceId"),
                    }
                )
                connection["company"] = result.get("company")
                connection["lastSyncAt"] = result.get("syncedAt")
                save_platform_connection(connection)
                self.send_json(
                    HTTPStatus.OK,
                    {"ok": True, "result": result},
                )
            except Exception as error:
                self.send_json(
                    HTTPStatus.BAD_GATEWAY,
                    {"ok": False, "error": str(error)},
                )
            return

        if path == "/api/platform/disconnect":
            if not self.require_invite():
                return
            try:
                PLATFORM_CONNECTION_FILE.unlink(missing_ok=True)
            except OSError:
                pass
            self.send_json(HTTPStatus.OK, {"ok": True, "connected": False})
            return

        if path == "/api/admin/reset":
            password = self.headers.get("X-Admin-Password", "")
            if not hmac.compare_digest(
                password, str(self.config["admin_password"])
            ):
                self.send_json(
                    HTTPStatus.UNAUTHORIZED,
                    {"ok": False, "error": "invalid_admin_password"},
                )
                return
            payload = self.read_json()
            if payload is None:
                return
            state = payload.get("state")
            if not isinstance(state, dict):
                self.send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"ok": False, "error": "invalid_state"},
                )
                return
            result = self.workspace.reset(state)
            self.send_json(HTTPStatus.OK, {"ok": True, **result})
            return

        self.send_json(HTTPStatus.NOT_FOUND, {"ok": False, "error": "not_found"})


class SharedServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, handler, workspace, config):
        super().__init__(address, handler)
        self.workspace = workspace
        self.config = config


def local_addresses(port: int) -> list[str]:
    addresses = {"127.0.0.1"}
    try:
        host = socket.gethostname()
        for info in socket.getaddrinfo(host, None, socket.AF_INET):
            addresses.add(info[4][0])
    except OSError:
        pass
    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        probe.connect(("8.8.8.8", 80))
        addresses.add(probe.getsockname()[0])
        probe.close()
    except OSError:
        pass
    return [f"http://{address}:{port}/" for address in sorted(addresses)]


def main() -> None:
    config = load_config()
    if not config.get("invite_code"):
        print("错误：未设置邀请码。请设置环境变量 LOW_CARBON_INVITE_CODE，"
              "或在 shared_config.local.json 中配置后由启动脚本注入。")
        return
    if not config.get("admin_password"):
        print("错误：未设置管理员密码。请设置环境变量 LOW_CARBON_ADMIN_PASSWORD，"
              "或在 shared_config.local.json 中配置后由启动脚本注入。")
        return
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default=config["host"])
    parser.add_argument("--port", type=int, default=int(config["port"]))
    args = parser.parse_args()

    workspace = SharedWorkspace(STATE_FILE)
    server = SharedServer(
        (args.host, args.port),
        SharedRequestHandler,
        workspace,
        config,
    )

    print("低碳运营共享测算台已启动")
    print(f"邀请码：{config['invite_code']}")
    for address in local_addresses(args.port):
        print(f"访问地址：{address}")
    print("按 Ctrl+C 停止服务")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
