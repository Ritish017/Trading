import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

// In-Memory cache for DEX API proxy responses (TTL 15s)
const apiCache = new Map();

function getCachedOrFetch(key, ttlMs, fetcher) {
  const cached = apiCache.get(key);
  if (cached && Date.now() - cached.timestamp < ttlMs) {
    return Promise.resolve(cached.data);
  }
  return fetcher().then((data) => {
    apiCache.set(key, { data, timestamp: Date.now() });
    return data;
  });
}

// Health check endpoint (Acceptance Criterion: Status 200 + System uptime)
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    uptime: process.uptime(),
    timestamp: Date.now(),
    service: 'crypto-labs-dashboard-bff',
  });
});

// DexPaprika CORS Proxy
app.get('/api/dexpaprika/*', async (req, res) => {
  try {
    const subpath = req.params[0] || '';
    const query = new URLSearchParams(req.query).toString();
    const url = `https://api.dexpaprika.com/${subpath}${query ? '?' + query : ''}`;
    const data = await getCachedOrFetch(url, 15000, async () => {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return resp.json();
    });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: 'DexPaprika upstream failed', message: err.message });
  }
});

// DexScreener CORS Proxy
app.get('/api/dexscreener/*', async (req, res) => {
  try {
    const subpath = req.params[0] || '';
    const query = new URLSearchParams(req.query).toString();
    const url = `https://api.dexscreener.com/${subpath}${query ? '?' + query : ''}`;
    const data = await getCachedOrFetch(url, 15000, async () => {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return resp.json();
    });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: 'DexScreener upstream failed', message: err.message });
  }
});

// DefiLlama CORS Proxy
app.get('/api/defillama/*', async (req, res) => {
  try {
    const subpath = req.params[0] || '';
    const query = new URLSearchParams(req.query).toString();
    const url = `https://api.llama.fi/${subpath}${query ? '?' + query : ''}`;
    const data = await getCachedOrFetch(url, 30000, async () => {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return resp.json();
    });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: 'DefiLlama upstream failed', message: err.message });
  }
});

// GeckoTerminal CORS Proxy
app.get('/api/geckoterminal/*', async (req, res) => {
  try {
    const subpath = req.params[0] || '';
    const query = new URLSearchParams(req.query).toString();
    const url = `https://api.geckoterminal.com/api/v2/${subpath}${query ? '?' + query : ''}`;
    const data = await getCachedOrFetch(url, 15000, async () => {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return resp.json();
    });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: 'GeckoTerminal upstream failed', message: err.message });
  }
});

// Static assets from Vite production build
const distPath = path.join(__dirname, 'dist');
app.use(express.static(distPath));

// SPA fallback to index.html
app.get('*', (req, res) => {
  res.sendFile(path.join(distPath, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`[BFF] Crypto Labs Dashboard server running on port ${PORT}`);
});
