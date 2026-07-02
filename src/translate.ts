import { i18n, formatNumber, AppLanguage } from './i18n';

export function applyTranslations(lang: AppLanguage) {
  const t = i18n[lang];
  
  const el = (id: string, text: string) => {
    const e = document.getElementById(id);
    if (e) e.textContent = text;
  };
  
  el('topbar-title', t.appTitle);
  
  el('lang-indicator', lang === 'en' ? 'বাংলা' : 'English');
  
  const setAria = (id: string, text: string) => {
    const e = document.getElementById(id);
    if (e) e.setAttribute('aria-label', text);
  };
  
  setAria('main-menu-trigger', t.menuAria);
  setAria('btn-go-home', t.homeAria);
  setAria('settings-trigger', t.settingsAria);
  setAria('theme-toggle', t.themeToggleAria);
  setAria('topbar-download', t.downloadAria);
  
  const surahNav = document.querySelector('.surah-nav');
  if (surahNav) surahNav.setAttribute('aria-label', t.surahNavAria);
  
  setAria('btn-global-prev-surah', t.prevSurahAria);
  setAria('btn-prev', t.prevAyahAria);
  setAria('btn-next', t.nextAyahAria);
  setAria('btn-global-next-surah', t.nextSurahAria);

  setAria('exp-btn-prev', t.prevAyahAria);
  setAria('exp-btn-next', t.nextAyahAria);
  el('exp-ayah-label', t.ayahLabel);


  
  // Left menu
  document.querySelector('#main-menu-panel .settings-title')!.textContent = t.menu;
  el('nav-home-sidebar', t.home);
  el('nav-about', t.about);
  el('nav-ack', t.acknowledgments);
  
  // Surah list menu
  document.querySelector('#surah-list-panel .settings-title')!.textContent = t.selectSurah;
  (document.getElementById('surah-list-search') as HTMLInputElement).placeholder = t.searchSurah;
  
  // Home screen
  (document.getElementById('surah-search') as HTMLInputElement).placeholder = t.searchPlaceholder;
  const filters = document.querySelectorAll('.filter-btn');
  if (filters.length === 3) {
    filters[0].textContent = t.all;
    filters[1].textContent = t.makki;
    filters[2].textContent = t.madani;
  }
  el('lbl-surah-count', t.surahCountLabel);
  
  // Surah screen
  el('download-progress-text', t.downloadStarting);
  el('header-play-text', t.play);
  el('error-msg', t.dataLoadFailed);
  el('retry-btn', t.tryAgain);
  document.querySelector('#prev-surah-btn .nav-btn-label')!.textContent = t.previous;
  document.querySelector('#next-surah-btn .nav-btn-label')!.textContent = t.next;
  
  // About screen
  el('about-title', t.aboutTitle);
  el('about-subtitle', t.aboutSubtitle);
  const bio = document.getElementById('dev-bio');
  if (bio) bio.innerHTML = t.devBio;
  const devLinks = document.querySelectorAll('.dev-link');
  if (devLinks.length >= 5) {
    devLinks[0].childNodes[1].textContent = ' ' + t.personalWebsite;
    devLinks[1].childNodes[1].textContent = ' ' + t.appCatalog;
    devLinks[2].childNodes[1].textContent = ' ' + t.linkedin;
    devLinks[3].childNodes[1].textContent = ' ' + t.github;
    devLinks[4].childNodes[1].textContent = ' ' + t.contact;
  }
  
  // Ack screen
  el('ack-title', t.ackTitle);
  el('ack-subtitle', t.ackSubtitle);
  
  el('ack-title', t.ackTitle);
  el('ack-subtitle', t.ackSubtitle);
  el('ack-intro', t.ackIntro);
  el('ack-quran-title', t.ackQurangovbdTitle);
  const qDesc = document.getElementById('ack-quran-desc');
  if(qDesc) qDesc.innerHTML = t.ackQurangovbdDesc;
  el('ack-cf-title', t.ackCloudflareTitle);
  const cfDesc = document.getElementById('ack-cf-desc');
  if(cfDesc) cfDesc.innerHTML = t.ackCloudflareDesc;
  el('ack-tauri-title', t.ackTauriTitle);
  const tauriDesc = document.getElementById('ack-tauri-desc');
  if(tauriDesc) tauriDesc.innerHTML = t.ackTauriDesc;
  el('ack-lucide-title', t.ackLucideTitle);
  const lucideDesc = document.getElementById('ack-lucide-desc');
  if(lucideDesc) lucideDesc.innerHTML = t.ackLucideDesc;

  
  // Settings screen
  document.querySelector('#settings-panel .settings-title')!.textContent = t.settings;
  const settingLabels = document.querySelectorAll('.setting-label');
  if (settingLabels.length >= 6) {
    settingLabels[0].textContent = t.displayLang;
    settingLabels[1].textContent = t.audioLang;
    settingLabels[2].textContent = t.autoNextAyah;
    settingLabels[3].textContent = t.autoNextSurah;
    settingLabels[4].textContent = t.repeatAyah;
    settingLabels[5].textContent = t.showBismillah;
  }
  const settingHints = document.querySelectorAll('.setting-hint');
  if (settingHints.length >= 2) {
    settingHints[0].textContent = t.displayLangHint;
    settingHints[1].textContent = t.autoNextAyahHint;
  }
  
  const displayChips = document.querySelectorAll('#multi-options .check-chip');
  if (displayChips.length >= 5) {
    displayChips[0].querySelector('.setting-text')!.textContent = t.arabic;
    displayChips[1].querySelector('.setting-text')!.textContent = t.bengaliPronunciation;
    displayChips[2].querySelector('.setting-text')!.textContent = t.bengaliTranslation;
    displayChips[3].querySelector('.setting-text')!.textContent = t.englishPronunciation;
    displayChips[4].querySelector('.setting-text')!.textContent = t.englishTranslation;
  }
  
  const audioChips = document.querySelectorAll('.audio-options .option-chip');
  if (audioChips.length >= 3) {
    audioChips[0].querySelector('.setting-text')!.textContent = t.arabic;
    audioChips[1].querySelector('.setting-text')!.textContent = t.bengaliAudio;
    audioChips[2].querySelector('.setting-text')!.textContent = t.englishAudio;
  }
  
  const repeatChips = document.querySelectorAll('[data-repeat]');
  if (repeatChips.length >= 5) {
    repeatChips[0].querySelector('.setting-text')!.textContent = formatNumber(1, lang) + '×';
    repeatChips[1].querySelector('.setting-text')!.textContent = formatNumber(2, lang) + '×';
    repeatChips[2].querySelector('.setting-text')!.textContent = formatNumber(3, lang) + '×';
    repeatChips[3].querySelector('.setting-text')!.textContent = formatNumber(5, lang) + '×';
    repeatChips[4].querySelector('.setting-text')!.textContent = t.infinite;
  }
  
  // Delete modal
  document.querySelector('#delete-modal-overlay h3')!.textContent = t.deleteModalTitle;
  document.querySelector('#delete-modal-overlay p')!.textContent = t.deleteModalDesc;
  el('btn-cancel-delete', t.cancel);
  el('btn-confirm-delete', t.delete);
  
  // Update current fonts
  if (lang === 'en') {
    document.body.classList.remove('lang-bn');
    document.body.classList.add('lang-en');
  } else {
    document.body.classList.remove('lang-en');
    document.body.classList.add('lang-bn');
  }
}
