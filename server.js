require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const PROVIDER_TIMEOUT = Number(process.env.PROVIDER_TIMEOUT) || 20000;

app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false
  })
);

const allowedOrigins = (process.env.ALLOWED_ORIGIN || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, cb) {
      if (!origin || !allowedOrigins.length || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        return cb(null, true);
      }
      return cb(new Error('Origin not allowed by CORS'));
    }
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(
  express.static(path.join(__dirname, 'public'), {
    maxAge: '1h',
    setHeaders(res, filePath) {
      if (filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
    }
  })
);

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 180,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator(req) {
    const u = String(req.headers['x-username'] || req.body?.username || 'anon');
    return `${req.ip}:${u}`;
  }
});

const streamLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 1800,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator(req) {
    const u = String(req.headers['x-username'] || req.query?.username || 'anon');
    return `${req.ip}:${u}`;
  }
});

app.use('/api/login', apiLimiter);
app.use('/api/categories', apiLimiter);
app.use('/api/channels', apiLimiter);
app.use('/api/movies', apiLimiter);
app.use('/api/series', apiLimiter);
app.use('/api/epg', apiLimiter);
app.use('/api/stream', streamLimiter);
app.use('/api/segment', streamLimiter);
app.use('/api/vod', streamLimiter);

function normalizeServerUrl(rawUrl) {
  if (!rawUrl) return '';
  let url = String(rawUrl).trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(url)) {
    url = 'http://' + url;
  }
  return url;
}

function isSafeHttpUrl(raw) {
  try {
    const parsed = new URL(raw);
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function getCreds(req) {
  const serverUrl = normalizeServerUrl(req.headers['x-server-url'] || req.query.serverUrl);
  const username = String(req.headers['x-username'] || req.query.username || '').trim();
  const password = String(req.headers['x-password'] || req.query.password || '').trim();
  return { serverUrl, username, password };
}

function decodeBase64(str) {
  if (!str) return '';
  try {
    return Buffer.from(String(str), 'base64').toString('utf8');
  } catch {
    return String(str);
  }
}

function providerHeaders(req, includeRange = false) {
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Accept: '*/*',
    Connection: 'keep-alive'
  };
  if (includeRange && req.headers.range) {
    headers.Range = req.headers.range;
  }
  return headers;
}

function readBrandConfig() {
  const brandPath = path.join(__dirname, 'config', 'brand.json');
  return JSON.parse(fs.readFileSync(brandPath, 'utf8'));
}

function parseM3uText(text) {
  const lines = String(text || '').split(/\r?\n/);
  const streams = [];
  const catMap = new Map();
  let current = null;
  let index = 1;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF:')) {
      const groupMatch = line.match(/group-title="([^"]*)"/i);
      const logoMatch = line.match(/tvg-logo="([^"]*)"/i);
      const commaIdx = line.lastIndexOf(',');
      const name = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : `Channel ${index}`;
      const groupName = (groupMatch && groupMatch[1].trim()) || 'General';
      const catId = `m3u_${Buffer.from(groupName).toString('base64').slice(0, 16)}`;
      if (!catMap.has(catId)) {
        catMap.set(catId, { category_id: catId, category_name: groupName });
      }
      current = {
        stream_id: `m3u_${index++}`,
        name,
        stream_icon: (logoMatch && logoMatch[1].trim()) || '',
        category_id: catId,
        direct_url: ''
      };
    } else if (!line.startsWith('#') && current) {
      current.direct_url = line;
      streams.push(current);
      current = null;
    }
  }

  return {
    categories: Array.from(catMap.values()),
    streams
  };
}

// Brand config
app.get('/api/brand', (req, res) => {
  try {
    const brand = readBrandConfig();
    res.json(brand);
  } catch (err) {
    console.error('Brand read error:', err.message);
    res.status(500).json({ error: 'Failed to load branding configuration.' });
  }
});

