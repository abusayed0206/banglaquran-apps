import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { SURAHS } from "./data/surahs";
import "./styles.css";
import { applyTranslations } from "./translate";
import { formatNumber, getStr, AppLanguage } from "./i18n";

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
const nativeAndroid = /Android/i.test(navigator.userAgent);

interface NativePlaybackState {
  isPlaying: boolean;
  buffering: boolean;
  positionMs: number;
  durationMs: number;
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
    showBismillah: boolean;
    theme:        string;
    audioLang:    string;
    appLang:      AppLanguage;
  };
  repeatCount: number;
  downloadStatuses: Record<number, string>;
}

function defaultSettings() {
  return {
    multiScripts: ['arabicP', 'bengaliT'],
    autoAdvance: true,
    autoNextSurah: true,
    repeat: 1,
    showBismillah: true,
    theme: 'dark',
    audioLang: 'arabic',
    appLang: 'bn',
  };
}

function loadSettings() {
  try {
    const s = localStorage.getItem('qr-settings');
    return s ? { ...defaultSettings(), ...JSON.parse(s) } : defaultSettings();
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

const screenHome = $('screen-home');
const screenSurah = $('screen-surah');
const screenAbout = $('screen-about');
const screenAck = $('screen-ack');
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
const navAck = $('nav-ack');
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
const playerSurahNum = $('player-surah-num');
const playerSurahName = $('player-surah-name');
const playerAyahLabel = $('player-ayah-label');
const repeatBadge = $('repeat-badge');

// Expanded Player refs
const playerExpanded = $('player-expanded');
const expBtnPlay = $('exp-btn-play');
const expBtnPrev = $('exp-btn-prev');
const expBtnNext = $('exp-btn-next');
const expBtnRepeat = $('exp-btn-repeat');
const expBtnMute = $('exp-btn-mute');
const expProgressFill = $('exp-progress-fill');
const expProgressTrack = $('exp-progress-track');
const expSurahNum = $('exp-surah-num');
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
  topbarTitle.addEventListener('click', showHome);
  navBack.addEventListener('click', () => {
    if (history.state?.page && history.state.page !== 'home') history.back();
    else showHome();
  });
  setupRouteHistory();
  navHomeSidebar.addEventListener('click', () => { closeMainMenu(); showHome(); });
  navAbout.addEventListener('click', () => { closeMainMenu(); showAbout(); });
  navAck.addEventListener('click', () => { closeMainMenu(); showAck(); });

  function confirmDelete(): Promise<boolean> {
    return new Promise(resolve => {
      deleteModalOverlay.style.display = 'flex';
      
      const cleanup = () => {
        btnCancelDelete.removeEventListener('click', onCancel);
        btnConfirmDelete.removeEventListener('click', onConfirm);
        deleteModalOverlay.style.display = 'none';
      };
      
      const onCancel = () => { cleanup(); resolve(false); };
      const onConfirm = () => { cleanup(); resolve(true); };
      
      btnCancelDelete.addEventListener('click', onCancel);
      btnConfirmDelete.addEventListener('click', onConfirm);
    });
  }

  (window as any).handleSurahDownload = async (surahId: number, btnElementId?: string) => {
    const btnElement = btnElementId ? document.getElementById(btnElementId) : null;
    
    if (state.downloadStatuses[surahId] === 'full') {
      const isConfirmed = await confirmDelete();
      if (!isConfirmed) return;
      
      if (btnElement) {
        btnElement.style.opacity = "0.5";
        btnElement.style.pointerEvents = "none";
      } else if (surahId === currentViewSurahId) {
        btnDownloadAll.style.opacity = "0.5";
        btnDownloadAll.style.pointerEvents = "none";
      }
      
      try {
        await invoke("delete_surah_media", { surahId });
        state.downloadStatuses[surahId] = 'none';
        renderFilteredGrid();
        if (surahId === currentViewSurahId) {
          btnDownloadAll.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>`;
        }
      } catch (e) { console.error(e); }
      
      if (btnElement) {
        btnElement.style.opacity = "1";
        btnElement.style.pointerEvents = "auto";
      } else if (surahId === currentViewSurahId) {
        btnDownloadAll.style.opacity = "1";
        btnDownloadAll.style.pointerEvents = "auto";
      }
      return;
    }
    
    // Download logic
    if (btnElement) {
      btnElement.style.opacity = "1"; // We don't disable pointer events so the spin animation runs smoothly
      btnElement.style.pointerEvents = "none";
    }
    
    if (surahId === currentViewSurahId) {
      btnDownloadAll.style.opacity = "0.5";
      btnDownloadAll.style.pointerEvents = "none";
      downloadProgressContainer.style.display = "block";
      downloadProgressText.textContent = getStr('downloadStarting', state.settings.appLang);
    }
    
    state.downloadStatuses[surahId] = 'downloading';
    renderFilteredGrid();
    
    try {
      await invoke("download_surah_media", { surahId });
      state.downloadStatuses[surahId] = 'full';
      renderFilteredGrid();
      if (surahId === currentViewSurahId) {
        downloadProgressText.textContent = getStr("downloadComplete", state.settings.appLang);
        btnDownloadAll.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-success)" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
      }
    } catch (e: any) {
      console.error(e);
      state.downloadStatuses[surahId] = 'none';
      renderFilteredGrid();
      if (surahId === currentViewSurahId) {
        downloadProgressText.textContent = getStr('downloadFailed', state.settings.appLang);
      }
    }
    
    if (surahId === currentViewSurahId) {
      setTimeout(() => {
        downloadProgressContainer.style.display = "none";
        btnDownloadAll.style.opacity = "1";
        btnDownloadAll.style.pointerEvents = "auto";
      }, 2000);
    }
    if (btnElement) {
      btnElement.style.opacity = "1";
      btnElement.style.pointerEvents = "auto";
    }
  };

  btnDownloadAll.addEventListener('click', () => {
    if (currentViewSurahId) (window as any).handleSurahDownload(currentViewSurahId);
  });
  
  listen<string>("download_progress", (event) => {
    if (downloadProgressContainer.style.display !== "none") {
      const lang = state.settings.appLang;
      const progress = event.payload.match(/(\d+)\s+of\s+(\d+)/);
      downloadProgressText.textContent = progress
        ? `${getStr('downloadingAsset', lang)} ${formatNumber(Number(progress[1]), lang)}/${formatNumber(Number(progress[2]), lang)}`
        : event.payload;
    }
  });
}

function setupLangToggle() {
  langBtn.addEventListener("click", () => {
    state.settings.appLang = state.settings.appLang === 'en' ? 'bn' : 'en';
    saveSettings(state.settings);
    applyTranslations(state.settings.appLang);
    renderFilteredGrid();
    if (currentViewSurahId) { updateSurahMetaText(currentViewSurahId); updateAyahsText(); }
    else if (screenAbout.style.display === 'block') topbarTitle.textContent = getStr('aboutTitle', state.settings.appLang);
    else if (screenAck.style.display === 'block') topbarTitle.textContent = getStr('ackTitle', state.settings.appLang);
    surahListSearch.dispatchEvent(new Event('input'));
    if (state.playerAyahs.length > 0) updatePlayerInfo();
    setPlayState(state.isLoading ? 'loading' : state.isPlaying ? 'playing' : 'paused');
  });
}

// ── Search & Filter ──────────────────────────────
function setPage(page: 'home' | 'surah' | 'about' | 'ack') {
  siteHeader.dataset.page = page;
  navBack.hidden = page === 'home';
  mainMenuTrigger.hidden = page !== 'home';
}

let suppressRoute = false;

function syncRoute(page: 'home' | 'surah' | 'about' | 'ack', id?: number) {
  if (suppressRoute) return;
  const current = history.state as { page?: string; id?: number } | null;
  if (current?.page === page && current?.id === id) return;
  const hash = page === 'home' ? '#/' : page === 'surah' ? `#/surah/${id}` : `#/${page}`;
  history.pushState({ page, id }, '', hash);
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
    history.replaceState({ page: 'home' }, '', location.hash && location.hash !== '#' ? location.hash : '#/');
  }
  window.addEventListener('popstate', (event) => {
    closeMainMenu();
    closeSettings();
    if (playerExpanded.classList.contains('open')) {
      setPanelOpen(playerExpanded, false, expandBtn, expandedClose);
    }
    const route = (event.state ?? { page: 'home' }) as { page: string; id?: number };
    suppressRoute = true;
    if (route.page === 'surah' && route.id) void showSurah(route.id);
    else if (route.page === 'about') showAbout();
    else if (route.page === 'ack') showAck();
    else showHome();
    suppressRoute = false;
  });
}

function showHome() {
  viewRequest++;
  screenSurah.style.display = 'none';
  screenAbout.style.display = 'none';
  screenAck.style.display = 'none';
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
  screenHome.style.display = 'none';
  screenSurah.style.display = 'none';
  screenAck.style.display = 'none';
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

function showAck() {
  viewRequest++;
  screenHome.style.display = 'none';
  screenSurah.style.display = 'none';
  screenAbout.style.display = 'none';
  screenAck.style.display = 'block';
  btnDownloadAll.style.display = 'none';
  setPage('ack');
  syncRoute('ack');
  topbarTitle.textContent = getStr("ackTitle", state.settings.appLang);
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

async function showSurah(id: number, autoplay = false) {
  const request = ++viewRequest;
  currentViewSurahId = id;
  
  // Only sync the view play state to match the background player
  screenHome.style.display = 'none';
  screenAbout.style.display = 'none';
  screenAck.style.display = 'none';
  screenSurah.style.display = 'block';
  btnDownloadAll.style.display = 'inline-flex';
  setPage('surah');
  syncRoute('surah', id);
  window.scrollTo(0, 0);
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
  
  if (state.downloadStatuses[id] === 'full') {
    btnDownloadAll.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-success)" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
  } else {
    btnDownloadAll.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>`;
  }
  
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

  loadingState.hidden = false;
  ayahList.hidden = true;
  errorState.hidden = true;
  ayahList.innerHTML = '';
  
  try {
    const data: any = JSON.parse(await invoke("get_surah", { surahId: id }));
    if (request !== viewRequest) return;
    const rawAyahs = Array.isArray(data) ? data : (data.ayahs || []);
    state.viewAyahs = rawAyahs.map((a: any) => ({ ...a, surah: id }));
    loadingState.hidden = true;
    ayahList.hidden = false;
    renderAyahs(state.viewAyahs);
    if (currentPlayerSurahId === id && (state.isPlaying || nativeSnapshot?.trackId || nativeSnapshot?.resumeTrackId)) {
      highlightCurrentAyah();
      setPlayState(state.isLoading ? 'loading' : state.isPlaying ? 'playing' : 'paused');
    }
    
    if (autoplay) {
      currentPlayerSurahId = currentViewSurahId;
      state.playerAyahs = state.viewAyahs;
      const startIdx = (!state.settings.showBismillah && state.playerAyahs[0]?.ayah === 0) ? 1 : 0;
      if (startIdx < state.playerAyahs.length) playAyah(startIdx);
    } else if (!state.isPlaying && !state.isLoading && !nativeSnapshot?.trackId && !nativeSnapshot?.resumeTrackId) {
      currentPlayerSurahId = currentViewSurahId;
      state.playerAyahs = state.viewAyahs;
      state.playerIdx = (!state.settings.showBismillah && state.playerAyahs[0]?.ayah === 0) ? 1 : 0;
      const startAyah = state.playerAyahs[state.playerIdx];
      if (startAyah && !nativeAndroid) {
        audio.src = audioUrl(startAyah);
        audio.load();
      }
      updatePlayerInfo();
      setPlayState('paused');
    }
  } catch (e: any) {
    if (request !== viewRequest) return;
    loadingState.hidden = true;
    errorState.hidden = false;
    errorMsg.textContent = `${getStr("dataLoadFailed", state.settings.appLang)}: ${e}`;
    retryBtn.onclick = () => showSurah(id);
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


function updateAyahsText() {
  const badges = document.querySelectorAll('.ayah-num-badge');
  badges.forEach(badge => {
    const article = badge.closest('.ayah-card');
    if (article) {
      const idStr = article.getAttribute('id');
      if (idStr) {
        const num = parseInt(idStr.replace('ayah-', ''));
        badge.textContent = formatNumber(num, state.settings.appLang);
      }
    }
  });
  const labels = document.querySelectorAll('.img-label');
  labels.forEach(lbl => {
    const wrap = lbl.closest('.ayah-img-wrap');
    if (wrap) {
      const sc = wrap.getAttribute('data-script');
      if (sc) lbl.textContent = getScriptLabel(sc, state.settings.appLang);
    }
  });
  const imgs = document.querySelectorAll('.ayah-img');
  imgs.forEach(img => {
    const article = img.closest('.ayah-card');
    if (article) {
      const idStr = article.getAttribute('id');
      if (idStr) {
        const num = parseInt(idStr.replace('ayah-', ''));
        if (num !== 0) {
            img.setAttribute('alt', `${getStr("ayahLabel", state.settings.appLang)} ${formatNumber(num, state.settings.appLang)}`);
        }
      }
    }
  });
}

// ── Rendering Grid & Ayahs ──────────────────────────────
function getStatusIcon(id: number) {
  const lang = state.settings.appLang;
  if (state.downloadStatuses[id] === 'full') {
    return `<button class="card-dl is-downloaded tooltip tooltip-left" id="grid-dl-btn-${id}" data-tooltip="${getStr('downloadTooltip', lang)}" aria-label="${getStr('downloadTooltip', lang)}">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>
    </button>`;
  }
  if (state.downloadStatuses[id] === 'downloading') {
    return `<button class="card-dl is-downloading" id="grid-dl-btn-${id}" aria-label="${getStr('downloadingTooltip', lang)}" title="${getStr('downloadingTooltip', lang)}">
      <svg class="animate-spin" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>
    </button>`;
  }
  return `<button class="card-dl" id="grid-dl-btn-${id}" aria-label="${getStr('downloadSurahTooltip', lang)}" title="${getStr('downloadSurahTooltip', lang)}">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
  </button>`;
}

function playButtonMarkup(id: number): string {
  const lang = state.settings.appLang;
  return `<button class="card-play" data-surah="${id}" aria-label="${getStr('playSurahAria', lang)}" title="${getStr('playSurahAria', lang)}">
    <svg class="icon-play" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
    <svg class="icon-pause" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" style="display:none"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
    <svg class="icon-loading" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="display:none;animation:spin 0.8s linear infinite"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
  </button>`;
}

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
        <span class="num-text font-bengali" style="font-size: 1.05rem; font-weight: bold; color: var(--color-gold);">${formatNumber(surah.id, state.settings.appLang)}</span>
      </div>
      <div class="card-info">
        <div class="card-names">
          <span class="card-bengali font-bengali">${state.settings.appLang === 'en' ? surah.english : surah.bengali}</span>
          <span class="card-meta">
            <span class="badge ${surah.place === 'মক্কী' ? 'badge-gold' : 'badge-green'}" style="padding: 2px 6px; font-size: 0.72rem;">${surah.place === 'মক্কী' ? getStr('makki', state.settings.appLang) : getStr('madani', state.settings.appLang)}</span>
            <span style="font-size: 0.78rem;">${formatNumber(surah.ayahCount, state.settings.appLang)} ${getStr("ayahCountLabel", state.settings.appLang)}</span>
          </span>
        </div>
      </div>
      <span class="card-arabic" lang="ar" dir="rtl">${surah.arabic}</span>
      <div class="card-actions">
        ${playButtonMarkup(surah.id)}
        ${getStatusIcon(surah.id)}
      </div>
    `;
    a.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      showSurah(surah.id);
    });
    surahGrid.appendChild(a);

    const dlBtn = document.getElementById(`grid-dl-btn-${surah.id}`);
    if (dlBtn) {
      dlBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if ((window as any).handleSurahDownload) {
          (window as any).handleSurahDownload(surah.id, `grid-dl-btn-${surah.id}`);
        }
      });
    }

    const playBtn = a.querySelector('.card-play');
    if (playBtn) {
      playBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        void playSurahFromGrid(surah.id);
      });
    }
  });
  resultsCount.textContent = formatNumber(surahs.length, state.settings.appLang);
  updateGridPlaybackState();
}

