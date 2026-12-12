// The printed document contains neither the lattice nor the portrait.
if (!matchMedia("print").matches) {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  drawLattice(motion);
  const avatar = document.getElementById("avatar");
  if (avatar && !motion.matches) avatar.decode().then(() => mosaic(avatar)).catch(() => {
    // Keep the original photo if the image cannot be sampled.
    avatar.closest(".photo").classList.remove("mosaic");
    document.getElementById("hexface").remove();
  });
}

/**
 * @param {!CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 * @param {number=} rotation
 */
function hex(ctx, x, y, radius, rotation = 0) {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const angle = Math.PI / 3 * k + Math.PI / 6 + rotation;
    ctx.lineTo(x + radius * Math.cos(angle), y + radius * Math.sin(angle));
  }
  ctx.closePath();
}

/**
 * Keeps a static background while reduced motion is enabled.
 * @param {!MediaQueryList} motion The reduced-motion preference.
 */
function drawLattice(motion) {
  const canvas = document.getElementById("lattice");
  const ctx = canvas.getContext("2d");
  const radius = 24, dx = Math.sqrt(3) * radius, dy = 1.5 * radius;
  let reduced = motion.matches, raf = 0;
  let mx = -999, my = -999, time = 0;
  const resize = () => {
    canvas.width = innerWidth * devicePixelRatio;
    canvas.height = innerHeight * devicePixelRatio;
    ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    if (reduced) draw();
  };
  function draw() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (let row = 0; row * dy < innerHeight + radius; row++) {
      for (let col = -1; col * dx < innerWidth + dx; col++) {
        const x = col * dx + (row % 2) * dx / 2, y = row * dy;
        const glow = reduced ? 0 : Math.max(0, 1 - Math.hypot(x - mx, y - my) / 160);
        const alpha = .035 + .03 * Math.sin(x * .006 + y * .004 + time * .02) + glow * .3;
        ctx.strokeStyle = `rgba(111,156,255,${alpha})`;
        hex(ctx, x, y, radius - 2);
        ctx.stroke();
      }
    }
    time++;
    if (!reduced) raf = requestAnimationFrame(draw);
  }
  resize();
  addEventListener("resize", resize);
  addEventListener("pointermove", (e) => { mx = e.clientX; my = e.clientY; });
  motion.addEventListener("change", (event) => {
    reduced = event.matches;
    cancelAnimationFrame(raf);
    draw();
  });
  if (!reduced) draw();
}

/**
 * Samples the cropped portrait and assembles it once. CSS handles the hover photo.
 * @param {!HTMLImageElement} image
 */
function mosaic(image) {
  const canvas = document.getElementById("hexface");
  const ctx = canvas.getContext("2d");
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
  canvas.width = width;
  canvas.height = height;
  ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  canvas.width = width * devicePixelRatio;
  canvas.height = height * devicePixelRatio;
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);

  const cells = [];
  const radius = 5, dx = Math.sqrt(3) * radius, dy = 1.5 * radius;
  for (let row = 0; row * dy < height + radius; row++) {
    for (let col = 0; col * dx < width + dx; col++) {
      const x = col * dx + (row % 2) * dx / 2, y = row * dy;
      const i = (Math.min(height - 1, Math.round(y)) * width + Math.min(width - 1, Math.round(x))) * 4;
      if (pixels[i + 3] < 40) continue;
      const angle = Math.random() * Math.PI * 2, distance = 120 + Math.random() * 140;
      cells.push({
        x, y, color: `rgb(${pixels[i]},${pixels[i + 1]},${pixels[i + 2]})`,
        dx: Math.cos(angle) * distance, dy: Math.sin(angle) * distance,
        rotation: (Math.random() - .5) * 6, delay: Math.random() * 600,
      });
    }
  }
  const photo = image.closest(".photo");
  photo.classList.add("mosaic");
  const start = performance.now();
  /** @param {number} now */
  function frame(now) {
    ctx.clearRect(0, 0, width, height);
    for (const cell of cells) {
      const time = Math.min(1, Math.max(0, (now - start - cell.delay) / 900));
      const remaining = (1 - time) ** 3;
      ctx.globalAlpha = 1 - remaining;
      ctx.fillStyle = cell.color;
      hex(ctx, cell.x + cell.dx * remaining, cell.y + cell.dy * remaining,
          (radius - .6) * (1 - remaining), cell.rotation * remaining);
      ctx.fill();
    }
    if (now - start < 1500) requestAnimationFrame(frame);
    else photo.classList.add("ready");
  }
  requestAnimationFrame(frame);
}
