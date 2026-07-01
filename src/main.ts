import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { SURAHS, toBengali } from "./data/surahs";
import "./styles.css";

// ── Constants ────────────────────────────────────────────────────────────
const BASE_BN = 'https://quranapibn.sayed.app';
const BASE_EN = 'https://quranapien.sayed.app';
const BASE_AR = 'https://quranapiar.sayed.app';

const SCRIPT_LABELS: Record<string, string> = {
  bengaliP: 'বাংলা উচ্চারণ',
  bengaliT: 'বাংলা অনুবাদ',
  arabicP:  'আরবি',
  arabicT:  'আরবি (অনুবাদ সহ)',
  englishP: 'English Pronunciation',
  englishT: 'English Translation',
};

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
  ayahs:        AyahData[];
  currentIdx:   number;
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
  };
  repeatCount: number;
  downloadStatuses: Record<number, string>;
  pendingAutoPlay?: boolean;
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
  ayahs: [],
  currentIdx: 0,
  isPlaying: false,
  isLoading: false,
  isMuted: false,
  volume: 1,
  settings: loadSettings(),
  repeatCount: 0,
  downloadStatuses: {},
};

let currentSurahId: number | null = null;
let currentFilter = 'all';

// ── DOM refs ──────────────────────────────────────
const $ = (id: string) => document.getElementById(id)!;

const screenHome = $('screen-home');
const screenSurah = $('screen-surah');
const screenAbout = $('screen-about');
const screenAck = $('screen-ack');
const surahGrid = $('surah-grid');
const topbarTitle = $('topbar-title');
const topbarCenter = $('topbar-center');
const btnGoHome = $('btn-go-home');
const btnDownloadAll = $('topbar-download') as HTMLButtonElement;
const themeBtn = $('theme-toggle');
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

// Audio Mini Player refs
const audio = $('quran-audio') as HTMLAudioElement;
const audioPlayer = $('audio-player');
const btnPlay = $('btn-play');
const btnPrev = $('btn-prev');
const btnNext = $('btn-next');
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
  setupThemeToggle();
  setupSettingsUI();
  setupFilters();
  setupMainMenu();
  setupSurahListMenu();
  setupAudioEvents();
  
  try {
    state.downloadStatuses = await invoke("get_download_statuses");
  } catch (e) { console.warn("Failed to fetch statuses", e); }
  
  renderGrid(SURAHS);
  
  // Back to home
  topbarTitle.style.cursor = 'pointer';
  topbarTitle.addEventListener('click', showHome);
  btnGoHome.addEventListener('click', showHome);
  navHomeSidebar.addEventListener('click', () => { closeMainMenu(); showHome(); });
  navAbout.addEventListener('click', () => { closeMainMenu(); showAbout(); });
  navAck.addEventListener('click', () => { closeMainMenu(); showAck(); });

  // Download Handler
  btnDownloadAll.addEventListener('click', async () => {
    if (!currentSurahId) return;
    if (state.downloadStatuses[currentSurahId] === 'full') return;
    
    btnDownloadAll.style.opacity = "0.5";
    btnDownloadAll.style.pointerEvents = "none";
    downloadProgressContainer.style.display = "block";
    downloadProgressText.textContent = "ডাউনলোড শুরু হচ্ছে...";
    try {
      await invoke("download_surah_media", { surahId: currentSurahId });
      downloadProgressText.textContent = "ডাউনলোড সম্পূর্ণ হয়েছে! অফলাইনে চলবে।";
      state.downloadStatuses[currentSurahId] = 'full';
      renderGrid(SURAHS);
      btnDownloadAll.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-success)" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
    } catch (e: any) {
      console.error(e);
      downloadProgressText.textContent = `ত্রুটি: ${e}`;
    }
    setTimeout(() => {
      downloadProgressContainer.style.display = "none";
      btnDownloadAll.style.opacity = "1";
      btnDownloadAll.style.pointerEvents = "auto";
    }, 3000);
  });

  listen<string>("download_progress", (event) => {
    if (downloadProgressContainer.style.display !== "none") {
      downloadProgressText.textContent = event.payload;
    }
  });
}

