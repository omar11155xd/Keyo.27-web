const I18N = {
  ar: {
    loginTitle: 'تسجيل الدخول بالاشتراك',
    loginSubtitle: 'أدخل بيانات اشتراكك للمشاهدة مباشرة عبر المتصفح',
    subNameLabel: 'اسم الاشتراك (اختياري لتمييزه)',
    serverUrlLabel: 'رابط السيرفر (Server URL)',
    usernameLabel: 'اسم المستخدم',
    passwordLabel: 'كلمة المرور',
    rememberMe: 'حفظ هذا الاشتراك على جهازي (تذكرني)',
    loginBtn: 'دخول واختبار الاتصال',
    savedSubsTitle: 'الاشتراكات المحفوظة على هذا الجهاز',
    searchPlaceholder: 'ابحث عن قناة...',
    switchSub: 'تبديل الاشتراك',
    logout: 'تسجيل الخروج',
    watchNow: '▶ شاهد الآن',
    loadingChannels: 'جاري تحميل القنوات...',
    continueWatching: 'متابعة المشاهدة',
    favorites: 'المفضلة',
    allCategories: 'الكل',
    channelList: 'القنوات',
    expiredTitle: 'انتهى اشتراكك',
    expiredDesc: 'انتهت صلاحية اشتراكك. تواصل معنا لتجديده فوراً والاستمرار في المشاهدة.',
    langBtn: 'English',
    expiryDays: 'تاريخ الانتهاء',
    daysLeft: 'الأيام المتبقية'
  },
  en: {
    loginTitle: 'Subscription Login',
    loginSubtitle: 'Enter your IPTV subscription details to watch in your browser',
    subNameLabel: 'Subscription Name (e.g. Home)',
    serverUrlLabel: 'Server URL',
    usernameLabel: 'Username',
    passwordLabel: 'Password',
    rememberMe: 'Save this subscription on my device (Remember me)',
    loginBtn: 'Test Connection & Login',
    savedSubsTitle: 'Saved Subscriptions on This Device',
    searchPlaceholder: 'Search channels...',
    switchSub: 'Switch Subscription',
    logout: 'Logout',
    watchNow: '▶ Watch Now',
    loadingChannels: 'Loading channels...',
    continueWatching: 'Continue Watching',
    favorites: 'Favorites',
    allCategories: 'All',
    channelList: 'Channels',
    expiredTitle: 'Subscription Expired',
    expiredDesc: 'Your subscription has expired. Contact us to renew immediately and keep watching.',
    langBtn: 'العربية',
    expiryDays: 'Expiry Date',
    daysLeft: 'Days Left'
  }
};

let brandConfig = null;
let currentLang = localStorage.getItem('iptv_lang') || 'ar';
let currentSub = null;
let allCategories = [];
let allChannels = [];
let filteredChannels = [];
let activeCategory = 'all';
let hlsInstance = null;
let currentPlayingIndex = -1;

// LocalStorage Keys
const KEYS = {
  SAVED_SUBS: 'iptv_saved_subs',
  ACTIVE_SUB: 'iptv_active_sub',
  FAVORITES: 'iptv_favorites',
  RECENT: 'iptv_recent',
  REMINDER_DISMISSED: 'iptv_reminder_dismissed_date'
};

function getJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function setJson(key, val) {
  localStorage.setItem(key, JSON.stringify(val));
}

// ==================== BRANDING & I18N ====================
async function loadBrand() {
  try {
    const res = await fetch('/api/brand');
    brandConfig = await res.json();
    applyBrand();
  } catch (err) {
    console.error('Could not load brand.json', err);
  }
}

