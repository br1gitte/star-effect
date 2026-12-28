/* ============================================================
   星星粒子：產生、移動、畫出每一顆星星
   ============================================================ */

const PALETTES = {
  桃紅: ["#DF4170", "#E07491", "#FFD3DE", "#FFFFFF"],
  黑白: ["#000000", "#FFFFFF", "#FFD3DE"],
  金粉: ["#FFC94D", "#FFE9A8", "#DF4170"],
  星空: ["#7FA8FF", "#C9B8FF", "#FFFFFF"],
};

const MAX_STARS = 900; // 上限，避免電腦跑不動
const random = (min, max) => min + Math.random() * (max - min);

class StarField {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.stars = [];
    this.trail = []; // 食指畫過的路徑
    this.amount = 1; // 數量倍率（由滑桿控制）
    this.sprites = {};
    this.setPalette("桃紅");
  }

  setPalette(name) {
    this.colors = PALETTES[name];
  }

  add(x, y, vx, vy, size, life) {
    if (this.stars.length >= MAX_STARS) this.stars.shift();
    this.stars.push({
      x, y, vx, vy, size, life,
      maxLife: life,
      angle: random(0, Math.PI * 2),
      spin: random(-3, 3),
      color: this.colors[Math.floor(Math.random() * this.colors.length)],
    });
  }

  // ☝️ 食指：沿著移動路徑灑星星，動得越快灑越多
  sprinkle(x, y, fromX, fromY) {
    const moved = Math.hypot(x - fromX, y - fromY);
    const count = Math.round((1 + Math.min(moved / 9, 9)) * this.amount);
    for (let i = 0; i < count; i++) {
      const t = Math.random(); // 補滿兩格之間的空隙，軌跡才不會斷斷續續
      this.add(
        fromX + (x - fromX) * t, fromY + (y - fromY) * t,
        random(-55, 55), random(-70, 40),
        random(7, 20), random(0.7, 1.5)
      );
    }
    this.trail.push({ x, y, life: 0.9 });
  }

  // ✋ 張開手掌：星星往外爆開
  burst(x, y) {
    const count = Math.round(110 * this.amount);
    for (let i = 0; i < count; i++) {
      const a = random(0, Math.PI * 2);
      const speed = random(140, 760);
      this.add(x, y, Math.cos(a) * speed, Math.sin(a) * speed, random(10, 34), random(0.9, 1.9));
    }
    // 原本聚在手心的星星也一起彈開
    for (const s of this.stars) {
      const dx = s.x - x, dy = s.y - y, d = Math.hypot(dx, dy) || 1;
      if (d < 170) {
        s.vx += (dx / d) * 520;
        s.vy += (dy / d) * 520;
      }
    }
  }

  // ✊ 握拳：在四周生出一圈星星，再被吸向手心
  gather(x, y) {
    const count = Math.round(80 * this.amount);
    for (let i = 0; i < count; i++) {
      const a = random(0, Math.PI * 2);
      const r = random(180, 420);
      this.add(x + Math.cos(a) * r, y + Math.sin(a) * r, 0, 0, random(8, 24), random(1.6, 2.6));
    }
  }

  // magnet：握拳時的手心位置，沒有握拳就是 null
  update(dt, magnet) {
    for (const s of this.stars) {
      if (magnet) {
        const dx = magnet.x - s.x, dy = magnet.y - s.y, d = Math.hypot(dx, dy) || 1;
        const pull = 2200 * Math.min(1, d / 90);
        // 往手心拉，再加一點側向力，看起來會繞著轉
        s.vx += ((dx / d) * pull - (dy / d) * 700) * dt;
        s.vy += ((dy / d) * pull + (dx / d) * 700) * dt;
      } else {
        s.vy += 130 * dt; // 重力
      }
      const drag = Math.exp(-(magnet ? 3.2 : 1.7) * dt);
      s.vx *= drag;
      s.vy *= drag;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.angle += s.spin * dt;
      s.life -= dt * (magnet ? 0.35 : 1);
    }
    const m = 460; // 離畫面太遠的星星直接移除
    this.stars = this.stars.filter(
      (s) => s.life > 0 && s.x > -m && s.x < this.width + m && s.y > -m && s.y < this.height + m
    );
    for (const p of this.trail) p.life -= dt;
    this.trail = this.trail.filter((p) => p.life > 0);
  }

  breakTrail() {
    if (this.trail.length) this.trail[this.trail.length - 1].end = true;
  }

  render(ctx) {
    // 像星座一樣的細線
    ctx.lineCap = "round";
    for (let i = 1; i < this.trail.length; i++) {
      const a = this.trail[i - 1], b = this.trail[i];
      if (a.end) continue;
      ctx.globalAlpha = b.life;
      ctx.strokeStyle = this.colors[0];
      ctx.lineWidth = 1 + b.life * 5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (const s of this.stars) {
      const t = s.life / s.maxLife;
      const size = s.size * (0.4 + 0.6 * Math.min(1, t * 2)) * 2;
      ctx.globalAlpha = Math.min(1, t * 2.2);
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.drawImage(this.sprite(s.color), -size, -size, size * 2, size * 2);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    ctx.globalAlpha = 1;
  }

  // 每個顏色的星星只畫一次再重複使用，速度會快很多
  sprite(color) {
    if (!this.sprites[color]) {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const g = c.getContext("2d");
      g.translate(64, 64);
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 13 : 32;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.closePath();
      g.fillStyle = color;
      g.shadowColor = color === "#000000" ? "rgba(255,255,255,.8)" : color;
      g.shadowBlur = 20;
      g.fill();
      this.sprites[color] = c;
    }
    return this.sprites[color];
  }
}