// ── App Navigation ──────────────────────────────
function showHome() {
  screenSurah.style.display = 'none';
  screenAbout.style.display = 'none';
  screenAck.style.display = 'none';
  screenHome.style.display = 'block';
  btnDownloadAll.style.display = 'none';
  topbarCenter.style.display = 'none';
  topbarTitle.textContent = "আল কুরআন";
  window.scrollTo(0, 0);
  currentSurahId = null;
  // Hide audio player if moving to home? (Optional, let's keep it sticky globally if playing)
}

function showAbout() {
  screenHome.style.display = 'none';
  screenSurah.style.display = 'none';
  screenAck.style.display = 'none';
  screenAbout.style.display = 'block';
  btnDownloadAll.style.display = 'none';
  topbarCenter.style.display = 'none';
  topbarTitle.textContent = "সম্পর্কে";
  window.scrollTo(0, 0);
  currentSurahId = null;
}

function showAck() {
  screenHome.style.display = 'none';
  screenSurah.style.display = 'none';
  screenAbout.style.display = 'none';
  screenAck.style.display = 'block';
  btnDownloadAll.style.display = 'none';
  topbarCenter.style.display = 'none';
  topbarTitle.textContent = "স্বীকৃতি";
  window.scrollTo(0, 0);
  currentSurahId = null;
}

async function showSurah(id: number) {
  currentSurahId = id;
  state.currentIdx = 0;
  state.isPlaying = false;
  state.isLoading = false;
  if (!audio.paused && !state.pendingAutoPlay) audio.pause();
  setPlayState('paused');
  screenHome.style.display = 'none';
  screenAbout.style.display = 'none';
  screenAck.style.display = 'none';
  screenSurah.style.display = 'block';
  btnDownloadAll.style.display = 'inline-flex';
  topbarCenter.style.display = 'block';
  window.scrollTo(0, 0);
  
  const surahMeta = SURAHS.find(s => s.id === id);
  if (surahMeta) {
    topbarTitle.textContent = `সূরা ${surahMeta.bengali}`;
    detailArabic.textContent = surahMeta.arabic;
    detailBengali.textContent = surahMeta.bengali;
    detailMeta.textContent = `সূরা নং ${toBengali(id)} • ${surahMeta.place} • ${toBengali(surahMeta.ayahCount)} আয়াত`;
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
    prevSurahName.textContent = prev.bengali;
    btnPrevSurah.onclick = (e) => { e.preventDefault(); showSurah(id - 1); };
  } else { btnPrevSurah.style.visibility = 'hidden'; }
  
  if (id < 114) {
    btnNextSurah.style.visibility = 'visible';
    const next = SURAHS.find(s => s.id === id + 1)!;
    nextSurahName.textContent = next.bengali;
    btnNextSurah.onclick = (e) => { e.preventDefault(); showSurah(id + 1); };
  } else { btnNextSurah.style.visibility = 'hidden'; }

  loadingState.hidden = false;
  ayahList.hidden = true;
  errorState.hidden = true;
  ayahList.innerHTML = '';
  
  try {
    const data: any = JSON.parse(await invoke("get_surah", { surahId: id }));
    state.ayahs = Array.isArray(data) ? data : (data.ayahs || []);
    loadingState.hidden = true;
    ayahList.hidden = false;
    renderAyahs(state.ayahs);
    
    if (state.pendingAutoPlay) {
      state.pendingAutoPlay = false;
      const startIdx = (!state.settings.showBismillah && state.ayahs[0]?.ayah === 0) ? 1 : 0;
      if (startIdx < state.ayahs.length) playAyah(startIdx);
    }
  } catch (e: any) {
    loadingState.hidden = true;
    errorState.hidden = false;
    errorMsg.textContent = `ডেটা লোড হয়নি: ${e}`;
    retryBtn.onclick = () => showSurah(id);
  }
}

