import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getVersion } from "@tauri-apps/api/app";
import { SURAHS } from "./data/surahs";
import "./styles.css";
import { applyTranslations } from "./translate";
import { formatNumber, getStr, AppLanguage } from "./i18n";
import { closeShare, openShare } from "./share";

// ── Constants ────────────────────────────────────────────────────────────

function getScriptLabel(sc: string, lang: AppLanguage): string {
  if (sc === 'bengaliP') return getStr('bengaliPronunciation', lang);
  if (sc === 'bengaliT') return getStr('bengaliTranslation', lang);
  if (sc === 'arabicP') return getStr('arabic', lang);
  if (sc === 'arabicT') return getStr('arabicT', lang);
  if (sc === 'englishP') return getStr('englishPronunciation', lang);
  if (sc === 'englishT') return getStr('englishTranslation', lang);
  return sc;
}
const BASE_BN = 'https://quranapibn.sayed.app';
const BASE_EN = 'https://quranapien.sayed.app';
const BASE_AR = 'https://quranapiar.sayed.app';
declare const __LINUX__: boolean; // set in vite.config.ts
const nativeAndroid = /Android/i.test(navigator.userAgent);
const AUDIO_LANGUAGES = ['arabic', 'bengali', 'english'] as const;
type AudioLanguage = typeof AUDIO_LANGUAGES[number];

interface NativePlaybackState {
  isPlaying: boolean;
  buffering: boolean;
  positionMs: number;
  durationMs: number;
  clipPositionMs: number;
  trackId?: string;
  error?: string;
  resumeTrackId?: string;
  resumePositionMs?: number;
}

interface NativeQueueItem {
  surah: number;
  ayah: number;
  title: string;
}


interface AyahData {
  surah: number;
  ayah: number;
  audio: string;
  audioLocalBn?: string;
  audioLocalEn?: string;
  audioLocalAr?: string;
  images?: {
    bengaliP?: string;
    bengaliT?: string;
    bengaliPLocal?: string;
    bengaliTLocal?: string;
    englishPLocal?: string;
    englishTLocal?: string;
    arabicLocal?: string;
    [key: string]: string | undefined;
  };
}

interface PlayerState {
  viewAyahs: AyahData[];
  playerAyahs: AyahData[];
  playerIdx: number;
  isPlaying:    boolean;
  isLoading:    boolean;
  isMuted:      boolean;
  volume:       number;
  settings: {
    multiScripts: string[];
    autoAdvance:  boolean;
    autoNextSurah: boolean;
    repeat:       number;
    speed:        number;
    showBismillah: boolean;
    theme:        string;
    audioLanguages: AudioLanguage[];
    appLang:      AppLanguage;
  };
  repeatCount: number;
  downloadStatuses: Record<number, string>;
}

function defaultSettings(): PlayerState['settings'] {
  return {
    multiScripts: ['arabicP', 'bengaliT'],
    autoAdvance: true,
    autoNextSurah: true,
    repeat: 1,
    speed: 1,
    showBismillah: true,
    theme: 'dark',
    audioLanguages: ['arabic', 'bengali'],
    appLang: 'bn',
  };
}

function loadSettings() {
  try {
    const s = localStorage.getItem('qr-settings');
    if (!s) return defaultSettings();
    const { audioLang, audioLanguages, ...saved } = JSON.parse(s);
    const selected = AUDIO_LANGUAGES.filter(language =>
      Array.isArray(audioLanguages) ? audioLanguages.includes(language) : audioLang === language,
    );
    // Before 1.2.0, which added the speed, a single language could be saved without being chosen.
    const chosen = selected.length > 0 && ('speed' in saved || selected.includes('english'));
    return { ...defaultSettings(), ...saved, audioLanguages: chosen ? selected : defaultSettings().audioLanguages };
  } catch { return defaultSettings(); }
}

function saveSettings(s: PlayerState['settings']) {
  try { localStorage.setItem('qr-settings', JSON.stringify(s)); } catch {}
}

const state: PlayerState = {
  viewAyahs: [],
  playerAyahs: [],
  playerIdx: 0,
  isPlaying: false,
  isLoading: false,
  isMuted: false,
  volume: 1,
  settings: loadSettings(),
  repeatCount: 0,
  downloadStatuses: {},
};

let currentViewSurahId: number | null = null;
let currentPlayerSurahId: number | null = null;
let currentFilter = 'all';
let viewRequest = 0;
let desktopPlayRequest = 0;
let nativeSnapshot: NativePlaybackState | undefined;
let nativeRequest = 0;
let nativeMutation = false;
let nativeCommandQueue = Promise.resolve();

// ── DOM refs ──────────────────────────────────────
const $ = (id: string) => document.getElementById(id)!;

// The stylesheet asks for smooth scrolling, so programmatic jumps have to opt
// out explicitly; otherwise restoring a reader position animates for seconds.
function jumpTo(top: number) {
  const root = document.documentElement;
  const previous = root.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  window.scrollTo(0, Math.max(0, top));
  root.style.scrollBehavior = previous;
}

const screenHome = $('screen-home');
const screenSurah = $('screen-surah');
const screenAbout = $('screen-about');
const surahGrid = $('surah-grid');
const topbarTitle = $('topbar-title');
const siteHeader = $('site-header');
const navBack = $('nav-back');
const btnDownloadAll = $('topbar-download') as HTMLButtonElement;
const themeBtn = $('theme-toggle');
const langBtn = $('lang-toggle');
const mainMenuTrigger = $('main-menu-trigger');
const mainMenuPanel = $('main-menu-panel');
const mainMenuOverlay = $('main-menu-overlay');
const navHomeSidebar = $('nav-home-sidebar');
const navAbout = $('nav-about');
getVersion().then((v) => { $('about-version').textContent = `v${v}`; }).catch(() => {});
const searchInput = $('surah-search') as HTMLInputElement;
const filterBtns = document.querySelectorAll<HTMLButtonElement>('.filter-btn');
const resultsCount = $('results-count');

// Surah List Panel refs
const surahListPanel = $('surah-list-panel');
const surahListClose = $('surah-list-close');
const surahListSearch = $('surah-list-search') as HTMLInputElement;
const surahMenuListContainer = $('surah-menu-list-container');

// Surah Details controls
const detailArabic = $('detail-arabic');
const detailBengali = $('detail-bengali');
const detailMeta = $('detail-meta');
const headerPlayBtn = $('header-play-btn');
const headerPlayText = $('header-play-text');
const ayahList = $('ayah-list');
const loadingState = $('loading-state');
const errorState = $('error-state');
const errorMsg = $('error-msg');
const retryBtn = $('retry-btn');
const btnPrevSurah = $('prev-surah-btn');
const btnNextSurah = $('next-surah-btn');
const prevSurahName = $('prev-surah-name');
const nextSurahName = $('next-surah-name');
const downloadProgressContainer = $('download-progress-container');
const downloadProgressText = $('download-progress-text');

// Delete Modal refs
const deleteModalOverlay = $('delete-modal-overlay');
const btnCancelDelete = $('btn-cancel-delete');
const btnConfirmDelete = $('btn-confirm-delete');
const btnResumeDownload = $('btn-resume-download');
const toast = $('toast');
// Audio Mini Player refs
const audio = $('quran-audio') as HTMLAudioElement;
const audioPlayer = $('audio-player');
const btnPlay = $('btn-play');
const btnPrev = $('btn-prev');
const btnNext = $('btn-next');
const btnGlobalPrevSurah = document.getElementById('btn-global-prev-surah');
const btnGlobalNextSurah = document.getElementById('btn-global-next-surah');
const btnRepeat = $('btn-repeat');
const btnMute = $('btn-mute');
const volSlider = $('volume-slider') as HTMLInputElement;
const progressFill = $('player-progress-fill');
const progressWrap = $('player-progress-wrap');
const playerSurahName = $('player-surah-name');
const playerAyahLabel = $('player-ayah-label');
const playerInfo = $('player-info');
const repeatBadge = $('repeat-badge');

// Expanded Player refs
const playerExpanded = $('player-expanded');
const expBtnPlay = $('exp-btn-play');
const expBtnPrev = $('exp-btn-prev');
const expBtnNext = $('exp-btn-next');
const expBtnRepeat = $('exp-btn-repeat');
const expBtnMute = $('exp-btn-mute');
const expBtnSpeed = $('exp-btn-speed');
const focusStage = $('focus-stage');
const expProgressFill = $('exp-progress-fill');
const expProgressTrack = $('exp-progress-track');
const expSurahName = $('exp-surah-name');
const expAyahLabel = $('exp-ayah-label');
const expTimeCur = $('exp-time-cur');
const expTimeDur = $('exp-time-dur');
const expandBtn = $('player-expand-btn');
const expandedClose = $('expanded-close');

// Settings refs
const settingsTrigger = $('settings-trigger');
const settingsPanel = $('settings-panel');
const settingsClose = $('settings-close');
const settingsOverlay = $('settings-overlay');
const autoAdvanceToggle = $('auto-advance-toggle') as HTMLInputElement;
const autoNextSurahToggle = $('auto-next-surah-toggle') as HTMLInputElement;
const bismillahToggle = $('bismillah-toggle') as HTMLInputElement;

// ── Setup & Init ──────────────────────────────
async function init() {
  applyTranslations(state.settings.appLang);
  setupThemeToggle();
  setupLangToggle();
  setupSettingsUI();
  setupFilters();
  setupMainMenu();
  setupSurahListMenu();
  setupAudioEvents();
  
  try {
    state.downloadStatuses = await invoke("get_download_statuses");
  } catch (e) { console.warn("Failed to fetch statuses", e); }
  
  renderGrid(SURAHS);

  // Reconnect the UI to a player that already survived an activity restart
  if (nativeAndroid) {
    try {
      const snapshot = await nativeCommand('state');
      if (snapshot?.trackId || snapshot?.resumeTrackId) applyNativeState(snapshot);
    } catch (e) {
      console.warn('Native playback state unavailable', e);
    }
  }
  
  // Back to home
  topbarTitle.style.cursor = 'pointer';
  topbarTitle.addEventListener('click', goHome);
  navBack.addEventListener('click', goHome);
  setupRouteHistory();
  for (const [link, show] of [[navHomeSidebar, goHome], [navAbout, showAbout]] as const) {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      dismissPanels(show);
    });
  }

  btnDownloadAll.addEventListener('click', () => {
    if (currentViewSurahId) void toggleDownload(currentViewSurahId);
  });
  
  listen<DownloadProgress>('download_progress', ({ payload }) => {
    if (payload.surah !== currentViewSurahId) return;
    const lang = state.settings.appLang;
    const count = `${formatNumber(payload.done, lang)}/${formatNumber(payload.total, lang)}`;
    const size = `${formatNumber((payload.bytes / 1e6).toFixed(1), lang)} MB`;
    downloadProgressText.textContent = `${getStr('downloadingAsset', lang)} ${count} · ${size}`;
    downloadProgressContainer.style.display = 'block';
  });
}

