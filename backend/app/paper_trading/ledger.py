"""Durable account-scoped paper operations shared by the API and session worker."""

from contextlib import asynccontextmanager
from hashlib import sha256
import math
import time

from sqlalchemy import select, text

from backend.app.database.connection import AsyncSessionLocal
from backend.app.database.models import PaperAccountModel, PaperPositionModel
from backend.app.database.repositories.paper_repository import PaperRepository
from backend.app.paper_trading.engine import PaperTradingEngine


@asynccontextmanager
async def paper_account(account_id: str, capital: float, *, write: bool = False):
    async with AsyncSessionLocal() as session:
        repo = PaperRepository(session)
        if write:
            if session.bind.dialect.name == "sqlite":
                from sqlalchemy.dialects.sqlite import insert
                await session.execute(text("BEGIN IMMEDIATE"))
            else:
                from sqlalchemy.dialects.postgresql import insert
            await session.execute(insert(PaperAccountModel).values(
                account_id=account_id, initial_capital=capital, available_capital=capital,
            ).on_conflict_do_nothing(index_elements=["account_id"]))
            await session.execute(
                select(PaperAccountModel.account_id)
                .where(PaperAccountModel.account_id == account_id)
                .with_for_update()
            )
        else:
            existing = await session.scalar(select(PaperAccountModel).where(PaperAccountModel.account_id == account_id))
            if existing is None:
                yield session, repo, PaperTradingEngine(initial_capital=capital)
                return
        account = (
            await session.execute(
                select(PaperAccountModel).where(PaperAccountModel.account_id == account_id)
                .execution_options(populate_existing=True)
            )
        ).scalar_one()
        engine = PaperTradingEngine(initial_capital=account.initial_capital)
        engine.capital, engine.positions, engine.closed_trades = await repo.load_portfolio_state(account_id)
        yield session, repo, engine


async def place_durable_order(order, account_id, capital):
    return (await place_durable_orders([order], account_id, capital))[0]


async def place_durable_orders(orders, account_id, capital):
    """An order batch commits in full, including any newly created legs."""
    async with paper_account(account_id, capital, write=True) as (session, repo, engine):
        results = []
        for order in orders:
            storage_key = None
            if order.idempotency_key:
                # Namespaced keys retain compatibility with legacy retry records.
                user_key = order.idempotency_key
                storage_key = "v2:" + sha256(f"{account_id}\0{user_key}".encode()).hexdigest()
                cached = await repo.find_idempotent_result(account_id, storage_key, user_key)
                if cached is not None:
                    results.append({**cached, "is_idempotent_replay": True})
                    continue
            result = engine.execute_order(order, account_id=account_id)
            if result.get("status") != "FILLED":
                await session.rollback()
                return [result]
            await repo.record_trade_execution_atomic(
                order_dict={**order.model_dump(), **engine.order_history[-1], "idempotency_key": storage_key},
                fill_dict=result["fill"],
                position_dict=result["position"],
                capital=engine.capital,
                account_id=account_id,
                idempotency_key=storage_key,
                order_result=result,
                commit=False,
            )
            results.append(result)
        await session.commit()
        return results


async def close_durable_position(pos_id, price, account_id, capital, close_quantity=None):
    async with paper_account(account_id, capital, write=True) as (_, repo, engine):
        result = engine.close_position(pos_id, close_price=price, account_id=account_id,
                                       close_quantity=close_quantity)
        if result.get("status") in ("CLOSED", "PARTIALLY_CLOSED"):
            await repo.record_trade_closure_atomic(
                pos_id, result["trade"], engine.capital, account_id,
                remaining_position=result.get("position"),
            )
        return result


async def persist_tick_exits(tick, capital):
    age = time.time() - tick.timestamp
    if not math.isfinite(age) or not -5 <= age <= 120:
        return
    async with AsyncSessionLocal() as session:
        accounts = (await session.scalars(
            select(PaperPositionModel.account_id)
            .where(PaperPositionModel.symbol == tick.symbol).distinct()
        )).all()
    for account_id in accounts:
        # Use only the timestamped tick price. Daily OHLC can precede the entry.
        while True:
            async with paper_account(account_id, capital, write=True) as (_, repo, engine):
                eligible = {
                    key: pos for key, pos in engine.positions.items()
                    if pos["symbol"] == tick.symbol and pos["timestamp"] <= tick.timestamp
                }
                for key, pos in eligible.items():
                    engine.positions = {key: pos}
                    events = engine.process_market_tick(symbol=tick.symbol, ltp=tick.ltp, account_id=account_id)
                    if events:
                        event = events[0]
                        await repo.record_trade_closure_atomic(event.pos_id, event.trade, engine.capital, account_id)
                        break
                else:
                    break
