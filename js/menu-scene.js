/* SUPER DUPER — cenário vivo da tela inicial (pixel art desenhado por código).
   Céu em faixas com dithering, estrelas piscando, lua, nuvens à deriva,
   colinas em camadas, gramado com flores, vagalumes, bandeirinhas e
   heroizinhos andando no rodapé. Canvas pequeno (480x270) ampliado com
   image-rendering:pixelated = pixels grandes e definidos, custo baixo.
   Pausa fora da tela inicial, com a aba oculta e em prefers-reduced-motion
   (nesse caso desenha um quadro parado). Nenhuma imagem externa. */
(() => {
  const canvas = document.getElementById('menu-scene');
  const menu = document.getElementById('scr-menu');
  if (!canvas || !menu) return;
  const ctx = canvas.getContext('2d');
  const W = 480, H = 270;
  /* canvas em ~1/3 da tela, ampliado pixelado; cena em "cover" sem esticar */
  const resize = () => {
    canvas.width = Math.max(300, Math.round(innerWidth / 3));
    canvas.height = Math.max(200, Math.round(innerHeight / 3));
    ctx.imageSmoothingEnabled = false;
  };
  resize();
  addEventListener('resize', () => { resize(); draw(lastT); });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const video = document.getElementById('menu-bg-video');

  /* Loop perfeito de 12s: toda frequência é quantizada para fechar o ciclo
     (a mesma animação é renderizada em vídeo assets/menu-bg.webm/.mp4). */
  const LOOP = 12, TAU = Math.PI * 2;
  const qf = v => Math.max(1, Math.round(v * LOOP / TAU)) * TAU / LOOP;

  /* gerador pseudo-aleatório com semente: cena igual a cada abertura */
  let seed = 20261219;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

  const stars = Array.from({ length: 110 }, () => ({
    x: Math.floor(rnd() * W), y: Math.floor(rnd() * 165),
    s: rnd() < .18 ? 2 : 1, p: rnd() * 6.28, v: qf(.6 + rnd() * 1.6),
    c: ['#ffffff', '#ffe9a3', '#a8e6ff', '#ffd0e8'][Math.floor(rnd() * 4)],
  }));
  const clouds = Array.from({ length: 6 }, (_, i) => ({
    x: 30 + rnd() * (W - 110), y: 14 + rnd() * 74, w: 34 + rnd() * 46, i,
  }));
  const flies = Array.from({ length: 26 }, () => ({
    x: rnd() * W, y: 185 + rnd() * 78, p: rnd() * 6.28, v: qf(.5 + rnd()),
  }));
  const grass = Array.from({ length: 240 }, () => ({
    x: Math.floor(rnd() * W), y: 232 + Math.floor(rnd() * 36), h: 2 + Math.floor(rnd() * 3),
    c: ['#1e7a4a', '#2a9d5c', '#166b3e', '#35b56a'][Math.floor(rnd() * 4)],
  }));
  const flowers = Array.from({ length: 42 }, () => ({
    x: Math.floor(rnd() * W), y: 236 + Math.floor(rnd() * 30),
    c: ['#ff5a6a', '#ffc93c', '#b44dff', '#ff8ac2', '#ffffff'][Math.floor(rnd() * 5)],
  }));
  /* heroizinhos: forma + cor das bandeiras do jogo, andando no gramado */
  /* heroizinhos patrulham um trecho do gramado (vão e voltam): sempre
     visíveis e o ciclo fecha no loop */
  const heroes = [
    { shape: 'square', c: '#ff3b4e', dark: '#a81224', cx: 52, range: 24, ph: 0, hat: 'crown' },
    { shape: 'circle', c: '#2e8bff', dark: '#0b4fa8', cx: 148, range: 20, ph: .31, hat: null },
    { shape: 'tri', c: '#ffc93c', dark: '#c47f00', cx: 240, range: 22, ph: .57, hat: 'party' },
    { shape: 'square', c: '#2ee66b', dark: '#0d8a3c', cx: 336, range: 24, ph: .83, hat: null },
    { shape: 'circle', c: '#b44dff', dark: '#6d1bb8', cx: 430, range: 20, ph: .18, hat: 'crown' },
  ];

  const px = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); };

  function sky() {
    const stops = [[4,8,38],[7,18,56],[10,28,78],[14,42,102],[20,58,125],[26,74,134],[29,95,125]];
    const bands = [];
    for (let i = 0; i < 16; i++) {
      const p = i / 15 * (stops.length - 1), a = stops[Math.floor(p)], b = stops[Math.min(stops.length - 1, Math.floor(p) + 1)], f = p - Math.floor(p);
      bands.push('#' + a.map((v, k) => Math.round(v + (b[k] - v) * f).toString(16).padStart(2, '0')).join(''));
    }
    const bh = Math.ceil(196 / bands.length);
    bands.forEach((c, i) => {
      px(0, i * bh, W, bh, c);
      if (i < bands.length - 1) { /* dithering entre faixas */
        ctx.fillStyle = bands[i + 1];
        for (let x = (i % 2) * 4; x < W; x += 8) ctx.fillRect(x, (i + 1) * bh - 1, 3, 1);
      }
    });
    /* brilho quente do horizonte, como luz de festa ao fundo */
    const g = ctx.createRadialGradient(W / 2, 205, 10, W / 2, 205, 300);
    g.addColorStop(0, 'rgba(255,180,60,.20)'); g.addColorStop(1, 'rgba(255,180,60,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 60, W, 160);
  }

  function moon(t) {
    const cx = 44, cy = 40, r = 15;
    const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 46);
    glow.addColorStop(0, 'rgba(255,240,190,.35)'); glow.addColorStop(1, 'rgba(255,240,190,0)');
    ctx.fillStyle = glow; ctx.fillRect(cx - 46, cy - 46, 92, 92);
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      if (x * x + y * y > r * r) continue;
      const cut = (x - 8) * (x - 8) + (y + 4) * (y + 4) < 13 * 13;
      if (cut) continue;
      px(cx + x, cy + y, 1, 1, (x + y) % 7 === 0 ? '#e8d9a0' : '#fdf3c4');
    }
  }

  function cloud(c, t) {
    const x = c.x + Math.sin(TAU * t / LOOP + c.i * 1.93) * 17, y = c.y + Math.sin(TAU * t / LOOP + c.i) * 1.5, w = c.w;
    const body = '#1b2f66', top = '#2c4a8f', shade = '#12224e';
    px(x + 6, y + 6, w - 12, 7, body);
    px(x + 12, y + 2, w * .38, 6, body);
    px(x + w * .5, y + 4, w * .34, 5, body);
    px(x + 12, y + 2, w * .38, 2, top);
    px(x + w * .5, y + 4, w * .34, 2, top);
    px(x + 8, y + 11, w - 16, 2, shade);
  }

  function hills(base, amp, len, phase, c, rim) {
    ctx.fillStyle = c;
    for (let x = 0; x < W; x += 2) {
      const y = base + Math.sin((x / len) * 6.28 + phase) * amp + Math.sin(x / 23 + phase * 2) * 2;
      ctx.fillRect(x, Math.round(y), 2, H - Math.round(y));
      if (rim) { ctx.fillStyle = rim; ctx.fillRect(x, Math.round(y), 2, 2); ctx.fillStyle = c; }
    }
  }

  function ground(t) {
    px(0, 228, W, H - 228, '#0d3d2e');
    px(0, 228, W, 3, '#1e7a4a');
    px(0, 231, W, 2, '#155c39');
    for (let x = 0; x < W; x += 4) if ((x / 4) % 2) px(x, 240 + ((x * 7) % 22), 2, 2, '#0a3325');
    grass.forEach(g => px(g.x, g.y - g.h, 1, g.h, g.c));
    flowers.forEach((f, i) => {
      px(f.x, f.y, 2, 2, f.c);
      if (Math.sin(qf(2) * t + i) > .55) px(f.x, f.y - 1, 1, 1, '#ffffff');
    });
  }

  function hero(h, t) {
    const p = ((t / LOOP) + h.ph) % 1;
    const tri = p < .5 ? -1 + 4 * p : 3 - 4 * p;
    const x = h.cx + tri * h.range;
    const dir = p < .5 ? 1 : -1;
    const bob = Math.abs(Math.sin(qf(7) * t + h.cx)) * 2;
    const y = 248 - bob, s = 16;
    px(x - 6, 249, 13, 2, 'rgba(0,0,0,.35)'); /* sombra no chão */
    ctx.fillStyle = h.c; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 1;
    ctx.beginPath();
    if (h.shape === 'square') ctx.rect(x - s / 2, y - s, s, s);
    else if (h.shape === 'circle') ctx.arc(x, y - s / 2, s / 2, 0, 6.29);
    else { ctx.moveTo(x, y - s - 2); ctx.lineTo(x + s / 2 + 1, y); ctx.lineTo(x - s / 2 - 1, y); ctx.closePath(); }
    ctx.fill(); ctx.stroke();
    px(x - s / 2 + 2, y - s + 2, 3, 3, 'rgba(255,255,255,.45)'); /* brilho */
    const ey = y - s / 2 - 1, ex = dir * 1.5;
    px(x - 4 + ex, ey, 3, 4, '#fff'); px(x + 2 + ex, ey, 3, 4, '#fff');
    px(x - 3 + ex + dir, ey + 1, 2, 2, '#101828'); px(x + 3 + ex + dir, ey + 1, 2, 2, '#101828');
    if (h.hat === 'crown') {
      const cy = y - s - (h.shape === 'tri' ? 5 : 3);
      px(x - 5, cy, 11, 3, '#ffc93c');
      px(x - 5, cy - 3, 2, 3, '#ffc93c'); px(x - 1, cy - 4, 2, 4, '#ffd95e'); px(x + 4, cy - 3, 2, 3, '#ffc93c');
    } else if (h.hat === 'party') {
      const cy = y - s - 2;
      px(x - 4, cy, 9, 2, '#ff5a6a'); px(x - 3, cy - 3, 7, 3, '#2e8bff');
      px(x - 1, cy - 6, 3, 3, '#ffc93c'); px(x, cy - 8, 2, 2, '#ffffff');
    }
  }

  function bunting(t) {
    const cols = ['#ff3b4e', '#2e8bff', '#ffc93c', '#2ee66b', '#b44dff'];
    for (let side = 0; side < 2; side++) {
      const x0 = side ? W : 0, x1 = side ? W - 150 : 150;
      for (let i = 0; i <= 30; i++) {
        const p = i / 30, x = x0 + (x1 - x0) * p;
        const y = 2 + Math.sin(p * Math.PI) * 16 + Math.sin(qf(1.6) * t + p * 5) * 1.2;
        px(x, y, 2, 1, 'rgba(255,255,255,.5)');
        if (i % 3 === 0 && i > 0 && i < 30) {
          const c = cols[(i / 3 + side * 2) % 5];
          for (let r = 0; r < 7; r++) px(x - 3 + r * .45, y + 1 + r, 7 - r * .9, 1, c);
        }
      }
    }
  }

  let lastT = 0;
  function draw(t) {
    lastT = t;
    const sc = Math.max(canvas.width / W, canvas.height / H);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#040826'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(sc, 0, 0, sc, (canvas.width - W * sc) / 2, (canvas.height - H * sc) * .38);
    sky();
    stars.forEach(s => {
      const a = .35 + .65 * Math.abs(Math.sin(t * s.v + s.p));
      ctx.globalAlpha = a; px(s.x, s.y, s.s, s.s, s.c);
      if (s.s === 2 && a > .85) { px(s.x - 2, s.y + .5, 6, 1, s.c); px(s.x + .5, s.y - 2, 1, 6, s.c); }
    });
    ctx.globalAlpha = 1;
    moon(t);
    clouds.forEach(c => cloud(c, t));
    hills(196, 13, 190, 1.2, '#241a52', '#3a2a7d');
    hills(214, 10, 150, 4.1, '#123a4d', '#1d5f6e');
    /* pinheirinhos nas colinas */
    [[36,208],[64,214],[402,206],[436,212],[452,218],[18,218]].forEach(([tx,ty]) => {
      px(tx, ty - 4, 2, 5, '#3a2410');
      px(tx - 4, ty - 8, 10, 4, '#0e4d33'); px(tx - 3, ty - 12, 8, 4, '#14663f');
      px(tx - 2, ty - 16, 6, 4, '#1a7a4a'); px(tx, ty - 19, 2, 3, '#35b56a');
    });
    ground(t);
    heroes.forEach(h => hero(h, t));
    flies.forEach(f => {
      const x = f.x + Math.sin(t * f.v + f.p) * 9;
      const y = f.y + Math.cos(t * f.v + f.p * 2) * 6 + Math.sin(TAU * t / LOOP + f.p) * 4;
      const a = .25 + .75 * Math.abs(Math.sin(qf(2.2) * t + f.p));
      ctx.globalAlpha = a * .35; px(x - 2, y - 2, 5, 5, '#ffdf7a');
      ctx.globalAlpha = a; px(x, y, 2, 2, '#ffeeb0');
    });
    ctx.globalAlpha = 1;
    bunting(t);
  }

  let raf = 0, last = 0, running = false, videoOn = false;
  const frame = now => {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (now - last < 33) return; /* ~30fps: suave e leve */
    last = now;
    draw(now / 1000);
  };
  const sync = () => {
    const on = menu.classList.contains('active') && !document.hidden;
    if (videoOn && video) {
      if (on) video.play().catch(() => {});
      else video.pause();
    }
    if (on && !videoOn && !running && !reduced) { running = true; raf = requestAnimationFrame(frame); }
    else if ((!on || videoOn) && running) { running = false; cancelAnimationFrame(raf); }
  };
  /* Vídeo de fundo (assets/menu-bg.webm/.mp4) tem prioridade quando existe;
     se o arquivo ainda não foi subido ou falhar, o canvas por código assume
     sem o fundo ficar parado. */
  if (video && !reduced) {
    video.addEventListener('canplay', () => {
      videoOn = true;
      video.classList.add('on');
      sync();
    });
    const videoFail = () => {
      if (!videoOn) { video.classList.remove('on'); sync(); return; }
      videoOn = false;
      video.classList.remove('on');
      draw(performance.now() / 1000);
      sync();
    };
    video.addEventListener('error', videoFail);
    const sources = video.querySelectorAll('source');
    if (sources.length) sources[sources.length - 1].addEventListener('error', videoFail);
  } else if (video) {
    video.removeAttribute('autoplay');
    video.pause();
  }
  new MutationObserver(sync).observe(menu, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', sync);
  /* exposto para renderizar o loop em vídeo e para testes */
  window.__menuScene = { draw, LOOP, canvas, stop: () => { running = false; cancelAnimationFrame(raf); } };
  draw(reduced ? 3.7 : 0);
  sync();
})();