let gridPlayRequest = 0;
let gridPendingSurahId: number | null = null;

async function playSurahFromGrid(id: number) {
  if (currentPlayerSurahId === id && (state.isPlaying || state.isLoading)) {
    togglePlay();
    return;
  }
  if (gridPendingSurahId === id) return;
  const request = ++gridPlayRequest;
  gridPendingSurahId = id;
  setPlayState('loading');
  try {
    const data: any = JSON.parse(await invoke("get_surah", { surahId: id }));
    if (request !== gridPlayRequest) return;
    const rawAyahs = Array.isArray(data) ? data : (data.ayahs || []);
    if (rawAyahs.length === 0) throw new Error('empty surah');
    const ayahs: AyahData[] = rawAyahs.map((a: any) => ({ ...a, surah: id }));
    currentPlayerSurahId = id;
    state.playerAyahs = ayahs;
    state.playerIdx = (!state.settings.showBismillah && ayahs[0]?.ayah === 0) ? 1 : 0;
    audioPlayer.hidden = false;
    document.body.classList.add('has-global-player');
    updatePlayerInfo();
    playAyah(state.playerIdx);
  } catch (e) {
    if (request !== gridPlayRequest) return;
    console.error('Could not start surah playback from the list', e);
    state.isLoading = false;
    setPlayState('paused');
  } finally {
    if (request === gridPlayRequest) {
      gridPendingSurahId = null;
      updateGridPlaybackState();
    }
  }
}