// ── Rendering Grid & Ayahs ──────────────────────────────
function getStatusIcon(id: number) {
  if (state.downloadStatuses[id] === 'full') {
    return `<svg class="status-icon" style="margin-left:auto;" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--color-success)" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
  }
  return `<svg class="status-icon" style="margin-left:auto; opacity: 0.5;" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>`;
}

function renderGrid(surahs: typeof SURAHS) {
  surahGrid.innerHTML = '';
  surahs.forEach(surah => {
    const a = document.createElement('a');
    a.href = "#";
    a.className = "surah-card glass";
    a.innerHTML = `
      <div class="card-number">
        <div class="num-ring" aria-hidden="true"></div>
        <span class="num-text font-bengali">${toBengali(surah.id)}</span>
      </div>
      <div class="card-info">
        <div class="card-names">
          <span class="card-bengali font-bengali">${surah.bengali}</span>
          <span class="card-arabic" lang="ar" dir="rtl">${surah.arabic}</span>
        </div>
        <div class="card-meta" style="display: flex; align-items: center; gap: 0.5rem; width: 100%;">
          <span class="card-ayahs">${toBengali(surah.ayahCount)} আয়াত</span>
          <span class="badge ${surah.place === 'মক্কী' ? 'badge-gold' : 'badge-green'}">${surah.place}</span>
          ${getStatusIcon(surah.id)}
        </div>
      </div>
    `;
    a.addEventListener('click', (e) => { e.preventDefault(); showSurah(surah.id); });
    surahGrid.appendChild(a);
  });
  resultsCount.textContent = toBengali(surahs.length);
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
  if (code.startsWith('arabic')) return `${base}/images/${currentSurahId}/${currentSurahId}-${ayah.ayah}.png`;
  return `${base}/images/${code}/${currentSurahId}/${currentSurahId}-${ayah.ayah}.png`;
}

function audioUrl(ayah: AyahData): string {
  const lang = state.settings.audioLang;
  
  if (lang === 'bengali' && ayah.audioLocalBn) return convertFileSrc(ayah.audioLocalBn);
  if (lang === 'english' && ayah.audioLocalEn) return convertFileSrc(ayah.audioLocalEn);
  if (lang === 'arabic' && ayah.audioLocalAr) return convertFileSrc(ayah.audioLocalAr);
  
  let base = BASE_AR; 
  if (lang === 'bengali') base = BASE_BN;
  if (lang === 'english') base = BASE_EN;
  
  return base + `/audio/${currentSurahId}/${currentSurahId}-${ayah.ayah}.mp3`;
}

function renderAyahs(ayahs: AyahData[]) {
  const s = state.settings;
  const toShow = s.showBismillah ? ayahs : ayahs.filter(a => a.ayah !== 0);
  const scripts = s.multiScripts.length > 0 ? s.multiScripts : ['arabicP'];

  ayahList.innerHTML = '';
  toShow.forEach((ayah, listIdx) => {
    const isBismillah = ayah.ayah === 0;
    const realIdx = ayahs.indexOf(ayah);

    const card = document.createElement('article');
    card.className = `ayah-card glass${isBismillah ? ' bismillah-card' : ''}`;
    card.setAttribute('id', `ayah-${ayah.ayah}`);
    
    const numBadge = isBismillah
      ? `<div></div>`
      : `<div class="ayah-num-badge font-bengali">${toBengali(ayah.ayah)}</div>`;

    const imagesHtml = scripts.map(sc => `
      <div class="ayah-img-wrap" data-script="${sc}">
        <div class="img-label">${SCRIPT_LABELS[sc] || sc}</div>
        <div class="img-container">
          <div class="skeleton img-skeleton"></div>
          <img
            class="ayah-img"
            data-src="${imageUrl(ayah, sc)}"
            alt="${isBismillah ? 'بِسۡمِ ٱللَّهِ ٱلرَّحۡمَـٰنِ ٱلرَّحِيمِ' : `আয়াত ${toBengali(ayah.ayah)}, ${SCRIPT_LABELS[sc] || sc}`}"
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
      img.addEventListener('error', () => {
        const skel = img.previousElementSibling as HTMLElement;
        if (skel) skel.style.display = 'none';
        img.style.display = 'none';
        img.insertAdjacentHTML('afterend', '<div class="img-error">ছবি লোড হয়নি</div>');
      });
      // Assign src to trigger load (browser handles lazy loading automatically)
      if (img.dataset.src) {
        img.src = img.dataset.src;
      }
    });

    card.querySelector('.play-ayah-btn')!.addEventListener('click', () => { playAyah(realIdx); });
    ayahList.appendChild(card);
  });
}