// Login & verify subscription
app.post('/api/login', async (req, res) => {
  const body = req.body || {};
  const mode = body.mode === 'm3u' ? 'm3u' : 'xtream';
  const serverUrl = normalizeServerUrl(body.serverUrl);
  const username = String(body.username || '').trim();
  const password = String(body.password || '').trim();

  if (!serverUrl || !isSafeHttpUrl(serverUrl)) {
    return res.status(400).json({
      success: false,
      message: 'رابط السيرفر غير صالح.',
      messageEn: 'Invalid server URL.'
    });
  }

  if (mode === 'm3u') {
    try {
      const resp = await axios.get(serverUrl, {
        timeout: PROVIDER_TIMEOUT,
        responseType: 'text',
        headers: providerHeaders(req, false),
        maxRedirects: 5
      });
      if (!String(resp.data || '').includes('#EXTM3U')) {
        return res.status(400).json({
          success: false,
          message: 'الرابط لا يبدو كقائمة M3U صالحة.',
          messageEn: 'URL does not appear to be a valid M3U playlist.'
        });
      }
      return res.json({
        success: true,
        mode: 'm3u',
        userInfo: {
          username: username || 'M3U User',
          status: 'Active',
          exp_date: null,
          active_cons: null,
          max_connections: null,
          is_trial: '0'
        }
      });
    } catch (err) {
      console.error('M3U login error:', err.message);
      return res.status(502).json({
        success: false,
        message: 'تعذر الوصول إلى رابط M3U.',
        messageEn: 'Unable to reach M3U playlist URL.'
      });
    }
  }

  if (!username || !password) {
    return res.status(400).json({
      success: false,
      message: 'يرجى إدخال اسم المستخدم وكلمة المرور.',
      messageEn: 'Username and password are required.'
    });
  }

  const apiUrl = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;

  try {
    const resp = await axios.get(apiUrl, {
      timeout: PROVIDER_TIMEOUT,
      headers: providerHeaders(req, false),
      maxRedirects: 5
    });
    const data = resp.data;
    if (!data || !data.user_info || Number(data.user_info.auth) !== 1) {
      return res.status(401).json({
        success: false,
        message: 'بيانات الاشتراك غير صحيحة أو الحساب غير مفعل.',
        messageEn: 'Invalid subscription credentials or inactive account.'
      });
    }

    const u = data.user_info;
    return res.json({
      success: true,
      mode: 'xtream',
      userInfo: {
        username: u.username,
        status: u.status || 'Active',
        exp_date: u.exp_date && !Number.isNaN(Number(u.exp_date)) ? Number(u.exp_date) : null,
        active_cons: u.active_cons ?? null,
        max_connections: u.max_connections ?? null,
        is_trial: String(u.is_trial ?? '0')
      }
    });
  } catch (err) {
    console.error('Xtream login error:', err.message);
    return res.status(502).json({
      success: false,
      message: 'تعذر الاتصال بسيرفر المزود. تحقق من الرابط وحاول مرة أخرى.',
      messageEn: 'Could not reach provider server. Check the URL and try again.'
    });
  }
});