function updateGridPlaybackState() {
  const buttons = document.querySelectorAll<HTMLButtonElement>('.card-play');
  if (buttons.length === 0) return;
  const active = state.isPlaying || state.isLoading;
  buttons.forEach(btn => {
    const id = Number(btn.dataset.surah);
    const isCurrent = currentPlayerSurahId === id;
    const isPending = gridPendingSurahId === id;
    const playing = isCurrent && active && !isPending;
    btn.classList.toggle('is-active', playing);
    (btn.querySelector('.icon-play') as HTMLElement).style.display = playing || isPending ? 'none' : 'block';
    (btn.querySelector('.icon-pause') as HTMLElement).style.display = playing ? 'block' : 'none';
    (btn.querySelector('.icon-loading') as HTMLElement).style.display = isPending || (isCurrent && state.isLoading) ? 'block' : 'none';
    const card = btn.closest('.surah-card');
    if (card) card.classList.toggle('is-playing', playing);
    const label = isCurrent
      ? getStr(playing ? 'pauseSurahAria' : 'playSurahAria', state.settings.appLang)
      : getStr('playSurahAria', state.settings.appLang);
    btn.setAttribute('aria-label', label);
    btn.title = label;
  });
}

// ── Render ────────────────────────────────────────────────────────────────
function imageUrl(ayah: AyahData, code: string): string {
  const base = code.startsWith('bengali') ? BASE_BN : (code.startsWith('english') ? BASE_EN : BASE_AR);
  
  // Check locals first
  if (code === 'bengaliP' && ayah.images?.bengaliPLocal) return convertFileSrc(ayah.images.bengaliPLocal);
  if (code === 'bengaliT' && ayah.images?.bengaliTLocal) return convertFileSrc(ayah.images.bengaliTLocal);
  if (code === 'englishP' && ayah.images?.englishPLocal) return convertFileSrc(ayah.images.englishPLocal);
  if (code === 'englishT' && ayah.images?.englishTLocal) return convertFileSrc(ayah.images.englishTLocal);
  if (code.startsWith('arabic') && ayah.images?.arabicLocal) return convertFileSrc(ayah.images.arabicLocal);

  // Fallback to remote URLs based on deterministic paths
  if (code.startsWith('arabic')) return `${base}/images/${ayah.surah}/${ayah.surah}-${ayah.ayah}.png`;
  return `${base}/images/${code}/${ayah.surah}/${ayah.surah}-${ayah.ayah}.png`;
}

