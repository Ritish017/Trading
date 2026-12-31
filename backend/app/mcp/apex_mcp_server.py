"""
APEX Quant Lab MCP Server Bridge
================================
Implements Model Context Protocol (MCP) JSON-RPC over stdin/stdout.
Allows OpenMausBot (milind-soni/OpenMausBot), Claude Code, Cursor, and mobile
agents to query the public option chain. Legacy writes are disabled.
"""

import sys
import json
import asyncio
import logging
from typing import Dict, Any, List, Optional
import httpx

logging.basicConfig(level=logging.ERROR, stream=sys.stderr)
logger = logging.getLogger("apex_mcp_server")

BACKEND_URL = "http://127.0.0.1:8001"

TOOLS = [{
    "name":"get_option_chain",
    "description":"Retrieve an option-chain snapshot for research.",
    "inputSchema":{"type":"object","properties":{"symbol":{"type":"string","default":"NIFTY 50"}}},
}]

async def handle_tool_call(name: str, args: Dict[str, Any]) -> Any:
    import re
    if name != "get_option_chain":
        raise ValueError("Tool disabled in read-only mode")
    sym = args.get("symbol", "NIFTY 50")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 .&_-]{0,55}",sym):
        raise ValueError("Invalid symbol")
    async with httpx.AsyncClient(timeout=25.0) as client:
        res = await client.get(f"{BACKEND_URL}/api/market/option-chain/{sym}")
        return res.json() if res.status_code == 200 else {"error":"Snapshot unavailable"}


def process_request(line: str) -> Optional[str]:
    try:
        req = json.loads(line.strip())
        req_id = req.get("id")
        method = req.get("method")

        if method == "initialize":
            return json.dumps({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "apex-quant-lab-mcp", "version": "1.0.0"},
                },
            })
        elif method == "tools/list":
            return json.dumps({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {"tools": TOOLS},
            })
        elif method == "tools/call":
            params = req.get("params", {})
            tool_name = params.get("name")
            tool_args = params.get("arguments", {})
            try:
                result_data = asyncio.run(handle_tool_call(tool_name, tool_args))
                return json.dumps({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [{"type": "text", "text": json.dumps(result_data, indent=2)}]
                    },
                })
            except Exception as e:
                return json.dumps({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [{"type": "text", "text": f"Error executing {tool_name}: {e}"}],
                        "isError": True,
                    },
                })
        else:
            return json.dumps({
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32601, "message": f"Method not found: {method}"},
            })
    except Exception as e:
        return json.dumps({
            "jsonrpc": "2.0",
            "id": None,
            "error": {"code": -32700, "message": f"Parse error: {e}"},
        })


def run_server():
    """Cross-platform line-buffered JSON-RPC runner."""
    for line in sys.stdin:
        if not line.strip():
            continue
        res_str = process_request(line)
        if res_str:
            sys.stdout.write(res_str + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    run_server()
