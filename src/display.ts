import './display.css';

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element;
  webkitExitFullscreen?: () => void | Promise<void>;
};
type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => void | Promise<void>;
};
type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: 'landscape') => Promise<void>;
};

const fullscreenIcon = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/></svg>';
let notify = (_message: string) => {};
let hintDismissed = false;
let initialized = false;

function isFullscreen() {
  const doc = document as FullscreenDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

function isHandheld() {
  return matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 1000;
}

export function updateDisplayControls() {
  const full = isFullscreen();
  document.querySelectorAll<HTMLButtonElement>('[data-display-fullscreen]').forEach(button => {
    const label = full ? '退出全屏' : '全屏游玩';
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(full));
    button.title = label;
    const text = button.querySelector('[data-display-label]');
    if (text) text.textContent = label;
  });
  const hint = document.querySelector<HTMLElement>('#landscape-hint');
  if (hint) hint.hidden = hintDismissed || !!document.querySelector('#modal-overlay') || !isHandheld() || !matchMedia('(orientation: portrait)').matches;
}

async function enterFullscreen() {
  const root = document.documentElement as FullscreenElement;
  if (!isFullscreen()) {
    try {
      // Request immediately inside the user's click, before awaiting anything else.
      if (root.requestFullscreen) await root.requestFullscreen();
      else if (root.webkitRequestFullscreen) await root.webkitRequestFullscreen();
      else throw new Error('fullscreen unavailable');
    } catch {
      notify(isHandheld()
        ? '当前浏览器未允许全屏。请解除竖屏锁定并横放手机；也可在系统浏览器中打开后重试。'
        : '当前页面未允许全屏，可使用浏览器的全屏功能，或按 F11。');
      return;
    }
  }
  if (isHandheld()) {
    try {
      const orientation = screen.orientation as LockableOrientation | undefined;
      if (!orientation?.lock) throw new Error('orientation unavailable');
      await orientation.lock('landscape');
    } catch {
      notify('已进入全屏。若画面仍竖向，请解除竖屏锁定并将手机横放。');
    }
  }
  updateDisplayControls();
}

export function createFullscreenButton(className = 'icon-button', showText = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.dataset.displayFullscreen = '';
  button.innerHTML = fullscreenIcon + (showText ? '<span data-display-label>全屏游玩</span>' : '');
  const label = isFullscreen() ? '退出全屏' : '全屏游玩';
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-pressed', String(isFullscreen()));
  button.title = label;
  if (showText) button.querySelector('[data-display-label]')!.textContent = label;
  button.addEventListener('click', () => {
    if (!isFullscreen()) {
      void enterFullscreen();
      return;
    }
    const doc = document as FullscreenDocument;
    const exit = doc.exitFullscreen?.bind(doc) || doc.webkitExitFullscreen?.bind(doc);
    try { Promise.resolve(exit?.()).catch(() => notify('请使用浏览器的退出全屏操作。')); }
    catch { notify('请使用浏览器的退出全屏操作。'); }
  });
  return button;
}

export function initDisplayControls(showMessage: (message: string) => void) {
  if (initialized) return;
  initialized = true;
  notify = showMessage;
  const hint = document.createElement('aside');
  hint.id = 'landscape-hint';
  hint.className = 'landscape-hint';
  hint.hidden = true;
  hint.setAttribute('aria-label', '横屏游玩提示');
  hint.innerHTML = '<div class="landscape-hint-copy"><strong>横屏游玩更舒展</strong><p>横放手机，可更完整地看到小园和场景内的操作。</p></div><div class="landscape-hint-actions"><button type="button" class="button primary" data-landscape-enter>横屏全屏</button><button type="button" class="quiet-button" data-landscape-dismiss>先竖屏玩</button></div>';
  hint.querySelector('[data-landscape-enter]')!.addEventListener('click', () => void enterFullscreen());
  hint.querySelector('[data-landscape-dismiss]')!.addEventListener('click', () => {
    hintDismissed = true;
    updateDisplayControls();
  });
  document.body.append(hint);
  const changed = () => {
    updateDisplayControls();
    // Phaser resizes its canvas when the iframe's document enters/leaves fullscreen.
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  };
  document.addEventListener('fullscreenchange', changed);
  document.addEventListener('webkitfullscreenchange', changed);
  window.addEventListener('resize', updateDisplayControls);
  const portraitQuery = matchMedia('(orientation: portrait)');
  if (typeof portraitQuery.addEventListener === 'function') portraitQuery.addEventListener('change', updateDisplayControls);
  else portraitQuery.addListener(updateDisplayControls);
  updateDisplayControls();
}
