// Share card for one ayah, the same design as on quran.sayed.app. There is no ayah text, only
// transparent pictures of it, so the card stacks those.
import { invoke } from '@tauri-apps/api/core';
import { formatNumber, getStr, AppLanguage } from './i18n';

const SITE = 'https://quran.sayed.app';
const WIDTH = 1080, EDGE = 84, BODY_EDGE = 40, GAP = 48;
// Feeds show 4:5 in full. Stories are 9:16, and the apps cover their top and bottom with their own buttons.
const SIZES = { post: { height: 1350, top: 62, bottom: 84 }, story: { height: 1920, top: 270, bottom: 400 } };
const BG = '#161C28', INK = '#E6E9F0', GOLD = '#C8A86B', MUTED = '#AEB7C7';
const FONT = '"Noto Serif Bengali", serif';
// Below this scale the pictures of one ayah go on separate cards instead of one.
const LEAST = 0.75;

export interface SharePart { key: string; label: string; source: () => Promise<string> }
export interface ShareAyah { surah: number; name: string; ayah: number; parts: SharePart[]; chosen: string[] }

type Size = keyof typeof SIZES;
let size: Size = 'post';
let picked: string[] = []; // kept for the next ayah
let box: HTMLDialogElement | undefined;

// Read as data: a picture drawn straight from the app's file address would lock the canvas.
async function load(source: string): Promise<HTMLImageElement> {
  const response = await fetch(source);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const url = URL.createObjectURL(await response.blob());
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally { URL.revokeObjectURL(url); }
}

function tint(image: HTMLImageElement, colour: string): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight });
  const pen = canvas.getContext('2d')!;
  pen.drawImage(image, 0, 0);
  pen.globalCompositeOperation = 'source-in';
  pen.fillStyle = colour;
  pen.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function fit(pictures: HTMLCanvasElement[], room: number, wide: number) {
  const gaps = (pictures.length - 1) * GAP;
  const tall = pictures.reduce((sum, picture) => sum + picture.height, 0);
  const scale = Math.min(wide / Math.max(...pictures.map(picture => picture.width)), (room - gaps) / tall);
  return { scale, total: gaps + scale * tall };
}

async function draw(ayah: ShareAyah, parts: SharePart[], lang: AppLanguage): Promise<Uint8Array[]> {
  const { height, top, bottom } = SIZES[size];
  const wide = WIDTH - 2 * EDGE, start = top + 136, end = height - bottom - 100;
  const [logo, images] = await Promise.all([
    load('/logo.png'),
    Promise.all(parts.map(async part => load(await part.source()))),
    document.fonts.load(`600 40px ${FONT}`, 'আ A'),
  ]);
  const pictures = images.map(image => tint(image, INK));
  // shortcut: a single very long ayah (2:282) is only shrunk; split it at blank rows if that reads badly
  const split = pictures.length > 1 && fit(pictures, end - start, WIDTH - 2 * BODY_EDGE).scale < LEAST;
  const pages = split ? pictures.map(picture => [picture]) : [pictures];

  return pages.map((page, index) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: WIDTH, height });
    const pen = canvas.getContext('2d')!;
    const put = (words: string, x: number, y: number, px: number, colour: string, align: CanvasTextAlign = 'left') => {
      Object.assign(pen, { font: `600 ${px}px ${FONT}`, fillStyle: colour, textAlign: align, textBaseline: 'middle' });
      pen.fillText(words, x, y, wide);
    };
    pen.fillStyle = BG;
    pen.fillRect(0, 0, WIDTH, height);
    pen.drawImage(logo, EDGE, top, 104, 104);
    put(getStr('shareTitle', lang), EDGE + 128, top + 54, 46, GOLD);
    if (split) put(`${formatNumber(index + 1, lang)} / ${formatNumber(pages.length, lang)}`, WIDTH - EDGE, top + 54, 34, MUTED, 'right');

    const { scale, total } = fit(page, end - start, WIDTH - 2 * BODY_EDGE);
    let y = start + (end - start - total) / 2;
    for (const picture of page) {
      pen.drawImage(picture, (WIDTH - picture.width * scale) / 2, y, picture.width * scale, picture.height * scale);
      y += picture.height * scale + GAP;
    }

    pen.fillStyle = 'rgba(200, 168, 107, 0.4)';
    pen.fillRect(EDGE, end + 20, wide, 2);
    put(`${getStr('surah', lang)} ${ayah.name} : ${formatNumber(ayah.ayah, lang)}`, EDGE, height - bottom - 30, 42, GOLD);
    put(SITE.replace('https://', ''), WIDTH - EDGE, height - bottom - 30, 32, INK, 'right');
    // Not toBlob: it waits for an idle moment, and some phones take seconds to find one
    return Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), char => char.charCodeAt(0));
  });
}

export function closeShare() { box?.close(); }

