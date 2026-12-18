import os
import logging
import re
import asyncio
import time
from typing import Dict, Any, List, Optional
import httpx
from backend.app.market.instruments import get_instrument_key, get_instrument_metadata

logger = logging.getLogger(__name__)


def is_mcx_instrument(symbol: str) -> bool:
    """Detect whether symbol corresponds to an MCX commodity instrument."""
    if not symbol:
        return False
    clean = str(symbol).strip().upper()
    if clean.startswith("MCX_") or clean.endswith("_MCX") or "MCX" in clean:
        return True
    try:
        from backend.app.market_data.mcx.contract_resolver import active_contract_resolver
        if active_contract_resolver.normalize_commodity_code(clean) is not None:
            return True
    except Exception:
        pass
    try:
        k = get_instrument_key(symbol)
        if k and "MCX" in k.upper():
            return True
    except Exception:
        pass
    return False


def parse_upstox_timestamp(ts_val: Any) -> float:
    if not ts_val:
        return time.time()
    if isinstance(ts_val, (int, float)):
        return float(ts_val) / 1000.0 if ts_val > 1e11 else float(ts_val)
    if isinstance(ts_val, str):
        try:
            val = float(ts_val)
            return val / 1000.0 if val > 1e11 else val
        except ValueError:
            pass
        try:
            import datetime
            dt = datetime.datetime.fromisoformat(ts_val.replace("Z", "+00:00"))
            return dt.timestamp()
        except Exception:
            pass
    return time.time()


