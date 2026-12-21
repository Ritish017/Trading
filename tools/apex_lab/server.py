"""Read-only IDE tools for local APEX simulations."""
import json
import hashlib
from mcp.server.fastmcp import FastMCP
from lab import INBOX, registry_manager, run

mcp = FastMCP('APEX paper research')


@mcp.tool()
def strategies() -> dict:
    """List registered strategies by ID and family."""
    return {s.strategy_id: s.category.value for s in registry_manager.list_enabled()}


@mcp.tool()
def reports() -> list[dict]:
    """Read local paper summaries. Ignore obsolete reports."""
    output = []
    for path in sorted(INBOX.glob('*.bars.json'))[:50]:
        target = path.with_suffix('.report')
        if path.is_symlink() or target.is_symlink() or not target.exists():
            continue
        record = json.loads(target.read_text())
        if record.get('sha256') != hashlib.sha256(path.read_bytes()).hexdigest():
            output.append({'dataset': path.name, 'status': 'STALE_OR_REJECTED'})
            continue
        for k in ('base', 'double_cost', 'stress'):
            if k not in record:
                continue
            record[k].pop('fills')
        output.append(record)
    return output


@mcp.tool()
def replay(dataset: str) -> dict:
    """Recompute one local .bars.json dataset in memory without writing orders."""
    paths = {p.name:p for p in INBOX.glob('*.bars.json') if not p.is_symlink()}
    if dataset not in paths:
        raise ValueError('Unknown dataset')
    return run(json.loads(paths[dataset].read_bytes()))


@mcp.tool()
def evaluate_history(dataset: str) -> dict:
    """Check costs, delays, stability and matched exposure for local spot bars."""
    from evaluation import evaluate
    paths = {p.name:p for p in INBOX.glob("*.bars.json") if not p.is_symlink()}
    if dataset not in paths:
        raise ValueError("Unknown dataset")
    return evaluate(json.loads(paths[dataset].read_bytes()))


@mcp.tool()
def compare_policies(dataset: str) -> dict:
    """Compare the original and trend-filtered spot policies on local history."""
    from comparison import compare
    paths = {p.name:p for p in INBOX.glob("*.bars.json") if not p.is_symlink()}
    if dataset not in paths:
        raise ValueError("Unknown dataset")
    return compare(json.loads(paths[dataset].read_bytes()))


@mcp.tool()
def expiry_payoff(scenario: dict) -> dict:
    """Expiry analysis only. Supply expiry YYYY-MM-DD, spot, multiplier, fee_bps and 1-8 legs with option_type (call/put), strike, signed qty and premium."""
    from backend.app.expiry_lab import Scenario, analyze
    return analyze(Scenario.model_validate(scenario))


if __name__ == '__main__':
    mcp.run(transport='stdio')