/** `leave` closes the dialog the way Back does. */
export function openShare(ayah: ShareAyah, lang: AppLanguage, android: boolean, leave: () => void) {
  const text = (key: Parameters<typeof getStr>[0]) => getStr(key, lang);
  const has = (key: string) => ayah.parts.some(part => part.key === key);
  if (!picked.some(has)) picked = ayah.chosen.filter(has);
  if (!picked.length) picked = [ayah.parts[0].key];

  const dialog = box = document.createElement('dialog');
  dialog.className = 'share-box';
  dialog.setAttribute('aria-label', text('shareAria'));
  const turnButton = (step: number, points: string, label: string) => `<button type="button" class="btn btn-icon btn-ghost share-turn" data-page="${step}" aria-label="${label}" hidden><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="${points}"/></svg></button>`;
  const action = (name: string, label: string, gold = false) => `<button type="button" class="btn ${gold ? 'btn-gold' : 'btn-ghost'}" data-do="${name}">${label}</button>`;
  dialog.innerHTML = `
    <div class="share-top">
      <div class="share-group" role="group" aria-label="${text('displayLang')}">${ayah.parts.map(part =>
        `<label class="check-chip"><input type="checkbox" value="${part.key}" /> <span>${part.label}</span></label>`).join('')}</div>
      <div class="share-group" role="group" aria-label="${text('shareSize')}">
        <button type="button" class="option-chip" data-size="post">${text('sharePost')}</button>
        <button type="button" class="option-chip" data-size="story">${text('shareStory')}</button>
      </div>
    </div>
    <div class="share-preview"><img alt="" hidden />
      ${turnButton(-1, 'm15 18-6-6 6-6', text('previous'))}${turnButton(1, 'm9 18 6-6-6-6', text('next'))}</div>
    <p class="share-status" role="status"></p>
    <div class="share-actions">
      ${android ? action('share', text('share'), true) : action('save', text('sharePicture'), true) + ('ClipboardItem' in window ? action('copy', text('copyPicture')) : '')}
      ${action('link', text('copyLink'))}${action('close', text('close'))}
    </div>`;
  const preview = dialog.querySelector<HTMLElement>('.share-preview')!;
  const picture = preview.querySelector('img')!;
  const status = dialog.querySelector<HTMLElement>('.share-status')!;
  const link = `${SITE}/surah/${ayah.surah}#ayah-${ayah.ayah}`;
  let pages: Uint8Array[] = [], urls: string[] = [], page = 0, turn = 0;

  const showPage = () => {
    picture.hidden = !pages.length;
    if (pages.length) picture.src = urls[page];
    dialog.querySelectorAll<HTMLElement>('.share-turn').forEach(button => { button.hidden = pages.length < 2; });
    dialog.querySelectorAll<HTMLButtonElement>('[data-do="share"], [data-do="save"], [data-do="copy"]')
      .forEach(button => { button.disabled = !pages.length; });
  };
  const clear = () => { urls.forEach(url => URL.revokeObjectURL(url)); urls = []; pages = []; page = 0; showPage(); };
  async function show() {
    const mine = ++turn;
    clear();
    preview.dataset.size = size;
    dialog.querySelectorAll<HTMLElement>('[data-size].option-chip').forEach(button => {
      button.classList.toggle('active', button.dataset.size === size);
      button.setAttribute('aria-pressed', String(button.dataset.size === size));
    });
    dialog.querySelectorAll<HTMLInputElement>('input').forEach(input => { input.checked = picked.includes(input.value); });
    status.textContent = text('shareDrawing');
    try {
      const drawn = await draw(ayah, ayah.parts.filter(part => picked.includes(part.key)), lang);
      if (mine !== turn) return;
      pages = drawn;
      urls = pages.map(data => URL.createObjectURL(new Blob([data as BlobPart], { type: 'image/png' })));
      picture.alt = `${text('surah')} ${ayah.name}, ${text('ayahLabel')} ${formatNumber(ayah.ayah, lang)}`;
      status.textContent = pages.length > 1 ? `${formatNumber(pages.length, lang)} ${text('sharePages')}` : '';
    } catch (error) {
      console.error('Share picture failed', error);
      if (mine === turn) status.textContent = text('shareFailed');
    }
    showPage();
  }
  // Writes the pictures where this platform needs them: Downloads, or a cache Android may share from
  const write = () => Promise.all(pages.map((data, index) => invoke<string>('save_picture', {
    name: `quran-${ayah.surah}-${ayah.ayah}${size === 'story' ? '-story' : ''}${pages.length > 1 ? `-${index + 1}` : ''}`, data,
  })));
  const actions: Record<string, () => unknown> = {
    share: async () => invoke('plugin:quran-playback|dispatch', { action: 'share', payload: { files: await write(), text: link } }),
    save: async () => { await write(); status.textContent = text('shareSaved'); },
    copy: async () => {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([pages[page] as BlobPart], { type: 'image/png' }) })]);
      status.textContent = text('copied');
    },
    link: async () => { await navigator.clipboard.writeText(link); status.textContent = text('copied'); },
    close: leave,
  };
  dialog.addEventListener('click', async event => {
    if (event.target === dialog) return leave();
    const { size: shape, do: name, page: step } = (event.target as HTMLElement).closest('button')?.dataset ?? {};
    if (shape) { size = shape as Size; return show(); }
    if (step) { page = (page + Number(step) + pages.length) % pages.length; return showPage(); }
    if (!name) return;
    try { await actions[name](); } catch (error) {
      console.error('Share action failed', error);
      status.textContent = text('shareNotHere');
    }
  });
  dialog.addEventListener('change', event => {
    const chosen = [...dialog.querySelectorAll<HTMLInputElement>('input:checked')].map(input => input.value);
    if (!chosen.length) { (event.target as HTMLInputElement).checked = true; return; } // at least one stays on
    picked = chosen;
    void show();
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); leave(); });
  dialog.addEventListener('close', () => { turn++; clear(); dialog.remove(); if (box === dialog) box = undefined; });
  document.body.append(dialog);
  dialog.showModal();
  void show();
}
