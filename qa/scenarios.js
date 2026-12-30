// Scenarios that run inside the packaged app, the same on every platform.
// app_test.mjs (Windows, Android) and linux_smoke.py evaluate this file, then call scenarios().
// It resolves to [{ name, ok, detail }]. It needs the network and leaves the app in Bangla, dark, on the home page.
window.scenarios = async function () {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => [...document.querySelectorAll(selector)];
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const invoke = window.__TAURI__?.core.invoke ?? window.__TAURI_INTERNALS__.invoke;
  const android = /Android/i.test(navigator.userAgent);
  const audio = $('#quran-audio');
  async function until(what, check, timeout = 30000) {
    const end = Date.now() + timeout;
    for (;;) {
      const value = await check();
      if (value) return value;
      if (Date.now() > end) throw new Error(`Timed out: ${what}`);
      await sleep(100);
    }
  }
  function equal(actual, expected, what) {
    if (actual !== expected) throw new Error(`${what}: ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
  }
  function truthy(value, what) { if (!value) throw new Error(what); }
  const open = (selector) => $(selector).classList.contains('open');
  const native = () => invoke('plugin:quran-playback|dispatch', { action: 'state' });
  // Where the sound really is, not what the buttons say
  const position = async () => android
    ? native().then((s) => ({ clip: s.trackId, time: s.clipPositionMs / 1000, playing: s.isPlaying }))
    : { clip: audio.src, time: audio.currentTime, playing: !audio.paused };
  const playing = () => until('sound', async () => { const p = await position(); return p.playing && p.time > 0.3 && p; }, 60000);
  const goHome = async () => { await sleep(200); /* closing a panel finishes in the background */ $('#topbar-title').click(); await until('home', () => location.hash === '#/' && $('#screen-home').style.display !== 'none'); };
  const openSurah = async (id) => {
    await goHome();
    $(`.surah-card[data-surah-id="${id}"]`).click();
    await until(`surah ${id}`, () => location.hash === `#/surah/${id}` && $('.ayah-card'));
  };
  const setLanguage = async (language) => { if (document.documentElement.lang !== language) $('#lang-toggle').click(); await sleep(50); };
  // The button, because between two clips nothing sounds although the player is running
  const running = () => ['is-playing', 'is-loading'].some((state) => $('#btn-play').classList.contains(state));
  const pause = async () => { if (running()) $('#btn-play').click(); await until('pause', async () => !running() && !(await position()).playing); };
  const noSideScroll = (where) => {
    const extra = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    truthy(extra <= 0, `${where} is ${extra}px wider than the screen`);
  };

  const tests = {
    async 'Arabic, then Bangla is the default audio'() {
      const saved = JSON.parse(localStorage.getItem('qr-settings') ?? '{}').audioLanguages;
      const checked = $$('input[name="audioLang"]:checked').map((input) => input.value);
      equal(String(checked), String(saved ?? ['arabic', 'bengali']), 'chosen languages');
    },
    async 'text fields are search forms, so WebView asks Google nothing about them'() {
      const fields = $$('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select');
      truthy(fields.length >= 2, 'no text fields found');
      for (const field of fields) equal(field.closest('form')?.getAttribute('action'), '/search', `form of #${field.id}`);
      const { href } = location;
      $('#surah-search').form.requestSubmit();
      await sleep(200);
      equal(location.href, href, 'address after Enter');
    },
    async 'home lists all surahs in the bundled fonts'() {
      await goHome();
      equal($$('.surah-card').length, 114, 'cards');
      await document.fonts.ready;
      for (const [font, text] of [['Noto Serif Bengali', 'আয়াত'], ['Noto Serif Bengali', 'Ayah'], ['Noto Naskh Arabic', 'الفاتحة']]) {
        const faces = await document.fonts.load(`16px "${font}"`, text);
        truthy(faces.length && faces.every((face) => face.status === 'loaded'), `${font} did not load`);
      }
      noSideScroll('home');
    },
    async 'search finds surahs by name and by number in both scripts'() {
      const search = async (query) => {
        $('#surah-search').value = query;
        $('#surah-search').dispatchEvent(new Event('input'));
        return $$('.surah-card').map((card) => Number(card.dataset.surahId));
      };
      equal(String(await search('ikhlas')), '112', 'English name');
      equal(String(await search('ফাতিহা')), '1', 'Bangla name');
      equal(String(await search('১১৪')), '114', 'Bangla number');
      equal(String(await search('zzz')), '', 'no match');
      equal((await search('')).length, 114, 'cleared');
      $('.filter-btn[data-filter="মাদানী"]').click();
      truthy($$('.surah-card').length > 0 && $$('.surah-card').length < 114, 'filter');
      $('.filter-btn[data-filter="all"]').click();
    },
    async 'language switch reaches the surah list and labels'() {
      await openSurah(112);
      await setLanguage('en');
      $('#surah-list-trigger').click();
      equal($('.surah-menu-item.active .surah-menu-name').textContent, 'Al-Ikhlas', 'name in the list');
      $('#surah-list-close').click();
      await until('list closed', () => !open('#surah-list-panel'));
      equal($('#ayah-1 .ayah-key').textContent, '112:1', 'ayah key');
      await setLanguage('bn');
      equal($('#ayah-1 .ayah-key').textContent, '১১২:১', 'ayah key');
    },
    async 'both themes apply'() {
      const colour = () => getComputedStyle(document.body).backgroundColor;
      const before = colour();
      $('#theme-toggle').click();
      await until('the light background', () => colour() === 'rgb(238, 240, 244)', 5000);
      $('#theme-toggle').click();
      await until('the dark background', () => colour() === before, 5000);
    },
    async 'ayah pictures load and fit'() {
      for (const id of [112, 114]) {
        await openSurah(id);
        truthy($('#ayah-0'), `surah ${id} has no Bismillah`);
        await until('pictures', () => $('#ayah-1 .ayah-img.loaded'));
        equal($$('.img-error').length, 0, 'failed pictures');
        noSideScroll(`surah ${id}`);
      }
    },
    async 'Back closes a panel before it leaves the page'() {
      await openSurah(112);
      for (const [trigger, panel] of [['#settings-trigger', '#settings-panel'], ['#surah-list-trigger', '#surah-list-panel'], ['#player-expand-btn', '#player-expanded']]) {
        $(trigger).click();
        truthy(open(panel), `${panel} did not open`);
        history.back();
        await until(`${panel} closed`, () => !open(panel));
        await sleep(100);
        equal(location.hash, '#/surah/112', `page after closing ${panel}`);
      }
      history.back();
      await until('home', () => $('#screen-home').style.display !== 'none');
    },
    async 'choosing from the surah list still returns home with Back'() {
      await openSurah(112);
      $('#surah-list-trigger').click();
      $$('.surah-menu-item')[112].click();
      await until('surah 113', () => location.hash === '#/surah/113' && $('.ayah-card'));
      history.back();
      await until('home', () => $('#screen-home').style.display !== 'none');
    },
    async 'the home page never stacks up in the history'() {
      await goHome();
      const entries = history.length;
      for (const id of [112, 113, 114]) await openSurah(id);
      await goHome();
      truthy(history.length <= Math.max(entries, 2) + 1, `history grew from ${entries} to ${history.length}`);
      equal(history.state.page, 'home', 'page');
    },
    async 'audio plays in every chosen language and moves on'() {
      await pause(); // the button would only pause a surah that is already playing
      await goHome();
      $('.card-play[data-surah="112"]').click();
      const clips = new Set();
      await until('three clips', async () => {
        const p = await position();
        if (p.playing && p.time > 0.3) clips.add(p.clip);
        return clips.size >= 3;
      }, 90000).catch(async (error) => { throw new Error(`${error.message}; heard ${clips.size}, now ${JSON.stringify(await position())}, button ${$('#btn-play').className}`); });
      truthy($('.ayah-card.playing'), 'no ayah is highlighted');
      equal($$('input[name="audioLang"]:checked').length, 2, 'languages');
    },
    async 'pausing at the very end of a recording is respected'() {
      if (android) return; // Media3 decides there
      await openSurah(112);
      await pause();
      $('#ayah-2 .play-ayah-btn').click();
      await playing();
      // What the browser reports when a recording runs out, with the listener's tap in between
      Object.defineProperty(audio, 'ended', { value: true, configurable: true });
      audio.dispatchEvent(new Event('pause'));
      truthy(running(), 'the end of a recording looked like a pause');
      delete audio.ended;
      $('#btn-play').click();
      audio.dispatchEvent(new Event('ended'));
      await sleep(1500);
      truthy(!running() && audio.paused, 'the next recording started although the listener paused');
      $('#btn-play').click();
      await playing();
      await pause();
    },
    async 'the timer and progress bar cover every language of an ayah as one'() {
      await openSurah(112);
      await pause();
      const label = () => $('#player-ayah-label').textContent;
      const seconds = (id) => $(id).textContent.split(':').reduce((total, part) => total * 60 + Number(part), 0);
      const share = () => Number($('#exp-progress-fill').style.transform.match(/scaleX\((.+)\)/)?.[1] ?? 0);
      $('#ayah-2 .play-ayah-btn').click();
      await until('ayah 2', () => /[2২] \//.test(label()));
      const ayah = label();
      const clips = new Set();
      const samples = [];
      await until('the next ayah', async () => {
        const { clip, playing } = await position();
        const sample = { time: seconds('#exp-time-cur'), length: seconds('#exp-time-dur'), share: share() };
        if (label() !== ayah) return true;
        if (playing) clips.add(clip);
        // The total appears once every recording has been measured
        if (sample.length) samples.push(sample);
      }, 60000);
      truthy(clips.size >= 2, `heard ${clips.size} recordings`);
      truthy(samples.length > 3, `the length was known in ${samples.length} samples`);
      const lengths = new Set(samples.map((s) => s.length));
      truthy(Math.max(...lengths) - Math.min(...lengths) <= 1, `the length changed: ${[...lengths]}`);
      for (let i = 1; i < samples.length; i++) {
        truthy(samples[i].time >= samples[i - 1].time, `the timer went back from ${samples[i - 1].time} to ${samples[i].time}`);
        truthy(samples[i].share >= samples[i - 1].share - 0.02, `the bar went back from ${samples[i - 1].share} to ${samples[i].share}`);
      }
      truthy(samples.at(-1).share > 0.8, `the bar ended at ${samples.at(-1).share}`);

      await pause();
      $('#ayah-2 .play-ayah-btn').click();
      await until('the full length', () => label() === ayah && seconds('#exp-time-dur') > 0);
      const seek = (part) => {
        const track = $('#exp-progress-track').getBoundingClientRect();
        $('#exp-progress-track').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: track.left + track.width * part }));
      };
      seek(0.8);
      const second = await until('the second recording after seeking', async () => { const p = await position(); return p.playing && share() > 0.7 && p.clip; });
      seek(0.02);
      await until('the first recording after seeking back', async () => { const p = await position(); return p.playing && p.clip !== second && share() < 0.5; });
      await pause();
    },
    async 'focus view follows, steps and changes speed'() {
      await openSurah(112);
      if (!running()) $('#btn-play').click();
      await playing();
      await pause();
      $('#player-expand-btn').click();
      await until('ayah in the focus view', () => $('.focus-ayah.current.ready'));
      noSideScroll('focus view');
      const label = $('#exp-ayah-label').textContent;
      $('#player-expanded').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await until('next ayah', () => $('#exp-ayah-label').textContent !== label);
      await sleep(800);
      truthy(!(await position()).playing, 'stepping while paused started the sound');
      for (const speed of ['১.২৫×', '১.৫×', '০.৭৫×', '১×']) {
        $('#exp-btn-speed').click();
        equal($('#exp-btn-speed').textContent, speed, 'speed');
      }
      $('#exp-btn-play').click();
      await playing();
      await pause();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await until('focus view closed', () => !open('#player-expanded'));
    },
    async 'an ayah becomes a picture to share'() {
      await openSurah(112);
      $('#ayah-1 .share-ayah-btn').click();
      const drawn = (height) => until(`a picture ${height} high`, () => {
        const picture = $('.share-preview img');
        return picture && !picture.hidden && picture.naturalWidth === 1080 && picture.naturalHeight === height;
      });
      await drawn(1350);
      $('.share-box [data-size="story"]').click();
      await drawn(1920);
      $('.share-box input[value="englishT"]').click();
      await drawn(1920);
      equal($$('.share-box input:checked').length, 3, 'languages on the picture');
      if (!android) {
        $('.share-box [data-do="save"]').click();
        await until('the saved message', () => $('.share-status').textContent.includes('সেভ'));
      }
      $('.share-box input[value="englishT"]').click();
      $('.share-box [data-size="post"]').click();
      history.back();
      await until('the dialog closed', () => !$('.share-box'));
      equal(location.hash, '#/surah/112', 'page');
    },
    async 'a surah downloads from the list, plays from the files and can be deleted'() {
      await openSurah(112);
      await invoke('delete_surah_media', { surahId: 108 });
      $('#surah-list-trigger').click();
      const button = () => $$('.surah-menu-item')[107].querySelector('.card-dl');
      button().click();
      await until('downloading', () => button().classList.contains('is-downloading'), 5000);
      await until('download', () => button().classList.contains('is-downloaded'), 120000);
      equal((await invoke('get_download_statuses'))[108], 'full', 'saved status');
      const ayahs = JSON.parse(await invoke('get_surah', { surahId: 108 }));
      truthy(ayahs.every((a) => a.audioLocalAr && a.audioLocalBn && a.audioLocalEn && a.images.arabicLocal), 'files are missing');
      button().click();
      equal($('#delete-modal-overlay').style.display, 'flex', 'delete question');
      truthy($('#btn-resume-download').hidden, 'offers to continue a finished download');
      $('#btn-confirm-delete').click();
      await until('deleted', async () => !(await invoke('get_download_statuses'))[108]);
      await until('list closed', () => !open('#surah-list-panel'));
    },
  };

  const results = (window.scenarioResults = []);
  if (document.documentElement.dataset.theme !== 'dark') $('#theme-toggle').click();
  await setLanguage('bn');
  for (const [name, run] of Object.entries(tests)) {
    const started = Date.now();
    try {
      await run();
      results.push({ name, ok: true, detail: `${((Date.now() - started) / 1000).toFixed(1)} s` });
    } catch (error) {
      results.push({ name, ok: false, detail: String(error?.message ?? error) });
      if ($('.open') || $('#delete-modal-overlay').style.display === 'flex') { history.back(); await sleep(500); }
    }
  }
  await pause().catch(() => {});
  await goHome();
  return results;
};