// Unified categories endpoint
app.get('/api/categories', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  const type = String(req.query.type || 'live');
  if (!serverUrl || !isSafeHttpUrl(serverUrl)) {
    return res.status(400).json({ error: 'Invalid credentials.' });
  }

  const actionMap = {
    live: 'get_live_categories',
    movies: 'get_vod_categories',
    series: 'get_series_categories'
  };
  const action = actionMap[type] || 'get_live_categories';

  try {
    const apiUrl = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}&action=${action}`;
    const resp = await axios.get(apiUrl, { timeout: PROVIDER_TIMEOUT, headers: providerHeaders(req, false) });
    res.json({ categories: Array.isArray(resp.data) ? resp.data : [] });
  } catch (err) {
    console.error('Categories error:', err.message);
    res.status(502).json({ error: 'Failed to load categories.' });
  }
});

// Live channels
app.get('/api/channels', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  const mode = req.query.mode === 'm3u' ? 'm3u' : 'xtream';
  if (!serverUrl || !isSafeHttpUrl(serverUrl)) {
    return res.status(400).json({ error: 'Invalid credentials.' });
  }

  try {
    if (mode === 'm3u') {
      const resp = await axios.get(serverUrl, {
        timeout: PROVIDER_TIMEOUT,
        responseType: 'text',
        headers: providerHeaders(req, false)
      });
      const parsed = parseM3uText(resp.data);
      return res.json(parsed);
    }

    const baseApi = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
    const [catResp, streamsResp] = await Promise.all([
      axios.get(`${baseApi}&action=get_live_categories`, { timeout: PROVIDER_TIMEOUT, headers: providerHeaders(req, false) }),
      axios.get(`${baseApi}&action=get_live_streams`, { timeout: PROVIDER_TIMEOUT, headers: providerHeaders(req, false) })
    ]);

    return res.json({
      categories: Array.isArray(catResp.data) ? catResp.data : [],
      streams: Array.isArray(streamsResp.data) ? streamsResp.data : []
    });
  } catch (err) {
    console.error('Channels error:', err.message);
    return res.status(502).json({ error: 'Failed to load channels.' });
  }
});

// Movies
app.get('/api/movies', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  if (!serverUrl || !username || !password || !isSafeHttpUrl(serverUrl)) {
    return res.status(400).json({ error: 'Invalid credentials.' });
  }

  try {
    const baseApi = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
    const [catResp, vodResp] = await Promise.all([
      axios.get(`${baseApi}&action=get_vod_categories`, { timeout: PROVIDER_TIMEOUT, headers: providerHeaders(req, false) }),
      axios.get(`${baseApi}&action=get_vod_streams`, { timeout: PROVIDER_TIMEOUT, headers: providerHeaders(req, false) })
    ]);
    res.json({
      categories: Array.isArray(catResp.data) ? catResp.data : [],
      movies: Array.isArray(vodResp.data) ? vodResp.data : []
    });
  } catch (err) {
    console.error('Movies error:', err.message);
    res.status(502).json({ error: 'Failed to load movies.' });
  }
});

// Series list
app.get('/api/series', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  if (!serverUrl || !username || !password || !isSafeHttpUrl(serverUrl)) {
    return res.status(400).json({ error: 'Invalid credentials.' });
  }

  try {
    const baseApi = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
    const [catResp, serResp] = await Promise.all([
      axios.get(`${baseApi}&action=get_series_categories`, { timeout: PROVIDER_TIMEOUT, headers: providerHeaders(req, false) }),
      axios.get(`${baseApi}&action=get_series`, { timeout: PROVIDER_TIMEOUT, headers: providerHeaders(req, false) })
    ]);
    res.json({
      categories: Array.isArray(catResp.data) ? catResp.data : [],
      series: Array.isArray(serResp.data) ? serResp.data : []
    });
  } catch (err) {
    console.error('Series error:', err.message);
    res.status(502).json({ error: 'Failed to load series.' });
  }
});

// Series info (seasons & episodes)
app.get('/api/series/:id', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  const seriesId = req.params.id;
  if (!serverUrl || !username || !password || !seriesId || !isSafeHttpUrl(serverUrl)) {
    return res.status(400).json({ error: 'Invalid series parameters.' });
  }

  try {
    const url = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}&action=get_series_info&series_id=${encodeURIComponent(seriesId)}`;
    const resp = await axios.get(url, { timeout: PROVIDER_TIMEOUT, headers: providerHeaders(req, false) });
    res.json(resp.data || {});
  } catch (err) {
    console.error('Series info error:', err.message);
    res.status(502).json({ error: 'Failed to load series details.' });
  }
});

// EPG
app.get('/api/epg/:id', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  const streamId = req.params.id;
  if (!serverUrl || !username || !password || !streamId || !isSafeHttpUrl(serverUrl)) {
    return res.json({ listings: [] });
  }

  try {
    const url = `${serverUrl}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}&action=get_short_epg&stream_id=${encodeURIComponent(streamId)}&limit=4`;
    const resp = await axios.get(url, { timeout: 8000, headers: providerHeaders(req, false) });
    const listings = Array.isArray(resp.data?.epg_listings)
      ? resp.data.epg_listings.map((item) => ({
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

function rewritePlaylist(playlistText, baseUrl) {
  return String(playlistText || '')
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return '';
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_, uri) => {
          const abs = new URL(uri, baseUrl).href;
          return `URI="/api/segment?url=${encodeURIComponent(abs)}"`;
        });
      }
      const abs = new URL(trimmed, baseUrl).href;
      return `/api/segment?url=${encodeURIComponent(abs)}`;
    })
    .join('\n');
}

