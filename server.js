require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const PROVIDER_TIMEOUT = Number(process.env.PROVIDER_TIMEOUT) || 15000;

app.use(cors({ origin: process.env.ALLOWED_ORIGIN || '*' }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 150,
  standardHeaders: true,
  legacyHeaders: false
});

const streamLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false
});

app.use('/api/login', apiLimiter);
app.use('/api/channels', apiLimiter);
app.use('/api/movies', apiLimiter);
app.use('/api/series', apiLimiter);
app.use('/api/epg', apiLimiter);
app.use('/api/stream', streamLimiter);
app.use('/api/segment', streamLimiter);

function normalizeServerUrl(rawUrl) {
  if (!rawUrl) return '';
  let url = rawUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(url)) url = 'http://' + url;
  return url;
}

function getCreds(req) {
  return {
    serverUrl: normalizeServerUrl(req.headers['x-server-url'] || req.query.serverUrl),
    username: req.headers['x-username'] || req.query.username,
    password: req.headers['x-password'] || req.query.password
  };
}

function decodeBase64(str) {
  if (!str) return '';
  try { return Buffer.from(str, 'base64').toString('utf8'); } catch { return str; }
}

// 1. Branding
app.get('/api/brand', (req, res) => {
  try {
    const brandPath = path.join(__dirname, 'config', 'brand.json');
    res.json(JSON.parse(fs.readFileSync(brandPath, 'utf8')));
  } catch (err) {
    console.error('Failed to read brand.json:', err.message);
    res.status(500).json({ error: 'Failed to load branding configuration.' });
  }
});

// 2. Login
app.post('/api/login', async (req, res) => {
  const { serverUrl, username, password } = req.body || {};
  if (!serverUrl || !username || !password) {
    return res.status(400).json({
      success: false,
      message: 'يرجى إدخال رابط السيرفر واسم المستخدم وكلمة المرور.'
    });
  }

  const base = normalizeServerUrl(serverUrl);
  const apiUrl = `${base}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;

  try {
    const response = await axios.get(apiUrl, { timeout: PROVIDER_TIMEOUT });
    const data = response.data;
    if (!data || !data.user_info || Number(data.user_info.auth) !== 1) {
      return res.status(401).json({
        success: false,
        message: 'بيانات الاشتراك غير صحيحة أو الحساب غير مفعل.'
      });
    }

    const u = data.user_info;
    res.json({
      success: true,
      userInfo: {
        username: u.username,
        status: u.status,
        exp_date: u.exp_date && !isNaN(Number(u.exp_date)) ? Number(u.exp_date) : null,
        active_cons: u.active_cons,
        max_connections: u.max_connections,
        is_trial: u.is_trial
      }
    });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(502).json({
      success: false,
      message: 'تعذر الاتصال بسيرفر المزود. تأكد من صحة الرابط وحاول مرة أخرى.'
    });
  }
});

// 3. Live Channels & Categories
app.get('/api/channels', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  if (!serverUrl || !username || !password) return res.status(400).json({ error: 'Missing credentials.' });

  try {
    const baseApi = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
    const [catRes, streamsRes] = await Promise.all([
      axios.get(`${baseApi}&action=get_live_categories`, { timeout: PROVIDER_TIMEOUT }),
      axios.get(`${baseApi}&action=get_live_streams`, { timeout: PROVIDER_TIMEOUT })
    ]);
    res.json({
      categories: Array.isArray(catRes.data) ? catRes.data : [],
      streams: Array.isArray(streamsRes.data) ? streamsRes.data : []
    });
  } catch (err) {
    console.error('Channels fetch error:', err.message);
    res.status(502).json({ error: 'تعذر جلب قائمة القنوات.' });
  }
});

// 4. Movies & Categories
app.get('/api/movies/categories', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  if (!serverUrl || !username || !password) return res.status(400).json({ error: 'Missing credentials.' });

  try {
    const url = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}&action=get_vod_categories`;
    const response = await axios.get(url, { timeout: PROVIDER_TIMEOUT });
    res.json({ categories: Array.isArray(response.data) ? response.data : [] });
  } catch (err) {
    console.error('Movie categories error:', err.message);
    res.status(502).json({ error: 'تعذر جلب تصنيفات الأفلام.' });
  }
});

