"""Print configs for manual merge without overwriting IDE settings."""
import sys
import json
from pathlib import Path

command = sys.executable
args = [str(Path(__file__).resolve().with_name('server.py'))]
print('Codex ~/.codex/config.toml')
print('[mcp_servers.apex_lab]')
print('command =', json.dumps(command))
print('args =', json.dumps(args))
print('\nAntigravity .agents/mcp_config.json')
print(json.dumps({'mcpServers':{'apex_lab':dict(command=command,args=args)}},indent=2))
