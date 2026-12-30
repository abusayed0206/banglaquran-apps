// Runs qa/scenarios.js inside the installed app over the Chrome DevTools Protocol.
//
//   node qa/app_test.mjs windows <port>       app started with --remote-debugging-port
//   node qa/app_test.mjs android [serial]     debug build, plus Back, Recents, media keys and crashes
//   node qa/app_test.mjs android [serial] offline   also cuts the network; emulators only
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const [platform, ...options] = process.argv.slice(2);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];

async function until(what, check, timeout = 30000) {
  const end = Date.now() + timeout;
  let problem;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) { problem = error; }
    await sleep(400);
  }
  throw new Error(`Timed out: ${what}${problem ? ` (${problem.message})` : ''}`);
}

async function test(name, run) {
  try {
    results.push({ name, ok: true, detail: (await run()) ?? '' });
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
  }
}

// One page of the app
class Page {
  static async connect(port) {
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const target = targets.find((t) => t.type === 'page' && /tauri/.test(t.url) && t.webSocketDebuggerUrl);
    if (!target) throw new Error(`no app page in ${JSON.stringify(targets.map((t) => t.url))}`);
    const page = new Page();
    page.socket = new WebSocket(target.webSocketDebuggerUrl);
    page.waiting = new Map();
    page.socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      page.waiting.get(message.id)?.(message);
      page.waiting.delete(message.id);
    };
    page.socket.onclose = () => { for (const answer of page.waiting.values()) answer({ error: { message: 'the app closed' } }); };
    await new Promise((resolve, reject) => { page.socket.onopen = resolve; page.socket.onerror = () => reject(new Error('no connection')); });
    return page;
  }
  send(method, params = {}) {
    const id = (this.next = (this.next ?? 0) + 1);
    return new Promise((resolve, reject) => {
      this.waiting.set(id, ({ result, error }) => (error ? reject(new Error(error.message)) : resolve(result)));
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async run(expression) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }
  ready() { return until('the home page', () => this.run(`!!document.querySelector('.surah-card')`)); }
  async scenarios() {
    await this.run(readFileSync(new URL('scenarios.js', import.meta.url), 'utf8') + '\n0');
    results.push(...await this.run('scenarios()'));
  }
}

async function windows(port) {
  const page = await until('the app', () => Page.connect(port), 60000);
  await page.ready();
  await page.scenarios();
  const { data } = await page.send('Page.captureScreenshot');
  writeFileSync('windows.png', Buffer.from(data, 'base64'));
}

async function android(serial, offline) {
  const app = 'dev.abusayed.quran.debug';
  const port = 9333;
  const adb = (...args) => execFileSync('adb', [...(serial ? ['-s', serial] : []), ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const shell = (command) => adb('shell', command).trim();
  const pid = () => { try { return shell(`pidof ${app}`); } catch { return ''; } };
  const launch = () => shell(`am start -W -n ${app}/dev.abusayed.quran.MainActivity`);
  const connect = () => until('the app page', async () => {
    adb('forward', `tcp:${port}`, `localabstract:webview_devtools_remote_${pid()}`);
    const page = await Page.connect(port);
    await page.ready();
    return page;
  }, 60000);
  const state = (page) => page.run(`__TAURI_INTERNALS__.invoke('plugin:quran-playback|dispatch', { action: 'state' })`);
  const inFront = () => shell('dumpsys activity activities').split('\n').some((line) => /ResumedActivity/.test(line) && line.includes(app));
  // What Android itself says about the player: "state=PLAYING(3), position=…"
  const session = () => {
    const text = shell('dumpsys media_session');
    const own = text.slice(text.indexOf(`package=${app}`));
    return { playing: /state=(PLAYING\(3\)|3[,}])/.test(own.split('\n').slice(0, 25).join('\n')), text: own.slice(0, 1500) };
  };
  const home = async (page) => {
    await page.run(`document.querySelector('#topbar-title').click()`);
    await until('home', () => page.run(`location.hash === '#/' && document.querySelector('#screen-home').style.display !== 'none'`));
  };
  const play = async (page, surah, ayah) => {
    await home(page);
    await page.run(`document.querySelector('.surah-card[data-surah-id="${surah}"]').click()`);
    await until('the surah', () => page.run(`location.hash === '#/surah/${surah}' && !!document.querySelector('#ayah-${ayah}')`));
    await page.run(`document.querySelector('#ayah-${ayah} .play-ayah-btn').click()`);
    await until('sound', async () => { const s = await state(page); return s.isPlaying && s.trackId.startsWith(`${surah}:${ayah}:`); }, 60000);
  };
  const back = () => shell('input keyevent KEYCODE_BACK');

  // A slow emulator's own launcher can freeze, and its dialog would cover the app
  if (offline) {
    shell('settings put global hide_error_dialogs 1');
    shell('pm disable-user --user 0 com.google.android.googlequicksearchbox || true');
    // A fresh emulator is busy for minutes; what it starves then says nothing about the app
    await until('the emulator to settle', () => Number(shell('cat /proc/loadavg').split(' ')[0]) < 4, 300000)
      .catch((error) => console.log(error.message));
  }
  adb('logcat', '-c');
  shell(`am force-stop ${app}`);
  shell('input keyevent KEYCODE_WAKEUP');
  launch();
  let page = await connect();
  await page.scenarios();

  await test('the top bar stays below the status bar', async () => {
    const [top, bar] = await page.run(`[parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar-top')), document.querySelector('#site-header').getBoundingClientRect().top]`);
    if (!(top > 0 && bar >= top - 1)) throw new Error(`the bar starts at ${bar}, the status bar ends at ${top}`);
  });

  await test('media keys move a whole ayah, also back past the first one played', async () => {
    await play(page, 2, 3);
    const bangla = (number) => String(number).replace(/\d/g, (digit) => '০১২৩৪৫৬৭৮৯'[digit]);
    // Both the player and the screen, which follows it a moment later
    const at = (ayah) => until(`ayah ${ayah}`, async () => (await state(page)).trackId?.startsWith(`2:${ayah}:`)
      && (await page.run(`document.querySelector('#player-ayah-label').textContent`)).includes(` ${bangla(ayah)} /`), 20000);
    shell('cmd media_session dispatch previous'); await at(2);
    shell('cmd media_session dispatch next'); await at(3);
    await page.run(`document.querySelector('input[name="repeat"][value="3"]').click()`);
    await sleep(1500);
    shell('cmd media_session dispatch next'); await at(4);
    await page.run(`document.querySelector('input[name="repeat"][value="0"]').click()`);
    await sleep(1500);
    shell('cmd media_session dispatch next'); await at(5);
    shell('cmd media_session dispatch previous'); await at(4);
    await page.run(`document.querySelector('input[name="repeat"][value="1"]').click()`);
  });

  await test('sharing an ayah opens the share sheet', async () => {
    await home(page);
    await page.run(`document.querySelector('.surah-card[data-surah-id="112"]').click()`);
    await until('the surah', () => page.run(`!!document.querySelector('#ayah-1 .share-ayah-btn')`));
    await page.run(`document.querySelector('#ayah-1 .share-ayah-btn').click()`);
    await until('the picture', () => page.run(`document.querySelector('[data-do="share"]')?.disabled === false`));
    await page.run(`document.querySelector('[data-do="share"]').click()`);
    await until('the share sheet', () => /ResumedActivity.*(chooser|resolver|sharesheet)/i.test(shell('dumpsys activity activities')), 15000);
    await until('the app again', async () => { if (inFront()) return true; back(); await sleep(1500); });
    await page.run(`document.querySelector('[data-do="close"]').click()`);
    await until('the dialog closed', () => page.run(`!document.querySelector('.share-box')`));
  });

  await test('Back closes Settings on the home page and stays in the app', async () => {
    await home(page);
    await page.run(`document.querySelector('#settings-trigger').click()`);
    back();
    await until('Settings closed', () => page.run(`!document.querySelector('#settings-panel').classList.contains('open')`));
    if (!inFront()) throw new Error('the app left the screen');
  });

  await test('leaving with Back keeps reciting', async () => {
    await play(page, 2, 10);
    const before = pid();
    for (let i = 0; i < 2; i++) { back(); await sleep(2000); } // surah to home, home to outside
    if (inFront()) throw new Error('Back did not leave the app from the home page');
    await sleep(8000);
    if (pid() !== before) throw new Error('the process was replaced or ended');
    if (!session().playing) throw new Error(`not playing: ${session().text}`);
    launch();
    page = await connect();
    if (!(await state(page)).isPlaying) throw new Error('stopped after returning');
  });

  await test('swiping the app away keeps reciting, and reopening reconnects', async () => {
    await play(page, 2, 20);
    const before = pid();
    shell('input keyevent KEYCODE_HOME');
    await sleep(1500);
    const task = shell('dumpsys activity activities').match(new RegExp(`Task\\{[^\\n]*?#(\\d+)[^\\n]*${app.replaceAll('.', '\\.')}`))?.[1];
    if (!task) throw new Error('no task found');
    shell(`am stack remove ${task}`);
    await sleep(8000);
    if (pid() !== before) throw new Error('the process was replaced or ended');
    if (!session().playing) throw new Error(`not playing: ${session().text}`);
    launch();
    page = await connect();
    const now = await until('the player bar', async () => {
      const seen = await page.run(`({ name: document.querySelector('#player-surah-name').textContent, playing: document.querySelector('#btn-play').classList.contains('is-playing') })`);
      return seen.playing && seen;
    });
    if (now.name !== 'আল-বাকারাহ') throw new Error(`the player shows ${now.name}`);
    await page.run(`document.querySelector('#btn-play').click()`);
    await until('pause', async () => !(await state(page)).isPlaying);
    await page.run(`document.querySelector('.surah-card[data-surah-id="112"]').click()`);
    await until('a surah in the reopened app', () => page.run(`!!document.querySelector('.ayah-img.loaded')`));
    back();
    await until('home', () => page.run(`document.querySelector('#screen-home').style.display !== 'none'`));
    if (!inFront()) throw new Error('Back left the reopened app from a surah');
  });

  if (offline) {
    await test('playing without a connection explains why', async () => {
      shell('svc wifi disable; svc data disable');
      try {
        await sleep(3000);
        await page.run(`document.querySelector('.surah-card[data-surah-id="77"]').click()`);
        await until('the surah', () => page.run(`location.hash === '#/surah/77' && !!document.querySelector('#ayah-5')`));
        await page.run(`document.querySelector('#ayah-5 .play-ayah-btn').click()`);
        await until('the message', () => page.run(`document.querySelector('#toast').classList.contains('show')`), 60000);
      } finally { shell('svc wifi enable; svc data enable'); }
    });
  }

  await test('no crash or freeze', () => {
    const log = adb('logcat', '-d');
    // "Process: <app>" follows a Java crash; the other two name the app themselves
    const bad = log.split('\n').filter((line) => /Process: |ANR in |Fatal signal/.test(line) && line.includes(app));
    writeFileSync('android-logcat.txt', log);
    if (bad.length) throw new Error(bad.slice(0, 5).join(' | '));
  });
  writeFileSync('android.png', execFileSync('adb', [...(serial ? ['-s', serial] : []), 'exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 }));
  shell(`am force-stop ${app}`);
}

try {
  if (platform === 'windows') await windows(options[0] ?? 9222);
  else if (platform === 'android') await android(options.find((o) => o !== 'offline'), options.includes('offline'));
  else throw new Error('usage: node qa/app_test.mjs windows <port> | android [serial] [offline]');
} catch (error) {
  results.push({ name: 'the test run itself', ok: false, detail: error.stack });
}
for (const { name, ok, detail } of results) console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
const failed = results.filter((result) => !result.ok).length;
console.log(`${results.length - failed} passed, ${failed} failed`);
process.exit(failed || !results.length ? 1 : 0);
