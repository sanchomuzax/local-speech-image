const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function createVisual(canvas) {
  const context = canvas.getContext('2d', {alpha: false});
  if (!context) throw new Error('A rajzfelület nem érhető el.');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let back = null, front = null, changedAt = 0, size = 768, glow, waiting, phase = 0, last = 0;
  let transitionMs = 1300;

  function resize() {
    const scale = size / Math.max(canvas.clientWidth, canvas.clientHeight, 1);
    const width = Math.max(1, Math.round(canvas.clientWidth * scale));
    const height = Math.max(1, Math.round(canvas.clientHeight * scale));
    if (canvas.width === width && canvas.height === height && glow) return;
    canvas.width = width;
    canvas.height = height;
    glow = context.createRadialGradient(width * .53, height * .40, 0,
      width * .53, height * .40, Math.max(width, height) * .70);
    glow.addColorStop(0, '#ffdcc8');
    glow.addColorStop(.4, '#a78cf4');
    glow.addColorStop(1, '#000');
    waiting = context.createRadialGradient(width * .52, height * .42, 0,
      width * .52, height * .42, Math.max(width, height) * .65);
    waiting.addColorStop(0, '#352042');
    waiting.addColorStop(.68, '#160f24');
    waiting.addColorStop(1, '#100a1a');
  }

  function paint(image, alpha, zoom, dx, dy) {
    if (!image || alpha <= 0) return;
    const {width, height} = canvas;
    const fit = Math.min(width / image.naturalWidth, height / image.naturalHeight);
    const factor = fit * zoom;
    const w = image.naturalWidth * factor, h = image.naturalHeight * factor;
    context.globalAlpha = alpha;
    context.drawImage(image, (width - w) / 2 + dx, (height - h) / 2 + dy, w, h);
    context.globalAlpha = 1;
  }

  function draw(now, energy, treble, attack) {
    resize();
    const {width, height} = canvas;
    const movement = reduced.matches ? .15 : 1;
    phase += clamp(now - last, 0, 100) * (.00032 + energy * .0017) * movement;
    last = now;
    const progress = clamp((now - changedAt) / (reduced.matches ? 1 : transitionMs), 0, 1);
    const blend = progress * progress * (3 - 2 * progress);
    const zoom = .90 + movement * (.018 + energy * .022 + attack * .016);
    const dx = Math.sin(phase) * width * .018;
    const dy = Math.cos(phase * .78) * height * .022;
    context.fillStyle = waiting;
    context.fillRect(0, 0, width, height);
    if (!front) {
      context.lineWidth = Math.max(1, width * .0026);
      for (let lane = 0; lane < 4; lane++) {
        context.strokeStyle = ['#d3a9dc70','#ffa97861','#e7c2ef46','#966fd641'][lane];
        context.beginPath();
        const base = height * (.43 + lane * .04);
        context.moveTo(0, base);
        context.bezierCurveTo(width * .22, base + Math.sin(phase + lane) * height * (.05 + energy * .22),
          width * .71, base - height * (.05 + attack * .17), width, base + height * .062);
        context.stroke();
      }
    }
    if (blend < 1) paint(back, front ? 1 : 1 - blend, zoom, dx, dy);
    paint(front, blend, zoom, dx, dy);
    if (blend === 1) back = front;
    context.globalCompositeOperation = 'screen';
    context.globalAlpha = .025 + treble * .15 + attack * .12;
    context.fillStyle = glow;
    context.fillRect(0, 0, width, height);
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'source-over';
  }

  return {
    draw,
    set(image, now, duration = 1300) {
      if (image === front) return;
      back = front;
      front = image;
      transitionMs = back ? duration : 280;
      changedAt = now;
    },
    reduceQuality() { size = Math.max(448, size - 120); },
  };
}
