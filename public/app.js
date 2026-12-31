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
    searchPlaceholder: 'ابحث عن قناة أو فيلم أو مسلسل...',
    switchSub: 'تبديل الاشتراك',
    logout: 'تسجيل الخروج',
    watchNow: '▶ شاهد الآن',
    loadingChannels: 'جاري تحميل القنوات...',
    continueWatching: 'متابعة المشاهدة',
    favorites: 'المفضلة',
    allCategories: 'الكل',
    channelList: 'القائمة',
    expiredTitle: 'انتهى اشتراكك',
    expiredDesc: 'انتهت صلاحية اشتراكك. تواصل معنا لتجديده فوراً والاستمرار في المشاهدة.',
    langBtn: 'English',
    expiryDays: 'تاريخ الانتهاء',
    daysLeft: 'الأيام المتبقية',
    navLive: '📺 القنوات والبثوث',
    navGroups: '🗂️ مجموعات القنوات',
    navMovies: '🎬 الأفلام',
    navSeries: '🍿 المسلسلات'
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
    searchPlaceholder: 'Search channels, movies, or series...',
    switchSub: 'Switch Subscription',
    logout: 'Logout',
    watchNow: '▶ Watch Now',
    loadingChannels: 'Loading channels...',
    continueWatching: 'Continue Watching',
    favorites: 'Favorites',
    allCategories: 'All',
    channelList: 'List',
    expiredTitle: 'Subscription Expired',
    expiredDesc: 'Your subscription has expired. Contact us to renew immediately and keep watching.',
    langBtn: 'العربية',
    expiryDays: 'Expiry Date',
    daysLeft: 'Days Left',
    navLive: '📺 Live Channels',
    navGroups: '🗂️ Channel Groups',
    navMovies: '🎬 Movies',
    navSeries: '🍿 Series'
  }
};

let brandConfig = null;
let currentLang = localStorage.getItem('iptv_lang') || 'ar';
let currentSub = null;
let currentSection = 'live';

let allCategories = [];
let allChannels = [];
let filteredChannels = [];
let activeCategory = 'all';

let allMovies = [];
let movieCategories = [];
let allSeries = [];
let seriesCategories = [];
let activeVodCategory = 'all';

let hlsInstance = null;
let currentPlayingIndex = -1;
let activeDirectStreamUrl = '';
let hlsRetryCount = 0;

const KEYS = {
  SAVED_SUBS: 'iptv_saved_subs',
  ACTIVE_SUB: 'iptv_active_sub',
  FAVORITES: 'iptv_favorites',
  RECENT: 'iptv_recent',
  REMINDER_DISMISSED: 'iptv_reminder_dismissed_date',
  VOLUME: 'iptv_volume',
  MUTED: 'iptv_muted'
};

function getJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function setJson(key, val) {
  localStorage.setItem(key, JSON.stringify(val));
}
function authHeaders() {
  return {
    'x-server-url': currentSub.serverUrl,
    'x-username': currentSub.username,
    'x-password': currentSub.password
  };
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

  const navMap = { live: 'navLive', groups: 'navGroups', movies: 'navMovies', series: 'navSeries' };
  document.querySelectorAll('.nav-tab').forEach(btn => {
    const key = navMap[btn.dataset.section];
    if (key && dict[key]) btn.textContent = dict[key];
  });

  const langBtn = document.getElementById('langToggle');
  if (langBtn) langBtn.textContent = dict.langBtn;
  applyBrand();
}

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
    return `<a href="${buildContactUrl(c)}" target="_blank" rel="noopener noreferrer" class="contact-btn contact-${c.type}">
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
        subName, serverUrl, username, password,
        exp_date: data.userInfo.exp_date,
        status: data.userInfo.status
      };

      localStorage.setItem(KEYS.ACTIVE_SUB, JSON.stringify(subObj));
      if (rememberMe) {
        const saved = getJson(KEYS.SAVED_SUBS, []).filter(s => s.id !== subObj.id);
        saved.unshift(subObj);
        setJson(KEYS.SAVED_SUBS, saved);
      }

      alertBox.textContent = currentLang === 'ar' ? 'تم الاتصال بنجاح! جاري الدخول...' : 'Connected! Redirecting...';
      alertBox.className = 'alert-box alert-success';
      setTimeout(() => { window.location.href = '/app'; }, 400);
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
  if (!saved.length) { section.classList.add('hidden'); return; }
  section.classList.remove('hidden');
  listEl.innerHTML = saved.map((s, idx) => `
    <div class="saved-sub-item">
      <div><strong>${s.subName}</strong><div style="font-size:0.78rem;color:var(--text-muted);">${s.username}</div></div>
      <div style="display:flex;gap:6px;">
        <button class="btn btn-primary" onclick="quickLogin(${idx})">${currentLang === 'ar' ? 'دخول' : 'Open'}</button>
        <button class="btn btn-ghost" onclick="removeSavedSub(${idx})">✕</button>
      </div>
    </div>
  `).join('');
}
window.quickLogin = (idx) => {
  const saved = getJson(KEYS.SAVED_SUBS, []);
  if (!saved[idx]) return;
  localStorage.setItem(KEYS.ACTIVE_SUB, JSON.stringify(saved[idx]));
  window.location.href = '/app';
};
window.removeSavedSub = (idx) => {
  const saved = getJson(KEYS.SAVED_SUBS, []);
  saved.splice(idx, 1);
  setJson(KEYS.SAVED_SUBS, saved);
  renderSavedSubs();
};

// ==================== MAIN APP ====================
async function initAppPage() {
  currentSub = getJson(KEYS.ACTIVE_SUB, null);
  if (!currentSub) { window.location.href = '/'; return; }

  document.getElementById('activeSubBadge').textContent = currentSub.subName;
  setupProfileAndExpiry();
  setupAppEvents();
  setupAudioPersistence();
  await fetchChannels();
}

function updateMuteButtonUI(video) {
  const btn = document.getElementById('audioToggleBtn');
  if (!btn || !video) return;
  const isMuted = video.muted || video.volume === 0;
  btn.textContent = isMuted ? '🔇' : '🔊';
  btn.title = isMuted
    ? (currentLang === 'ar' ? 'فك الكتم' : 'Unmute')
    : (currentLang === 'ar' ? 'كتم الصوت' : 'Mute');
}

function ensureAudioControls() {
  const controls = document.querySelector('.player-overlay .player-controls');
  const video = document.getElementById('videoPlayer');
  if (!controls || !video || document.getElementById('audioToggleBtn')) return;

  const btn = document.createElement('button');
  btn.id = 'audioToggleBtn';
  btn.type = 'button';
  btn.className = 'btn btn-ghost';
  btn.onclick = () => {
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    if (!nextMuted && video.volume === 0) video.volume = 0.8;
    localStorage.setItem(KEYS.MUTED, video.muted ? '1' : '0');
    localStorage.setItem(KEYS.VOLUME, String(video.volume));
    video.play().catch(() => {});
    updateMuteButtonUI(video);
  };

  controls.prepend(btn);
  updateMuteButtonUI(video);
}

function setupAudioPersistence() {
  const video = document.getElementById('videoPlayer');
  if (!video) return;
  ensureAudioControls();

  if (video.dataset.audioBound !== '1') {
    video.dataset.audioBound = '1';
    video.removeAttribute('muted');
    video.muted = false;
    applySavedAudioSettings(video);

    video.addEventListener('volumechange', () => {
      const vol = Number.isFinite(video.volume) ? Math.min(1, Math.max(0, video.volume)) : 1;
      localStorage.setItem(KEYS.VOLUME, String(vol));
      localStorage.setItem(KEYS.MUTED, video.muted ? '1' : '0');
      updateMuteButtonUI(video);
    });
  }
}

function applySavedAudioSettings(video) {
  const savedVol = parseFloat(localStorage.getItem(KEYS.VOLUME));
  const savedMuted = localStorage.getItem(KEYS.MUTED);

  if (!Number.isNaN(savedVol) && savedVol >= 0 && savedVol <= 1) {
    video.volume = savedVol;
  } else {
    video.volume = 1;
  }
  video.muted = savedMuted === '1';
  updateMuteButtonUI(video);
}

async function startPlaybackWithSound(video) {
  setupAudioPersistence();
  const userWantedMuted = localStorage.getItem(KEYS.MUTED) === '1';
  if (!userWantedMuted) {
    video.muted = false;
  }
  updateMuteButtonUI(video);

  try {
    await video.play();
  } catch {
    video.muted = true;
    updateMuteButtonUI(video);
    await video.play().catch(() => {});
    showPlayerStatus(
      currentLang === 'ar'
        ? 'بدأ البث مكتوماً بسبب المتصفح — اضغط على الفيديو أو زر 🔇 لرفع الصوت.'
        : 'Started muted by browser — click the video or 🔇 to unmute.'
    );

    const unmuteOnClick = () => {
      if (localStorage.getItem(KEYS.MUTED) !== '1') {
        video.muted = false;
        if (video.volume === 0) video.volume = 0.8;
        localStorage.setItem(KEYS.MUTED, '0');
        updateMuteButtonUI(video);
        video.play().catch(() => {});
      }
      video.removeEventListener('pointerdown', unmuteOnClick);
    };
    video.addEventListener('pointerdown', unmuteOnClick, { once: true });
  }
}

function setupProfileAndExpiry() {
  const metaEl = document.getElementById('profileMeta');
  const expDate = currentSub.exp_date;
  if (!expDate) {
    metaEl.innerHTML = `<strong>${currentSub.subName}</strong><br>${currentSub.username}`;
    return;
  }

  const daysLeft = Math.ceil((expDate - Math.floor(Date.now() / 1000)) / 86400);
  metaEl.innerHTML = `<strong>${currentSub.subName}</strong><br>${I18N[currentLang].expiryDays}: ${formatDate(expDate)}<br>${I18N[currentLang].daysLeft}: ${Math.max(0, daysLeft)}`;

  if (daysLeft <= 0) {
    document.getElementById('expiredOverlay').classList.remove('hidden');
    renderContactLinks(document.getElementById('expiredContacts'), true);
    return;
  }

  const reminderDays = brandConfig?.reminderDays ?? 15;
  const todayStr = new Date().toISOString().slice(0, 10);
  if (daysLeft <= reminderDays && localStorage.getItem(KEYS.REMINDER_DISMISSED) !== todayStr) {
    const banner = document.getElementById('expiryBanner');
    banner.className = `expiry-banner ${daysLeft <= 5 ? 'expiry-critical' : 'expiry-warning'}`;
    document.getElementById('expiryBannerText').textContent = currentLang === 'ar'
      ? `اشتراكك ينتهي بعد ${daysLeft} يوم. جدد الآن عشان ما ينقطع عنك البث.`
      : `Your subscription expires in ${daysLeft} days. Renew now to avoid interruption.`;
    renderContactLinks(document.getElementById('expiryReminderContacts'), true);
  }
}

function setupAppEvents() {
  document.getElementById('profileBtn').addEventListener('click', () => document.getElementById('profileDropdown').classList.toggle('hidden'));
  document.getElementById('switchSubBtn').addEventListener('click', () => window.location.href = '/');
  document.getElementById('expiredLogoutBtn').addEventListener('click', () => window.location.href = '/');
  document.getElementById('logoutBtn').addEventListener('click', () => {
    localStorage.removeItem(KEYS.ACTIVE_SUB);
    window.location.href = '/';
  });
  document.getElementById('closeExpiryBanner').addEventListener('click', () => {
    localStorage.setItem(KEYS.REMINDER_DISMISSED, new Date().toISOString().slice(0, 10));
    document.getElementById('expiryBanner').classList.add('hidden');
  });
  document.getElementById('fabBtn').addEventListener('click', () => document.getElementById('fabMenu').classList.toggle('hidden'));

  document.getElementById('searchInput').addEventListener('input', () => {
    if (currentSection === 'live') renderRows();
    else if (currentSection === 'groups') renderChannelGroups();
    else renderVodGrid();
  });

  document.getElementById('closePlayerBtn').addEventListener('click', closePlayer);
  document.getElementById('toggleDrawerBtn').addEventListener('click', () => document.getElementById('playerDrawer').classList.toggle('hidden'));
  document.getElementById('closeDrawerBtn').addEventListener('click', () => document.getElementById('playerDrawer').classList.add('hidden'));
  document.getElementById('pipBtn').addEventListener('click', async () => {
    const v = document.getElementById('videoPlayer');
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else if (v.requestPictureInPicture) await v.requestPictureInPicture();
  });

  document.addEventListener('keydown', (e) => {
    if (document.getElementById('playerModal').classList.contains('hidden')) return;
    if (currentSection === 'live' && e.key === 'ArrowUp') switchChannel(-1);
    if (currentSection === 'live' && e.key === 'ArrowDown') switchChannel(1);
    if (e.key === 'Escape') closePlayer();
  });
}

// ==================== SECTIONS ====================
window.switchSection = async function(section) {
  currentSection = section;
  activeVodCategory = 'all';
  document.querySelectorAll('.nav-tab').forEach(btn => btn.classList.toggle('active', btn.dataset.section === section));

  const hero = document.getElementById('heroBanner');
  const pills = document.getElementById('categoryPills');
  const container = document.getElementById('rowsContainer');

  if (section === 'live') {
    hero.style.display = 'flex';
    pills.style.display = 'flex';
    renderCategoryPills();
    renderRows();
  } else if (section === 'groups') {
    hero.style.display = 'none';
    pills.style.display = 'none';
    renderChannelGroups();
  } else if (section === 'movies') {
    hero.style.display = 'none';
    pills.style.display = 'flex';
    container.innerHTML = `<p style="color:var(--text-muted);">${currentLang === 'ar' ? 'جاري تحميل الأفلام...' : 'Loading movies...'}</p>`;
    if (!allMovies.length) await fetchMoviesData();
    renderVodCategoryPills(movieCategories);
    renderVodGrid();
  } else if (section === 'series') {
    hero.style.display = 'none';
    pills.style.display = 'flex';
    container.innerHTML = `<p style="color:var(--text-muted);">${currentLang === 'ar' ? 'جاري تحميل المسلسلات...' : 'Loading series...'}</p>`;
    if (!allSeries.length) await fetchSeriesData();
    renderVodCategoryPills(seriesCategories);
    renderVodGrid();
  }
};

// ==================== LIVE CHANNELS & BIG GROUPS ====================
async function fetchChannels() {
  try {
    const res = await fetch('/api/channels', { headers: authHeaders() });
    const data = await res.json();
    allCategories = data.categories || [];
    allChannels = data.streams || [];
    filteredChannels = allChannels;
    renderCategoryPills();
    renderRows();
    updateHero();
  } catch {
    document.getElementById('rowsContainer').innerHTML =
      `<p style="color:#f87171;">${currentLang === 'ar' ? 'تعذر تحميل القنوات.' : 'Failed to load channels.'}</p>`;
  }
}

function getGroupIcon(name) {
  const n = (name || '').toLowerCase();
  if (/sport|رياض|bein|ssc|tod|football|كرة|alwan|thamany/.test(n)) return '⚽';
  if (/news|أخبار|اخبار|cnn|bbc|alarabiya|jazeera|حدث/.test(n)) return '📰';
  if (/kid|طف|أطفال|اطفال|cartoon|كرتون|mbc3|spacetoon/.test(n)) return '🧸';
  if (/movie|film|أفلام|افلام|cinema|سينما|osn|netflix/.test(n)) return '🎬';
  if (/islam|قرآن|قران|إسلام|اسلام|ديني|makkah|madinah/.test(n)) return '🕌';
  if (/doc|وثائقي|national|geo|discovery/.test(n)) return '🌍';
  if (/music|أغاني|اغاني|موسيقى|rotana/.test(n)) return '🎵';
  return '📺';
}

function renderChannelGroups() {
  const container = document.getElementById('rowsContainer');
  const q = document.getElementById('searchInput').value.trim().toLowerCase();

  const cats = allCategories.filter(c => !q || (c.category_name || '').toLowerCase().includes(q));
  if (!cats.length) {
    container.innerHTML = `<p style="color:var(--text-muted);">${currentLang === 'ar' ? 'لا توجد مجموعات مطابقة.' : 'No matching groups.'}</p>`;
    return;
  }

  const cards = cats.map(c => {
    const count = allChannels.filter(ch => String(ch.category_id) === String(c.category_id)).length;
    return `
      <div class="group-card" onclick="openGroup('${c.category_id}')">
        <div class="group-icon">${getGroupIcon(c.category_name)}</div>
        <div>
          <div class="group-title">${c.category_name}</div>
          <div class="group-count">${count} ${currentLang === 'ar' ? 'قناة' : 'channels'}</div>
        </div>
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <div class="channel-row">
      <h2>🗂️ ${currentLang === 'ar' ? 'مجموعات القنوات' : 'Channel Groups'}</h2>
      <div class="groups-grid">${cards}</div>
    </div>
  `;
}

window.openGroup = function(catId) {
  activeCategory = catId;
  switchSection('live');
};

function updateHero() {
  const recent = getJson(KEYS.RECENT, []);
  if (!recent.length) return;
  const ch = allChannels.find(c => String(c.stream_id) === String(recent[0]));
  if (!ch) return;
  document.getElementById('heroLabel').textContent = currentLang === 'ar' ? 'آخر قناة شاهدتها' : 'Last Watched';
  document.getElementById('heroTitle').textContent = ch.name;
  document.getElementById('heroImg').src = ch.stream_icon || brandConfig.logoPath;
  const btn = document.getElementById('heroPlayBtn');
  btn.classList.remove('hidden');
  btn.onclick = () => playChannel(ch.stream_id);
}

function renderCategoryPills() {
  const el = document.getElementById('categoryPills');
  const allBtn = `<button class="pill ${activeCategory === 'all' ? 'active' : ''}" onclick="setCategory('all')">${I18N[currentLang].allCategories}</button>`;
  el.innerHTML = allBtn + allCategories.map(c =>
    `<button class="pill ${String(activeCategory) === String(c.category_id) ? 'active' : ''}" onclick="setCategory('${c.category_id}')">${c.category_name}</button>`
  ).join('');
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
    const matchQ = !q || (ch.name || '').toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  let html = '';
  if (!q && activeCategory === 'all' && recent.length) {
    const recChs = recent.map(id => allChannels.find(c => String(c.stream_id) === id)).filter(Boolean);
    if (recChs.length) html += `<div class="channel-row"><h2>⏱ ${I18N[currentLang].continueWatching}</h2><div class="row-scroller">${recChs.map(c => renderChannelCard(c, favSet)).join('')}</div></div>`;
  }
  if (!q && activeCategory === 'all' && favs.length) {
    const favChs = favs.map(id => allChannels.find(c => String(c.stream_id) === id)).filter(Boolean);
    if (favChs.length) html += `<div class="channel-row"><h2>★ ${I18N[currentLang].favorites}</h2><div class="row-scroller">${favChs.map(c => renderChannelCard(c, favSet)).join('')}</div></div>`;
  }

  const catsToShow = activeCategory === 'all'
    ? allCategories
    : allCategories.filter(c => String(c.category_id) === String(activeCategory));

  catsToShow.forEach(cat => {
    const chs = filteredChannels.filter(ch => String(ch.category_id) === String(cat.category_id)).slice(0, 40);
    if (!chs.length) return;
    html += `<div class="channel-row"><h2>${cat.category_name}</h2><div class="row-scroller">${chs.map(c => renderChannelCard(c, favSet)).join('')}</div></div>`;
  });

  container.innerHTML = html || `<p style="color:var(--text-muted);">${currentLang === 'ar' ? 'لا توجد قنوات مطابقة.' : 'No matching channels.'}</p>`;
}

window.toggleFav = function(e, streamId) {
  e.stopPropagation();
  const id = String(streamId);
  let favs = getJson(KEYS.FAVORITES, []).map(String);
  favs = favs.includes(id) ? favs.filter(x => x !== id) : [id, ...favs];
  setJson(KEYS.FAVORITES, favs);
  renderRows();
};

// ==================== MOVIES & SERIES ====================
async function fetchMoviesData() {
  const [catRes, movRes] = await Promise.all([
    fetch('/api/movies/categories', { headers: authHeaders() }).then(r => r.json()).catch(() => ({})),
    fetch('/api/movies', { headers: authHeaders() }).then(r => r.json()).catch(() => ({}))
  ]);
  movieCategories = catRes.categories || [];
  allMovies = movRes.movies || [];
}

async function fetchSeriesData() {
  const [catRes, serRes] = await Promise.all([
    fetch('/api/series/categories', { headers: authHeaders() }).then(r => r.json()).catch(() => ({})),
    fetch('/api/series', { headers: authHeaders() }).then(r => r.json()).catch(() => ({}))
  ]);
  seriesCategories = catRes.categories || [];
  allSeries = serRes.series || [];
}

function renderVodCategoryPills(categories) {
  const el = document.getElementById('categoryPills');
  const allBtn = `<button class="pill ${activeVodCategory === 'all' ? 'active' : ''}" onclick="setVodCategory('all')">${I18N[currentLang].allCategories}</button>`;
  el.innerHTML = allBtn + (categories || []).map(c =>
    `<button class="pill ${String(activeVodCategory) === String(c.category_id) ? 'active' : ''}" onclick="setVodCategory('${c.category_id}')">${c.category_name}</button>`
  ).join('');
}

window.setVodCategory = function(catId) {
  activeVodCategory = catId;
  renderVodCategoryPills(currentSection === 'movies' ? movieCategories : seriesCategories);
  renderVodGrid();
};

function renderVodCard(item) {
  const id = currentSection === 'movies' ? item.stream_id : item.series_id;
  const ext = item.container_extension || 'mp4';
  const img = item.stream_icon || item.cover || (brandConfig?.logoPath || '/assets/logo.png');
  return `
    <div class="vod-card" onclick="playVod('${id}', '${currentSection}', '${ext}')">
      <img src="${img}" alt="" loading="lazy" onerror="this.src='/assets/logo.png'" />
      <div class="vod-title">${item.name}</div>
    </div>
  `;
}

function renderVodGrid() {
  const container = document.getElementById('rowsContainer');
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const isMovies = currentSection === 'movies';
  const source = isMovies ? allMovies : allSeries;
  const categories = isMovies ? movieCategories : seriesCategories;

  const filtered = source.filter(item => {
    const matchCat = activeVodCategory === 'all' || String(item.category_id) === String(activeVodCategory);
    const matchQ = !q || (item.name || '').toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  if (!filtered.length) {
    container.innerHTML = `<p style="color:var(--text-muted);">${currentLang === 'ar' ? 'لا توجد نتائج مطابقة.' : 'No matching items.'}</p>`;
    return;
  }

  const sectionIcon = isMovies ? '🎬' : '🍿';
  const sectionLabel = isMovies
    ? (currentLang === 'ar' ? 'الأفلام' : 'Movies')
    : (currentLang === 'ar' ? 'المسلسلات' : 'Series');

  // إذا تم اختيار تصنيف محدد أو كان هناك بحث: شبكة واحدة
  if (activeVodCategory !== 'all' || q) {
    const catObj = categories.find(c => String(c.category_id) === String(activeVodCategory));
    const title = catObj ? `${sectionIcon} ${catObj.category_name}` : `${sectionIcon} ${sectionLabel}`;
    container.innerHTML = `
      <div class="channel-row">
        <h2>${title}</h2>
        <div class="vod-grid">${filtered.slice(0, 120).map(renderVodCard).join('')}</div>
      </div>
    `;
    return;
  }

  // في وضع "الكل": تقسيم إلى صفوف حسب التصنيفات
  let html = '';
  categories.forEach(cat => {
    const items = filtered.filter(item => String(item.category_id) === String(cat.category_id)).slice(0, 24);
    if (!items.length) return;
    html += `
      <div class="channel-row">
        <h2>${cat.category_name}</h2>
        <div class="row-scroller">${items.map(renderVodCard).join('')}</div>
      </div>
    `;
  });

  // أي عناصر بدون تصنيف مطابق
  const knownIds = new Set(categories.map(c => String(c.category_id)));
  const uncategorized = filtered.filter(item => !knownIds.has(String(item.category_id))).slice(0, 40);
  if (uncategorized.length) {
    html += `
      <div class="channel-row">
        <h2>${sectionIcon} ${sectionLabel}</h2>
        <div class="row-scroller">${uncategorized.map(renderVodCard).join('')}</div>
      </div>
    `;
  }

  container.innerHTML = html || `
    <div class="channel-row">
      <h2>${sectionIcon} ${sectionLabel}</h2>
      <div class="vod-grid">${filtered.slice(0, 120).map(renderVodCard).join('')}</div>
    </div>
  `;
}

// ==================== PLAYER ====================
function buildVodProxyUrl(type, id, ext) {
  const params = new URLSearchParams({
    type,
    id: String(id),
    ext: ext || 'mp4',
    serverUrl: currentSub.serverUrl,
    username: currentSub.username,
    password: currentSub.password
  });
  return `/api/vod?${params.toString()}`;
}

function showPlayerStatus(msg) {
  const el = document.getElementById('playerEpgText');
  if (el) el.textContent = msg || '';
}

function ensureCopyLinkButton() {
  const controls = document.querySelector('.player-overlay .player-controls');
  if (!controls || document.getElementById('copyStreamBtn')) return;
  const btn = document.createElement('button');
  btn.id = 'copyStreamBtn';
  btn.type = 'button';
  btn.className = 'btn btn-ghost';
  btn.textContent = 'VLC / Link';
  btn.title = 'Copy direct stream URL for VLC';
  btn.onclick = async () => {
    if (!activeDirectStreamUrl) return;
    try {
      await navigator.clipboard.writeText(activeDirectStreamUrl);
      showPlayerStatus(currentLang === 'ar' ? 'تم نسخ رابط البث لـ VLC.' : 'Stream URL copied for VLC.');
    } catch {
      showPlayerStatus(activeDirectStreamUrl);
    }
  };
  controls.prepend(btn);
}

function cleanupPlayerMedia() {
  const video = document.getElementById('videoPlayer');
  if (hlsInstance) {
    hlsInstance.destroy();
    hlsInstance = null;
  }
  hlsRetryCount = 0;
  video.onerror = null;
  video.pause();
  video.removeAttribute('src');
  video.load();
}

window.playChannel = async function(streamId) {
  const idx = filteredChannels.findIndex(c => String(c.stream_id) === String(streamId));
  const ch = idx >= 0 ? filteredChannels[idx] : allChannels.find(c => String(c.stream_id) === String(streamId));
  if (!ch) return;

  currentPlayingIndex = idx;
  const recent = getJson(KEYS.RECENT, []).map(String).filter(x => x !== String(streamId));
  setJson(KEYS.RECENT, [String(streamId), ...recent].slice(0, 15));

  const base = currentSub.serverUrl.replace(/\/+$/, '');
  activeDirectStreamUrl = `${base}/live/${encodeURIComponent(currentSub.username)}/${encodeURIComponent(currentSub.password)}/${encodeURIComponent(ch.stream_id)}.m3u8`;

  document.getElementById('playerModal').classList.remove('hidden');
  document.getElementById('playerChannelName').textContent = ch.name;
  ensureCopyLinkButton();
  setupAudioPersistence();
  showPlayerStatus(currentLang === 'ar' ? 'جاري تجهيز البث...' : 'Loading stream...');

  renderDrawer();
  fetchEpg(ch.stream_id);
  cleanupPlayerMedia();

  const video = document.getElementById('videoPlayer');
  const streamUrl = `/api/stream/${encodeURIComponent(ch.stream_id)}?serverUrl=${encodeURIComponent(currentSub.serverUrl)}&username=${encodeURIComponent(currentSub.username)}&password=${encodeURIComponent(currentSub.password)}`;
  const qualitySelect = document.getElementById('qualitySelect');
  qualitySelect.classList.add('hidden');

  if (window.Hls && Hls.isSupported()) {
    hlsInstance = new Hls({
      enableWorker: true,
      lowLatencyMode: false,
      backBufferLength: 30,
      maxBufferLength: 25,
      maxMaxBufferLength: 50,
      fragLoadingTimeOut: 20000,
      manifestLoadingTimeOut: 20000,
      fragLoadingMaxRetry: 4,
      manifestLoadingMaxRetry: 3
    });

    hlsInstance.loadSource(streamUrl);
    hlsInstance.attachMedia(video);

    hlsInstance.on(Hls.Events.MANIFEST_PARSED, (_, data) => {
      startPlaybackWithSound(video);
      if (data.levels && data.levels.length > 1) {
        qualitySelect.innerHTML = `<option value="-1">Auto</option>` +
          data.levels.map((l, i) => `<option value="${i}">${l.height || ''}p</option>`).join('');
        qualitySelect.classList.remove('hidden');
        qualitySelect.onchange = () => { hlsInstance.currentLevel = Number(qualitySelect.value); };
      }
    });

    hlsInstance.on(Hls.Events.ERROR, (_, data) => {
      if (!data.fatal) return;
      hlsRetryCount += 1;
      if (hlsRetryCount <= 2 && data.type === Hls.ErrorTypes.NETWORK_ERROR) {
        hlsInstance.startLoad();
      } else if (hlsRetryCount <= 2 && data.type === Hls.ErrorTypes.MEDIA_ERROR) {
        hlsInstance.recoverMediaError();
      } else {
        cleanupPlayerMedia();
        showPlayerStatus(
          currentLang === 'ar'
            ? 'تعذر تشغيل القناة في المتصفح. جرّب نسخ الرابط وتشغيله في VLC.'
            : 'Unable to play in browser. Copy link for VLC.'
        );
      }
    });
  } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = streamUrl;
    startPlaybackWithSound(video);
  }
};

window.playVod = function(id, type, ext = 'mp4') {
  const video = document.getElementById('videoPlayer');
  const base = currentSub.serverUrl.replace(/\/+$/, '');
  const cleanExt = ext || 'mp4';

  cleanupPlayerMedia();
  setupAudioPersistence();
  document.getElementById('playerModal').classList.remove('hidden');
  document.getElementById('playerDrawer').classList.add('hidden');
  document.getElementById('qualitySelect').classList.add('hidden');
  ensureCopyLinkButton();
  showPlayerStatus(currentLang === 'ar' ? 'جاري التحميل...' : 'Loading...');

  video.onerror = () => {
    showPlayerStatus(
      currentLang === 'ar'
        ? 'تعذر تشغيل الملف داخل المتصفح (صيغة MKV/AC3 غالباً). انسخ الرابط لـ VLC.'
        : 'Format not supported in browser. Copy link for VLC.'
    );
  };

  if (type === 'movies') {
    const movie = allMovies.find(m => String(m.stream_id) === String(id));
    document.getElementById('playerChannelName').textContent = movie?.name || 'Movie';
    activeDirectStreamUrl = `${base}/movie/${encodeURIComponent(currentSub.username)}/${encodeURIComponent(currentSub.password)}/${encodeURIComponent(id)}.${cleanExt}`;
    video.src = buildVodProxyUrl('movie', id, cleanExt);
    startPlaybackWithSound(video);
  } else if (type === 'series') {
    const show = allSeries.find(s => String(s.series_id) === String(id));
    document.getElementById('playerChannelName').textContent = show?.name || 'Series';
    activeDirectStreamUrl = `${base}/series/${encodeURIComponent(currentSub.username)}/${encodeURIComponent(currentSub.password)}/${encodeURIComponent(id)}.${cleanExt}`;
    loadSeriesEpisodes(id);
  }
};

async function loadSeriesEpisodes(seriesId) {
  const drawerList = document.getElementById('drawerList');
  drawerList.innerHTML = `<p style="padding:10px;color:var(--text-muted);">جاري جلب الحلقات...</p>`;
  document.getElementById('playerDrawer').classList.remove('hidden');

  try {
    const res = await fetch(`/api/series/${encodeURIComponent(seriesId)}/info`, { headers: authHeaders() });
    const data = await res.json();
    const episodes = [];
    if (data.episodes && typeof data.episodes === 'object') {
      Object.keys(data.episodes).forEach(season => {
        (data.episodes[season] || []).forEach(ep => episodes.push({ ...ep, season }));
      });
    }
    if (!episodes.length) {
      drawerList.innerHTML = `<p style="padding:10px;">لا توجد حلقات متاحة.</p>`;
      return;
    }
    drawerList.innerHTML = episodes.map((ep, i) => `
      <div class="drawer-item" onclick="playEpisode('${ep.id}', '${ep.container_extension || 'mp4'}', '${(ep.title || '').replace(/'/g, '')}')">
        <span style="font-size:0.78rem;opacity:0.75;">S${ep.season || 1}·E${i + 1}</span>
        <span style="font-size:0.88rem;">${ep.title || `Episode ${i + 1}`}</span>
      </div>
    `).join('');
    playEpisode(episodes[0].id, episodes[0].container_extension || 'mp4', episodes[0].title || '');
  } catch {
    drawerList.innerHTML = `<p style="padding:10px;">تعذر جلب الحلقات.</p>`;
  }
}

window.playEpisode = function(epId, ext, title) {
  const video = document.getElementById('videoPlayer');
  setupAudioPersistence();
  const cleanExt = ext || 'mp4';
  const base = currentSub.serverUrl.replace(/\/+$/, '');
  activeDirectStreamUrl = `${base}/series/${encodeURIComponent(currentSub.username)}/${encodeURIComponent(currentSub.password)}/${encodeURIComponent(epId)}.${cleanExt}`;
  showPlayerStatus(title || '');
  video.src = buildVodProxyUrl('series', epId, cleanExt);
  startPlaybackWithSound(video);
};

function switchChannel(delta) {
  if (!filteredChannels.length) return;
  const nextIdx = (currentPlayingIndex + delta + filteredChannels.length) % filteredChannels.length;
  playChannel(filteredChannels[nextIdx].stream_id);
}

function closePlayer() {
  document.getElementById('playerModal').classList.add('hidden');
  document.getElementById('playerDrawer').classList.add('hidden');
  cleanupPlayerMedia();
  if (currentSection === 'live') updateHero();
}

function renderDrawer() {
  document.getElementById('drawerList').innerHTML = filteredChannels.slice(0, 120).map((ch, idx) => `
    <div class="drawer-item ${idx === currentPlayingIndex ? 'active' : ''}" onclick="playChannel('${ch.stream_id}')">
      <img src="${ch.stream_icon || '/assets/logo.png'}" onerror="this.src='/assets/logo.png'" alt="" />
      <span style="font-size:0.88rem;">${ch.name}</span>
    </div>
  `).join('');
}

async function fetchEpg(streamId) {
  try {
    const res = await fetch(`/api/epg/${streamId}`, { headers: authHeaders() });
    const data = await res.json();
    if (data.listings && data.listings.length) {
      showPlayerStatus(data.listings[0].title || '');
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
        switchSection(currentSection);
      } else {
        renderSavedSubs();
      }
    });
  }

  if (document.body.dataset.page === 'login') initLoginPage();
  if (document.body.dataset.page === 'app') initAppPage();
});