function applyBrand() {
  if (!brandConfig) return;
  const r = document.documentElement;
  if (brandConfig.colors) {
    r.style.setProperty('--primary', brandConfig.colors.primary);
    r.style.setProperty('--secondary', brandConfig.colors.secondary);
    r.style.setProperty('--bg', brandConfig.colors.background);
    r.style.setProperty('--surface', brandConfig.colors.surface);
    r.style.setProperty('--text', brandConfig.colors.text);
  }
  if (brandConfig.fontFamily) r.style.setProperty('--font', brandConfig.fontFamily);

  const siteName = currentLang === 'ar' ? (brandConfig.siteNameAr || brandConfig.siteName) : brandConfig.siteName;
  const tagline = currentLang === 'ar' ? (brandConfig.taglineAr || brandConfig.tagline) : brandConfig.tagline;
  const footerText = currentLang === 'ar' ? (brandConfig.footerTextAr || brandConfig.footerText) : brandConfig.footerText;

  document.title = siteName;
  document.querySelectorAll('.brand-name').forEach(el => el.textContent = siteName);
  document.querySelectorAll('.brand-tagline').forEach(el => el.textContent = tagline);
  document.querySelectorAll('.brand-footer-text').forEach(el => el.textContent = footerText);
  document.querySelectorAll('.brand-logo').forEach(el => el.src = brandConfig.logoPath || '/assets/logo.png');

  const fav = document.getElementById('dynamicFavicon');
  if (fav && brandConfig.faviconPath) fav.href = brandConfig.faviconPath;

  renderContactLinks(document.getElementById('footerContacts'), false);
  renderContactLinks(document.getElementById('fabMenu'), false);
}

function applyLang() {
  document.documentElement.lang = currentLang;
  document.documentElement.dir = currentLang === 'ar' ? 'rtl' : 'ltr';
  const dict = I18N[currentLang];

  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    if (dict[key]) el.textContent = dict[key];
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (dict[key]) el.placeholder = dict[key];
  });

  const langBtn = document.getElementById('langToggle');
  if (langBtn) langBtn.textContent = dict.langBtn;
  applyBrand();
}

// Build Contact Button HTML (with pre-filled WhatsApp message)
function buildContactUrl(item) {
  if (item.type === 'whatsapp') {
    const subName = currentSub?.subName || '';
    const expStr = currentSub?.exp_date ? formatDate(currentSub.exp_date) : '';
    const msg = subName
      ? `السلام عليكم، اسم الاشتراك: ${subName}${expStr ? `، ينتهي في ${expStr}` : ''}. أبغى أجدد اشتراكي.`
      : 'مرحباً، أبغى أجدد اشتراكي.';
    const sep = item.url.includes('?') ? '&' : '?';
    return `${item.url}${sep}text=${encodeURIComponent(msg)}`;
  }
  return item.url;
}

function getPlatformIcon(type) {
  const icons = {
    whatsapp: '🟢', telegram: '✈️', instagram: '📸', twitter: '𝕏',
    tiktok: '🎵', snapchat: '👻', phone: '📞', email: '✉️', custom: '🔗'
  };
  return icons[type] || '🔗';
}

function renderContactLinks(container, onlyReminder) {
  if (!container || !brandConfig || !Array.isArray(brandConfig.contacts)) return;
  const list = brandConfig.contacts.filter(c => c.enabled && (!onlyReminder || c.showInReminder));
  container.innerHTML = list.map(c => {
    const label = currentLang === 'ar' ? c.label : (c.labelEn || c.label);
    const href = buildContactUrl(c);
    return `<a href="${href}" target="_blank" rel="noopener noreferrer" class="contact-btn contact-${c.type}">
      <span>${getPlatformIcon(c.type)}</span><span>${label}</span>
    </a>`;
  }).join('');
}

function formatDate(unixSec) {
  if (!unixSec) return '';
  return new Date(unixSec * 1000).toLocaleDateString(currentLang === 'ar' ? 'ar-SA' : 'en-GB');
}

