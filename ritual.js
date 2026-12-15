/* ==========================================================
   過去和解「釋放信」互動視覺儀式引擎 (ritual.js)
   把說不出口的情緒交給微光、落葉或水流
   ========================================================== */

window.ReleaseRitual = (function () {
  let rafId = null;

  function stop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function run(canvas, type, snippetText, onComplete) {
    stop();
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(320, rect.width || 720);
    const h = 360;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);

    const startTime = performance.now();
    const duration = 5200; // 5.2 seconds gentle ceremony

    // Build particles based on ritual type
    const particles = [];
    const count = type === 'water' ? 42 : 95;
    for (let i = 0; i < count; i++) {
      particles.push({
        x: w * 0.25 + Math.random() * (w * 0.5),
        y: h * 0.26 + Math.random() * (h * 0.44),
        vx: (Math.random() - 0.5) * (type === 'fire' ? 0.9 : 1.4),
        vy: type === 'fire' ? -(0.7 + Math.random() * 1.9) : (0.45 + Math.random() * 1.15),
        size: type === 'fire' ? (2 + Math.random() * 3.8) : (5 + Math.random() * 7),
        alpha: 0.7 + Math.random() * 0.3,
        rot: Math.random() * Math.PI * 2,
        rotSpd: (Math.random() - 0.5) * 0.06,
        hue: type === 'fire'
          ? 28 + Math.random() * 26
          : (type === 'earth' ? 75 + Math.random() * 48 : 195 + Math.random() * 20),
        delay: Math.random() * 0.35
      });
    }

    const previewLine = (snippetText || '把過去溫柔地交還給時間').trim().slice(0, 26);

    function drawBackground(progress) {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      if (type === 'fire') {
        grad.addColorStop(0, '#16202A');
        grad.addColorStop(1, '#2B362E');
      } else if (type === 'earth') {
        grad.addColorStop(0, '#E9F0E4');
        grad.addColorStop(0.7, '#D4E2CB');
        grad.addColorStop(1, '#6D8C6B');
      } else {
        grad.addColorStop(0, '#1D333B');
        grad.addColorStop(0.55, '#2E5159');
        grad.addColorStop(1, '#4C7A7A');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Gentle moon / sunlight orb
      ctx.save();
      ctx.beginPath();
      const orbY = type === 'earth' ? 74 : 68;
      ctx.arc(w * 0.8, orbY, 34, 0, Math.PI * 2);
      ctx.fillStyle = type === 'earth'
        ? 'rgba(244, 214, 134, 0.55)'
        : 'rgba(248, 232, 185, 0.28)';
      ctx.fill();
      ctx.restore();

      if (type === 'water') {
        // Gentle moonlit water ripples
        ctx.save();
        ctx.strokeStyle = 'rgba(225, 244, 240, 0.16)';
        ctx.lineWidth = 1.5;
        for (let r = 0; r < 6; r++) {
          const y = h * 0.58 + r * 26;
          ctx.beginPath();
          for (let x = 0; x <= w; x += 24) {
            const waveY = y + Math.sin(x * 0.02 + progress * 8 + r) * 4;
            if (x === 0) ctx.moveTo(x, waveY);
            else ctx.lineTo(x, waveY);
          }
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    function drawPaperLetter(progress) {
      if (type === 'water') {
        // Fold into glowing paper boat and sail right into calm distance
        const boatProgress = Math.min(1, progress * 1.15);
        const bx = w * 0.2 + boatProgress * (w * 0.72);
        const by = h * 0.63 + Math.sin(progress * 12) * 5;
        const scale = Math.max(0.28, 1 - boatProgress * 0.62);
        const alpha = Math.max(0, 1 - Math.max(0, (progress - 0.65) / 0.35));

        ctx.save();
        ctx.translate(bx, by);
        ctx.scale(scale, scale);
        ctx.globalAlpha = alpha;

        // Glow under boat
        const glow = ctx.createRadialGradient(0, 8, 4, 0, 8, 56);
        glow.addColorStop(0, 'rgba(248, 224, 155, 0.45)');
        glow.addColorStop(1, 'rgba(248, 224, 155, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 8, 56, 0, Math.PI * 2);
        ctx.fill();

        // Origami paper boat
        ctx.fillStyle = '#FAF5E8';
        ctx.beginPath();
        ctx.moveTo(-48, 0);
        ctx.lineTo(48, 0);
        ctx.lineTo(30, 22);
        ctx.lineTo(-30, 22);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#EFE6D2';
        ctx.beginPath();
        ctx.moveTo(-26, 0);
        ctx.lineTo(0, -34);
        ctx.lineTo(26, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        return;
      }

      // Dissolving letter card for fire & earth
      const fade = Math.max(0, 1 - progress * 1.65);
      if (fade <= 0.01) return;

      const cardW = Math.min(340, w * 0.68);
      const cardH = 140;
      const cx = (w - cardW) / 2;
      const cy = (h - cardH) / 2 - progress * (type === 'fire' ? 26 : -14);

      ctx.save();
      ctx.globalAlpha = fade;
      ctx.fillStyle = '#FAF6EC';
      ctx.beginPath();
      ctx.roundRect(cx, cy, cardW, cardH, 14);
      ctx.fill();

      ctx.fillStyle = '#4B5A4E';
      ctx.font = '15px "Noto Serif TC", serif';
      ctx.textAlign = 'center';
      ctx.fillText(previewLine + (snippetText.length > 26 ? '…' : ''), w / 2, cy + 74);
      ctx.restore();
    }

    function drawParticles(progress) {
      particles.forEach((p) => {
        const localP = Math.max(0, (progress - p.delay) / (1 - p.delay));
        if (localP <= 0) return;

        p.x += p.vx + Math.sin(localP * 6 + p.rot) * 0.35;
        p.y += p.vy;
        p.rot += p.rotSpd;

        const lifeAlpha = Math.sin(Math.min(1, localP) * Math.PI) * p.alpha;
        ctx.save();
        ctx.globalAlpha = Math.max(0, lifeAlpha);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);

        if (type === 'fire') {
          const g = ctx.createRadialGradient(0, 0, 0.5, 0, 0, p.size * 2.4);
          g.addColorStop(0, `hsla(${p.hue}, 95%, 78%, 1)`);
          g.addColorStop(1, `hsla(${p.hue}, 90%, 55%, 0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 2.4, 0, Math.PI * 2);
          ctx.fill();
        } else if (type === 'earth') {
          ctx.fillStyle = `hsl(${p.hue}, 44%, 48%)`;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.52, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = 'rgba(246, 232, 185, 0.72)';
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.38, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      });
    }

    function frame(now) {
      const progress = Math.min(1, (now - startTime) / duration);
      drawBackground(progress);
      drawPaperLetter(progress);
      drawParticles(progress);

      if (progress < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        rafId = null;
        if (onComplete) onComplete();
      }
    }

    rafId = requestAnimationFrame(frame);
  }

  return { run, stop };
})();
