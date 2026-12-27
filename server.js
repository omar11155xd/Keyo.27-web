require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const PROVIDER_TIMEOUT = Number(process.env.PROVIDER_TIMEOUT) || 12000;

app.use(cors({ origin: process.env.ALLOWED_ORIGIN || '*' }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Rate limiting: protect proxy bandwidth and prevent abuse
const apiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please slow down.' }
});

const streamLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 600, // Higher limit for video segments
  standardHeaders: true,
  legacyHeaders: false
});

app.use('/api/login', apiLimiter);
app.use('/api/channels', apiLimiter);
app.use('/api/epg', apiLimiter);
app.use('/api/stream', streamLimiter);
app.use('/api/segment', streamLimiter);

// Normalize provider server URL (remove trailing slashes)
function normalizeServerUrl(rawUrl) {
  if (!rawUrl) return '';
  let url = rawUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(url)) {
    url = 'http://' + url;
  }
  return url;
}

// Helper: Decode base64 safely for Xtream EPG titles/descriptions
function decodeBase64(str) {
  if (!str) return '';
  try {
    return Buffer.from(str, 'base64').toString('utf8');
  } catch {
    return str;
  }
}

// 1. Public Branding Config
app.get('/api/brand', (req, res) => {
  try {
    const brandPath = path.join(__dirname, 'config', 'brand.json');
    const brandData = JSON.parse(fs.readFileSync(brandPath, 'utf8'));
    res.json(brandData);
  } catch (err) {
    console.error('Failed to read brand.json:', err.message);
    res.status(500).json({ error: 'Failed to load branding configuration.' });
  }
});

// 2. Login / Verify Subscription (Xtream Codes player_api.php)
app.post('/api/login', async (req, res) => {
  const { serverUrl, username, password } = req.body || {};

  if (!serverUrl || !username || !password) {
    return res.status(400).json({
      success: false,
      message: 'يرجى إدخال رابط السيرفر واسم المستخدم وكلمة المرور.'
    });
  }

  const base = normalizeServerUrl(serverUrl);
  // NOTE: If a provider uses a custom API path instead of player_api.php, update it here.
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

    const userInfo = data.user_info;
    // exp_date is typically a Unix timestamp in seconds (or null/empty if unlimited)
    const expDate = userInfo.exp_date && !isNaN(Number(userInfo.exp_date))
      ? Number(userInfo.exp_date)
      : null;

    res.json({
      success: true,
      userInfo: {
        username: userInfo.username,
        status: userInfo.status,
        exp_date: expDate,
        active_cons: userInfo.active_cons,
        max_connections: userInfo.max_connections,
        is_trial: userInfo.is_trial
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

// 3. Get Live Channels & Categories
// Uses POST or GET with headers/query to avoid logging passwords in URLs where possible
app.get('/api/channels', async (req, res) => {
  const serverUrl = normalizeServerUrl(req.headers['x-server-url'] || req.query.serverUrl);
  const username = req.headers['x-username'] || req.query.username;
  const password = req.headers['x-password'] || req.query.password;

  if (!serverUrl || !username || !password) {
    return res.status(400).json({ error: 'Missing subscription credentials.' });
  }

  try {
    const baseApi = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;

    const [catRes, streamsRes] = await Promise.all([
      axios.get(`${baseApi}&action=get_live_categories`, { timeout: PROVIDER_TIMEOUT }),
      axios.get(`${baseApi}&action=get_live_streams`, { timeout: PROVIDER_TIMEOUT })
    ]);

    const categories = Array.isArray(catRes.data) ? catRes.data : [];
    const streams = Array.isArray(streamsRes.data) ? streamsRes.data : [];

    res.json({ categories, streams });
  } catch (err) {
    console.error('Channels fetch error:', err.message);
    res.status(502).json({ error: 'تعذر جلب قائمة القنوات من المزود.' });
  }
});

// 4. Get Short EPG (Program Guide) for a Channel
app.get('/api/epg/:id', async (req, res) => {
  const serverUrl = normalizeServerUrl(req.headers['x-server-url'] || req.query.serverUrl);
  const username = req.headers['x-username'] || req.query.username;
  const password = req.headers['x-password'] || req.query.password;
  const streamId = req.params.id;

  if (!serverUrl || !username || !password) {
    return res.status(400).json({ error: 'Missing subscription credentials.' });
  }

  try {
    const epgUrl = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}&action=get_short_epg&stream_id=${encodeURIComponent(streamId)}&limit=2`;
    const response = await axios.get(epgUrl, { timeout: 6000 });
    const listings = response.data && Array.isArray(response.data.epg_listings)
      ? response.data.epg_listings.map(item => ({
          title: decodeBase64(item.title),
          description: decodeBase64(item.description),
          start: item.start,
          end: item.end
        }))
      : [];

    res.json({ listings });
  } catch (err) {
    // Fail quietly if provider doesn't support EPG
    res.json({ listings: [] });
  }
});

// 5. Stream Proxy (.m3u8 Playlist with URL Rewriting)
app.get('/api/stream/:id', async (req, res) => {
  const serverUrl = normalizeServerUrl(req.query.serverUrl);
  const username = req.query.username;
  const password = req.query.password;
  const streamId = req.params.id;

  if (!serverUrl || !username || !password || !streamId) {
    return res.status(400).send('Missing stream parameters.');
  }

  // Standard Xtream Codes HLS live stream URL
  // NOTE: If your provider uses a different extension or path, adjust here.
  const targetUrl = `${serverUrl}/live/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${encodeURIComponent(streamId)}.m3u8`;

  try {
    const response = await axios.get(targetUrl, {
      timeout: PROVIDER_TIMEOUT,
      responseType: 'text',
      headers: {
        'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18'
      },
      maxRedirects: 5
    });

    const finalUrl = response.request?.res?.responseUrl || targetUrl;
    const baseUrl = new URL(finalUrl);
    const playlistText = response.data;

    // Rewrite every segment/sub-playlist line so it passes through /api/segment
    const rewritten = playlistText
      .split(/\r?\n/)
      .map(line => {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) {
          // Rewrite URI="..." inside #EXT-X-KEY or #EXT-X-MAP if present
          return line.replace(/URI="([^"]+)"/g, (match, uri) => {
            const absUri = new URL(uri, baseUrl).href;
            return `URI="/api/segment?url=${encodeURIComponent(absUri)}"`;
          });
        }
        const absSegmentUrl = new URL(trimmed, baseUrl).href;
        return `/api/segment?url=${encodeURIComponent(absSegmentUrl)}`;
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

// 6. Segment Proxy (.ts, .m4s, or nested .m3u8 files)
app.get('/api/segment', async (req, res) => {
  const targetUrl = req.query.url;
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
    return res.status(400).send('Invalid segment URL.');
  }

  try {
    const response = await axios({
      method: 'GET',
      url: targetUrl,
      responseType: 'stream',
      timeout: PROVIDER_TIMEOUT,
      headers: {
        'User-Agent': 'VLC/3.0.18 LibVLC/3.0.18'
      },
      maxRedirects: 5
    });

    const contentType = response.headers['content-type'] || 'video/mp2t';
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=10');

    response.data.pipe(res);
  } catch (err) {
    console.error('Segment proxy error:', err.message);
    res.status(502).send('Failed to load video segment.');
  }
});

// Serve main app page
app.get('/app', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'app.html'));
});

// Fallback to login page
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Branded IPTV Web Player running on http://localhost:${PORT}`);
});