// ==================== LOGIN PAGE ====================
function initLoginPage() {
  renderSavedSubs();
  const form = document.getElementById('loginForm');
  const alertBox = document.getElementById('loginAlert');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const subName = document.getElementById('subName').value.trim();
    const serverUrl = document.getElementById('serverUrl').value.trim();
    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;
    const rememberMe = document.getElementById('rememberMe').checked;

    alertBox.className = 'alert-box hidden';
    const btn = document.getElementById('loginBtn');
    btn.disabled = true;

    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serverUrl, username, password })
      });
      const data = await res.json();

      if (!data.success) {
        alertBox.textContent = data.message || 'فشل تسجيل الدخول.';
        alertBox.className = 'alert-box alert-error';
        btn.disabled = false;
        return;
      }

      const subObj = {
        id: `${serverUrl}_${username}`,
        subName,
        serverUrl,
        username,
        password,
        exp_date: data.userInfo.exp_date,
        status: data.userInfo.status
      };

      sessionStorage.setItem(KEYS.ACTIVE_SUB, JSON.stringify(subObj));
      localStorage.setItem(KEYS.ACTIVE_SUB, JSON.stringify(subObj));

      if (rememberMe) {
        const saved = getJson(KEYS.SAVED_SUBS, []).filter(s => s.id !== subObj.id);
        saved.unshift(subObj);
        setJson(KEYS.SAVED_SUBS, saved);
      }

      alertBox.textContent = currentLang === 'ar' ? 'تم الاتصال بنجاح! جاري الدخول...' : 'Connected! Redirecting...';
      alertBox.className = 'alert-box alert-success';
      setTimeout(() => { window.location.href = '/app'; }, 500);
    } catch {
      alertBox.textContent = currentLang === 'ar' ? 'حدث خطأ في الاتصال بالخادم.' : 'Server connection error.';
      alertBox.className = 'alert-box alert-error';
      btn.disabled = false;
    }
  });
}

function renderSavedSubs() {
  const section = document.getElementById('savedSubsSection');
  const listEl = document.getElementById('savedSubsList');
  const saved = getJson(KEYS.SAVED_SUBS, []);
  if (!saved.length) {
    section.classList.add('hidden');
    return;
  }
  section.classList.remove('hidden');
  listEl.innerHTML = saved.map((s, idx) => `
    <div class="saved-sub-item">
      <div>
        <strong>${s.subName}</strong>
        <div style="font-size: 0.78rem; color: var(--text-muted);">${s.username}</div>
      </div>
      <div style="display:flex; gap:6px;">
        <button class="btn btn-primary" onclick="quickLogin(${idx})">${currentLang === 'ar' ? 'دخول' : 'Open'}</button>
        <button class="btn btn-ghost" onclick="removeSavedSub(${idx})">✕</button>
      </div>
    </div>
  `).join('');
}

window.quickLogin = function(idx) {
  const saved = getJson(KEYS.SAVED_SUBS, []);
  if (!saved[idx]) return;
  localStorage.setItem(KEYS.ACTIVE_SUB, JSON.stringify(saved[idx]));
  window.location.href = '/app';
};

window.removeSavedSub = function(idx) {
  const saved = getJson(KEYS.SAVED_SUBS, []);
  saved.splice(idx, 1);
  setJson(KEYS.SAVED_SUBS, saved);
  renderSavedSubs();
};

// ==================== MAIN APP PAGE ====================
async function initAppPage() {
  currentSub = getJson(KEYS.ACTIVE_SUB, null);
  if (!currentSub) {
    window.location.href = '/';
    return;
  }

  document.getElementById('activeSubBadge').textContent = currentSub.subName;
  setupProfileAndExpiry();
  setupAppEvents();
  await fetchChannels();
}

