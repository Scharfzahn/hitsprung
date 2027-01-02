// Farben und Animationen. Alles hier ist Schmuck: Das Spiel funktioniert auch ohne.
export const COLORS = ['#1d4e9e', '#b0322a', '#17704a', '#6d3ba6', '#a14a0c', '#0e6b7a', '#a6286a', '#4d5a70', '#5f6912', '#7a2340'];
export const BRIGHT = ['#ff6b4a', '#ffc936', '#3ecf8e', '#7cb8ff', '#ff8ac2'];
export const colorOf = i => COLORS[i % COLORS.length];
export const decadeColor = year => colorOf(Math.floor(year / 10) + 5);

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Die Oberfläche wird oft neu gezeichnet. Mit dieser Verzögerung läuft eine Endlosschleife dabei nahtlos weiter.
export const inPhase = (period, shift = 0) => `animation-delay:-${(Date.now() + shift) % period}ms`;

export function setTheme(color) {
  document.documentElement.style.setProperty('--track', color);
  document.querySelector('meta[name=theme-color]').content = color;
}

// Lässt die Jahreszahl durchrattern und beim richtigen Jahr stehen bleiben.
export function rollYear(el, year, delay, ms) {
  if (!el || calm()) return;
  const begin = performance.now() + delay;
  const from = year > 1988 ? year - 40 : year + 40;
  el.textContent = from;
  const tick = now => {
    if (!el.isConnected) { el.textContent = year; return; }
    const t = Math.min(1, Math.max(0, (now - begin) / ms));
    el.textContent = Math.round(from + (year - from) * (1 - (1 - t) ** 3));
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// Lässt das Licht über die Kategorien springen, immer langsamer, bis es auf der gezogenen stehen bleibt.
export function spinTo(tiles, target, done) {
  const steps = 2 * tiles.length + target;
  let i = 0;
  const step = () => {
    if (!tiles[0].isConnected) return; // inzwischen neu gezeichnet, dort steht schon das Ergebnis
    tiles.forEach((t, k) => t.classList.toggle('on', k === i % tiles.length));
    if (i === steps) return done();
    i++;
    setTimeout(step, 60 + 200 * (i / steps) ** 3);
  };
  step();
}

let canvas = null;
export function stopConfetti() { canvas?.remove(); canvas = null; }

export function confetti({ count = 90, ms = 2200, x = 0.5, y = 0.35 } = {}) {
  if (calm()) return;
  stopConfetti();
  const c = canvas = document.createElement('canvas');
  c.className = 'confetti';
  c.setAttribute('aria-hidden', 'true');
  const scale = Math.min(devicePixelRatio, 2), w = innerWidth, h = innerHeight;
  c.width = w * scale; c.height = h * scale;
  document.body.append(c);
  const ctx = c.getContext('2d');
  const colors = [...BRIGHT, '#ffffff'];
  const bits = Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.6, speed = 260 + Math.random() * 520;
    return { x: x * w, y: y * h, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, size: 6 + Math.random() * 7, spin: Math.random() * 9, color: colors[i % colors.length], round: i % 4 === 0 };
  });
  const start = performance.now();
  let last = start;
  const frame = now => {
    if (c !== canvas) return;
    const dt = Math.min(0.05, (now - last) / 1000), age = now - start;
    last = now;
    if (age > ms) return stopConfetti();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.globalAlpha = Math.min(1, (ms - age) / 500);
    for (const b of bits) {
      b.vy += 900 * dt; b.vx *= 1 - 0.9 * dt; b.x += b.vx * dt; b.y += b.vy * dt;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.spin * age / 1000);
      ctx.scale(1, Math.cos(b.spin * age / 300));
      ctx.fillStyle = b.color;
      if (b.round) { ctx.beginPath(); ctx.arc(0, 0, b.size / 2, 0, 7); ctx.fill(); } else ctx.fillRect(-b.size / 2, -b.size / 3, b.size, b.size / 1.5);
      ctx.restore();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// Bunte Bahnen fegen über den Bildschirm und rufen das nächste Team auf.
export function wipe(name, color) {
  document.querySelector('.wipe')?.remove();
  if (calm()) return;
  const box = document.createElement('div');
  box.className = 'wipe';
  box.setAttribute('aria-hidden', 'true');
  [BRIGHT[0], BRIGHT[1], BRIGHT[2], color].forEach((c, i) => {
    const lane = document.createElement('i');
    lane.style.cssText = `--c:${c};--i:${i}`;
    box.append(lane);
  });
  const text = document.createElement('div'), big = document.createElement('b'), small = document.createElement('span');
  big.textContent = name;
  small.textContent = 'ist dran';
  text.append(big, small);
  box.append(text);
  document.body.append(box);
  setTimeout(() => box.remove(), 1700);
}