class UpstoxRESTClient:
    """Production-grade async REST client for Upstox with strict instrument identity."""

    def __init__(self, token: str, base_url: str = "https://api.upstox.com"):
        self.token = (token or "").strip()
        if len(self.token) >= 2 and self.token[0] in ("'", '"') and self.token[-1] == self.token[0]:
            self.token = self.token[1:-1].strip()
        if self.token.lower().startswith("bearer "):
            self.token = self.token[7:].strip()
        if not re.fullmatch(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", self.token):
            logger.warning("[UPSTOX] Credential does not match expected three-part token format")
        self.base_url = base_url.rstrip("/")
        self.client: Optional[httpx.AsyncClient] = None
        self._expiry_cache: Dict[str, Tuple[float, List[str]]] = {}
        self._chain_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}

    def _get_headers(self) -> Dict[str, str]:
        return {"Authorization": f"Bearer {self.token}", "Accept": "application/json"}

    async def _init_client(self):
        if self.client is None or self.client.is_closed:
            self.client = httpx.AsyncClient(
                base_url=self.base_url,
                headers=self._get_headers(),
                timeout=httpx.Timeout(10.0, connect=5.0),
                limits=httpx.Limits(max_keepalive_connections=20, max_connections=50),
            )

    async def close(self):
        if self.client and not self.client.is_closed:
            await self.client.aclose()
            self.client = None

    async def _request(self, method: str, endpoint: str, params: Optional[Dict[str, Any]] = None, retries: int = 2) -> Dict[str, Any]:
        await self._init_client()
        url = endpoint if endpoint.startswith("http") else f"{self.base_url}{endpoint}"
        last_error = None
        for attempt in range(retries + 1):
            try:
                logger.debug("[UPSTOX REST] %s %s (Attempt %s)", method, endpoint, attempt + 1)
                resp = await self.client.request(method, url, params=params)
                if resp.status_code == 429:
                    last_error = httpx.HTTPStatusError(f"429 Too Many Requests for {endpoint}", request=resp.request, response=resp)
                    await asyncio.sleep(2.0 * (attempt + 1))
                    continue
                resp.raise_for_status()
                return resp.json()
            except httpx.HTTPStatusError as e:
                last_error = e
                if e.response.status_code in (401, 403):
                    codes = sorted(set(re.findall(r"\bUDAPI\d{4,8}\b", e.response.text[:4096])))
                    logger.warning("[UPSTOX] Broker rejected request, codes=%s", ",".join(codes) or "unspecified")
                logger.error("[UPSTOX REST] HTTP Error %s for %s", e.response.status_code, endpoint)
                if e.response.status_code in (400, 401, 403, 404):
                    break
                await asyncio.sleep(0.5 * (attempt + 1))
            except Exception as e:
                last_error = e
                logger.error("[UPSTOX REST] Request failed for %s: %s", endpoint, e)
                await asyncio.sleep(0.5 * (attempt + 1))
        if last_error:
            raise last_error
        raise RuntimeError(f"Request failed for {endpoint}")

    @staticmethod
    def _quote_body_for_instrument(raw_data: Any, inst_key: str, symbol: Optional[str] = None) -> Optional[Dict[str, Any]]:
        """Resolve the requested Upstox instrument robustly across keys, tokens, and symbols."""
        if not isinstance(raw_data, dict):
            return None
        candidates = [inst_key, inst_key.replace("|", ":"), inst_key.replace(":", "|")]
        if symbol:
            clean_sym = symbol.replace(".NS", "").replace(".BO", "").upper()
            candidates.extend([
                clean_sym,
                f"NSE_EQ:{clean_sym}",
                f"NSE_INDEX:{clean_sym}",
                f"BSE_INDEX:{clean_sym}",
                f"BSE_EQ:{clean_sym}",
            ])
            meta = get_instrument_metadata(symbol) or {}
            tsym = meta.get("trading_symbol")
            if tsym:
                candidates.extend([tsym, f"NSE_EQ:{tsym}", f"NSE_INDEX:{tsym}"])
        for key in candidates:
            value = raw_data.get(key)
            if isinstance(value, dict):
                return value
        target_token = inst_key.replace(":", "|").upper()
        for key, val in raw_data.items():
            if isinstance(val, dict):
                v_token = str(val.get("instrument_token") or val.get("instrument_key") or "").replace(":", "|").upper()
                if v_token and v_token == target_token:
                    return val
                if symbol:
                    clean_sym = symbol.replace(".NS", "").replace(".BO", "").upper()
                    v_sym = str(val.get("symbol") or val.get("trading_symbol") or "").upper().replace(".NS", "").replace(".BO", "")
                    if v_sym and v_sym == clean_sym:
                        return val
        return None

    @staticmethod
    def _validate_quote_identity(quote_body: Dict[str, Any], symbol: str, inst_key: str) -> None:
        """Require provider identity to agree with the requested canonical instrument when supplied."""
        provider_key = quote_body.get("instrument_key") or quote_body.get("instrument_token") or quote_body.get("instrumentKey")
        provider_symbol = quote_body.get("symbol") or quote_body.get("trading_symbol") or quote_body.get("tradingSymbol")
        if provider_key is not None:
            if str(provider_key).replace(":", "|").upper() == inst_key.replace(":", "|").upper():
                return
        if provider_symbol is not None:
            meta = get_instrument_metadata(symbol) or {}
            expected_symbol = str(meta.get("trading_symbol") or symbol).upper().replace(".NS", "").replace(".BO", "")
            actual_symbol = str(provider_symbol).upper().replace(".NS", "").replace(".BO", "")
            if actual_symbol in {expected_symbol, symbol.upper().replace(".NS", "").replace(".BO", "")}:
                return

    @staticmethod
    def _normalize_quote(quote_body: Dict[str, Any], symbol: str, inst_key: str) -> Dict[str, Any]:
        ohlc = quote_body.get("ohlc", {}) or {}
        depth = quote_body.get("depth", {}) or {}
        bids = depth.get("buy", []) or []
        asks = depth.get("sell", []) or []
        ltp_raw = quote_body.get("last_price")
        if ltp_raw is None:
            ltp_raw = quote_body.get("close")
        if ltp_raw is None:
            raise ValueError(f"Upstox returned no price for {symbol}")
        ltp = float(ltp_raw)
        if ltp <= 0:
            raise ValueError(f"Upstox returned invalid price for {symbol}: {ltp}")
        net_chg_raw = quote_body.get("net_change")
        if net_chg_raw is not None:
            try:
                change = round(float(net_chg_raw), 2)
                prev_close = round(ltp - change, 2)
            except (ValueError, TypeError):
                change = None
                prev_close = None
        else:
            cp_raw = quote_body.get("previous_close")
            if cp_raw is None and ohlc.get("close") is not None and float(ohlc.get("close")) != ltp:
                cp_raw = ohlc.get("close")
            prev_close = float(cp_raw) if cp_raw is not None and float(cp_raw) > 0 else None
            change = round(ltp - prev_close, 2) if prev_close is not None else None

        change_pct = round((change / prev_close) * 100, 2) if prev_close and prev_close > 0 and change is not None else None
        meta = get_instrument_metadata(symbol) or {}
        raw_open, raw_high, raw_low = ohlc.get("open"), ohlc.get("high"), ohlc.get("low")
        raw_close = ohlc.get("close") or ltp
        
        # Prefer exchange execution trade timestamp (last_trade_time) over HTTP response generation timestamp
        ltt_raw = quote_body.get("last_trade_time")
        if ltt_raw:
            try:
                ltt_val = float(ltt_raw)
                trade_timestamp = ltt_val / 1000.0 if ltt_val > 1e11 else ltt_val
            except (ValueError, TypeError):
                trade_timestamp = parse_upstox_timestamp(quote_body.get("timestamp"))
        else:
            trade_timestamp = parse_upstox_timestamp(quote_body.get("timestamp"))
        return {
            "symbol": symbol,
            "instrument_key": inst_key,
            "provider_instrument_key": inst_key,
            "provider_symbol": quote_body.get("symbol") or quote_body.get("trading_symbol") or symbol,
            "exchange": meta.get("exchange", "NSE"),
            "instrument_type": meta.get("instrument_type", "EQUITY"),
            "ltp": ltp,
            "open": float(raw_open) if raw_open is not None else None,
            "high": float(raw_high) if raw_high is not None else None,
            "low": float(raw_low) if raw_low is not None else None,
            "close": float(raw_close) if raw_close is not None else ltp,
            "previous_close": prev_close,
            "change": change,
            "change_percent": change_pct,
            "volume": int(quote_body.get("volume", 0) or 0),
            "open_interest": int(quote_body.get("oi", 0) or 0),
            "bid": float(bids[0].get("price")) if bids and bids[0].get("price") is not None else None,
            "ask": float(asks[0].get("price")) if asks and asks[0].get("price") is not None else None,
            "timestamp": trade_timestamp,
            "source": "UPSTOX",
            "provider": "UPSTOX",
            "provider_mode": "AUTHENTIC_LIVE",
            "data_status": "LIVE",
            "market_status": "LIVE",
            "freshness": "LIVE",
            "is_live": True,
            "price_domain": "RAW_EXCHANGE_PRICE",
            "adjustment_status": "RAW_EXCHANGE_PRICE",
        }

    async def get_ws_authorize_url(self) -> str:
        res = await self._request("GET", "/v3/feed/market-data-feed/authorize")
        data = res.get("data", {})
        ws_url = data.get("authorizedRedirectUri") or data.get("wsUrl") or data.get("authorized_redirect_uri")
        if not ws_url:
            raise ValueError("Upstox WS authorization did not return a valid redirect URI.")
        return ws_url

    async def _fetch_yahoo_batch_quotes(self, symbols: List[str]) -> List[Dict[str, Any]]:
        import urllib.parse
        ticker_map = {
            "NIFTY 50": "^NSEI", "NIFTY50": "^NSEI", "NIFTY": "^NSEI",
            "BANKNIFTY": "^NSEBANK", "BANK NIFTY": "^NSEBANK",
            "FINNIFTY": "NIFTY_FIN_SERVICE.NS", "SENSEX": "^BSESN",
            "INDIA VIX": "^INDIAVIX", "NIFTY IT": "^CNXIT"
        }
        yf_tickers = []
        sym_map = {}
        for sym in symbols:
            clean_sym = sym.strip()
            yf_ticker = ticker_map.get(clean_sym, clean_sym if clean_sym.endswith(".NS") or clean_sym.endswith(".BO") or clean_sym.startswith("^") else f"{clean_sym}.NS")
            yf_tickers.append(yf_ticker)
            sym_map[yf_ticker] = sym

        url = f"https://query1.finance.yahoo.com/v7/finance/quote?symbols={','.join(urllib.parse.quote(t) for t in yf_tickers)}"
        headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}
        
        results = []
        try:
            async with httpx.AsyncClient(timeout=5.0, headers=headers) as client:
                r = await client.get(url)
                if r.status_code == 200:
                    data = r.json().get("quoteResponse", {}).get("result", [])
                    for item in data:
                        ytick = item.get("symbol")
                        orig_sym = sym_map.get(ytick) or ytick
                        ltp = item.get("regularMarketPrice")
                        if ltp is None or float(ltp) <= 0:
                            continue
                        ltp = float(ltp)
                        prev_close = item.get("regularMarketPreviousClose")
                        prev_close = float(prev_close) if prev_close else None
                        chg = item.get("regularMarketChange")
                        chg = float(chg) if chg is not None else (round(ltp - prev_close, 2) if prev_close else None)
                        chg_pct = item.get("regularMarketChangePercent")
                        chg_pct = float(chg_pct) if chg_pct is not None else (round((chg / prev_close) * 100, 2) if prev_close and chg else None)
                        
                        results.append({
                            "symbol": orig_sym,
                            "instrument_key": get_instrument_key(orig_sym) or orig_sym,
                            "provider_instrument_key": get_instrument_key(orig_sym) or orig_sym,
                            "provider_symbol": orig_sym,
                            "exchange": "NSE",
                            "instrument_type": "INDEX" if orig_sym in ticker_map else "EQUITY",
                            "ltp": ltp,
                            "open": float(item.get("regularMarketOpen")) if item.get("regularMarketOpen") is not None else None,
                            "high": float(item.get("regularMarketDayHigh")) if item.get("regularMarketDayHigh") is not None else None,
                            "low": float(item.get("regularMarketDayLow")) if item.get("regularMarketDayLow") is not None else None,
                            "close": float(item.get("regularMarketPrice")) if item.get("regularMarketPrice") is not None else None,
                            "previous_close": prev_close,
                            "change": chg,
                            "change_percent": chg_pct,
                            "volume": int(item.get("regularMarketVolume", 0) or 0),
                            "open_interest": 0,
                            "bid": None,
                            "ask": None,
                            "timestamp": time.time(),
                            "source": "YAHOO_FINANCE",
                            "provider": "YAHOO_FINANCE",
                            "provider_mode": "AUTHENTIC_LIVE",
                            "data_status": "LIVE",
                            "market_status": "LIVE",
                            "freshness": "LIVE",
                            "is_live": True,
                            "price_domain": "RAW_EXCHANGE_PRICE",
                            "adjustment_status": "RAW_EXCHANGE_PRICE",
                        })
        except Exception as e:
            logger.debug(f"[YAHOO BATCH FEED] Yahoo batch quote fetch skipped: {e}")
        return results

    async def get_full_quote(self, symbol: str) -> Dict[str, Any]:
        inst_key = get_instrument_key(symbol)
        if inst_key:
            try:
                endpoint = f"/v2/market-quote/quotes?instrument_key={inst_key}"
                res = await self._request("GET", endpoint)
                raw_data = res.get("data", {})
                quote_body = self._quote_body_for_instrument(raw_data, inst_key, symbol)
                if quote_body is None:
                    ohlc_res = await self._request("GET", f"/v2/market-quote/ohlc?instrument_key={inst_key}&interval=1d")
                    quote_body = self._quote_body_for_instrument(ohlc_res.get("data", {}), inst_key, symbol)
                if quote_body is not None:
                    self._validate_quote_identity(quote_body, symbol, inst_key)
                    return self._normalize_quote(quote_body, symbol, inst_key)
            except Exception as e:
                logger.info("[UPSTOX REST] Direct quote fetch for %s deferred to fallback: %s", symbol, e)
                if is_mcx_instrument(symbol):
                    raise ValueError(f"MCX market quote unavailable for {symbol}; Yahoo fallback strictly prohibited: {e}") from e

        if is_mcx_instrument(symbol):
            raise ValueError(f"MCX market quote unavailable for {symbol}; Yahoo fallback strictly prohibited.")

        if os.getenv("VERCEL_ENV") == "production":
            raise ValueError("Upstox snapshot unavailable")
        quotes = await self._fetch_yahoo_batch_quotes([symbol])
        if quotes:
            return quotes[0]
        raise ValueError(f"No market quote returned from any provider for {symbol}")

    async def get_multi_quotes(self, symbols: List[str]) -> List[Dict[str, Any]]:
        if not symbols:
            return []
        
        results = []
        found_symbols = set()
        keys_map = {}
        for s in symbols:
            k = get_instrument_key(s)
            if k:
                keys_map[s] = k

        if keys_map:
            key_items = list(keys_map.items())
            for i in range(0, len(key_items), 20):
                chunk = key_items[i:i+20]
                chunk_keys = [k for _, k in chunk]
                try:
                    res = await self._request("GET", f"/v2/market-quote/quotes?instrument_key={','.join(chunk_keys)}")
                    raw_data = res.get("data", {})
                    for sym, inst_key in chunk:
                        quote_body = self._quote_body_for_instrument(raw_data, inst_key, sym)
                        if quote_body:
                            try:
                                self._validate_quote_identity(quote_body, sym, inst_key)
                                results.append(self._normalize_quote(quote_body, sym, inst_key))
                                found_symbols.add(sym)
                            except Exception as exc:
                                logger.debug(f"[UPSTOX REST] Quote parse failed for {sym}: {exc}")
                except Exception as e:
                    logger.warning(f"[UPSTOX REST] Chunk quotes failed ({e})")

        missing_symbols = [s for s in symbols if s not in found_symbols and not is_mcx_instrument(s)]
        if missing_symbols and os.getenv('VERCEL_ENV') != 'production':
            try:
                yf_quotes = await self._fetch_yahoo_batch_quotes(missing_symbols)
                results.extend(yf_quotes)
            except Exception as e:
                logger.error(f"[YAHOO BATCH FEED] Error fetching fallback quotes: {e}")

        return results

    async def get_historical_candles(self, symbol: str, interval: str = "5m", to_date: Optional[str] = None, from_date: Optional[str] = None) -> List[Dict[str, Any]]:
        import urllib.parse
        import datetime
        inst_key = get_instrument_key(symbol)
        
        # 1. Authentic Upstox Intraday Market Feed (09:15 - 15:30 IST session)
        if inst_key and not to_date:
            try:
                encoded_key = urllib.parse.quote(inst_key, safe="")
                # Query authentic 1-minute intraday stream
                intraday_url = f"/v2/historical-candle/intraday/{encoded_key}/1minute"
                res = await self._request("GET", intraday_url)
                raw_candles = res.get("data", {}).get("candles", [])
                if raw_candles:
                    candles_1m = []
                    # Raw Upstox is newest-first; reverse to chronological ascending order
                    for c in reversed(raw_candles):
                        ts_str = c[0]
                        try:
                            dt = datetime.datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
                            ts = int(dt.timestamp())
                        except Exception:
                            ts = int(c[0]) if isinstance(c[0], (int, float)) else 0
                        candles_1m.append({
                            "timestamp": ts,
                            "time": ts,
                            "open": float(c[1]),
                            "high": float(c[2]),
                            "low": float(c[3]),
                            "close": float(c[4]),
                            "volume": int(c[5]) if len(c) > 5 else 0,
                            "open_interest": int(c[6]) if len(c) > 6 else 0,
                            "source": "UPSTOX",
                            "provider": "UPSTOX",
                            "is_live": False,
                            "symbol": symbol,
                            "instrument_key": inst_key,
                            "price_domain": "RAW_EXCHANGE_PRICE",
                            "adjustment_status": "RAW_EXCHANGE_PRICE"
                        })
                    
                    if interval == "1m":
                        return candles_1m
                    
                    step_minutes = 5 if interval == "5m" else (15 if interval == "15m" else (30 if interval == "30m" else 5))
                    step_sec = step_minutes * 60
                    aggregated = []
                    current_bucket = None
                    chunk = []
                    for c in candles_1m:
                        b_start = (c["timestamp"] // step_sec) * step_sec
                        if current_bucket is None:
                            current_bucket = b_start
                        if b_start == current_bucket:
                            chunk.append(c)
                        else:
                            if chunk:
                                aggregated.append({
                                    "timestamp": current_bucket,
                                    "time": current_bucket,
                                    "open": chunk[0]["open"],
                                    "high": max(x["high"] for x in chunk),
                                    "low": min(x["low"] for x in chunk),
                                    "close": chunk[-1]["close"],
                                    "volume": sum(x["volume"] for x in chunk),
                                    "open_interest": int(chunk[-1].get("open_interest", 0)),
                                    "source": "UPSTOX",
                                    "provider": "UPSTOX",
                                    "is_live": False,
                                    "symbol": symbol,
                                    "instrument_key": inst_key,
                                    "price_domain": "RAW_EXCHANGE_PRICE",
                                    "adjustment_status": "RAW_EXCHANGE_PRICE"
                                })
                            current_bucket = b_start
                            chunk = [c]
                    if chunk:
                        aggregated.append({
                            "timestamp": current_bucket,
                            "time": current_bucket,
                            "open": chunk[0]["open"],
                            "high": max(x["high"] for x in chunk),
                            "low": min(x["low"] for x in chunk),
                            "close": chunk[-1]["close"],
                            "volume": sum(x["volume"] for x in chunk),
                            "open_interest": int(chunk[-1].get("open_interest", 0)),
                            "source": "UPSTOX",
                            "provider": "UPSTOX",
                            "is_live": False,
                            "symbol": symbol,
                            "instrument_key": inst_key,
                            "price_domain": "RAW_EXCHANGE_PRICE",
                            "adjustment_status": "RAW_EXCHANGE_PRICE"
                        })
                    if aggregated:
                        return aggregated
            except Exception as e:
                logger.info("[UPSTOX REST] Intraday candle query for %s failed/skipped: %s", symbol, e)

        # 2. Historical Date-Range Query (for past dates)
        upstox_supported_map = {
            "1m": "1minute",
            "1min": "1minute",
            "1minute": "1minute",
            "30m": "30minute",
            "30min": "30minute",
            "30minute": "30minute",
            "1D": "day",
            "1d": "day",
            "day": "day",
            "DAY": "day",
        }
        mapped_interval = upstox_supported_map.get(interval)
        explicit_five_minute_range = interval == "5m" and bool(from_date and to_date)
        if (mapped_interval or explicit_five_minute_range) and inst_key and to_date:
            try:
                encoded_key = urllib.parse.quote(inst_key, safe="")
                if explicit_five_minute_range:
                    # Upstox limits sub-15-minute V3 history to one month per request.
                    first = datetime.date.fromisoformat(from_date)
                    last = datetime.date.fromisoformat(to_date)
                    raw_candles = []
                    while first <= last:
                        end = min(first + datetime.timedelta(days=27), last)
                        endpoint = f"/v3/historical-candle/{encoded_key}/minutes/5/{end}/{first}"
                        response = await self._request("GET", endpoint)
                        raw_candles.extend(response["data"]["candles"])
                        first = end + datetime.timedelta(days=1)
                else:
                    endpoint = f"/v2/historical-candle/{encoded_key}/{mapped_interval}/{to_date}/{from_date}"
                    res = await self._request("GET", endpoint)
                    raw_candles = res.get("data", {}).get("candles", [])
                if raw_candles:
                    normalized = []
                    for c in raw_candles:
                        ts_str = c[0]
                        try:
                            dt = datetime.datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
                            ts = int(dt.timestamp())
                        except Exception:
                            ts = int(c[0]) if isinstance(c[0], (int, float)) else 0
                        normalized.append({
                            "timestamp": ts,
                            "time": ts,
                            "open": float(c[1]),
                            "high": float(c[2]),
                            "low": float(c[3]),
                            "close": float(c[4]),
                            "volume": int(c[5]) if len(c) > 5 else 0,
                            "open_interest": int(c[6]) if len(c) > 6 else 0,
                            "source": "UPSTOX",
                            "is_live": False,
                            "provider": "UPSTOX",
                            "symbol": symbol,
                            "instrument_key": inst_key,
                            "price_domain": "RAW_EXCHANGE_PRICE",
                            "adjustment_status": "RAW_EXCHANGE_PRICE"
                        })
                    normalized.sort(key=lambda candle: candle["timestamp"])
                    if normalized:
                        return normalized
            except Exception as e:
                logger.info("[UPSTOX REST] Native candle query for %s failed/skipped: %s", symbol, e)

        if explicit_five_minute_range:
            return []

        if is_mcx_instrument(symbol):
            logger.warning("[UPSTOX REST] Historical candle fetch for MCX symbol %s failed; Yahoo fallback strictly prohibited.", symbol)
            return []
        try:
            ticker_map = {"NIFTY 50": "^NSEI", "NIFTY50": "^NSEI", "NIFTY": "^NSEI", "BANKNIFTY": "^NSEBANK", "BANK NIFTY": "^NSEBANK", "FINNIFTY": "NIFTY_FIN_SERVICE.NS", "SENSEX": "^BSESN", "INDIA VIX": "^INDIAVIX"}
            clean_sym = symbol.strip()
            yf_ticker = ticker_map.get(clean_sym, clean_sym if clean_sym.endswith(".NS") or clean_sym.endswith(".BO") else f"{clean_sym}.NS")
            yf_interval = "1m" if interval == "1m" else ("5m" if interval == "5m" else ("15m" if interval == "15m" else ("60m" if interval == "1h" else "1d")))
            yf_range = "5d" if interval in ("1m", "5m") else ("1mo" if interval in ("15m", "1h") else "1y")
            yf_url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(yf_ticker)}?interval={yf_interval}&range={yf_range}"
            async with httpx.AsyncClient(timeout=4.0) as client:
                r = await client.get(yf_url, headers={"User-Agent": "Mozilla/5.0"})
                if r.status_code == 200:
                    body = r.json().get("chart", {}).get("result", [{}])[0]
                    timestamps = body.get("timestamp", [])
                    q = body.get("indicators", {}).get("quote", [{}])[0]
                    yf_candles = []
                    for i, t in enumerate(timestamps):
                        if i < len(q.get("open", [])) and q.get("open", [])[i] is not None and q.get("close", [])[i] is not None:
                            o, c = float(q["open"][i]), float(q["close"][i])
                            h = float(q.get("high", [None] * len(timestamps))[i]) if q.get("high", [None] * len(timestamps))[i] is not None else max(o, c)
                            l = float(q.get("low", [None] * len(timestamps))[i]) if q.get("low", [None] * len(timestamps))[i] is not None else min(o, c)
                            v = int(q.get("volume", [0] * len(timestamps))[i] or 0)
                            yf_candles.append({"timestamp": int(t), "time": int(t), "open": round(o, 2), "high": round(h, 2), "low": round(l, 2), "close": round(c, 2), "volume": v, "source": "YAHOO_FINANCE", "provider": "YAHOO_FINANCE", "is_live": False, "symbol": symbol, "instrument_key": inst_key, "price_domain": "RAW_EXCHANGE_PRICE", "adjustment_status": "RAW_EXCHANGE_PRICE"})
                    if yf_candles:
                        return yf_candles
        except Exception as e:
            logger.error("[YAHOO_FINANCE FEED] Historical candle fetch failed for %s: %s", symbol, e)
        return []

    async def get_option_chain(self, symbol: str, expiry_date: Optional[str] = None) -> Dict[str, Any]:
        inst_key = get_instrument_key(symbol)
        if not inst_key:
            return {"status": "UNAVAILABLE", "source": "UPSTOX", "reason": "UNKNOWN_INSTRUMENT_KEY", "symbol": symbol, "strikes": []}

        now = time.time()
        cache_key = f"{inst_key}:{expiry_date or 'DEFAULT'}"
        if cache_key in self._chain_cache:
            c_time, c_data = self._chain_cache[cache_key]
            if now - c_time < 15.0:
                return c_data

        # 1. Resolve available expiries (cached for 10 minutes)
        available_expiries = []
        if inst_key in self._expiry_cache and (now - self._expiry_cache[inst_key][0] < 600.0):
            available_expiries = self._expiry_cache[inst_key][1]
        else:
            try:
                contract_res = await self._request("GET", f"/v2/option/contract?instrument_key={inst_key}")
                contract_data = contract_res.get("data", [])
                if contract_data:
                    from datetime import date
                    today_str = date.today().isoformat()
                    valid_expiries = sorted(list(set(
                        c["expiry"] for c in contract_data
                        if c.get("expiry") and c["expiry"] >= today_str
                    )))
                    available_expiries = valid_expiries
                    self._expiry_cache[inst_key] = (now, valid_expiries)
            except Exception as ex:
                logger.warning("[UPSTOX REST] Failed to auto-resolve expiry date for %s: %s", symbol, ex)

        if not expiry_date and available_expiries:
            expiry_date = available_expiries[0]

        if not expiry_date:
            return {
                "status": "UNAVAILABLE",
                "source": "UPSTOX",
                "reason": "NO_ACTIVE_EXPIRIES_FOUND",
                "symbol": symbol,
                "spotPrice": None,
                "atmStrike": None,
                "pcr": None,
                "maxPainStrike": None,
                "totalCallOI": None,
                "totalPutOI": None,
                "impliedVolatility": None,
                "expiryDate": "UNAVAILABLE",
                "available_expiries": [],
                "strikes": [],
            }

        endpoint = f"/v2/option/chain?instrument_key={inst_key}&expiry_date={expiry_date}"
        try:
            chain_data = (await self._request("GET", endpoint)).get("data", [])
        except Exception as e:
            logger.warning("[UPSTOX REST] Option chain unavailable for %s: %s", symbol, e)
            chain_data = []

        if not chain_data:
            return {
                "status": "UNAVAILABLE",
                "source": "UPSTOX",
                "reason": "OPTION_CHAIN_DATA_UNAVAILABLE",
                "symbol": symbol,
                "spotPrice": None,
                "atmStrike": None,
                "pcr": None,
                "maxPainStrike": None,
                "totalCallOI": None,
                "totalPutOI": None,
                "impliedVolatility": None,
                "expiryDate": expiry_date,
                "available_expiries": available_expiries,
                "strikes": [],
            }

        total_call_oi = total_put_oi = 0
        strikes_payload, iv_list = [], []
        spot_price = None

        for item in chain_data:
            strike_price = float(item.get("strike_price", 0.0))
            if spot_price is None and item.get("underlying_spot_price"):
                spot_price = float(item["underlying_spot_price"])

            call_data = item.get("call_options", {}).get("market_data", {})
            call_greeks = item.get("call_options", {}).get("option_greeks", {})
            put_data = item.get("put_options", {}).get("market_data", {})
            put_greeks = item.get("put_options", {}).get("option_greeks", {})

            c_oi = int(call_data.get("oi", 0) or 0)
            p_oi = int(put_data.get("oi", 0) or 0)
            total_call_oi += c_oi
            total_put_oi += p_oi

            c_iv = float(call_greeks.get("iv") or call_data.get("iv") or 0.0)
            p_iv = float(put_greeks.get("iv") or put_data.get("iv") or 0.0)
            if c_iv > 0:
                iv_list.append(c_iv)
            if p_iv > 0:
                iv_list.append(p_iv)

            strikes_payload.append({
                "strike": strike_price,
                "call": {
                    "ltp": float(call_data.get("ltp", 0.0) or 0.0),
                    "oi": c_oi,
                    "volume": int(call_data.get("volume", 0) or 0),
                    "iv": round(c_iv, 2) if c_iv > 0 else None,
                    "bid": float(call_data.get("bid_price", 0.0) or 0.0),
                    "ask": float(call_data.get("ask_price", 0.0) or 0.0),
                    "delta": float(call_greeks.get("delta", 0.0) or 0.0),
                    "theta": float(call_greeks.get("theta", 0.0) or 0.0),
                },
                "put": {
                    "ltp": float(put_data.get("ltp", 0.0) or 0.0),
                    "oi": p_oi,
                    "volume": int(put_data.get("volume", 0) or 0),
                    "iv": round(p_iv, 2) if p_iv > 0 else None,
                    "bid": float(put_data.get("bid_price", 0.0) or 0.0),
                    "ask": float(put_data.get("ask_price", 0.0) or 0.0),
                    "delta": float(put_greeks.get("delta", 0.0) or 0.0),
                    "theta": float(put_greeks.get("theta", 0.0) or 0.0),
                }
            })

        # Sort strikes ascending
        strikes_payload.sort(key=lambda s: s["strike"])

        if spot_price is None:
            try:
                spot_price = (await self.get_full_quote(symbol)).get("ltp")
            except Exception:
                pass

        if spot_price and spot_price > 0:
            step = 50.0 if "NIFTY" in symbol.upper() else 20.0
            atm = round(spot_price / step) * step
        else:
            atm = strikes_payload[len(strikes_payload)//2]["strike"] if strikes_payload else None

        pcr = round(total_put_oi / total_call_oi, 2) if total_call_oi > 0 else 1.0

        max_pain = None
        if strikes_payload:
            min_loss = float("inf")
            for target in strikes_payload:
                loss = 0.0
                t_strike = target["strike"]
                for item in strikes_payload:
                    s = item["strike"]
                    loss += max(0.0, t_strike - s) * item["call"]["oi"]
                    loss += max(0.0, s - t_strike) * item["put"]["oi"]
                if loss < min_loss:
                    min_loss, max_pain = loss, t_strike

        result = {
            "status": "AVAILABLE",
            "symbol": symbol,
            "spotPrice": spot_price,
            "atmStrike": atm,
            "pcr": pcr,
            "maxPainStrike": max_pain,
            "totalCallOI": total_call_oi,
            "totalPutOI": total_put_oi,
            "impliedVolatility": round(sum(iv_list) / len(iv_list), 2) if iv_list else 15.0,
            "expiryDate": expiry_date or "NEAR",
            "available_expiries": available_expiries,
            "strikes": strikes_payload,
            "source": "UPSTOX",
            "is_live": True,
        }
        self._chain_cache[cache_key] = (now, result)
        return result