function setupProfileAndExpiry() {
  const metaEl = document.getElementById('profileMeta');
  const expDate = currentSub.exp_date;

  if (!expDate) {
    metaEl.innerHTML = `<strong>${currentSub.subName}</strong><br>${currentSub.username}`;
    return;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const daysLeft = Math.ceil((expDate - nowSec) / 86400);
  const expStr = formatDate(expDate);

  metaEl.innerHTML = `
    <strong>${currentSub.subName}</strong><br>
    ${I18N[currentLang].expiryDays}: ${expStr}<br>
    ${I18N[currentLang].daysLeft}: ${Math.max(0, daysLeft)}
  `;

  // Expired screen
  if (daysLeft <= 0) {
    const overlay = document.getElementById('expiredOverlay');
    overlay.classList.remove('hidden');
    renderContactLinks(document.getElementById('expiredContacts'), true);
    return;
  }

  // Expiry reminder banner
  const reminderDays = brandConfig?.reminderDays ?? 15;
  const todayStr = new Date().toISOString().slice(0, 10);
  const dismissedDate = localStorage.getItem(KEYS.REMINDER_DISMISSED);

  if (daysLeft <= reminderDays && dismissedDate !== todayStr) {
    const banner = document.getElementById('expiryBanner');
    const textEl = document.getElementById('expiryBannerText');
    banner.className = `expiry-banner ${daysLeft <= 5 ? 'expiry-critical' : 'expiry-warning'}`;
    textEl.textContent = currentLang === 'ar'
      ? `اشتراكك ينتهي بعد ${daysLeft} يوم. جدد الآن عشان ما ينقطع عنك البث.`
      : `Your subscription expires in ${daysLeft} days. Renew now to avoid interruption.`;
    renderContactLinks(document.getElementById('expiryReminderContacts'), true);
  }
}

function setupAppEvents() {
  document.getElementById('profileBtn').addEventListener('click', () => {
    document.getElementById('profileDropdown').classList.toggle('hidden');
  });
  document.getElementById('switchSubBtn').addEventListener('click', () => { window.location.href = '/'; });
  document.getElementById('expiredLogoutBtn').addEventListener('click', () => { window.location.href = '/'; });
  document.getElementById('logoutBtn').addEventListener('click', () => {
    localStorage.removeItem(KEYS.ACTIVE_SUB);
    window.location.href = '/';
  });

  document.getElementById('closeExpiryBanner').addEventListener('click', () => {
    localStorage.setItem(KEYS.REMINDER_DISMISSED, new Date().toISOString().slice(0, 10));
    document.getElementById('expiryBanner').classList.add('hidden');
  });

  document.getElementById('fabBtn').addEventListener('click', () => {
    document.getElementById('fabMenu').classList.toggle('hidden');
  });

  document.getElementById('searchInput').addEventListener('input', () => renderRows());

  // Player controls
  document.getElementById('closePlayerBtn').addEventListener('click', closePlayer);
  document.getElementById('toggleDrawerBtn').addEventListener('click', () => {
    document.getElementById('playerDrawer').classList.toggle('hidden');
  });
  document.getElementById('closeDrawerBtn').addEventListener('click', () => {
    document.getElementById('playerDrawer').classList.add('hidden');
  });
  document.getElementById('pipBtn').addEventListener('click', async () => {
    const v = document.getElementById('videoPlayer');
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else if (v.requestPictureInPicture) await v.requestPictureInPicture();
  });
  document.getElementById('prevChBtn').addEventListener('click', () => switchChannel(-1));
  document.getElementById('nextChBtn').addEventListener('click', () => switchChannel(1));

  // Keyboard Up/Down channel switching when player is open
  document.addEventListener('keydown', (e) => {
    const modal = document.getElementById('playerModal');
    if (modal.classList.contains('hidden')) return;
    if (e.key === 'ArrowUp') switchChannel(-1);
    if (e.key === 'ArrowDown') switchChannel(1);
    if (e.key === 'Escape') closePlayer();
  });
}

async function fetchChannels() {
  try {
    const res = await fetch('/api/channels', {
      headers: {
        'x-server-url': currentSub.serverUrl,
        'x-username': currentSub.username,
        'x-password': currentSub.password
      }
    });
    const data = await res.json();
    allCategories = data.categories || [];
    allChannels = data.streams || [];
    filteredChannels = allChannels;
    renderCategoryPills();
    renderRows();
    updateHero();
  } catch (err) {
    document.getElementById('rowsContainer').innerHTML =
      `<p style="color:#f87171;">${currentLang === 'ar' ? 'تعذر تحميل القنوات.' : 'Failed to load channels.'}</p>`;
  }
}

function updateHero() {
  const recent = getJson(KEYS.RECENT, []);
  if (recent.length) {
    const ch = allChannels.find(c => String(c.stream_id) === String(recent[0]));
    if (ch) {
      document.getElementById('heroLabel').textContent = currentLang === 'ar' ? 'آخر قناة شاهدتها' : 'Last Watched';
      document.getElementById('heroTitle').textContent = ch.name;
      document.getElementById('heroImg').src = ch.stream_icon || brandConfig.logoPath;
      const btn = document.getElementById('heroPlayBtn');
      btn.classList.remove('hidden');
      btn.onclick = () => playChannel(ch.stream_id);
    }
  }
}

function renderCategoryPills() {
  const el = document.getElementById('categoryPills');
  const allBtn = `<button class="pill ${activeCategory === 'all' ? 'active' : ''}" onclick="setCategory('all')">${I18N[currentLang].allCategories}</button>`;
  const catBtns = allCategories.map(c =>
    `<button class="pill ${String(activeCategory) === String(c.category_id) ? 'active' : ''}" onclick="setCategory('${c.category_id}')">${c.category_name}</button>`
  ).join('');
  el.innerHTML = allBtn + catBtns;
}

window.setCategory = function(catId) {
  activeCategory = catId;
  renderCategoryPills();
  renderRows();
};

function renderChannelCard(ch, favSet) {
  const isFav = favSet.has(String(ch.stream_id));
  const icon = ch.stream_icon || (brandConfig?.logoPath || '/assets/logo.png');
  return `
    <div class="channel-card" onclick="playChannel('${ch.stream_id}')">
      <button class="fav-btn ${isFav ? 'active' : ''}" onclick="toggleFav(event, '${ch.stream_id}')">★</button>
      <img src="${icon}" alt="" loading="lazy" onerror="this.src='/assets/logo.png'" />
      <div class="ch-name">${ch.name}</div>
    </div>
  `;
}

function renderRows() {
  const container = document.getElementById('rowsContainer');
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const favs = getJson(KEYS.FAVORITES, []).map(String);
  const favSet = new Set(favs);
  const recent = getJson(KEYS.RECENT, []).map(String);

  filteredChannels = allChannels.filter(ch => {
    const matchCat = activeCategory === 'all' || String(ch.category_id) === String(activeCategory);
    const matchQuery = !q || (ch.name || '').toLowerCase().includes(q);
    return matchCat && matchQuery;
  });

  let html = '';

  // Continue Watching Row
  if (!q && activeCategory === 'all' && recent.length) {
    const recChs = recent.map(id => allChannels.find(c => String(c.stream_id) === id)).filter(Boolean);
    if (recChs.length) {
      html += `<div class="channel-row"><h2>⏱ ${I18N[currentLang].continueWatching}</h2>
        <div class="row-scroller">${recChs.map(c => renderChannelCard(c, favSet)).join('')}</div></div>`;
    }
  }

  // Favorites Row
  if (!q && activeCategory === 'all' && favs.length) {
    const favChs = favs.map(id => allChannels.find(c => String(c.stream_id) === id)).filter(Boolean);
    if (favChs.length) {
      html += `<div class="channel-row"><h2>★ ${I18N[currentLang].favorites}</h2>
        <div class="row-scroller">${favChs.map(c => renderChannelCard(c, favSet)).join('')}</div></div>`;
    }
  }

  // Category Rows
  const catsToShow = activeCategory === 'all'
    ? allCategories
    : allCategories.filter(c => String(c.category_id) === String(activeCategory));

  catsToShow.forEach(cat => {
    const chs = filteredChannels.filter(ch => String(ch.category_id) === String(cat.category_id)).slice(0, 40);
    if (!chs.length) return;
    html += `<div class="channel-row"><h2>${cat.category_name}</h2>
      <div class="row-scroller">${chs.map(c => renderChannelCard(c, favSet)).join('')}</div></div>`;
  });

  container.innerHTML = html || `<p style="color:var(--text-muted);">${currentLang === 'ar' ? 'لا توجد قنوات مطابقة.' : 'No matching channels.'}</p>`;
}

window.toggleFav = function(e, streamId) {
  e.stopPropagation();
  const id = String(streamId);
  let favs = getJson(KEYS.FAVORITES, []).map(String);
  if (favs.includes(id)) favs = favs.filter(x => x !== id);
  else favs.unshift(id);
  setJson(KEYS.FAVORITES, favs);
  renderRows();
};

// ==================== PLAYER ====================
window.playChannel = async function(streamId) {
  const idx = filteredChannels.findIndex(c => String(c.stream_id) === String(streamId));
  const ch = idx >= 0 ? filteredChannels[idx] : allChannels.find(c => String(c.stream_id) === String(streamId));
  if (!ch) return;

  currentPlayingIndex = idx;

  // Save to recent
  let recent = getJson(KEYS.RECENT, []).map(String).filter(x => x !== String(streamId));
  recent.unshift(String(streamId));
  setJson(KEYS.RECENT, recent.slice(0, 15));

  document.getElementById('playerModal').classList.remove('hidden');
  document.getElementById('playerChannelName').textContent = ch.name;
  document.getElementById('playerEpgText').textContent = '';

  renderDrawer();
  fetchEpg(ch.stream_id);

  const video = document.getElementById('videoPlayer');
  const streamUrl = `/api/stream/${encodeURIComponent(ch.stream_id)}?serverUrl=${encodeURIComponent(currentSub.serverUrl)}&username=${encodeURIComponent(currentSub.username)}&password=${encodeURIComponent(currentSub.password)}`;

  if (hlsInstance) {
    hlsInstance.destroy();
    hlsInstance = null;
  }

  const qualitySelect = document.getElementById('qualitySelect');
  qualitySelect.classList.add('hidden');

  if (window.Hls && Hls.isSupported()) {
    hlsInstance = new Hls({ enableWorker: true });
    hlsInstance.loadSource(streamUrl);
    hlsInstance.attachMedia(video);
    hlsInstance.on(Hls.Events.MANIFEST_PARSED, (_, data) => {
      video.play().catch(() => {});
      if (data.levels && data.levels.length > 1) {
        qualitySelect.innerHTML = `<option value="-1">Auto</option>` +
          data.levels.map((l, i) => `<option value="${i}">${l.height || ''}p</option>`).join('');
        qualitySelect.classList.remove('hidden');
        qualitySelect.onchange = () => { hlsInstance.currentLevel = Number(qualitySelect.value); };
      }
    });
  } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = streamUrl;
    video.play().catch(() => {});
  }
};