// ── Downloads ─────────────────────────────────────────────
interface DownloadProgress { surah: number; done: number; total: number; bytes: number }

let answerDialog: ((answer: 'delete' | 'resume' | 'cancel') => void) | undefined;

function askAboutDownload(partial: boolean): Promise<'delete' | 'resume' | 'cancel'> {
  const lang = state.settings.appLang;
  $('delete-title').textContent = getStr(partial ? 'partialTitle' : 'deleteModalTitle', lang);
  $('delete-desc').textContent = getStr(partial ? 'partialDesc' : 'deleteModalDesc', lang);
  btnResumeDownload.hidden = !partial;
  return new Promise(resolve => {
    answerDialog = answer => {
      answerDialog = undefined;
      deleteModalOverlay.style.display = 'none';
      resolve(answer);
    };
    deleteModalOverlay.style.display = 'flex';
    enterPanel();
    btnCancelDelete.focus({ preventScroll: true });
  });
}

function showDownloadStatus(surahId: number, status: string) {
  state.downloadStatuses[surahId] = status;
  renderFilteredGrid();
  if (surahListPanel.classList.contains('open')) surahListSearch.dispatchEvent(new Event('input'));
  if (surahId === currentViewSurahId) updateHeaderDownload();
}

function updateHeaderDownload() {
  const status = state.downloadStatuses[currentViewSurahId!];
  const { icon, label } = downloadIcon(status);
  btnDownloadAll.innerHTML = icon;
  btnDownloadAll.setAttribute('aria-label', label);
  btnDownloadAll.disabled = status === 'downloading';
}

async function toggleDownload(surahId: number) {
  const status = state.downloadStatuses[surahId];
  if (status === 'downloading') return;
  if (status === 'full' || status === 'partial') {
    const answer = await askAboutDownload(status === 'partial');
    if (answer === 'cancel') return;
    if (answer === 'delete') {
      try {
        await invoke('delete_surah_media', { surahId });
        invalidateViewSnapshot(surahId);
        showDownloadStatus(surahId, 'none');
      } catch (e) { console.error(e); }
      return;
    }
  }

  const lang = state.settings.appLang;
  showDownloadStatus(surahId, 'downloading');
  if (surahId === currentViewSurahId) {
    downloadProgressText.textContent = getStr('downloadStarting', lang);
    downloadProgressContainer.style.display = 'block';
  }
  let message = getStr('downloadComplete', lang);
  try {
    await invoke('download_surah_media', { surahId });
    invalidateViewSnapshot(surahId);
    showDownloadStatus(surahId, 'full');
  } catch (e) {
    console.error(e);
    message = getStr('downloadFailed', lang);
    const statuses = await invoke<Record<number, string>>('get_download_statuses').catch(() => null);
    showDownloadStatus(surahId, statuses?.[surahId] ?? 'none');
  }
  downloadProgressContainer.style.display = 'none';
  showToast(message);
}

function shareAyah(ayah: AyahData) {
  const lang = state.settings.appLang;
  const surah = SURAHS[ayah.surah - 1];
  const insideFocus = playerExpanded.classList.contains('open');
  enterPanel();
  openShare({
    surah: ayah.surah,
    name: lang === 'en' ? surah.english : surah.bengali,
    ayah: ayah.ayah,
    parts: ([['arabicP', 'arabic'], ['bengaliT', 'bengaliTranslation'], ['englishT', 'englishTranslation']] as const)
      .map(([key, label]) => ({ key, label: getStr(label, lang), source: () => ayahImageSrc(ayah, key) })),
    chosen: state.settings.multiScripts,
  }, lang, nativeAndroid, insideFocus ? closeShare : () => dismissPanels());
}

let toastTimer = 0;
function showToast(message: string) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('show'), 5000);
}

function setupLangToggle() {
  langBtn.addEventListener("click", () => {
    state.settings.appLang = state.settings.appLang === 'en' ? 'bn' : 'en';
    saveSettings(state.settings);
    applyTranslations(state.settings.appLang);
    renderFilteredGrid();
    if (currentViewSurahId) { updateSurahMetaText(currentViewSurahId); updateAyahsText(); }
    else if (screenAbout.style.display === 'block') topbarTitle.textContent = getStr('aboutTitle', state.settings.appLang);
    surahListSearch.dispatchEvent(new Event('input'));
    if (state.playerAyahs.length > 0) updatePlayerInfo();
    syncSettingsUI();
    setPlayState(playbackState());
  });
}

// ── Search & Filter ──────────────────────────────
function setPage(page: 'home' | 'surah' | 'about') {
  siteHeader.dataset.page = page;
  navBack.hidden = page === 'home';
  mainMenuTrigger.hidden = page !== 'home';
}

let suppressRoute = false;

// An open panel owns one history entry, so Back closes it before it leaves the page.
// Routes changed meanwhile, such as the next surah starting, are written once it is closed.
let panelEntry = false;
let panelLeaving = false;
let afterPanel: (() => void) | undefined;

function enterPanel() {
  if (panelEntry) return;
  panelEntry = true;
  history.pushState({ ...history.state, panel: true }, '', location.hash);
}

function dismissPanels(then?: () => void) {
  hidePanels();
  if (panelEntry) {
    afterPanel ??= then;
    if (!panelLeaving) history.back();
    panelLeaving = true;
  } else then?.();
}

function hidePanels() {
  closeShare();
  answerDialog?.('cancel');
  hideMenus();
  hideSettings();
  if (playerExpanded.classList.contains('open')) setPanelOpen(playerExpanded, false, expandBtn, expandedClose);
}

function syncRoute(page: 'home' | 'surah' | 'about', id?: number) {
  if (suppressRoute || panelEntry) return;
  const current = history.state as { page?: string; id?: number; fromHome?: boolean } | null;
  if (current?.page === page && current?.id === id) return;
  const hash = page === 'home' ? '#/' : page === 'surah' ? `#/surah/${id}` : `#/${page}`;
  // Only leaving the home page adds an entry, so Back always returns there and then leaves the app.
  if (current?.page === 'home') history.pushState({ page, id, fromHome: true }, '', hash);
  else history.replaceState({ page, id, fromHome: page !== 'home' && current?.fromHome }, '', hash);
}