// Live HLS proxy
app.get('/api/stream/:id', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  const streamId = String(req.params.id || '').trim();
  const directUrl = req.query.direct ? decodeBase64(String(req.query.direct)) : '';

  const targetUrl = directUrl && isSafeHttpUrl(directUrl)
    ? directUrl
    : `${serverUrl}/live/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${encodeURIComponent(streamId)}.m3u8`;

  if (!isSafeHttpUrl(targetUrl)) {
    return res.status(400).send('Invalid stream URL.');
  }

  try {
    const resp = await axios.get(targetUrl, {
      timeout: PROVIDER_TIMEOUT,
      responseType: 'text',
      headers: providerHeaders(req, false),
      maxRedirects: 5
    });

    const finalUrl = resp.request?.res?.responseUrl || targetUrl;
    const baseUrl = new URL(finalUrl);
    const body = rewritePlaylist(resp.data, baseUrl);

    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.send(body);
  } catch (err) {
    console.error('Stream proxy error:', err.message);
    res.status(502).send('Failed to proxy stream playlist.');
  }
});

// Segment / key / nested playlist proxy
app.get('/api/segment', async (req, res) => {
  const targetUrl = String(req.query.url || '');
  if (!targetUrl || !isSafeHttpUrl(targetUrl)) {
    return res.status(400).send('Invalid segment URL.');
  }

  try {
    const isM3u8 = /\.m3u8(\?|$)/i.test(targetUrl);
    const resp = await axios({
      method: 'GET',
      url: targetUrl,
      responseType: isM3u8 ? 'text' : 'stream',
      timeout: PROVIDER_TIMEOUT,
      headers: providerHeaders(req, !isM3u8),
      maxRedirects: 5,
      validateStatus: (s) => s >= 200 && s < 400
    });

    if (isM3u8) {
      const finalUrl = resp.request?.res?.responseUrl || targetUrl;
      const body = rewritePlaylist(resp.data, new URL(finalUrl));
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Access-Control-Allow-Origin', '*');
      return res.send(body);
    }

    res.status(resp.status);
    ['content-type', 'content-length', 'accept-ranges', 'content-range'].forEach((h) => {
      if (resp.headers[h]) res.setHeader(h, resp.headers[h]);
    });
    if (!resp.headers['content-type']) {
      res.setHeader('Content-Type', 'video/mp2t');
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Access-Control-Allow-Origin', '*');

    req.on('close', () => {
      if (resp.data && typeof resp.data.destroy === 'function') resp.data.destroy();
    });

    resp.data.pipe(res);
  } catch (err) {
    console.error('Segment proxy error:', err.message);
    if (!res.headersSent) res.status(502).send('Failed to load segment.');
  }
});

// VOD proxy (movies & series episodes with Range support)
app.get('/api/vod', async (req, res) => {
  const { serverUrl, username, password } = getCreds(req);
  const type = req.query.type === 'series' ? 'series' : 'movie';
  const id = String(req.query.id || '').trim();
  const ext = String(req.query.ext || 'mp4').replace(/[^a-zA-Z0-9]/g, '') || 'mp4';

  if (!serverUrl || !username || !password || !id || !isSafeHttpUrl(serverUrl)) {
    return res.status(400).send('Invalid VOD parameters.');
  }

  const targetUrl = `${serverUrl}/${type}/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${encodeURIComponent(id)}.${ext}`;

  try {
    const resp = await axios({
      method: 'GET',
      url: targetUrl,
      responseType: 'stream',
      timeout: PROVIDER_TIMEOUT,
      headers: providerHeaders(req, true),
      maxRedirects: 5,
      validateStatus: (s) => s >= 200 && s < 400
    });

    res.status(resp.status);
    ['content-type', 'content-length', 'accept-ranges', 'content-range'].forEach((h) => {
      if (resp.headers[h]) res.setHeader(h, resp.headers[h]);
    });
    if (!resp.headers['content-type']) {
      res.setHeader('Content-Type', ext === 'webm' ? 'video/webm' : 'video/mp4');
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Access-Control-Allow-Origin', '*');

    req.on('close', () => {
      if (resp.data && typeof resp.data.destroy === 'function') resp.data.destroy();
    });

    resp.data.pipe(res);
  } catch (err) {
    console.error('VOD proxy error:', err.message);
    if (!res.headersSent) res.status(502).send('Failed to load VOD stream.');
  }
});

// Page routes
app.get('/app', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'app.html'));
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Branded IPTV Web Player running on port ${PORT}`);
});