function switchChannel(delta) {
  if (!filteredChannels.length) return;
  const nextIdx = (currentPlayingIndex + delta + filteredChannels.length) % filteredChannels.length;
  playChannel(filteredChannels[nextIdx].stream_id);
}

function closePlayer() {
  document.getElementById('playerModal').classList.add('hidden');
  document.getElementById('playerDrawer').classList.add('hidden');
  const video = document.getElementById('videoPlayer');
  video.pause();
  video.removeAttribute('src');
  if (hlsInstance) {
    hlsInstance.destroy();
    hlsInstance = null;
  }
  updateHero();
}

function renderDrawer() {
  const list = document.getElementById('drawerList');
  list.innerHTML = filteredChannels.slice(0, 120).map((ch, idx) => `
    <div class="drawer-item ${idx === currentPlayingIndex ? 'active' : ''}" onclick="playChannel('${ch.stream_id}')">
      <img src="${ch.stream_icon || '/assets/logo.png'}" onerror="this.src='/assets/logo.png'" alt="" />
      <span style="font-size:0.88rem;">${ch.name}</span>
    </div>
  `).join('');
}

async function fetchEpg(streamId) {
  try {
    const res = await fetch(`/api/epg/${streamId}`, {
      headers: {
        'x-server-url': currentSub.serverUrl,
        'x-username': currentSub.username,
        'x-password': currentSub.password
      }
    });
    const data = await res.json();
    if (data.listings && data.listings.length) {
      document.getElementById('playerEpgText').textContent = data.listings[0].title || '';
    }
  } catch { /* quiet */ }
}

// ==================== BOOT ====================
document.addEventListener('DOMContentLoaded', async () => {
  await loadBrand();
  applyLang();

  const langBtn = document.getElementById('langToggle');
  if (langBtn) {
    langBtn.addEventListener('click', () => {
      currentLang = currentLang === 'ar' ? 'en' : 'ar';
      localStorage.setItem('iptv_lang', currentLang);
      applyLang();
      if (document.body.dataset.page === 'app') {
        setupProfileAndExpiry();
        renderCategoryPills();
        renderRows();
      } else {
        renderSavedSubs();
      }
    });
  }

  if (document.body.dataset.page === 'login') initLoginPage();
  if (document.body.dataset.page === 'app') initAppPage();
});