function audioUrl(ayah: AyahData): string {
  const lang = state.settings.audioLang;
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

function renderAyahs(ayahs: AyahData[]) {
  const s = state.settings;
  const toShow = s.showBismillah ? ayahs : ayahs.filter(a => a.ayah !== 0);
  const scripts = s.multiScripts.length > 0 ? s.multiScripts : ['arabicP'];

  ayahList.innerHTML = '';
  toShow.forEach((ayah) => {
    const isBismillah = ayah.ayah === 0;
    const realIdx = ayahs.indexOf(ayah);

    const card = document.createElement('article');
    card.className = `ayah-card glass${isBismillah ? ' bismillah-card' : ''}`;
    card.setAttribute('id', `ayah-${ayah.ayah}`);
    
    const numBadge = isBismillah
      ? `<div></div>`
      : `<div class="ayah-num-badge font-bengali">${formatNumber(ayah.ayah, state.settings.appLang)}</div>`;

    const imagesHtml = scripts.map(sc => `
      <div class="ayah-img-wrap" data-script="${sc}">
        <div class="img-label">${getScriptLabel(sc, state.settings.appLang)}</div>
        <div class="img-container">
          <div class="skeleton img-skeleton"></div>
          <img
            class="ayah-img"
            data-src="${imageUrl(ayah, sc)}"
            alt="${isBismillah ? 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَـٰنِ ٱلرَّحِيمِ' : `${getStr("ayahLabel", state.settings.appLang)} ${formatNumber(ayah.ayah, state.settings.appLang)}`}"
            loading="lazy"
            decoding="async"
          />
        </div>
      </div>
    `).join('');

    card.innerHTML = `
      <div class="ayah-header">
        ${numBadge}
        <div class="ayah-actions">
          <button class="btn btn-icon btn-ghost play-ayah-btn" data-idx="${realIdx}">
            <svg class="icon-play" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
            <svg class="icon-pause" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" style="display:none;"><path d="M6 4h4v16H6zm8 0h4v16h-4z"/></svg>
          </button>
        </div>
      </div>
      <div class="ayah-images">${imagesHtml}</div>
    `;

    // Native lazy image loading via browser with JS event listeners
    const imgEls = card.querySelectorAll<HTMLImageElement>('img.ayah-img');
    imgEls.forEach(img => {
      img.addEventListener('load', () => {
        img.classList.add('loaded');
        const skel = img.previousElementSibling as HTMLElement;
        if (skel) skel.style.display = 'none';
      });
      img.addEventListener('error', async () => {
        if (img.dataset.retrying === "true") {
          const skel = img.previousElementSibling as HTMLElement;
          if (skel) skel.style.display = 'none';
          img.style.display = 'none';
          if (!img.nextElementSibling?.classList.contains('img-error')) {
            img.insertAdjacentHTML('afterend', '<div class="img-error">ছবি লোড হয়নি</div>');
          }
          return;
        }
        
        img.dataset.retrying = "true";
        try {
          const wrap = img.closest('.ayah-img-wrap');
          const script = wrap?.getAttribute('data-script') || '';
          const lang = script.startsWith('bengali') ? 'bengali' : (script.startsWith('english') ? 'english' : 'arabic');
          
          let relPath = `/images/${ayah.surah}/${ayah.surah}-${ayah.ayah}.png`;
          if (script && !script.startsWith('arabic')) {
            relPath = `/images/${script}/${ayah.surah}/${ayah.surah}-${ayah.ayah}.png`;
          }
          
          const origUrl = img.dataset.src || '';
          
          // Ask Rust to guarantee this media is downloaded, and return the absolute local path
          const localPath = await invoke<string>("ensure_media_downloaded", {
            url: origUrl,
            lang: lang,
            relPath: relPath
          });
          
          // Retry the image with the guaranteed local path!
          img.src = convertFileSrc(localPath);
        } catch (e) {
          console.error("Failed to ensure media:", e);
          img.dispatchEvent(new Event('error')); // Trigger the final failure state
        }
      });
      
      // Assign src to trigger load (browser handles lazy loading automatically)
      if (img.dataset.src) {
        img.src = img.dataset.src;
      }
    });

    card.querySelector('.play-ayah-btn')!.addEventListener('click', () => { startPlayFromView(realIdx); });
    ayahList.appendChild(card);
  });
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
  const trackChanged = (previous?.trackId ?? previous?.resumeTrackId) !== track;
  if (trackChanged) {
    updatePlayerInfo();
    highlightCurrentAyah();
  }
  if (previous?.isPlaying !== snapshot.isPlaying || previous?.buffering !== snapshot.buffering ||
      trackChanged) {
    setPlayState(snapshot.buffering ? 'loading' : snapshot.isPlaying ? 'playing' : 'paused');
  }
  const positionMs = snapshot.trackId ? snapshot.positionMs : (snapshot.resumePositionMs ?? 0);
  const pct = snapshot.durationMs ? 100 * positionMs / snapshot.durationMs : 0;
  progressFill.style.width = expProgressFill.style.width = `${pct}%`;
  expTimeCur.textContent = formatTime(positionMs / 1000);
  expTimeDur.textContent = formatTime(snapshot.durationMs / 1000);
  const playButtonHint = snapshot.error ? getStr('retryPlayback', state.settings.appLang) : '';
  btnPlay.title = expBtnPlay.title = playButtonHint;
  audioPlayer.hidden = false;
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

async function playNativeAyah(index: number, positionMs = 0, autoPlay = true) {
  const request = ++nativeRequest;
  nativeMutation = true;
  const source = [...state.playerAyahs];
  const selected = source[index];
  const { autoAdvance, autoNextSurah, showBismillah, repeat, audioLang } = state.settings;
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
  append(autoAdvance && repeat !== 0 ? source.slice(index) : [selected]);
  const followUp = autoNextSurah && repeat !== 0 && (autoAdvance || index === source.length - 1)
    ? SURAHS.slice(selected.surah).map(({ id, ayahCount, bengali, english }) => ({
        id, ayahCount, name: state.settings.appLang === 'en' ? english : bengali,
      }))
    : [];
  try {
    const result = await queueNativeCommand('load', {
      tracks, positionMs, infiniteRepeat: repeat === 0, volume: state.isMuted ? 0 : state.volume,
      autoPlay, language: audioLang, showBismillah, repeat, followUp,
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
  void playNativeAyah(index, restart || index !== state.playerIdx ? 0 : nativeSnapshot.positionMs,
    state.isPlaying || state.isLoading);
}

function playAyah(idx: number) {
  if (idx < 0 || idx >= state.playerAyahs.length) return;
  state.playerIdx = idx;
  const ayah = state.playerAyahs[idx];

  if (!state.settings.showBismillah && ayah.ayah === 0) {
    playAyah(idx + 1);
    return;
  }

  state.isLoading = true;
  setPlayState('loading');
  if (nativeAndroid) {
    const resumeId = `${ayah.surah}:${ayah.ayah}:${state.settings.audioLang}`;
    const position = nativeSnapshot?.resumeTrackId === resumeId ? (nativeSnapshot.resumePositionMs ?? 0) : 0;
    void playNativeAyah(idx, position);
    return;
  }
  const request = ++desktopPlayRequest;
  audio.src = audioUrl(ayah);
  audio.load();
  audio.play().then(() => {
    if (request !== desktopPlayRequest) return;
    state.isPlaying = true;
    state.isLoading = false;
    state.repeatCount = 0;
    setPlayState('playing');
    updatePlayerInfo();
    highlightCurrentAyah();
    audioPlayer.hidden = false;
    
    // Asynchronously buffer the current ayah and the next 5 ayahs!
    invoke('preload_ayahs_media', {
      surahId: currentPlayerSurahId,
      startAyah: ayah.ayah,
      count: 5,
      scripts: state.settings.multiScripts,
      audioLang: state.settings.audioLang
    }).catch(console.error);

  }).catch(async err => {
    if (request !== desktopPlayRequest) return;
    console.warn('Audio play failed, attempting Rust fallback...', err);
    try {
      const origUrl = audioUrl(ayah);
      const lang = state.settings.audioLang;
      const relPath = `/audio/${ayah.surah}/${ayah.surah}-${ayah.ayah}.mp3`;
      
      const localPath = await invoke<string>("ensure_media_downloaded", {
        url: origUrl,
        lang: lang,
        relPath: relPath
      });
      if (request !== desktopPlayRequest) return;
      
      audio.src = convertFileSrc(localPath);
      audio.load();
      await audio.play();
      if (request !== desktopPlayRequest) return;
      
      state.isPlaying = true;
      state.isLoading = false;
      state.repeatCount = 0;
      setPlayState('playing');
      updatePlayerInfo();
      highlightCurrentAyah();
      audioPlayer.hidden = false;
      
      invoke('preload_ayahs_media', {
        surahId: currentPlayerSurahId,
        startAyah: ayah.ayah,
        count: 5,
        scripts: state.settings.multiScripts,
        audioLang: state.settings.audioLang
      }).catch(console.error);
      
    } catch (fallbackErr) {
      if (request !== desktopPlayRequest) return;
      console.error('Audio play completely failed:', fallbackErr);
      state.isLoading = false;
      setPlayState('paused');
    }
  });
}

function togglePlay() {
  if (state.playerAyahs.length === 0) return;
  if (state.playerIdx === -1) {
    playAyah(state.settings.showBismillah ? 0 : 1);
    return;
  }
  if (nativeAndroid) {
    if (!nativeSnapshot?.trackId) playAyah(state.playerIdx);
    else void runNativeCommand(state.isPlaying || state.isLoading ? 'pause' : 'play');
    return;
  }
  if (state.isPlaying || state.isLoading) {
    desktopPlayRequest++;
    audio.pause();
    state.isPlaying = false;
    state.isLoading = false;
    setPlayState('paused');
  } else {
    if (!audio.src || audio.src === window.location.href) {
      playAyah(state.playerIdx);
    } else {
      audio.play().then(() => { state.isPlaying = true; setPlayState('playing'); });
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

function prevAyah() {
  let idx = state.playerIdx - 1;
  if (!state.settings.showBismillah) { while (idx >= 0 && state.playerAyahs[idx]?.ayah === 0) idx--; }
  if (idx >= 0) playAyah(idx);
}
function nextAyah() {
  let idx = state.playerIdx + 1;
  if (!state.settings.showBismillah) { while (idx < state.playerAyahs.length && state.playerAyahs[idx]?.ayah === 0) idx++; }
  if (idx < state.playerAyahs.length) playAyah(idx);
}

function setPlayState(s: 'playing' | 'paused' | 'loading') {
  const isMatching = currentViewSurahId === currentPlayerSurahId;
  const lang = state.settings.appLang;
  const buttonLabel = getStr(s === 'playing' ? 'pause' : s === 'loading' ? 'buffering' : 'play', lang);

  // Global Player buttons
  [btnPlay, expBtnPlay].forEach(btn => {
    if (!btn) return;
    btn.setAttribute('aria-label', buttonLabel);
    const play = btn.querySelector('.icon-play') as HTMLElement;
    const pause = btn.querySelector('.icon-pause') as HTMLElement;
    const loading = btn.querySelector('.icon-loading') as HTMLElement;
    if (play) play.style.display = s === 'playing' ? 'none' : s === 'paused' ? 'block' : 'none';
    if (pause) pause.style.display = s === 'playing' ? 'block' : 'none';
    if (loading) loading.style.display = s === 'loading' ? 'block' : 'none';
  });

  // View Top Play Button
  if (headerPlayBtn) {
    const play = headerPlayBtn.querySelector('.icon-play') as HTMLElement;
    const pause = headerPlayBtn.querySelector('.icon-pause') as HTMLElement;
    const loading = headerPlayBtn.querySelector('.icon-loading') as HTMLElement;
    if (play) play.style.display = (isMatching && s !== 'paused') ? 'none' : 'block';
    if (pause) pause.style.display = (isMatching && s === 'playing') ? 'block' : 'none';
    if (loading) loading.style.display = (isMatching && s === 'loading') ? 'block' : 'none';
  }

  if (headerPlayText) {
    headerPlayText.textContent = isMatching ? buttonLabel : getStr('play', lang);
  }

  // Ayah specific buttons
  document.querySelectorAll('.play-ayah-btn').forEach(btn => {
    const play = btn.querySelector('.icon-play') as HTMLElement;
    const pause = btn.querySelector('.icon-pause') as HTMLElement;
    const idx = parseInt(btn.getAttribute('data-idx') || '-1');
    const isActive = (isMatching && idx === state.playerIdx);
    if (play) play.style.display = (isActive && s === 'playing') ? 'none' : 'block';
    if (pause) pause.style.display = (isActive && s === 'playing') ? 'block' : 'none';
  });

  updateGridPlaybackState();
}

function updatePlayerInfo() {
  if (state.playerAyahs.length === 0) return;
  const ayah = state.playerAyahs[state.playerIdx];
  if (!ayah) return;
  const lang = state.settings.appLang;
  const surahNum = currentPlayerSurahId ? formatNumber(currentPlayerSurahId, state.settings.appLang) : '-';
  const surahMeta = SURAHS.find(s => s.id === currentPlayerSurahId);
  const ayahLabel = ayah.ayah === 0
    ? getStr('bismillah', lang)
    : `${getStr('ayahLabel', lang)} ${formatNumber(ayah.ayah, lang)} / ${formatNumber(surahMeta?.ayahCount ?? ayah.ayah, lang)}`;
  const surahName = surahMeta ? (lang === 'en' ? surahMeta.english : surahMeta.bengali) : '-';

  playerSurahNum.textContent = surahNum;
  playerSurahName.textContent = surahName;
  playerAyahLabel.textContent = ayahLabel;
  expSurahNum.textContent     = surahNum;
  expSurahName.textContent    = surahName;
  expAyahLabel.textContent    = ayahLabel;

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
}

function highlightCurrentAyah() {
  document.querySelectorAll('.ayah-card').forEach(el => el.classList.remove('playing'));
  document.querySelectorAll('.ayah-card .icon-play').forEach((el: any) => el.style.display = 'block');
  document.querySelectorAll('.ayah-card .icon-pause').forEach((el: any) => el.style.display = 'none');
  
  if (currentViewSurahId !== currentPlayerSurahId) return;
  
  const playingCard = document.getElementById(`ayah-${state.playerAyahs[state.playerIdx]?.ayah}`);
  if (playingCard) {
    playingCard.classList.add('playing');
    const playIcon = playingCard.querySelector('.icon-play') as HTMLElement;
    const pauseIcon = playingCard.querySelector('.icon-pause') as HTMLElement;
    if (playIcon) playIcon.style.display = state.isPlaying ? 'none' : 'block';
    if (pauseIcon) pauseIcon.style.display = state.isPlaying ? 'block' : 'none';
    
    // Auto scroll the playing card so it stays in view
    playingCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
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
    window.setInterval(() => void refresh(), 350);
    document.addEventListener('visibilitychange', () => void refresh());
  }
  audio.addEventListener('loadstart', () => { if (state.isLoading) setPlayState('loading'); });
  audio.addEventListener('play', () => { state.isPlaying = true; setPlayState('playing'); });
  audio.addEventListener('pause', () => { state.isPlaying = false; setPlayState('paused'); });
  
  audio.addEventListener('timeupdate', () => {
    if (!audio.duration) return;
    const pct = (audio.currentTime / audio.duration) * 100;
    progressFill.style.width = `${pct}%`;
    expProgressFill.style.width = `${pct}%`;
    expTimeCur.textContent = formatTime(audio.currentTime);
    expTimeDur.textContent = formatTime(audio.duration);
  });

  audio.addEventListener('ended', () => {
    const { repeat, autoAdvance, autoNextSurah } = state.settings;
    state.repeatCount++;
    if (repeat === 0 || state.repeatCount < repeat) {
      audio.currentTime = 0;
      audio.play();
    } else if (autoAdvance && state.playerIdx < state.playerAyahs.length - 1) {
      state.repeatCount = 0;
      nextAyah();
    } else if (autoNextSurah && currentViewSurahId && currentViewSurahId < 114) {
      void showSurah(currentViewSurahId + 1, true);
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
    if (nativeAndroid && nativeSnapshot?.durationMs) {
      void runNativeCommand('seek', { positionMs: Math.round(pct * nativeSnapshot.durationMs) });
    } else if (audio.duration) audio.currentTime = pct * audio.duration;
  }
  progressWrap.addEventListener('click', (e) => seekTo(e, progressWrap));
  expProgressTrack.addEventListener('click', (e) => seekTo(e, expProgressTrack));

  btnPlay.addEventListener('click', togglePlay);
  if (headerPlayBtn) headerPlayBtn.addEventListener('click', toggleViewPlay);
  btnPrev.addEventListener('click', prevAyah);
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
  btnNext.addEventListener('click', nextAyah);
  expBtnPlay.addEventListener('click', togglePlay);
  expBtnPrev.addEventListener('click', prevAyah);
  expBtnNext.addEventListener('click', nextAyah);
  
  expandBtn.addEventListener('click', () => {
    setPanelOpen(playerExpanded, true, expandBtn, expandedClose);
  });
  expandedClose.addEventListener('click', () => {
    setPanelOpen(playerExpanded, false, expandBtn, expandedClose);
  });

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
  
  if (!nativeAndroid && 'mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', togglePlay);
    navigator.mediaSession.setActionHandler('pause', togglePlay);
    navigator.mediaSession.setActionHandler('previoustrack', prevAyah);
    navigator.mediaSession.setActionHandler('nexttrack', nextAyah);
  }

  // Click on global media player info to jump to the playing Surah/Ayah
  const playerInfo = document.getElementById('player-info');
  if (playerInfo) {
    playerInfo.style.cursor = 'pointer';
    playerInfo.addEventListener('click', () => {
      if (currentPlayerSurahId && currentViewSurahId !== currentPlayerSurahId) {
        showSurah(currentPlayerSurahId).then(() => {
          setTimeout(() => {
            const playingCard = document.getElementById(`ayah-${state.playerAyahs[state.playerIdx]?.ayah}`);
            if (playingCard) playingCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 100);
        });
      } else if (currentPlayerSurahId) {
        const playingCard = document.getElementById(`ayah-${state.playerAyahs[state.playerIdx]?.ayah}`);
        if (playingCard) playingCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  }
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
  settingsOverlay.classList.add('visible');
}
function closeSettings() {
  setPanelOpen(settingsPanel, false, settingsTrigger, settingsClose);
  settingsOverlay.classList.remove('visible');
}

function setupMainMenu() {
  mainMenuTrigger.addEventListener('click', () => {
    if (currentViewSurahId) {
      setPanelOpen(surahListPanel, true, mainMenuTrigger, surahListClose);
    } else {
      setPanelOpen(mainMenuPanel, true, mainMenuTrigger, $('main-menu-close'));
    }
    mainMenuOverlay.classList.add('visible');
  });
  mainMenuOverlay.addEventListener('click', closeMainMenu);
  $('main-menu-close').addEventListener('click', closeMainMenu);
}

function closeMainMenu() {
  const trigger = siteHeader.dataset.page === 'surah' ? $('surah-list-trigger') : mainMenuTrigger;
  setPanelOpen(mainMenuPanel, false, trigger, $('main-menu-close'));
  setPanelOpen(surahListPanel, false, trigger, surahListClose);
  mainMenuOverlay.classList.remove('visible');
}

function setupSurahListMenu() {
  surahListClose.addEventListener('click', closeMainMenu);
  $('surah-list-trigger').addEventListener('click', () => {
    setPanelOpen(surahListPanel, true, $('surah-list-trigger'), surahListClose);
    mainMenuOverlay.classList.add('visible');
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
          <div class="surah-menu-name">${surah.bengali}</div>
          <div class="surah-menu-meta">${surah.place === "মক্কী" ? getStr("makki", state.settings.appLang) : getStr("madani", state.settings.appLang)} • ${formatNumber(surah.ayahCount, state.settings.appLang)} ${getStr("ayahCountLabel", state.settings.appLang)}</div>
        </div>
        <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px;">
          <div class="surah-menu-arabic" lang="ar" dir="rtl">${surah.arabic}</div>
          ${getStatusIcon(surah.id)}
        </div>
      `;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        closeMainMenu();
        if (currentViewSurahId !== surah.id) showSurah(surah.id);
      });
      surahMenuListContainer.appendChild(a);
    });
  };
  
  surahListSearch.addEventListener('input', () => renderList(surahListSearch.value.toLowerCase()));
  
  // We re-render the list when opening so the active state is correct
  mainMenuTrigger.addEventListener('click', () => {
    if (currentViewSurahId) renderList(surahListSearch.value.toLowerCase());
  });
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
    inp.checked = inp.value === s.audioLang;
    inp.closest('.option-chip')?.classList.toggle('active', inp.value === s.audioLang);
  });
  
  document.querySelectorAll<HTMLInputElement>('input[name="repeat"]').forEach(inp => {
    inp.checked = parseInt(inp.value) === s.repeat;
    inp.closest('.option-chip')?.classList.toggle('active', parseInt(inp.value) === s.repeat);
  });
  
  const r = s.repeat;
  [btnRepeat, expBtnRepeat].forEach(btn => btn.classList.toggle('active', r !== 1));
  repeatBadge.hidden = r === 1;
  repeatBadge.textContent = r === 0 ? '∞' : String(r);
}

function setupSettingsUI() {
  settingsTrigger.addEventListener('click', openSettings);
  settingsClose.addEventListener('click', closeSettings);
  settingsOverlay.addEventListener('click', closeSettings);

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
        setPlayState(state.isPlaying ? 'playing' : (state.isLoading ? 'loading' : 'paused'));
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
      setPlayState(state.isPlaying ? 'playing' : (state.isLoading ? 'loading' : 'paused'));
    }
  });

  document.querySelectorAll<HTMLInputElement>('input[name="audioLang"]').forEach(inp => {
    inp.addEventListener('change', () => {
      state.settings.audioLang = inp.value;
      document.querySelectorAll('.audio-options .option-chip').forEach(el => el.classList.toggle('active', (el.querySelector('input') as HTMLInputElement).value === inp.value));
      saveSettings(state.settings);
      if (nativeAndroid) refreshNativeQueue(true);
      else if (!audio.paused) playAyah(state.playerIdx);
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
  
  const iconSun = themeBtn.querySelector(".icon-sun") as HTMLElement;
  const iconMoon = themeBtn.querySelector(".icon-moon") as HTMLElement;
  if (currentTheme === "dark") { iconSun.style.display = ""; iconMoon.style.display = "none"; }
  else { iconSun.style.display = "none"; iconMoon.style.display = ""; }

  themeBtn.addEventListener("click", () => {
    document.documentElement.classList.add('theme-switching');
    const t = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", t);
    localStorage.setItem('qr-theme', t);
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