app.get('/api/movies', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  if (!serverUrl || !username || !password) return res.status(400).json({ error: 'Missing credentials.' });

  try {
    const url = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}&action=get_vod_streams`;
    const response = await axios.get(url, { timeout: PROVIDER_TIMEOUT });
    res.json({ movies: Array.isArray(response.data) ? response.data : [] });
  } catch (err) {
    console.error('Movies fetch error:', err.message);
    res.status(502).json({ error: 'تعذر جلب الأفلام.' });
  }
});

// 5. Series, Categories & Episodes
app.get('/api/series/categories', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  if (!serverUrl || !username || !password) return res.status(400).json({ error: 'Missing credentials.' });

  try {
    const url = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}&action=get_series_categories`;
    const response = await axios.get(url, { timeout: PROVIDER_TIMEOUT });
    res.json({ categories: Array.isArray(response.data) ? response.data : [] });
  } catch (err) {
    console.error('Series categories error:', err.message);
    res.status(502).json({ error: 'تعذر جلب تصنيفات المسلسلات.' });
  }
});

app.get('/api/series', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  if (!serverUrl || !username || !password) return res.status(400).json({ error: 'Missing credentials.' });

  try {
    const url = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}&action=get_series`;
    const response = await axios.get(url, { timeout: PROVIDER_TIMEOUT });
    res.json({ series: Array.isArray(response.data) ? response.data : [] });
  } catch (err) {
    console.error('Series fetch error:', err.message);
    res.status(502).json({ error: 'تعذر جلب المسلسلات.' });
  }
});

app.get('/api/series/:seriesId/info', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  const { seriesId } = req.params;
  if (!serverUrl || !username || !password) return res.status(400).json({ error: 'Missing credentials.' });

  try {
    const url = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}&action=get_series_info&series_id=${encodeURIComponent(seriesId)}`;
    const response = await axios.get(url, { timeout: PROVIDER_TIMEOUT });
    res.json(response.data || {});
  } catch (err) {
    console.error('Series info error:', err.message);
    res.status(502).json({ error: 'تعذر جلب حلقات المسلسل.' });
  }
});

// 6. EPG
app.get('/api/epg/:id', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  if (!serverUrl || !username || !password) return res.status(400).json({ error: 'Missing credentials.' });

  try {
    const url = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}&action=get_short_epg&stream_id=${encodeURIComponent(req.params.id)}&limit=2`;
    const response = await axios.get(url, { timeout: 6000 });
    const listings = response.data && Array.isArray(response.data.epg_listings)
      ? response.data.epg_listings.map(item => ({
          title: decodeBase64(item.title),
          description: decodeBase64(item.description),
          start: item.start,
          end: item.end
        }))
      : [];
    res.json({ listings });
  } catch {
    res.json({ listings: [] });
  }
});

// 7. Stream & Segment Proxy
app.get('/api/stream/:id', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  const streamId = req.params.id;
  if (!serverUrl || !username || !password || !streamId) return res.status(400).send('Missing stream parameters.');

  const targetUrl = `${serverUrl}/live/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${encodeURIComponent(streamId)}.m3u8`;

  try {
    const response = await axios.get(targetUrl, {
      timeout: PROVIDER_TIMEOUT,
      responseType: 'text',
      headers: { 'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18' },
      maxRedirects: 5
    });

    const finalUrl = response.request?.res?.responseUrl || targetUrl;
    const baseUrl = new URL(finalUrl);

    const rewritten = response.data
      .split(/\r?\n/)
      .map(line => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) {
          return line.replace(/URI="([^"]+)"/g, (_, uri) => {
            const absUri = new URL(uri, baseUrl).href;
            return `URI="/api/segment?url=${encodeURIComponent(absUri)}"`;
          });
        }
        return `/api/segment?url=${encodeURIComponent(new URL(trimmed, baseUrl).href)}`;
      })
      .join('\n');

    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.send(rewritten);
  } catch (err) {
    console.error('Stream proxy error:', err.message);
    res.status(502).send('Failed to load stream playlist.');
  }
});

app.get('/api/segment', async (req, res) => {
  const targetUrl = req.query.url;
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return res.status(400).send('Invalid segment URL.');

  try {
    const response = await axios({
      method: 'GET',
      url: targetUrl,
      responseType: 'stream',
      timeout: PROVIDER_TIMEOUT,
      headers: { 'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18' },
      maxRedirects: 5
    });
    res.setHeader('Content-Type', response.headers['content-type'] || 'video/mp2t');
    res.setHeader('Cache-Control', 'public, max-age=10');
    response.data.pipe(res);
  } catch (err) {
    console.error('Segment proxy error:', err.message);
    res.status(502).send('Failed to load video segment.');
  }
});

app.get('/app', (req, res) => res.sendFile(path.join(__dirname, 'public', 'app.html')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => {
  console.log(`Branded IPTV Web Player running on http://localhost:${PORT}`);
});
