"""Run the APEX paper-mode demo on Windows."""

import argparse
from contextlib import ExitStack
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from urllib.error import URLError
from urllib.request import urlopen
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
BACKEND = "http://127.0.0.1:8001"
FRONTEND = "http://127.0.0.1:5174"
CRYPTO = "http://127.0.0.1:5173"


def require_ports(*ports):
    for port in ports:
        with socket.socket() as listener:
            try:
                listener.bind(("127.0.0.1", port))
            except OSError as exc:
                raise RuntimeError(f"Could not bind local port {port}: {exc}") from exc


def require_loopback():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen(1)
        try:
            with socket.create_connection(listener.getsockname(), timeout=2):
                pass
        except OSError as exc:
            raise RuntimeError(f"This environment blocks local connections: {exc}") from exc


def ready(url, process, timeout=60):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(f"Process for {url} exited with code {process.returncode}.")
        try:
            with urlopen(url, timeout=2) as response:
                if response.status == 200:
                    return
        except (OSError, URLError):
            time.sleep(0.5)
    raise RuntimeError(f"Local HTTP check timed out: {url}")


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def launch(stack, command, cwd, env):
    process = subprocess.Popen(command, cwd=cwd, env=env)
    stack.callback(stop, process)
    return process


def setup_frontend(directory, env):
    vite = directory / "node_modules" / "vite" / "bin" / "vite.js"
    if not vite.is_file():
        npm = shutil.which("npm.cmd")
        if not npm:
            raise RuntimeError("Install Node.js with npm to start the React workspaces.")
        print(f"Installing locked dependencies for {directory.name}.", flush=True)
        subprocess.run([npm, "ci", "--no-audit", "--no-fund", "--fetch-retries=0",
                        "--fetch-timeout=20000"], cwd=directory, env=env, check=True)
    if not vite.is_file():
        raise RuntimeError(f"Vite is missing in {directory.name} after npm install.")
    return vite


def run(args):
    require_loopback()
    require_ports(*((8001,) if args.api_only else (8001, 5173, 5174)))
    with ExitStack() as stack:
        state = Path(stack.enter_context(tempfile.TemporaryDirectory(ignore_cleanup_errors=True,
                                                                     prefix="apex-paper-demo-")))
        (state / "pause-all").touch()
        run_env = os.environ.copy()
        for key in list(run_env):
            if key.upper().startswith(("UPSTOX_", "DHAN_", "INSTABOX_", "GEMINI_", "GOOGLE_API_", "AMD_")):
                run_env.pop(key)
        for key in ("UPSTOX_ANALYTICS_TOKEN", "UPSTOX_ACCESS_TOKEN", "DHAN_ACCESS_TOKEN",
                    "INSTABOX_API_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "AMD_API_KEY"):
            run_env[key] = ""
        account_key = secrets.token_hex(24)
        run_env.update(
            APEX_ENV="development", ENVIRONMENT="development", ACTIVE_BROKER_PROVIDER="MOCK",
            UPSTOX_ENABLED="false", PAPER_TRADING="true", LIVE_TRADING="false", REAL_TRADING_ENABLED="false",
            APEX_PAPER_CONTROL_DIR=str(state), APEX_CRYPTO_STATE_DIR=str(state),
            APEX_BRIEFING_DB=str(state / "market-briefing.db"),
            DATABASE_URL="sqlite+aiosqlite:///" + (state / "demo.sqlite").as_posix(),
            API_AUTH_TOKEN=account_key, VITE_APEX_CRYPTO_URL=CRYPTO,
            VITE_APEX_WS_URL="ws://127.0.0.1:8001/ws/ticks",
        )
        backend = launch(stack, [sys.executable, "-m", "uvicorn", "backend.app.main:app",
                                 "--host", "127.0.0.1", "--port", "8001"], ROOT, run_env)
        ready(BACKEND + "/health/ready", backend)
        url = BACKEND
        services = [backend]
        if not args.api_only:
            try:
                node = shutil.which("node")
                if not node:
                    raise RuntimeError("Node.js is required for the React workspaces.")
                with ExitStack() as frontends:
                    for workspace, port, endpoint in (("crypto", 5173, CRYPTO), ("frontend", 5174, FRONTEND)):
                        directory = ROOT / workspace
                        vite = setup_frontend(directory, run_env)
                        process = launch(frontends, [node, str(vite), "--host", "127.0.0.1",
                                          "--port", str(port), "--strictPort"], directory, run_env)
                        ready(endpoint, process)
                        services.append(process)
                    stack.enter_context(frontends.pop_all())
                    url = FRONTEND
            except (RuntimeError, OSError, subprocess.CalledProcessError) as exc:
                services = [backend]
                print(f"React workspaces could not start. {exc}", file=sys.stderr, flush=True)
        print(f"APEX paper demo   {url}", flush=True)
        if url == FRONTEND:
            print(f"Demo account key for Trading Setup   {account_key}", flush=True)
        print("Press Ctrl+C to stop the local demo.", flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        while all(process.poll() is None for process in services):
            time.sleep(1)
        raise RuntimeError("An APEX service stopped unexpectedly.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api-only", action="store_true", help="Skip both React frontends.")
    parser.add_argument("--no-browser", action="store_true", help="Skip opening a browser tab.")
    args = parser.parse_args()
    try:
        run(args)
    except KeyboardInterrupt:
        return 0
    except (RuntimeError, OSError, subprocess.CalledProcessError) as exc:
        print(f"APEX local startup failed. {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