// ── Audio Player Logic ──────────────────────────────
function playAyah(idx: number) {
  if (idx < 0 || idx >= state.ayahs.length) return;
  state.currentIdx = idx;
  const ayah = state.ayahs[idx];

  if (!state.settings.showBismillah && ayah.ayah === 0) {
    playAyah(idx + 1);
    return;
  }

  state.isLoading = true;
  setPlayState('loading');
  audio.src = audioUrl(ayah);
  audio.load();
  audio.play().then(() => {
    state.isPlaying = true;
    state.isLoading = false;
    state.repeatCount = 0;
    setPlayState('playing');
    updatePlayerInfo();
    highlightCurrentAyah();
    audioPlayer.hidden = false;
  }).catch(err => {
    console.error('Audio play error:', err);
    state.isLoading = false;
    setPlayState('paused');
  });
}

function togglePlay() {
  if (state.ayahs.length === 0) return;
  if (state.isPlaying) {
    audio.pause();
    state.isPlaying = false;
    setPlayState('paused');
  } else {
    if (!audio.src || audio.src === window.location.href) {
      playAyah(state.currentIdx);
    } else {
      audio.play().then(() => { state.isPlaying = true; setPlayState('playing'); });
    }
  }
}

function prevAyah() {
  let idx = state.currentIdx - 1;
  if (!state.settings.showBismillah) { while (idx >= 0 && state.ayahs[idx]?.ayah === 0) idx--; }
  if (idx >= 0) playAyah(idx);
}
function nextAyah() {
  let idx = state.currentIdx + 1;
  if (!state.settings.showBismillah) { while (idx < state.ayahs.length && state.ayahs[idx]?.ayah === 0) idx++; }
  if (idx < state.ayahs.length) playAyah(idx);
}

function setPlayState(s: 'playing' | 'paused' | 'loading') {
  [btnPlay, expBtnPlay, headerPlayBtn].forEach(btn => {
    if (!btn) return;
    const play = btn.querySelector('.icon-play') as HTMLElement;
    const pause = btn.querySelector('.icon-pause') as HTMLElement;
    const loading = btn.querySelector('.icon-loading') as HTMLElement;
    if (play) play.style.display = s === 'playing' ? 'none' : s === 'paused' ? '' : 'none';
    if (pause) pause.style.display = s === 'playing' ? '' : 'none';
    if (loading) loading.style.display = s === 'loading' ? '' : 'none';
  });

  if (headerPlayText) {
    headerPlayText.textContent = s === 'playing' ? 'পজ' : (s === 'loading' ? 'লোড হচ্ছে...' : 'প্লে করুন');
  }

  document.querySelectorAll('.play-ayah-btn').forEach(btn => {
    const play = btn.querySelector('.icon-play') as HTMLElement;
    const pause = btn.querySelector('.icon-pause') as HTMLElement;
    const idx = parseInt(btn.getAttribute('data-idx') || '-1');
    const isActive = idx === state.currentIdx;
    if (play) play.style.display = (isActive && s === 'playing') ? 'none' : '';
    if (pause) pause.style.display = (isActive && s === 'playing') ? '' : 'none';
  });
}

function updatePlayerInfo() {
  if (state.ayahs.length === 0) return;
  const ayah = state.ayahs[state.currentIdx];
  const ayahLabel = ayah.ayah === 0 ? 'বিসমিল্লাহ' : `আয়াত ${toBengali(ayah.ayah)} / ${toBengali(state.ayahs.length - 1)}`;
  const surahNum = currentSurahId ? toBengali(currentSurahId) : '-';
  const surahMeta = SURAHS.find(s => s.id === currentSurahId);
  const surahName = surahMeta ? surahMeta.bengali : '-';

  playerSurahNum.textContent = surahNum;
  playerSurahName.textContent = surahName;
  playerAyahLabel.textContent = ayahLabel;
  expSurahNum.textContent = surahNum;
  expSurahName.textContent = surahName;
  expAyahLabel.textContent = ayahLabel;
}

