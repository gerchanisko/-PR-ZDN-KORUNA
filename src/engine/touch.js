// Dotykové ovládání pro mobily: plovoucí páčka vlevo, rozhlížení tažením vpravo, tlačítka.
// Všechno jde přes stejný `input` jako klávesnice, takže herní logika se nemění.
import { input } from './input.js';
import { sound } from './audio.js';

export const isTouch = (matchMedia('(hover: none) and (pointer: coarse)').matches && navigator.maxTouchPoints > 0)
  || /[?&#]touch\b/.test(location.href);

const LOOK_SENS = 1.8;   // násobek pohybu prstu (main.js ho bere jako pohyb myši)
const STICK_R = 56;      // poloměr páčky v CSS px
const DEAD = 0.18;

// Popisky kláves v UI -> dotyková tlačítka (UI kreslí text na canvas, tak ho přepíšeme při kreslení).
const HINTS = [
  ['←→ číslice  ↑↓ změnit', 'páčka ←→ číslice ↑↓ změnit'],
  ['[Tab/Esc]', '[INV]'], ['[↑↓]', '[páčka]'], ['[Esc]', '[II]'], ['[Tab]', '[INV]'], ['[E]', '[AKCE]'],
];
const hint = t => typeof t === 'string' ? HINTS.reduce((s, [a, b]) => s.split(a).join(b), t) : t;

function press(a) { input.pending[a] = true; input.held[a] = true; input.anyPending = true; }
function release(a) { input.held[a] = false; }

export function setupTouch(game) {
  if (!isTouch) return;
  document.body.classList.add('touch');

  // přepis nápověd kláves v UI
  const g = game.ui.g, fill = g.fillText, measure = g.measureText;
  g.fillText = function (t, ...r) { return fill.call(this, hint(t), ...r); };
  g.measureText = function (t) { return measure.call(this, hint(t)); };

  const root = document.createElement('div');
  root.id = 'touch';
  root.innerHTML = `
    <div id="t-stick"><div id="t-knob"></div></div>
    <div class="t-row t-top-l">
      <button data-a="back" aria-label="Pauza">II</button>
      <button data-a="mute" aria-label="Zvuk">♪</button>
    </div>
    <div class="t-row t-top-r">
      <button data-a="view" aria-label="Pohled">👁</button>
      <button data-a="inv">INV</button>
    </div>
    <div id="t-pad">
      <button data-a="turn" class="t-sm">↻</button>
      <button data-a="run" class="t-sm" data-toggle>BĚH</button>
      <button data-a="act" class="t-big">AKCE</button>
    </div>
    <div id="t-rotate"><div style="font-size:40px">↻</div><div>OTOČ TELEFON NA ŠÍŘKU</div></div>`;
  document.body.appendChild(root);
  const stick = root.querySelector('#t-stick'), knob = root.querySelector('#t-knob');
  const runBtn = root.querySelector('[data-toggle]');

  // první dotyk: zvuk (iOS ho pustí jen uvnitř gesta) + celá obrazovka na Androidu
  let unlocked = false;
  addEventListener('pointerdown', () => {
    if (unlocked) return; unlocked = true;
    try { sound.init(); } catch {}
    const de = document.documentElement;
    de.requestFullscreen?.({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
  }, { capture: true });

  // --- tlačítka
  let running = false;
  const setRun = v => { running = v; runBtn.classList.toggle('on', v); input.held.run = v; };
  for (const b of root.querySelectorAll('button')) {
    const a = b.dataset.a;
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation(); b.setPointerCapture(e.pointerId);
      navigator.vibrate?.(8);
      if (a === 'run') { setRun(!running); input.anyPending = true; return; }
      b.classList.add('down'); press(a);
    });
    const up = () => { b.classList.remove('down'); if (a !== 'run') release(a); };
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
    b.addEventListener('contextmenu', e => e.preventDefault());
  }

  // --- páčka (levá polovina) a rozhlížení (pravá polovina)
  const ax = input.axis;
  let stickId = null, sx = 0, sy = 0;
  const dirs = { up: false, down: false, left: false, right: false };
  const setDir = (d, on) => { if (on === dirs[d]) return; dirs[d] = on; on ? press(d) : release(d); };
  const updateDirs = () => {
    // hystereze, aby se v menu neskákalo o víc položek
    const on = 0.55, off = 0.35;
    setDir('up', dirs.up ? ax.y < -off : ax.y < -on);
    setDir('down', dirs.down ? ax.y > off : ax.y > on);
    setDir('left', dirs.left ? ax.x < -off : ax.x < -on);
    setDir('right', dirs.right ? ax.x > off : ax.x > on);
  };
  const looks = new Map(); // pointerId -> {x, y, t, moved}

  root.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    input.anyPending = true;
    const left = e.clientX < innerWidth * 0.45;
    if (left && stickId === null) {
      stickId = e.pointerId; sx = e.clientX; sy = e.clientY; ax.x = ax.y = 0; ax.active = true;
      stick.style.left = `${sx}px`; stick.style.top = `${sy}px`; stick.classList.add('on');
      knob.style.transform = 'translate(-50%, -50%)';
    } else {
      looks.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 });
    }
  });
  addEventListener('pointermove', e => {
    if (e.pointerId === stickId) {
      let dx = e.clientX - sx, dy = e.clientY - sy;
      const d = Math.hypot(dx, dy);
      if (d > STICK_R) { // páčka se táhne za prstem
        sx += dx * (1 - STICK_R / d); sy += dy * (1 - STICK_R / d);
        stick.style.left = `${sx}px`; stick.style.top = `${sy}px`;
        dx = e.clientX - sx; dy = e.clientY - sy;
      }
      let x = dx / STICK_R, y = dy / STICK_R;
      const m = Math.hypot(x, y);
      if (m < DEAD) x = y = 0; else { const k = (Math.min(1, m) - DEAD) / (1 - DEAD) / m; x *= k; y *= k; }
      ax.x = x; ax.y = y;
      knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
      updateDirs();
      return;
    }
    const l = looks.get(e.pointerId);
    if (!l) return;
    const dx = e.clientX - l.x, dy = e.clientY - l.y;
    l.x = e.clientX; l.y = e.clientY; l.moved += Math.abs(dx) + Math.abs(dy);
    input.mouseX += dx * LOOK_SENS; input.mouseY += dy * LOOK_SENS;
  });
  const end = e => {
    if (e.pointerId === stickId) {
      stickId = null; ax.x = ax.y = 0; ax.active = false; updateDirs();
      stick.classList.remove('on');
      if (running) setRun(false);
      return;
    }
    const l = looks.get(e.pointerId);
    if (!l) return;
    looks.delete(e.pointerId);
    // krátké ťuknutí mimo volný pohyb (dialogy, menu, titulky) = potvrdit
    if (e.type === 'pointerup' && l.moved < 12 && performance.now() - l.t < 300 && !game.canMove()) press('act'), setTimeout(() => release('act'), 50);
  };
  addEventListener('pointerup', end); addEventListener('pointercancel', end);

  // tlačítka, která v daném stavu nedávají smysl, ztlumit
  const vis = () => {
    const play = game.mode === 'play';
    root.classList.toggle('menu', !play);
    requestAnimationFrame(vis);
  };
  vis();
}