// Keeps the Android back gesture, the in-app back arrow and the web history
// on the same route model.
function setupRouteHistory() {
  const deepLink = location.hash.match(/^#\/surah\/(\d{1,3})$/);
  const deepLinkId = deepLink ? Number(deepLink[1]) : 0;
  if (deepLinkId >= 1 && deepLinkId <= 114) {
    history.replaceState({ page: 'surah', id: deepLinkId }, '', location.hash);
    suppressRoute = true;
    void showSurah(deepLinkId);
    suppressRoute = false;
  } else {
    const page = location.hash === '#/about' ? 'about' : 'home';
    history.replaceState({ page }, '', page === 'home' ? '#/' : '#/' + page);
    if (page === 'about') showAbout();
  }
  window.addEventListener('popstate', (event) => {
    hidePanels();
    if (panelEntry) {
      panelEntry = panelLeaving = false;
      syncRoute(siteHeader.dataset.page as 'home' | 'surah' | 'about', currentViewSurahId ?? undefined);
      const then = afterPanel;
      afterPanel = undefined;
      then?.();
      return;
    }
    const route = (event.state ?? { page: 'home' }) as { page: string; id?: number };
    suppressRoute = true;
    if (route.page === 'surah' && route.id) void showSurah(route.id);
    else if (route.page === 'about') showAbout();
    else showHome();
    suppressRoute = false;
  });
}

// Goes back to the home page instead of opening another one on top.
function goHome() {
  if (history.state?.fromHome) history.back();
  else showHome();
}

function showHome() {
  viewRequest++;
  parkView();
  screenSurah.style.display = 'none';
  screenAbout.style.display = 'none';
  screenHome.style.display = 'block';
  btnDownloadAll.style.display = 'none';
  setPage('home');
  syncRoute('home');
  topbarTitle.textContent = getStr("appTitle", state.settings.appLang);
  window.scrollTo(0, 0);
  currentViewSurahId = null;
  if (currentPlayerSurahId) {
    audioPlayer.hidden = false;
    document.body.classList.add('has-global-player');
  } else {
    audioPlayer.hidden = true;
    document.body.classList.remove('has-global-player');
  }
}

function showAbout() {
  viewRequest++;
  parkView();
  screenHome.style.display = 'none';
  screenSurah.style.display = 'none';
  screenAbout.style.display = 'block';
  btnDownloadAll.style.display = 'none';
  setPage('about');
  syncRoute('about');
  topbarTitle.textContent = getStr("aboutTitle", state.settings.appLang);
  window.scrollTo(0, 0);
  currentViewSurahId = null;
  if (currentPlayerSurahId) {
    audioPlayer.hidden = false;
    document.body.classList.add('has-global-player');
  } else {
    audioPlayer.hidden = true;
    document.body.classList.remove('has-global-player');
  }
}

async function showSurah(id: number, autoplay = false, focusAyah?: number) {
  const request = ++viewRequest;
  parkView();
  currentViewSurahId = id;
  const viewState = currentPlayerSurahId === id ? playbackState() : 'paused';
  headerPlayText.textContent = updatePlayButton(headerPlayBtn, viewState);
  
  // Only sync the view play state to match the background player
  screenHome.style.display = 'none';
  screenAbout.style.display = 'none';
  screenSurah.style.display = 'block';
  btnDownloadAll.style.display = 'inline-flex';
  setPage('surah');
  syncRoute('surah', id);
  jumpTo(0);
  audioPlayer.hidden = false;
  document.body.classList.add('has-global-player');
  
  const surahMeta = SURAHS.find(s => s.id === id);
  if (surahMeta) {
    topbarTitle.textContent = state.settings.appLang === "en" ? surahMeta.english : surahMeta.bengali;
    detailArabic.textContent = surahMeta.arabic;
    detailBengali.textContent = state.settings.appLang === "en" ? surahMeta.english : surahMeta.bengali;
    const placeStr = surahMeta.place === "মক্কী" ? getStr("makki", state.settings.appLang) : getStr("madani", state.settings.appLang);
    detailMeta.textContent = `${getStr("surahNoLabel", state.settings.appLang)} ${formatNumber(id, state.settings.appLang)} • ${placeStr} • ${formatNumber(surahMeta.ayahCount, state.settings.appLang)} ${getStr("ayahCountLabel", state.settings.appLang)}`;
  }
  
  updateHeaderDownload();
  downloadProgressContainer.style.display = 'none';

  // Set prev/next buttons
  if (id > 1) {
    btnPrevSurah.style.visibility = 'visible';
    const prev = SURAHS.find(s => s.id === id - 1)!;
    prevSurahName.textContent = state.settings.appLang === "en" ? prev.english : prev.bengali;
    btnPrevSurah.onclick = (e) => { e.preventDefault(); showSurah(id - 1); };
  } else { btnPrevSurah.style.visibility = 'hidden'; }
  
  if (id < 114) {
    btnNextSurah.style.visibility = 'visible';
    const next = SURAHS.find(s => s.id === id + 1)!;
    nextSurahName.textContent = state.settings.appLang === "en" ? next.english : next.bengali;
    btnNextSurah.onclick = (e) => { e.preventDefault(); showSurah(id + 1); };
  } else { btnNextSurah.style.visibility = 'hidden'; }

  errorState.hidden = true;

  // Fast path: this surah was rendered before and nothing that shapes its
  // markup changed, so its cards and decoded images can be re-attached as-is.
  const snapshot = cachedView(id);
  if (snapshot) {
    state.viewAyahs = snapshot.ayahs;
    loadingState.hidden = true;
    ayahList.hidden = false;
    restoreViewSnapshot(id, snapshot, autoplay, focusAyah);
    return;
  }

  loadingState.hidden = false;
  ayahList.hidden = true;
  state.viewAyahs = [];
  imageObserver?.disconnect();
  ayahList.replaceChildren();
  
  try {
    const data: any = JSON.parse(await invoke<string>("get_surah", { surahId: id }));
    if (request !== viewRequest) return;
    const rawAyahs = Array.isArray(data) ? data : (data.ayahs || []);
    if (!rawAyahs.length) throw new Error('Empty surah');
    state.viewAyahs = rawAyahs.map((a: any) => ({ ...a, surah: id }));
    loadingState.hidden = true;
    ayahList.hidden = false;
    renderAyahs(state.viewAyahs, focusAyah ?? viewedPlayingAyah(id));
    const settledAyah = settleViewPlayback(id, autoplay);
    const targetAyah = focusAyah ?? settledAyah;
    if (targetAyah != null) positionOnAyah(targetAyah);
  } catch (e: any) {
    if (request !== viewRequest) return;
    loadingState.hidden = true;
    errorState.hidden = false;
    errorMsg.textContent = `${getStr("dataLoadFailed", state.settings.appLang)}: ${e}`;
    retryBtn.onclick = () => showSurah(id, autoplay, focusAyah);
  }
}


function updateSurahMetaText(id: number) {
  const surahMeta = SURAHS.find(s => s.id === id);
  if (surahMeta) {
    topbarTitle.textContent = state.settings.appLang === "en" ? surahMeta.english : surahMeta.bengali;
    detailBengali.textContent = state.settings.appLang === "en" ? surahMeta.english : surahMeta.bengali;
    const placeStr = surahMeta.place === "মক্কী" ? getStr("makki", state.settings.appLang) : getStr("madani", state.settings.appLang);
    detailMeta.textContent = `${getStr("surahNoLabel", state.settings.appLang)} ${formatNumber(id, state.settings.appLang)} • ${placeStr} • ${formatNumber(surahMeta.ayahCount, state.settings.appLang)} ${getStr("ayahCountLabel", state.settings.appLang)}`;
  }
  const prevSurahName = document.getElementById('prev-surah-name')!;
  const nextSurahName = document.getElementById('next-surah-name')!;
  if (id > 1) {
    const prev = SURAHS.find(s => s.id === id - 1)!;
    prevSurahName.textContent = state.settings.appLang === "en" ? prev.english : prev.bengali;
  }
  if (id < 114) {
    const next = SURAHS.find(s => s.id === id + 1)!;
    nextSurahName.textContent = state.settings.appLang === "en" ? next.english : next.bengali;
  }
}


function ayahKey(surah: number, ayah: number): string {
  const lang = state.settings.appLang;
  return ayah === 0 ? getStr('bismillah', lang) : `${formatNumber(surah, lang)}:${formatNumber(ayah, lang)}`;
}

function ayahAlt(ayah: number, script: string): string {
  const lang = state.settings.appLang;
  const label = ayah === 0 ? getStr('bismillah', lang) : `${getStr('ayahLabel', lang)} ${formatNumber(ayah, lang)}`;
  return `${label}, ${getScriptLabel(script, lang)}`;
}

function updateAyahsText() {
  ayahList.querySelectorAll<HTMLElement>('.play-ayah-btn').forEach(button => {
    if (button !== activeAyahButton) updatePlayButton(button, 'paused');
  });
  ayahList.querySelectorAll<HTMLElement>('.ayah-card').forEach(card => {
    const ayah = Number(card.id.replace('ayah-', ''));
    card.querySelector('.ayah-key')!.textContent = ayahKey(currentViewSurahId!, ayah);
    card.querySelector('.share-ayah-btn')?.setAttribute('aria-label', getStr('shareAria', state.settings.appLang));
    card.querySelectorAll<HTMLElement>('.ayah-img-wrap').forEach(wrap => {
      wrap.querySelector('img')!.alt = ayahAlt(ayah, wrap.dataset.script!);
    });
  });
}

// ── Rendering Grid & Ayahs ──────────────────────────────
function downloadIcon(status: string | undefined) {
  const lang = state.settings.appLang;
  const svg = (paths: string, extra = '') => `<svg ${extra} width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  switch (status) {
    case 'full': return { cls: 'is-downloaded', label: getStr('downloadTooltip', lang),
      icon: svg('<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>', 'style="color: var(--color-success)"') };
    case 'partial': return { cls: 'is-partial', label: getStr('partialTooltip', lang),
      icon: svg('<circle cx="12" cy="12" r="10"/><line x1="12" y1="7" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>', 'style="color: var(--color-gold)"') };
    case 'downloading': return { cls: 'is-downloading', label: getStr('downloadingTooltip', lang),
      icon: svg('<path d="M21 12a9 9 0 1 1-6.219-8.56"/>', 'class="animate-spin"') };
    default: return { cls: '', label: getStr('downloadSurahTooltip', lang),
      icon: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>') };
  }
}

function getStatusIcon(id: number) {
  const { cls, label, icon } = downloadIcon(state.downloadStatuses[id]);
  return `<button class="card-dl ${cls}" aria-label="${label}" title="${label}">${icon}</button>`;
}

function onDownloadClick(row: HTMLElement, surahId: number) {
  row.querySelector('.card-dl')!.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    void toggleDownload(surahId);
  });
}

const PLAY_ICONS = `
  <span class="play-icons" aria-hidden="true">
    <svg class="icon-play" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
    <svg class="icon-pause" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>
    <svg class="icon-loading" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
  </span>`;

function renderGrid(surahs: typeof SURAHS) {
  surahGrid.innerHTML = '';
  surahs.forEach(surah => {
    const a = document.createElement('a');
    a.href = "#";
    a.className = "surah-card";
    a.dataset.surahId = String(surah.id);
    a.innerHTML = `
      <div class="card-number">
        <div class="num-ring" aria-hidden="true"></div>
        <span class="num-text">${formatNumber(surah.id, state.settings.appLang)}</span>
      </div>
      <div class="card-info">
        <div class="card-names">
          <span class="card-bengali font-bengali">${state.settings.appLang === 'en' ? surah.english : surah.bengali}</span>
          <span class="card-meta">${surah.place === 'মক্কী' ? getStr('makki', state.settings.appLang) : getStr('madani', state.settings.appLang)}, ${formatNumber(surah.ayahCount, state.settings.appLang)} ${getStr("ayahCountLabel", state.settings.appLang)}</span>
        </div>
      </div>
      <span class="card-arabic" lang="ar" dir="rtl">${surah.arabic}</span>
      <div class="card-actions">
        <button class="card-play" data-surah="${surah.id}">${PLAY_ICONS}</button>
        ${getStatusIcon(surah.id)}
      </div>
    `;
    a.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      showSurah(surah.id);
    });
    surahGrid.appendChild(a);

    onDownloadClick(a, surah.id);

    const playBtn = a.querySelector('.card-play');
    if (playBtn) {
      playBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (currentPlayerSurahId === surah.id && playbackState() !== 'paused') {
          togglePlay();
        } else {
          void showSurah(surah.id, true);
        }
      });
    }
  });
  resultsCount.textContent = formatNumber(surahs.length, state.settings.appLang);
  updateGridPlaybackState();
}

function updateGridPlaybackState(playback = playbackState()) {
  const buttons = document.querySelectorAll<HTMLButtonElement>('.card-play');
  buttons.forEach(btn => {
    const rowState = currentPlayerSurahId === Number(btn.dataset.surah) ? playback : 'paused';
    btn.title = updatePlayButton(btn, rowState, 'playSurahAria');
    btn.closest('.surah-card')?.classList.toggle('is-playing', rowState === 'playing');
  });
}

// ── Render ────────────────────────────────────────────────────────────────
function cachedAyahImage(ayah: AyahData, script: string): string | undefined {
  return ayah.images?.[script.startsWith('arabic') ? 'arabicLocal' : script + 'Local'];
}

async function ayahImageSrc(ayah: AyahData, script: string): Promise<string> {
  return convertFileSrc(cachedAyahImage(ayah, script) ?? await cacheAyahMedia(ayah, script));
}

// Ayah pictures share one scale: a full line of text is this many pixels wide.
const FULL_LINE = 630;

function imageError(): HTMLElement {
  const error = document.createElement('div');
  error.className = 'img-error';
  error.textContent = getStr('imageLoadFailed', state.settings.appLang);
  return error;
}

const mediaRequests = new Map<string, Promise<string>>();
function cacheAyahMedia(ayah: AyahData, variant: string): Promise<string> {
  const key = `${ayah.surah}:${ayah.ayah}:${variant}`;
  let pending = mediaRequests.get(key);
  if (!pending) {
    pending = invoke<string>('cache_ayah_media', { surahId: ayah.surah, ayah: ayah.ayah, variant })
      .finally(() => mediaRequests.delete(key));
    mediaRequests.set(key, pending);
  }
  return pending;
}

let imageObserver: IntersectionObserver | undefined;
const loadCardImages = new WeakMap<Element, () => void>();

function audioUrl(ayah: AyahData, lang: AudioLanguage): string {
  const path = lang === 'bengali' ? ayah.audioLocalBn :
    lang === 'english' ? ayah.audioLocalEn : ayah.audioLocalAr;
  if (path) {
    return convertFileSrc(path);
  }
  
  let base = BASE_AR; 
  if (lang === 'bengali') base = BASE_BN;
  if (lang === 'english') base = BASE_EN;
  
  return base + `/audio/${ayah.surah}/${ayah.surah}-${ayah.ayah}.mp3`;
}

// ── Reader view snapshots ────────────────────────────────────────────────
// Opening a surah used to re-request its JSON and rebuild every card, which
// also discards the page images the browser had already decoded. A small LRU
// of detached reader DOM keeps the last few surahs one re-attach away.
interface ViewSnapshot {
  ayahs: AyahData[];
  cards: HTMLElement[];
  key: string;
  downloadStatus: string;
  lang: AppLanguage;
  scrollY: number;
}
const VIEW_SNAPSHOT_LIMIT = 3;
const viewSnapshots = new Map<number, ViewSnapshot>();

// Only settings that change the generated markup invalidate a snapshot;
// language, theme and playback settings are applied to the cards in place.
function viewRenderKey(): string {
  const { multiScripts, showBismillah } = state.settings;
  return `${multiScripts.join(',')}|${showBismillah ? 1 : 0}`;
}

function snapshotView(ayahs: AyahData[]) {
  const id = currentViewSurahId;
  if (id == null) return;
  const cards = Array.from(ayahList.children) as HTMLElement[];
  if (!cards.length) return;
  viewSnapshots.delete(id);
  viewSnapshots.set(id, {
    ayahs,
    cards,
    key: viewRenderKey(),
    downloadStatus: state.downloadStatuses[id] ?? 'none',
    lang: state.settings.appLang,
    scrollY: window.scrollY,
  });
  while (viewSnapshots.size > VIEW_SNAPSHOT_LIMIT) {
    const oldest = viewSnapshots.keys().next().value;
    if (oldest === undefined) break;
    viewSnapshots.delete(oldest);
  }
}

function cachedView(id: number): ViewSnapshot | undefined {
  const snapshot = viewSnapshots.get(id);
  if (!snapshot) return undefined;
  // A finished download rewrites the media to the offline paths, so the stored
  // ayah data would no longer point at the local files.
  if (snapshot.key !== viewRenderKey() ||
      snapshot.downloadStatus !== (state.downloadStatuses[id] ?? 'none') ||
      snapshot.cards.some(card => card.querySelector('.img-error'))) {
    viewSnapshots.delete(id);
    return undefined;
  }
  return snapshot;
}

function invalidateViewSnapshot(id: number) {
  viewSnapshots.delete(id);
}

// Detach the cards of the surah being left and remember the scroll position so
// coming back is instant and lands exactly where the reader stopped.
function parkView() {
  const id = currentViewSurahId;
  if (id == null) return;
  const snapshot = viewSnapshots.get(id);
  imageObserver?.disconnect();
  if (snapshot && ayahList.firstElementChild === snapshot.cards[0]) {
    snapshot.scrollY = window.scrollY;
    snapshot.ayahs = state.viewAyahs;
  }
  ayahList.replaceChildren();
}

function createImageObserver() {
  imageObserver?.disconnect();
  imageObserver = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      loadCardImages.get(entry.target)?.();
    }
  }, { rootMargin: '600px 0px' });
  return imageObserver;
}

function observePendingImages(cards: HTMLElement[]) {
  const observer = createImageObserver();
  for (const card of cards) {
    if (loadCardImages.has(card)) observer.observe(card);
  }
}

// Puts the stored cards back, keeps the reader at the requested ayah (or the
// remembered position) and only then resumes lazy image loading.
function restoreViewSnapshot(id: number, snapshot: ViewSnapshot, autoplay: boolean, focusAyah?: number) {
  const cards = snapshot.cards;
  ayahList.replaceChildren(...cards);
  // Cards re-render their own labels, so only a language change needs a pass.
  if (snapshot.lang !== state.settings.appLang) {
    snapshot.lang = state.settings.appLang;
    updateAyahsText();
  }
  const playingAyah = settleViewPlayback(id, autoplay);
  if (!positionOnAyah(focusAyah ?? playingAyah)) jumpTo(snapshot.scrollY);
  observePendingImages(cards);
}

function renderAyahs(ayahs: AyahData[], focusAyah?: number) {
  const s = state.settings;
  const toShow = s.showBismillah ? ayahs : ayahs.filter(a => a.ayah !== 0);
  const scripts = s.multiScripts.length > 0 ? s.multiScripts : ['arabicP'];
  const first = toShow.find(ayah => ayah.ayah === focusAyah) ?? toShow[0];
  const cards = toShow.map(ayah => {
    const isBismillah = ayah.ayah === 0;
    const realIdx = ayahs.indexOf(ayah);

    const card = document.createElement('article');
    card.className = `ayah-card${isBismillah ? ' bismillah-card' : ''}`;
    card.setAttribute('id', `ayah-${ayah.ayah}`);
    
    const imagesHtml = scripts.map(sc => `
      <div class="ayah-img-wrap" data-script="${sc}">
        <div class="img-container">
          <div class="skeleton img-skeleton"></div>
          <img
            class="ayah-img"
            alt="${ayahAlt(ayah.ayah, sc)}"
            decoding="async"
          />
        </div>
      </div>
    `).join('');

    card.innerHTML = `
      <div class="ayah-header">
        <span class="ayah-key">${ayahKey(ayah.surah, ayah.ayah)}</span>
        <div class="ayah-actions">
          ${isBismillah ? '' : `<button class="btn btn-icon btn-ghost share-ayah-btn" aria-label="${getStr('shareAria', state.settings.appLang)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg></button>`}
          <button class="btn btn-icon btn-ghost play-ayah-btn" aria-label="${getStr('play', state.settings.appLang)}" data-idx="${realIdx}">
            ${PLAY_ICONS}
          </button>
        </div>
      </div>
      <div class="ayah-images">${imagesHtml}</div>
    `;

    loadCardImages.set(card, () => {
      const load = loadCardImages.get(card);
      if (!load) return;
      loadCardImages.delete(card);
      card.querySelectorAll<HTMLImageElement>('img.ayah-img').forEach((img, index) => {
        const script = scripts[index];
        const finish = () => { (img.previousElementSibling as HTMLElement).hidden = true; };
        const fail = () => {
          finish();
          img.hidden = true;
          img.after(imageError());
        };
        img.addEventListener('load', () => {
          finish();
          img.style.width = `${Math.min(100, img.naturalWidth / FULL_LINE * 100)}%`;
          img.classList.add('loaded');
        }, { once: true });
        img.addEventListener('error', fail, { once: true });
        // A parked card still finishes its image so re-attaching is instant.
        void ayahImageSrc(ayah, script).then(src => { img.src = src; }, fail);
      });
    });

    card.querySelector('.share-ayah-btn')?.addEventListener('click', () => shareAyah(ayah));
    card.querySelector('.play-ayah-btn')!.addEventListener('click', () => {
      if (currentViewSurahId === currentPlayerSurahId &&
          state.viewAyahs[realIdx]?.ayah === state.playerAyahs[state.playerIdx]?.ayah &&
          playbackState() !== 'paused') {
        togglePlay();
      } else {
        startPlayFromView(realIdx);
      }
    });
    if (ayah === first) loadCardImages.get(card)?.();
    return card;
  });
  ayahList.replaceChildren(...cards);
  observePendingImages(cards);
  snapshotView(ayahs);
}

// ── Audio Player Logic ──────────────────────────────
function nativeCommand(action: string, payload?: object) {
  return invoke<NativePlaybackState>('plugin:quran-playback|dispatch', { action, payload });
}

function queueNativeCommand(action: string, payload?: object) {
  const command = nativeCommandQueue.then(() => nativeCommand(action, payload));
  nativeCommandQueue = command.then(() => {}, () => {});
  return command;
}

function applyNativeState(snapshot: NativePlaybackState) {
  const previous = nativeSnapshot;
  nativeSnapshot = snapshot;
  if (snapshot.error && !previous?.error) showToast(getStr('playbackFailed', state.settings.appLang));
  const track = snapshot.trackId ?? snapshot.resumeTrackId;
  if (!track) return;
  const [surah, ayah] = track.split(':').map(Number);
  const meta = SURAHS[surah - 1];
  if (!meta) return;
  const firstAyah = surah === 9 ? 1 : 0;
  const group = currentPlayerSurahId === surah && state.playerAyahs.length > 0
    ? state.playerAyahs
    : currentViewSurahId === surah && state.viewAyahs.length > 0
      ? state.viewAyahs
      : Array.from({ length: meta.ayahCount - firstAyah + 1 }, (_, i) => ({
          surah, ayah: firstAyah + i, audio: '',
        }));
  const index = group?.findIndex(entry => entry.ayah === ayah) ?? -1;
  state.isPlaying = snapshot.isPlaying;
  state.isLoading = snapshot.buffering;
  if (group && index >= 0) {
    currentPlayerSurahId = surah;
    state.playerAyahs = group;
    state.playerIdx = index;
  }
  const previousAyah = (previous?.trackId ?? previous?.resumeTrackId)?.split(':', 2).join(':');
  const trackChanged = previousAyah !== track.split(':', 2).join(':');
  const previousSurah = Number(previous?.trackId?.split(':', 1)[0]);
  const followPlayback = !!snapshot.trackId && state.settings.autoNextSurah &&
    currentViewSurahId === previousSurah && surah > previousSurah;
  if (trackChanged) {
    updatePlayerInfo();
    if (followPlayback) {
      // Media3 already advanced its queue. Open the reader without reloading playback.
      void showSurah(surah, false, ayah);
    } else {
      highlightCurrentAyah();
    }
  }
  if (previous?.isPlaying !== snapshot.isPlaying || previous?.buffering !== snapshot.buffering ||
      trackChanged) {
    setPlayState(snapshot.buffering ? 'loading' : snapshot.isPlaying ? 'playing' : 'paused');
  }
  const positionMs = snapshot.trackId ? snapshot.positionMs : (snapshot.resumePositionMs ?? 0);
  const pct = snapshot.durationMs ? Math.min(100, 100 * positionMs / snapshot.durationMs) : 0;
  setProgress(pct);
  const currentTime = formatTime(positionMs / 1000);
  const duration = formatTime(snapshot.durationMs / 1000);
  if (expTimeCur.textContent !== currentTime) expTimeCur.textContent = currentTime;
  if (expTimeDur.textContent !== duration) expTimeDur.textContent = duration;
  const playButtonHint = snapshot.error ? getStr('retryPlayback', state.settings.appLang) : '';
  if (btnPlay.title !== playButtonHint) btnPlay.title = expBtnPlay.title = playButtonHint;
  if (audioPlayer.hidden) audioPlayer.hidden = false;
}

async function runNativeCommand(action: string, payload?: object) {
  try {
    applyNativeState(await queueNativeCommand(action, payload));
  } catch (err) {
    state.isLoading = false;
    setPlayState('paused');
    console.error('Android playback command failed', err);
  }
}

async function playNativeAyah(index: number, positionMs = 0, autoPlay = true, startIndex = 0) {
  const request = ++nativeRequest;
  nativeMutation = true;
  const source = [...state.playerAyahs];
  const selected = source[index];
  const { autoAdvance, autoNextSurah, showBismillah, repeat, audioLanguages } = state.settings;
  const tracks: NativeQueueItem[] = [];
  function append(ayahs: AyahData[]) {
    for (const ayah of ayahs) {
      if (!showBismillah && ayah.ayah === 0) continue;
      const meta = SURAHS[ayah.surah - 1];
      const title = (state.settings.appLang === 'en' ? meta?.english : meta?.bengali) ?? '';
      const track = {
        surah: ayah.surah,
        ayah: ayah.ayah,
        title: `${title} · ${getStr('ayahLabel', state.settings.appLang)} ${ayah.ayah}`,
      };
      for (let iteration = 0; iteration < Math.max(1, repeat); iteration++) tracks.push(track);
    }
  }
  // The whole surah is queued, so the lock screen can also go back.
  const wholeSurah = autoAdvance && repeat !== 0;
  append(wholeSurah ? source : [selected]);
  const clipsBefore = wholeSurah
    ? tracks.findIndex(track => track.ayah === selected.ayah) * audioLanguages.length : 0;
  const surah = SURAHS[selected.surah - 1];
  const followUp = autoNextSurah && repeat !== 0 && (autoAdvance || index === source.length - 1)
    ? SURAHS.slice(selected.surah).map(({ id, ayahCount, bengali, english }) => ({
        id, ayahCount, name: state.settings.appLang === 'en' ? english : bengali,
      }))
    : [];
  try {
    const result = await queueNativeCommand('load', {
      tracks, startIndex: clipsBefore + startIndex, positionMs, infiniteRepeat: repeat === 0, volume: state.isMuted ? 0 : state.volume,
      speed: state.settings.speed, autoPlay, languages: audioLanguages, showBismillah, repeat, followUp,
      surah: { id: surah.id, ayahCount: surah.ayahCount, name: state.settings.appLang === 'en' ? surah.english : surah.bengali },
      ayahLabel: getStr('ayahLabel', state.settings.appLang),
    });
    if (request === nativeRequest) applyNativeState(result);
  } catch (err) {
    if (request !== nativeRequest) return;
    state.isLoading = false;
    setPlayState('paused');
    console.error('Android queue load failed', err);
  } finally {
    if (request === nativeRequest) nativeMutation = false;
  }
}

function refreshNativeQueue(restart = false) {
  if (!nativeAndroid || !nativeSnapshot?.trackId) return;
  let index = state.playerIdx;
  if (!state.settings.showBismillah && state.playerAyahs[index]?.ayah === 0) index++;
  if (!state.playerAyahs[index]) return;
  const language = nativeSnapshot.trackId.split(':')[2];
  const clipIndex = state.settings.audioLanguages.findIndex(entry => entry === language);
  const keepPosition = !restart && index === state.playerIdx && clipIndex >= 0;
  void playNativeAyah(index, keepPosition ? nativeSnapshot.clipPositionMs : 0,
    state.isPlaying || state.isLoading, keepPosition ? clipIndex : 0);
}

function playAyah(idx: number, autoplay = true) {
  if (idx < 0 || idx >= state.playerAyahs.length) return;
  state.playerIdx = idx;
  const ayah = state.playerAyahs[idx];

  if (!state.settings.showBismillah && ayah.ayah === 0) {
    playAyah(idx + 1, autoplay);
    return;
  }

  updatePlayerInfo();
  state.isLoading = true;
  setPlayState('loading');
  if (nativeAndroid) {
    const prefix = `${ayah.surah}:${ayah.ayah}:`;
    const resume = nativeSnapshot?.resumeTrackId;
    const clipIndex = state.settings.audioLanguages.findIndex(language => resume === prefix + language);
    const position = clipIndex >= 0 ? (nativeSnapshot?.resumePositionMs ?? 0) : 0;
    if (!position) {
      // Until the player reports back, the bar would still show the ayah before.
      setProgress(0);
      expTimeCur.textContent = expTimeDur.textContent = formatTime(0);
    }
    void playNativeAyah(idx, position, autoplay, Math.max(0, clipIndex));
    return;
  }
  state.repeatCount = 0;
  if (__LINUX__) desktopClips.forEach(clip => void clip.source.then(URL.revokeObjectURL));
  desktopClips = state.settings.audioLanguages.map(language => {
    const clip: DesktopClip = { duration: 0, source: Promise.resolve('') };
    clip.source = cacheAyahMedia(ayah, language).then(path => __LINUX__ ? linuxAudioUrl(path) : convertFileSrc(path), () => audioUrl(ayah, language));
    if (state.settings.audioLanguages.length > 1) {
      void clip.source.then(src => readDesktopDuration(src)).then(duration => {
        if (duration > 0) clip.duration = duration;
        updateDesktopProgress();
      });
    }
    return clip;
  });
  void playDesktopClip(0, 0, autoplay);
}

// WebKitGTK cannot play asset:// URLs (tauri-apps/tauri#3725). Tauri 2.13 fixes it; drop this and
// __LINUX__ after upgrading.
async function linuxAudioUrl(path: string): Promise<string> {
  return URL.createObjectURL(await (await fetch(convertFileSrc(path))).blob());
}

interface DesktopClip {
  duration: number;
  source: Promise<string>;
}

let desktopClips: DesktopClip[] = [];
let desktopClipIndex = 0;
let desktopLoadedClip: DesktopClip | undefined;
let desktopStopped = false; // paused by the listener, perhaps just as a recording ended

function readDesktopDuration(src: string): Promise<number> {
  return new Promise(resolve => {
    const probe = new Audio();
    probe.preload = 'metadata';
    const timeout = window.setTimeout(() => finish(0), 12000);
    function finish(duration: number) {
      clearTimeout(timeout);
      probe.onloadedmetadata = probe.onerror = null;
      probe.removeAttribute('src');
      probe.load();
      resolve(Number.isFinite(duration) ? duration : 0);
    }
    probe.onloadedmetadata = () => finish(probe.duration);
    probe.onerror = () => finish(0);
    probe.src = src;
  });
}

function updateDesktopProgress() {
  const clip = desktopClips[desktopClipIndex];
  const loaded = clip && clip === desktopLoadedClip && audio.readyState > 0;
  if (loaded && Number.isFinite(audio.duration) && audio.duration > 0) clip.duration = audio.duration;
  const total = desktopClips.every(item => item.duration > 0)
    ? desktopClips.reduce((sum, item) => sum + item.duration, 0) : 0;
  const elapsed = desktopClips.slice(0, desktopClipIndex).reduce((sum, item) => sum + item.duration, 0)
    + (loaded ? audio.currentTime : 0);
  const pct = total > 0 ? Math.min(100, elapsed / total * 100) : 0;
  setProgress(pct);
  expTimeCur.textContent = formatTime(elapsed);
  expTimeDur.textContent = formatTime(total);
}

async function playDesktopClip(index: number, position = 0, autoplay = true) {
  const clip = desktopClips[index];
  if (!clip) return;
  const request = ++desktopPlayRequest;
  desktopStopped = !autoplay;
  audio.pause();
  desktopLoadedClip = undefined;
  desktopClipIndex = index;
  state.isLoading = true;
  setPlayState('loading');
  updateDesktopProgress();
  try {
    const source = await clip.source;
    if (request !== desktopPlayRequest) return;
    audio.src = source;
    desktopLoadedClip = clip;
    audio.currentTime = position;
    if (autoplay) await audio.play();
    if (request !== desktopPlayRequest) return;
    state.isLoading = false;
    state.isPlaying = autoplay;
    setPlayState(autoplay ? 'playing' : 'paused');
    updatePlayerInfo();
    highlightCurrentAyah();
    audioPlayer.hidden = false;
  } catch (error) {
    if (request !== desktopPlayRequest) return;
    state.isLoading = false;
    setPlayState('paused');
    showToast(getStr('playbackFailed', state.settings.appLang));
    console.error('Audio playback failed', error);
  }
}

function togglePlay() {
  if (state.playerAyahs.length === 0) return;
  if (state.playerIdx === -1) {
    playAyah(state.settings.showBismillah ? 0 : 1);
    return;
  }
  if (playbackState() === 'paused') highlightCurrentAyah();
  if (nativeAndroid) {
    if (!nativeSnapshot?.trackId) playAyah(state.playerIdx);
    else void runNativeCommand(state.isPlaying || state.isLoading ? 'pause' : 'play');
    return;
  }
  if (state.isPlaying || state.isLoading) {
    desktopPlayRequest++;
    desktopStopped = true;
    audio.pause();
    state.isPlaying = false;
    state.isLoading = false;
    setPlayState('paused');
  } else {
    if (!desktopClips.length) {
      playAyah(state.playerIdx);
    } else if (!desktopLoadedClip) {
      void playDesktopClip(desktopClipIndex);
    } else {
      desktopStopped = false;
      state.isPlaying = true;
      setPlayState('playing');
      audio.play().catch(error => {
        if (error.name === 'AbortError') return; // paused again before it started
        state.isPlaying = false;
        setPlayState('paused');
        showToast(getStr('playbackFailed', state.settings.appLang));
      });
    }
  }
}

function startPlayFromView(idx: number) {
  if (currentViewSurahId !== currentPlayerSurahId) {
    currentPlayerSurahId = currentViewSurahId;
    state.playerAyahs = [...state.viewAyahs];
  }
  playAyah(idx);
}

function toggleViewPlay() {
  if (currentViewSurahId === currentPlayerSurahId) {
    togglePlay();
  } else {
    startPlayFromView(!state.settings.showBismillah && state.viewAyahs[0]?.ayah === 0 ? 1 : 0);
  }
}

function prevAyah(autoplay = true) {
  let idx = state.playerIdx - 1;
  if (!state.settings.showBismillah) { while (idx >= 0 && state.playerAyahs[idx]?.ayah === 0) idx--; }
  if (idx >= 0) playAyah(idx, autoplay);
}
function nextAyah(autoplay = true) {
  let idx = state.playerIdx + 1;
  if (!state.settings.showBismillah) { while (idx < state.playerAyahs.length && state.playerAyahs[idx]?.ayah === 0) idx++; }
  if (idx < state.playerAyahs.length) playAyah(idx, autoplay);
}

let activeAyahButton: HTMLElement | null = null;
let highlightedAyah: HTMLElement | null = null;

function currentAyahCard(): HTMLElement | null {
  if (currentViewSurahId !== currentPlayerSurahId) return null;
  return document.getElementById(`ayah-${state.playerAyahs[state.playerIdx]?.ayah}`);
}

type PlayState = 'playing' | 'paused' | 'loading';

function playbackState(): PlayState {
  return state.isLoading ? 'loading' : state.isPlaying ? 'playing' : 'paused';
}

function updatePlayButton(button: HTMLElement, playback: PlayState, playKey: 'play' | 'playSurahAria' = 'play'): string {
  button.classList.toggle('is-playing', playback === 'playing');
  button.classList.toggle('is-loading', playback === 'loading');
  const label = getStr(playback === 'playing' ? 'pause' : playback === 'loading' ? 'buffering' : playKey, state.settings.appLang);
  if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
  return label;
}

function setPlayState(playback: PlayState) {
  updatePlayButton(btnPlay, playback);
  updatePlayButton(expBtnPlay, playback);
  const viewState = currentViewSurahId === currentPlayerSurahId ? playback : 'paused';
  headerPlayText.textContent = updatePlayButton(headerPlayBtn, viewState);

  const nextButton = viewState === 'paused'
    ? null
    : currentAyahCard()?.querySelector<HTMLElement>('.play-ayah-btn') ?? null;
  if (activeAyahButton && activeAyahButton !== nextButton) updatePlayButton(activeAyahButton, 'paused');
  if (nextButton) updatePlayButton(nextButton, viewState);
  activeAyahButton = nextButton;

  updateGridPlaybackState(playback);
}

function updatePlayerInfo() {
  if (state.playerAyahs.length === 0) return;
  const ayah = state.playerAyahs[state.playerIdx];
  if (!ayah) return;
  const lang = state.settings.appLang;
  const surahMeta = SURAHS.find(s => s.id === currentPlayerSurahId);
  const ayahLabel = ayah.ayah === 0
    ? getStr('bismillah', lang)
    : `${getStr('ayahLabel', lang)} ${formatNumber(ayah.ayah, lang)} / ${formatNumber(surahMeta?.ayahCount ?? ayah.ayah, lang)}`;
  const surahName = surahMeta ? (lang === 'en' ? surahMeta.english : surahMeta.bengali) : '-';

  playerSurahName.textContent = surahName;
  playerAyahLabel.textContent = ayahLabel;
  expSurahName.textContent    = surahName;
  expAyahLabel.textContent    = ayahLabel;
  playerInfo.setAttribute('aria-label', getStr('openPlayingSurahAria', lang));

  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: surahName,
      artist: ayahLabel,
      album: getStr('appTitle', state.settings.appLang),
      artwork: [
        { src: '/favicon.png', sizes: '96x96', type: 'image/png' }
      ]
    });
  }

  updateGridPlaybackState();
  renderFocus();
}

function highlightCurrentAyah(scrollIntoView = true) {
  const playingCard = currentAyahCard();
  if (highlightedAyah !== playingCard) {
    highlightedAyah?.classList.remove('playing');
    playingCard?.classList.add('playing');
    highlightedAyah = playingCard;
    playingCardResize.disconnect();
    if (playingCard) {
      playingCardResize.observe(playingCard);
      const before = playingCard.previousElementSibling;
      if (before) playingCardResize.observe(before);
    }
  }
  if (scrollIntoView && playingCard) scrollToPlayingCard(playingCard);
}

// Cards get their real height only near the screen, so a long smooth scroll
// would miss its target. Jump when the card is far away.
function scrollToPlayingCard(card: HTMLElement) {
  const top = ayahScrollTop(card);
  if (Math.abs(top - window.scrollY) > 2 * window.innerHeight) jumpTo(top);
  else window.scrollTo({ top, behavior: 'smooth' });
}

// Rotating the phone or a late image changes the size of the card or the one
// above it and moves the playing ayah off its place.
const playingCardResize = new ResizeObserver(() => {
  const card = currentAyahCard();
  if (card && playbackState() !== 'paused') scrollToPlayingCard(card);
});

// Centres a card between the app bar and the player. A card taller than that
// space starts just below the app bar so its first line stays visible.
function ayahScrollTop(card: HTMLElement): number {
  const top = siteHeader.offsetTop + siteHeader.offsetHeight;
  const bottom = audioPlayer.hidden ? window.innerHeight : audioPlayer.offsetTop;
  const rect = card.getBoundingClientRect();
  return window.scrollY + rect.top - top - Math.max(0, (bottom - top - rect.height) / 2);
}

// Centre the view on an ayah without animating, so a return to the playing
// surah lands on the active verse in the same frame it is shown.
function positionOnAyah(ayah?: number): boolean {
  if (ayah == null) return false;
  const card = document.getElementById(`ayah-${ayah}`);
  if (!card) return false;
  jumpTo(ayahScrollTop(card));
  return true;
}

// Reconnects a freshly displayed surah to the background player and reports
// the ayah the view should land on when playback is already positioned here.
function viewedPlayingAyah(id: number): number | undefined {
  const hasNativeTrack = !!(nativeSnapshot?.trackId || nativeSnapshot?.resumeTrackId);
  if (currentPlayerSurahId === id && (state.isPlaying || hasNativeTrack)) {
    return state.playerAyahs[state.playerIdx]?.ayah;
  }
}

function settleViewPlayback(id: number, autoplay: boolean): number | undefined {
  const hasNativeTrack = !!(nativeSnapshot?.trackId || nativeSnapshot?.resumeTrackId);
  const playingHere = currentPlayerSurahId === id && (state.isPlaying || hasNativeTrack);
  if (playingHere) {
    highlightCurrentAyah(false);
    setPlayState(playbackState());
  }
  const playingAyah = playingHere ? state.playerAyahs[state.playerIdx]?.ayah : undefined;

  if (autoplay && currentPlayerSurahId === id && (state.isPlaying || state.isLoading)) {
    return playingAyah;
  }
  const firstIdx = !state.settings.showBismillah && state.viewAyahs[0]?.ayah === 0 ? 1 : 0;
  if (autoplay) {
    currentPlayerSurahId = id;
    state.playerAyahs = state.viewAyahs;
    if (firstIdx < state.playerAyahs.length) playAyah(firstIdx);
    return playingAyah;
  }
  if (!state.isPlaying && !state.isLoading && !hasNativeTrack) {
    currentPlayerSurahId = id;
    state.playerAyahs = state.viewAyahs;
    state.playerIdx = firstIdx;
    if (!nativeAndroid) {
      desktopPlayRequest++;
      desktopClips = [];
      desktopLoadedClip = undefined;
    }
    updatePlayerInfo();
    setPlayState('paused');
  }
  return playingAyah;
}

// ── Focus view: the full-screen player shows the ayah itself ─────────────
const SPEEDS = [1, 1.25, 1.5, 0.75];
let focusKey = '';

function focusAyah(ayah: AyahData | undefined, scripts: string[], current: boolean): HTMLElement {
  const box = document.createElement('div');
  box.className = `focus-ayah ${current ? 'current' : 'side'}`;
  if (!current) box.setAttribute('aria-hidden', 'true');
  if (!ayah || (ayah.ayah === 0 && !state.settings.showBismillah)) return box;
  for (const script of scripts) {
    const img = new Image();
    img.alt = current ? ayahAlt(ayah.ayah, script) : '';
    const fail = () => {
      if (current) img.replaceWith(imageError());
      else img.remove();
      layoutFocus();
    };
    img.onload = layoutFocus;
    img.onerror = fail;
    void ayahImageSrc(ayah, script).then(src => { img.src = src; }, fail);
    box.append(img);
  }
  return box;
}

function renderFocus() {
  if (!playerExpanded.classList.contains('open')) return;
  const { playerAyahs, playerIdx } = state;
  const ayah = playerAyahs[playerIdx];
  if (!ayah) return;
  const scripts = state.settings.multiScripts.length ? state.settings.multiScripts : ['arabicP'];
  const key = `${ayah.surah}:${ayah.ayah}`;
  if (key === focusKey) return;
  focusKey = key;
  // Neighbours show only their first script, so the current ayah keeps the room.
  focusStage.replaceChildren(
    focusAyah(playerAyahs[playerIdx - 1], scripts.slice(0, 1), false),
    focusAyah(ayah, scripts, true),
    focusAyah(playerAyahs[playerIdx + 1], scripts.slice(0, 1), false),
  );
}

// Fits every chosen script on screen at one shared scale. A very long ayah
// stops shrinking at a readable size and scrolls instead.
function layoutFocus() {
  const current = focusStage.querySelector<HTMLElement>('.focus-ayah.current');
  if (!current) return;
  const sides = [...focusStage.querySelectorAll<HTMLElement>('.focus-ayah.side')];
  for (const img of focusStage.querySelectorAll<HTMLImageElement>('.side img')) {
    img.style.width = `${img.naturalWidth * 0.45}px`;
  }
  const images = [...current.querySelectorAll('img')];
  if (images.some(img => !img.naturalWidth)) return;
  const gaps = 48 + (images.length - 1) * 16;
  const room = focusStage.clientHeight - gaps - sides.reduce((sum, side) => sum + side.offsetHeight, 0);
  const tall = images.reduce((sum, img) => sum + img.naturalHeight, 0);
  const width = Math.min(focusStage.clientWidth, 1000);
  const scale = Math.max(0.5, Math.min(width / FULL_LINE, room / tall, 1.8));
  for (const img of images) img.style.width = `${img.naturalWidth * scale}px`;
  current.classList.add('ready');
}

function setupFocusView() {
  // Playing moves on and keeps playing; paused only shows the other ayah.
  const step = (direction: number) => {
    const playing = state.isPlaying || state.isLoading;
    if (direction > 0) nextAyah(playing);
    else prevAyah(playing);
  };
  expandBtn.addEventListener('click', () => {
    setPanelOpen(playerExpanded, true, expandBtn, expandedClose);
    enterPanel();
    focusKey = '';
    renderFocus();
  });
  expandedClose.addEventListener('click', () => dismissPanels());
  $('focus-share-btn').addEventListener('click', () => { const ayah = state.playerAyahs[state.playerIdx]; if (ayah) shareAyah(ayah); });
  playerExpanded.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') step(-1);
    else if (event.key === 'ArrowRight') step(1);
  });

  // Swipe sideways for another ayah, down to close.
  let startX = 0, startY = 0, scrolled = false;
  focusStage.addEventListener('touchstart', ({ touches }) => {
    startX = touches[0].clientX;
    startY = touches[0].clientY;
    scrolled = (focusStage.querySelector('.current')?.scrollTop ?? 0) > 0;
  }, { passive: true });
  focusStage.addEventListener('touchend', ({ changedTouches }) => {
    const dx = changedTouches[0].clientX - startX, dy = changedTouches[0].clientY - startY;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
    else if (dy > 80 && !scrolled) dismissPanels();
  }, { passive: true });
  new ResizeObserver(layoutFocus).observe(focusStage);
}

function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

function setProgress(percent: number) {
  const transform = `scaleX(${percent / 100})`;
  if (progressFill.style.transform !== transform) {
    progressFill.style.transform = expProgressFill.style.transform = transform;
  }
}

function setupAudioEvents() {
  if (nativeAndroid) {
    let polling = false;
    const refresh = async () => {
      if (document.hidden || polling || nativeMutation) return;
      const request = nativeRequest;
      polling = true;
      try {
        const snapshot = await nativeCommand('state');
        if (request === nativeRequest && !nativeMutation) applyNativeState(snapshot);
      } catch (err) {
        console.error('Unable to read Android playback state', err);
      } finally {
        polling = false;
      }
    };
    // Check more often while loading, so the button changes as soon as audio starts.
    let tick = 0;
    window.setInterval(() => { if (state.isLoading || ++tick % 4 === 0) void refresh(); }, 90);
    document.addEventListener('visibilitychange', () => void refresh());
  }
  audio.addEventListener('loadstart', () => { if (state.isLoading) setPlayState('loading'); });
  audio.addEventListener('playing', () => { state.isPlaying = true; setPlayState('playing'); });
  audio.addEventListener('pause', () => {
    // Reaching the end also pauses; what happens next is decided by 'ended'.
    if (audio.ended) return;
    state.isPlaying = false;
    setPlayState(playbackState());
  });
  
  audio.addEventListener('timeupdate', updateDesktopProgress);
  audio.addEventListener('durationchange', updateDesktopProgress);

  audio.addEventListener('ended', () => {
    if (desktopStopped) return;
    if (desktopClipIndex + 1 < desktopClips.length) {
      void playDesktopClip(desktopClipIndex + 1);
      return;
    }
    const { repeat, autoAdvance, autoNextSurah } = state.settings;
    state.repeatCount++;
    if (repeat === 0 || state.repeatCount < repeat) {
      void playDesktopClip(0);
    } else if (autoAdvance && state.playerIdx < state.playerAyahs.length - 1) {
      state.repeatCount = 0;
      nextAyah();
    } else if (autoNextSurah && state.playerIdx === state.playerAyahs.length - 1 &&
        currentPlayerSurahId && currentPlayerSurahId < 114) {
      void showSurah(currentPlayerSurahId + 1, true);
    } else {
      state.isPlaying = false;
      setPlayState('paused');
      state.repeatCount = 0;
    }
  });

  audio.addEventListener('error', () => {
    state.isLoading = false;
    state.isPlaying = false;
    setPlayState('paused');
  });

  function seekTo(e: MouseEvent, track: HTMLElement) {
    const rect = track.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    if (nativeAndroid) {
      if (nativeSnapshot?.durationMs) {
        void runNativeCommand('seek', { positionMs: Math.round(pct * nativeSnapshot.durationMs) });
      }
      return;
    }
    if (desktopClips.length === 0 || desktopClips.some(clip => clip.duration <= 0)) return;
    let position = pct * desktopClips.reduce((sum, clip) => sum + clip.duration, 0);
    const index = desktopClips.findIndex((clip, i) => {
      if (position < clip.duration || i === desktopClips.length - 1) return true;
      position -= clip.duration;
      return false;
    });
    if (index === desktopClipIndex) audio.currentTime = position;
    else void playDesktopClip(index, position, !audio.paused);
  }
  progressWrap.addEventListener('click', (e) => seekTo(e, progressWrap));
  expProgressTrack.addEventListener('click', (e) => seekTo(e, expProgressTrack));

  btnPlay.addEventListener('click', togglePlay);
  if (headerPlayBtn) headerPlayBtn.addEventListener('click', toggleViewPlay);
  btnPrev.addEventListener('click', () => prevAyah());
  if (btnGlobalPrevSurah) {
    btnGlobalPrevSurah.addEventListener('click', () => {
      if (currentPlayerSurahId && currentPlayerSurahId > 1) {
        void showSurah(currentPlayerSurahId - 1, true);
      }
    });
  }
  if (btnGlobalNextSurah) {
    btnGlobalNextSurah.addEventListener('click', () => {
      if (currentPlayerSurahId && currentPlayerSurahId < 114) {
        void showSurah(currentPlayerSurahId + 1, true);
      }
    });
  }
  btnNext.addEventListener('click', () => nextAyah());
  expBtnPlay.addEventListener('click', togglePlay);
  expBtnPrev.addEventListener('click', () => prevAyah());
  expBtnNext.addEventListener('click', () => nextAyah());
  
  setupFocusView();

  function syncMuteIcon(muted: boolean) {
    [btnMute, expBtnMute].forEach(btn => {
      (btn.querySelector('.icon-vol') as HTMLElement).style.display = muted ? 'none' : '';
      (btn.querySelector('.icon-muted') as HTMLElement).style.display = muted ? '' : 'none';
    });
  }
  function toggleMute() {
    state.isMuted = !state.isMuted;
    audio.muted = state.isMuted;
    syncMuteIcon(state.isMuted);
    if (nativeAndroid) void runNativeCommand('volume', { volume: state.isMuted ? 0 : state.volume });
  }
  btnMute.addEventListener('click', toggleMute);
  expBtnMute.addEventListener('click', toggleMute);

  volSlider.addEventListener('input', () => {
    state.volume = parseFloat(volSlider.value);
    audio.volume = state.volume;
    if (nativeAndroid) void runNativeCommand('volume', { volume: state.volume });
    if (state.volume === 0) { state.isMuted = true; syncMuteIcon(true); }
    else { state.isMuted = false; syncMuteIcon(false); audio.muted = false; }
  });

  const REPEAT_MODES = [1, 2, 3, 5, 0];
  function cycleRepeat() {
    const idx = REPEAT_MODES.indexOf(state.settings.repeat);
    state.settings.repeat = REPEAT_MODES[(idx + 1) % REPEAT_MODES.length];
    const r = state.settings.repeat;
    [btnRepeat, expBtnRepeat].forEach(btn => btn.classList.toggle('active', r !== 1));
    repeatBadge.hidden = r === 1;
    repeatBadge.textContent = r === 0 ? '∞' : String(r);
    saveSettings(state.settings);
    syncSettingsUI();
    refreshNativeQueue();
  }
  [btnRepeat, expBtnRepeat].forEach(btn => btn.addEventListener('click', cycleRepeat));

  expBtnSpeed.addEventListener('click', () => {
    state.settings.speed = SPEEDS[(SPEEDS.indexOf(state.settings.speed) + 1) % SPEEDS.length];
    saveSettings(state.settings);
    syncSettingsUI();
    if (nativeAndroid) void runNativeCommand('speed', { speed: state.settings.speed });
  });
  
  if (!nativeAndroid && 'mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', togglePlay);
    navigator.mediaSession.setActionHandler('pause', togglePlay);
    navigator.mediaSession.setActionHandler('previoustrack', () => prevAyah());
    navigator.mediaSession.setActionHandler('nexttrack', () => nextAyah());
  }

  // Tapping the mini player returns to the surah that is playing.
  playerInfo.style.cursor = 'pointer';
  playerInfo.tabIndex = 0;
  playerInfo.setAttribute('role', 'button');
  const openPlayingSurah = () => {
    if (!currentPlayerSurahId) return;
    const ayah = state.playerAyahs[state.playerIdx]?.ayah;
    if (currentViewSurahId === currentPlayerSurahId) {
      positionOnAyah(ayah);
      return;
    }
    void showSurah(currentPlayerSurahId, false, ayah);
  };
  playerInfo.addEventListener('click', openPlayingSurah);
  playerInfo.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    openPlayingSurah();
  });
}

// ── App Settings UI ──────────────────────────────
function setPanelOpen(panel: HTMLElement, open: boolean, trigger: HTMLElement, close: HTMLElement) {
  if (!open && panel.contains(document.activeElement)) trigger.focus({ preventScroll: true });
  panel.inert = !open;
  panel.classList.toggle('open', open);
  panel.setAttribute('aria-hidden', String(!open));
  if (open) close.focus({ preventScroll: true });
}

function openSettings() {
  setPanelOpen(settingsPanel, true, settingsTrigger, settingsClose);
  enterPanel();
  settingsOverlay.classList.add('visible');
}
function hideSettings() {
  setPanelOpen(settingsPanel, false, settingsTrigger, settingsClose);
  settingsOverlay.classList.remove('visible');
}

function setupMainMenu() {
  mainMenuTrigger.addEventListener('click', () => {
    setPanelOpen(mainMenuPanel, true, mainMenuTrigger, $('main-menu-close'));
    mainMenuOverlay.classList.add('visible');
    enterPanel();
  });
  mainMenuOverlay.addEventListener('click', () => dismissPanels());
  $('main-menu-close').addEventListener('click', () => dismissPanels());
  btnCancelDelete.addEventListener('click', () => dismissPanels());
  btnConfirmDelete.addEventListener('click', () => { answerDialog?.('delete'); dismissPanels(); });
  btnResumeDownload.addEventListener('click', () => { answerDialog?.('resume'); dismissPanels(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && panelEntry && !document.querySelector('dialog[open]')) dismissPanels(); });
}

function hideMenus() {
  setPanelOpen(mainMenuPanel, false, mainMenuTrigger, $('main-menu-close'));
  setPanelOpen(surahListPanel, false, $('surah-list-trigger'), surahListClose);
  mainMenuOverlay.classList.remove('visible');
}

function setupSurahListMenu() {
  surahListClose.addEventListener('click', () => dismissPanels());
  $('surah-list-trigger').addEventListener('click', () => {
    // Built on open so the list exists on a fresh launch and marks the current surah.
    renderList(surahListSearch.value.toLowerCase());
    setPanelOpen(surahListPanel, true, $('surah-list-trigger'), surahListClose);
    mainMenuOverlay.classList.add('visible');
    enterPanel();
    const active = surahMenuListContainer.querySelector('.surah-menu-item.active');
    if (active) active.scrollIntoView({ block: 'center' });
  });
  const renderList = (query: string) => {
    surahMenuListContainer.innerHTML = '';
    const filtered = SURAHS.filter(s => 
      !query || s.bengali.includes(query) || s.english.toLowerCase().includes(query) || s.id.toString() === query
    );
    filtered.forEach(surah => {
      const a = document.createElement('a');
      a.href = "#";
      a.className = `surah-menu-item ${currentViewSurahId === surah.id ? 'active' : ''}`;
      a.innerHTML = `
        <div class="surah-menu-num">${formatNumber(surah.id, state.settings.appLang)}</div>
        <div class="surah-menu-info">
          <div class="surah-menu-name">${state.settings.appLang === 'en' ? surah.english : surah.bengali}</div>
          <div class="surah-menu-meta">${surah.place === "মক্কী" ? getStr("makki", state.settings.appLang) : getStr("madani", state.settings.appLang)} • ${formatNumber(surah.ayahCount, state.settings.appLang)} ${getStr("ayahCountLabel", state.settings.appLang)}</div>
        </div>
        <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px;">
          <div class="surah-menu-arabic" lang="ar" dir="rtl">${surah.arabic}</div>
          ${getStatusIcon(surah.id)}
        </div>
      `;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        dismissPanels(() => { if (currentViewSurahId !== surah.id) void showSurah(surah.id); });
      });
      onDownloadClick(a, surah.id);
      surahMenuListContainer.appendChild(a);
    });
  };
  
  surahListSearch.addEventListener('input', () => renderList(surahListSearch.value.toLowerCase()));
}

function syncSettingsUI() {
  const s = state.settings;
  document.querySelectorAll<HTMLInputElement>('[data-multi]').forEach(inp => {
    inp.checked = s.multiScripts.includes(inp.dataset.multi!);
  });
  autoAdvanceToggle.checked = s.autoAdvance;
  autoNextSurahToggle.checked = s.autoNextSurah;
  bismillahToggle.checked = s.showBismillah;

  document.querySelectorAll<HTMLInputElement>('input[name="audioLang"]').forEach(inp => {
    inp.checked = s.audioLanguages.some(language => language === inp.value);
  });
  
  document.querySelectorAll<HTMLInputElement>('input[name="repeat"]').forEach(inp => {
    inp.checked = parseInt(inp.value) === s.repeat;
    inp.closest('.option-chip')?.classList.toggle('active', parseInt(inp.value) === s.repeat);
  });
  
  const r = s.repeat;
  [btnRepeat, expBtnRepeat].forEach(btn => btn.classList.toggle('active', r !== 1));
  repeatBadge.hidden = r === 1;
  repeatBadge.textContent = r === 0 ? '∞' : String(r);

  audio.defaultPlaybackRate = audio.playbackRate = s.speed;
  expBtnSpeed.textContent = `${formatNumber(s.speed, s.appLang)}×`;
  expBtnSpeed.setAttribute('aria-label', `${getStr('speedAria', s.appLang)} ${expBtnSpeed.textContent}`);
  expBtnSpeed.classList.toggle('active', s.speed !== 1);
}

function setupSettingsUI() {
  settingsTrigger.addEventListener('click', openSettings);
  settingsClose.addEventListener('click', () => dismissPanels());
  settingsOverlay.addEventListener('click', () => dismissPanels());

  syncSettingsUI();

  document.querySelectorAll<HTMLInputElement>('[data-multi]').forEach(inp => {
    inp.addEventListener('change', () => {
      const sc = inp.dataset.multi!;
      if (inp.checked && !state.settings.multiScripts.includes(sc)) {
        state.settings.multiScripts.push(sc);
      } else {
        state.settings.multiScripts = state.settings.multiScripts.filter(s => s !== sc);
      }
      saveSettings(state.settings);
      if (currentViewSurahId) {
        renderAyahs(state.viewAyahs);
        highlightCurrentAyah();
        setPlayState(playbackState());
      }
    });
  });

  autoAdvanceToggle.addEventListener('change', () => {
    state.settings.autoAdvance = autoAdvanceToggle.checked;
    saveSettings(state.settings);
    refreshNativeQueue();
  });
  autoNextSurahToggle.addEventListener('change', () => {
    state.settings.autoNextSurah = autoNextSurahToggle.checked;
    saveSettings(state.settings);
    refreshNativeQueue();
  });
  bismillahToggle.addEventListener('change', () => { 
    state.settings.showBismillah = bismillahToggle.checked; 
    saveSettings(state.settings); 
    refreshNativeQueue();
    if(currentViewSurahId) {
      renderAyahs(state.viewAyahs);
      highlightCurrentAyah();
      setPlayState(playbackState());
    }
  });

  document.querySelectorAll<HTMLInputElement>('input[name="audioLang"]').forEach(inp => {
    inp.addEventListener('change', () => {
      const selected = new Set(state.settings.audioLanguages);
      const language = AUDIO_LANGUAGES.find(value => value === inp.value);
      if (!language) return;
      if (inp.checked) selected.add(language);
      else selected.delete(language);
      if (selected.size > 0) {
        state.settings.audioLanguages = AUDIO_LANGUAGES.filter(value => selected.has(value));
        saveSettings(state.settings);
        if (nativeAndroid) refreshNativeQueue(true);
        else if (desktopClips.length) playAyah(state.playerIdx, state.isPlaying || state.isLoading);
      }
      syncSettingsUI();
    });
  });
  
  document.querySelectorAll<HTMLInputElement>('input[name="repeat"]').forEach(inp => {
    inp.addEventListener('change', () => {
      state.settings.repeat = parseInt(inp.value);
      syncSettingsUI();
      saveSettings(state.settings);
      refreshNativeQueue();
    });
  });
}

function setupThemeToggle() {
  const currentTheme = localStorage.getItem('qr-theme') || 'dark';
  document.documentElement.setAttribute('data-theme', currentTheme);
  // Status/navigation bar icons must contrast with the theme behind them.
  const syncSystemBars = async (theme: string) => {
    if (!nativeAndroid) return;
    const bars = await invoke<{ top: number; bottom: number }>('plugin:quran-playback|dispatch',
      { action: 'systemBars', payload: { light: theme === 'light' } }).catch(() => null);
    if (!bars) return;
    document.documentElement.style.setProperty('--bar-top', `${bars.top}px`);
    document.documentElement.style.setProperty('--bar-bottom', `${bars.bottom}px`);
  };
  void syncSystemBars(currentTheme);
  window.addEventListener('resize', () => void syncSystemBars(document.documentElement.dataset.theme!));
  
  const iconSun = themeBtn.querySelector(".icon-sun") as HTMLElement;
  const iconMoon = themeBtn.querySelector(".icon-moon") as HTMLElement;
  if (currentTheme === "dark") { iconSun.style.display = ""; iconMoon.style.display = "none"; }
  else { iconSun.style.display = "none"; iconMoon.style.display = ""; }

  themeBtn.addEventListener("click", () => {
    document.documentElement.classList.add('theme-switching');
    const t = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", t);
    localStorage.setItem('qr-theme', t);
    void syncSystemBars(t);
    if (t === "dark") { iconSun.style.display = ""; iconMoon.style.display = "none"; }
    else { iconSun.style.display = "none"; iconMoon.style.display = ""; }
    setTimeout(() => document.documentElement.classList.remove('theme-switching'), 50);
  });
}

function renderFilteredGrid() {
  const query = searchInput.value.trim().toLowerCase().replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09e6));
  renderGrid(SURAHS.filter(s => {
    const matchFilter = currentFilter === 'all' || s.place === currentFilter;
    const matchQuery = !query || s.bengali.includes(query) || s.english.toLowerCase().includes(query)
      || s.arabic.includes(query) || String(s.id) === query;
    return matchFilter && matchQuery;
  }));
}

function setupFilters() {
  document.addEventListener('submit', (event) => {
    event.preventDefault(); // results follow the typing; Enter only closes the keyboard
    (document.activeElement as HTMLElement | null)?.blur();
  });
  searchInput.addEventListener('input', renderFilteredGrid);
  filterBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      currentFilter = btn.dataset.filter!;
      filterBtns.forEach(b => b.classList.toggle('active', b === btn));
      renderFilteredGrid();
    });
  });
}

init();