function highlightCurrentAyah() {
  document.querySelectorAll('.ayah-card').forEach(c => c.classList.remove('active'));
  const ayah = state.ayahs[state.currentIdx];
  if (!ayah) return;
  const card = $(`ayah-${ayah.ayah}`);
  if (card) {
    card.classList.add('active');
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

function setupAudioEvents() {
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
    } else if (autoAdvance && state.currentIdx < state.ayahs.length - 1) {
      state.repeatCount = 0;
      nextAyah();
    } else if (autoNextSurah && currentSurahId && currentSurahId < 114) {
      state.pendingAutoPlay = true;
      showSurah(currentSurahId + 1);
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
    if (audio.duration) audio.currentTime = pct * audio.duration;
  }
  progressWrap.addEventListener('click', (e) => seekTo(e, progressWrap));
  expProgressTrack.addEventListener('click', (e) => seekTo(e, expProgressTrack));

  btnPlay.addEventListener('click', togglePlay);
  if (headerPlayBtn) headerPlayBtn.addEventListener('click', togglePlay);
  btnPrev.addEventListener('click', prevAyah);
  btnNext.addEventListener('click', nextAyah);
  expBtnPlay.addEventListener('click', togglePlay);
  expBtnPrev.addEventListener('click', prevAyah);
  expBtnNext.addEventListener('click', nextAyah);
  
  expandBtn.addEventListener('click', () => {
    playerExpanded.classList.add('open');
    playerExpanded.setAttribute('aria-hidden', 'false');
  });
  expandedClose.addEventListener('click', () => {
    playerExpanded.classList.remove('open');
    playerExpanded.setAttribute('aria-hidden', 'true');
  });

  function syncMuteIcon(muted: boolean) {
    [btnMute, expBtnMute].forEach(btn => {
      (btn.querySelector('.icon-vol') as HTMLElement).style.display = muted ? 'none' : '';
      (btn.querySelector('.icon-muted') as HTMLElement).style.display = muted ? '' : 'none';
    });
  }
  btnMute.addEventListener('click', () => { state.isMuted = !state.isMuted; audio.muted = state.isMuted; syncMuteIcon(state.isMuted); });
  expBtnMute.addEventListener('click', () => { state.isMuted = !state.isMuted; audio.muted = state.isMuted; syncMuteIcon(state.isMuted); });

  volSlider.addEventListener('input', () => {
    state.volume = parseFloat(volSlider.value);
    audio.volume = state.volume;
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
  }
  [btnRepeat, expBtnRepeat].forEach(btn => btn.addEventListener('click', cycleRepeat));
}

// ── App Settings UI ──────────────────────────────
function openSettings() {
  settingsPanel.classList.add('open');
  settingsPanel.setAttribute('aria-hidden', 'false');
  settingsOverlay.classList.add('visible');
}
function closeSettings() {
  settingsPanel.classList.remove('open');
  settingsPanel.setAttribute('aria-hidden', 'true');
  settingsOverlay.classList.remove('visible');
}

function setupMainMenu() {
  mainMenuTrigger.addEventListener('click', () => {
    if (currentSurahId) {
      surahListPanel.classList.add('open');
      surahListPanel.style.transform = 'translateX(0)';
      mainMenuOverlay.classList.add('visible');
    } else {
      mainMenuPanel.classList.add('open');
      mainMenuPanel.style.transform = 'translateX(0)';
      mainMenuOverlay.classList.add('visible');
    }
  });
  mainMenuOverlay.addEventListener('click', closeMainMenu);
  $('main-menu-close').addEventListener('click', closeMainMenu);
}

function closeMainMenu() {
  mainMenuPanel.style.transform = 'translateX(-100%)';
  mainMenuPanel.classList.remove('open');
  surahListPanel.style.transform = 'translateX(-100%)';
  surahListPanel.classList.remove('open');
  mainMenuOverlay.classList.remove('visible');
}

function setupSurahListMenu() {
  surahListClose.addEventListener('click', closeMainMenu);
  const renderList = (query: string) => {
    surahMenuListContainer.innerHTML = '';
    const filtered = SURAHS.filter(s => 
      !query || s.bengali.includes(query) || s.english.toLowerCase().includes(query) || s.id.toString() === query
    );
    filtered.forEach(surah => {
      const a = document.createElement('a');
      a.href = "#";
      a.className = `surah-menu-item ${currentSurahId === surah.id ? 'active' : ''}`;
      a.innerHTML = `
        <div class="surah-menu-num">${toBengali(surah.id)}</div>
        <div class="surah-menu-info">
          <div class="surah-menu-name">${surah.bengali}</div>
          <div class="surah-menu-meta">${surah.place} • ${toBengali(surah.ayahCount)} আয়াত</div>
        </div>
        <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px;">
          <div class="surah-menu-arabic" lang="ar" dir="rtl">${surah.arabic}</div>
          ${getStatusIcon(surah.id)}
        </div>
      `;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        closeMainMenu();
        if (currentSurahId !== surah.id) showSurah(surah.id);
      });
      surahMenuListContainer.appendChild(a);
    });
  };
  
  surahListSearch.addEventListener('input', () => renderList(surahListSearch.value.toLowerCase()));
  
  // We re-render the list when opening so the active state is correct
  mainMenuTrigger.addEventListener('click', () => {
    if (currentSurahId) renderList(surahListSearch.value.toLowerCase());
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
      if (currentSurahId) {
        renderAyahs(state.ayahs);
        highlightCurrentAyah();
        setPlayState(state.isPlaying ? 'playing' : (state.isLoading ? 'loading' : 'paused'));
      }
    });
  });

  autoAdvanceToggle.addEventListener('change', () => { state.settings.autoAdvance = autoAdvanceToggle.checked; saveSettings(state.settings); });
  autoNextSurahToggle.addEventListener('change', () => { state.settings.autoNextSurah = autoNextSurahToggle.checked; saveSettings(state.settings); });
  bismillahToggle.addEventListener('change', () => { 
    state.settings.showBismillah = bismillahToggle.checked; 
    saveSettings(state.settings); 
    if(currentSurahId) {
      renderAyahs(state.ayahs);
      highlightCurrentAyah();
      setPlayState(state.isPlaying ? 'playing' : (state.isLoading ? 'loading' : 'paused'));
    }
  });

  document.querySelectorAll<HTMLInputElement>('input[name="audioLang"]').forEach(inp => {
    inp.addEventListener('change', () => {
      state.settings.audioLang = inp.value;
      document.querySelectorAll('.audio-options .option-chip').forEach(el => el.classList.toggle('active', (el.querySelector('input') as HTMLInputElement).value === inp.value));
      saveSettings(state.settings);
      if (!audio.paused) playAyah(state.currentIdx);
    });
  });
  
  document.querySelectorAll<HTMLInputElement>('input[name="repeat"]').forEach(inp => {
    inp.addEventListener('change', () => {
      state.settings.repeat = parseInt(inp.value);
      syncSettingsUI();
      saveSettings(state.settings);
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

function setupFilters() {
  const filterList = () => {
    const query = searchInput.value.toLowerCase();
    const filtered = SURAHS.filter(s => {
      const matchFilter = currentFilter === 'all' || s.place === currentFilter;
      const matchQuery = !query || s.bengali.includes(query) || s.english.toLowerCase().includes(query) || s.id.toString() === query || toBengali(s.id).includes(query);
      return matchFilter && matchQuery;
    });
    renderGrid(filtered);
  };
  searchInput.addEventListener('input', filterList);
  filterBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      currentFilter = btn.dataset.filter!;
      filterBtns.forEach(b => b.classList.toggle('active', b === btn));
      filterList();
    });
  });
}

init();
