// High-Performance 60FPS Pre-built 2D Game Starter Projects
// Optimized: Zero ctx.shadowBlur in loops, { alpha: false } canvas contexts, batched grid paths, capped particle pools, and zero heavy CSS filters.

const STARTER_PROJECTS = [
  {
    id: "neon-cyber-striker",
    name: "Neon Cyber Striker 2D",
    genre: "Action Platformer & Shooter",
    description: "High-performance 2D cyberpunk platformer with wall-jumping, dash afterimages, plasma blaster, drone swarms, and WebAudio synth SFX.",
    architecture: {
      title: "Neon Cyber Striker 2D",
      genre: "2D Action Platformer / Run & Gun",
      resolution: "900x540",
      controls: [
        "A / D or Left / Right: Move",
        "W / Up / Space: Jump & Double Jump",
        "Shift or K: Cyber Dash (Invulnerable)",
        "Mouse Click or J / Z: Fire Plasma Blaster",
        "R: Restart | P: Pause"
      ],
      core_loop: "Navigate neon rooftops, eliminate patrol drones & heavy mechs, collect overdrive cores, and survive escalating waves at a locked 60 FPS.",
      entities: ["CyberPlayer", "PlasmaBullet", "DroneEnemy", "PowerCore", "ParticlePool"],
      files_plan: [
        { path: "index.html", responsibility: "Game viewport and module scripts" },
        { path: "style.css", responsibility: "Lightweight GPU-friendly arcade framing" },
        { path: "audio.js", responsibility: "Procedural WebAudio synthesizer for lasers, jumps, dashes, and explosions" },
        { path: "entities.js", responsibility: "Player physics, dash trails, and fast zero-blur particle rendering" },
        { path: "game.js", responsibility: "Hardware-optimized 60FPS game loop, batched grid renderer, and collisions" }
      ]
    },
    files: {
      "index.html": `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Neon Cyber Striker 2D</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <div id="game-shell">
    <canvas id="gameCanvas" width="900" height="540"></canvas>
  </div>
  <script src="audio.js"></script>
  <script src="entities.js"></script>
  <script src="game.js"></script>
</body>
</html>`,

      "style.css": `* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  user-select: none;
}

body {
  background: #050711;
  color: #e2f1ff;
  font-family: 'Segoe UI', system-ui, sans-serif;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100vh;
  overflow: hidden;
}

#game-shell {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

canvas {
  max-width: 100%;
  max-height: 100%;
  aspect-ratio: 900 / 540;
  background: #070914;
  border: 1px solid #00f0ff;
  border-radius: 6px;
  cursor: crosshair;
}`,

      "audio.js": `// Procedural WebAudio Sound Synthesizer
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  init() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  tone(freq, endFreq, duration, type = 'square', gainVal = 0.1) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  shoot() { this.tone(680, 180, 0.08, 'sawtooth', 0.08); }
  jump() { this.tone(240, 560, 0.11, 'triangle', 0.1); }
  dash() { this.tone(520, 140, 0.14, 'sine', 0.12); }
  hit() { this.tone(160, 55, 0.09, 'square', 0.1); }
  explosion() { this.tone(110, 28, 0.25, 'sawtooth', 0.15); }
  powerup() {
    this.tone(440, 880, 0.16, 'triangle', 0.11);
  }
}

window.sfx = new SoundEngine();`,

      "entities.js": `class Particle {
  constructor(x, y, vx, vy, color, size, life) {
    this.x = x;
    this.y = y;
    this.vx = vx;
    this.vy = vy;
    this.color = color;
    this.size = size;
    this.life = life;
    this.maxLife = life;
  }

  update(dt) {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.vy += 320 * dt;
    this.life -= dt;
  }

  draw(ctx) {
    const alpha = Math.max(0, this.life / this.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = this.color;
    ctx.fillRect(this.x - this.size * 0.5, this.y - this.size * 0.5, this.size, this.size);
  }
}

class FloatingText {
  constructor(x, y, text, color = '#00f5ff') {
    this.x = x;
    this.y = y;
    this.text = text;
    this.color = color;
    this.life = 0.8;
  }
  update(dt) {
    this.y -= 48 * dt;
    this.life -= dt;
  }
  draw(ctx) {
    ctx.globalAlpha = Math.max(0, this.life / 0.8);
    ctx.fillStyle = this.color;
    ctx.fillText(this.text, this.x, this.y);
  }
}

class CyberPlayer {
  constructor() {
    this.reset();
  }

  reset() {
    this.x = 120;
    this.y = 360;
    this.w = 30;
    this.h = 42;
    this.vx = 0;
    this.vy = 0;
    this.facing = 1;
    this.onGround = false;
    this.jumpsLeft = 2;
    this.hp = 100;
    this.maxHp = 100;
    this.fireTimer = 0;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.invulnTimer = 0;
    this.weaponLevel = 1;
    this.trails = [];
  }

  update(dt, input, platforms, spawnBullet, spawnParticles) {
    this.fireTimer -= dt;
    this.dashCooldown -= dt;
    this.invulnTimer -= dt;

    const speed = 310;
    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      this.vx = this.facing * 760;
      this.vy = 0;
      if (this.trails.length < 6) {
        this.trails.push({ x: this.x, y: this.y, alpha: 0.65 });
      }
    } else {
      let move = 0;
      if (input.keys['KeyA'] || input.keys['ArrowLeft']) move -= 1;
      if (input.keys['KeyD'] || input.keys['ArrowRight']) move += 1;
      if (move !== 0) this.facing = move;
      this.vx = move * speed;
      this.vy += 1280 * dt;
    }

    if (input.jumpPressed) {
      if (this.jumpsLeft > 0) {
        this.vy = -530;
        this.onGround = false;
        this.jumpsLeft--;
        window.sfx.jump();
        spawnParticles(this.x + this.w * 0.5, this.y + this.h, '#00f0ff', 5);
      }
      input.jumpPressed = false;
    }

    if (input.dashPressed && this.dashCooldown <= 0) {
      this.dashTimer = 0.16;
      this.dashCooldown = 0.85;
      this.invulnTimer = 0.25;
      window.sfx.dash();
      spawnParticles(this.x + this.w * 0.5, this.y + this.h * 0.5, '#ff00a0', 8);
    }
    input.dashPressed = false;

    this.x += this.vx * dt;
    this.x = Math.max(16, Math.min(900 - this.w - 16, this.x));

    const prevBottom = this.y + this.h;
    this.y += this.vy * dt;
    this.onGround = false;

    for (let i = 0; i < platforms.length; i++) {
      const p = platforms[i];
      const withinX = this.x + this.w > p.x && this.x < p.x + p.w;
      if (withinX && this.vy >= 0 && prevBottom <= p.y + 12 && this.y + this.h >= p.y) {
        this.y = p.y - this.h;
        this.vy = 0;
        this.onGround = true;
        this.jumpsLeft = 2;
      }
    }

    const wantsFire = input.mouseDown || input.keys['KeyJ'] || input.keys['KeyZ'];
    if (wantsFire && this.fireTimer <= 0) {
      this.fireTimer = this.weaponLevel >= 3 ? 0.11 : 0.15;
      const cx = this.x + this.w * 0.5;
      const cy = this.y + 18;
      let angle = this.facing === 1 ? 0 : Math.PI;
      if (input.mouseActive) {
        angle = Math.atan2(input.mouseY - cy, input.mouseX - cx);
        this.facing = Math.cos(angle) >= 0 ? 1 : -1;
      }
      spawnBullet(cx, cy, angle, true, '#00f5ff');
      if (this.weaponLevel >= 2) {
        spawnBullet(cx, cy, angle - 0.12, true, '#ff2bd6');
        spawnBullet(cx, cy, angle + 0.12, true, '#ff2bd6');
      }
      window.sfx.shoot();
    }

    for (let i = this.trails.length - 1; i >= 0; i--) {
      this.trails[i].alpha -= dt * 4.2;
      if (this.trails[i].alpha <= 0) this.trails.splice(i, 1);
    }
  }

  draw(ctx) {
    for (let i = 0; i < this.trails.length; i++) {
      const t = this.trails[i];
      ctx.globalAlpha = t.alpha * 0.5;
      ctx.fillStyle = '#ff00a0';
      ctx.fillRect(t.x, t.y, this.w, this.h);
    }
    ctx.globalAlpha = 1;

    if (this.invulnTimer > 0 && Math.floor(this.invulnTimer * 25) % 2 === 0) {
      ctx.globalAlpha = 0.45;
    }

    // Fast outer neon halo (zero shadowBlur cost)
    ctx.fillStyle = 'rgba(0, 245, 255, 0.15)';
    ctx.fillRect(this.x - 3, this.y - 3, this.w + 6, this.h + 6);

    ctx.fillStyle = '#101b38';
    ctx.strokeStyle = '#00f5ff';
    ctx.lineWidth = 2;
    ctx.fillRect(this.x, this.y, this.w, this.h);
    ctx.strokeRect(this.x, this.y, this.w, this.h);

    ctx.fillStyle = '#ff00a0';
    const visorX = this.facing === 1 ? this.x + 14 : this.x + 4;
    ctx.fillRect(visorX, this.y + 9, 12, 6);

    ctx.fillStyle = '#00f5ff';
    ctx.fillRect(this.x + 6, this.y + 26, this.w - 12, 4);
    ctx.globalAlpha = 1;
  }
}

window.Particle = Particle;
window.FloatingText = FloatingText;
window.CyberPlayer = CyberPlayer;`,

      "game.js": `const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d', { alpha: false });

const input = {
  keys: {},
  jumpPressed: false,
  dashPressed: false,
  mouseX: 450,
  mouseY: 270,
  mouseDown: false,
  mouseActive: false
};

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  if (!input.keys[e.code]) {
    if (e.code === 'KeyW' || e.code === 'ArrowUp' || e.code === 'Space') input.jumpPressed = true;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyK') input.dashPressed = true;
    if (e.code === 'KeyP') game.paused = !game.paused;
    if (e.code === 'KeyR') game.restart();
  }
  input.keys[e.code] = true;
});

window.addEventListener('keyup', (e) => {
  input.keys[e.code] = false;
});

canvas.addEventListener('mousemove', (e) => {
  const rect = canvas.getBoundingClientRect();
  input.mouseX = ((e.clientX - rect.left) / rect.width) * canvas.width;
  input.mouseY = ((e.clientY - rect.top) / rect.height) * canvas.height;
  input.mouseActive = true;
});

canvas.addEventListener('mousedown', () => {
  input.mouseDown = true;
  input.mouseActive = true;
  if (game.state !== 'playing') game.restart();
});
window.addEventListener('mouseup', () => { input.mouseDown = false; });

const platforms = [
  { x: 0, y: 486, w: 900, h: 54, color: '#00f5ff' },
  { x: 90, y: 375, w: 200, h: 16, color: '#ff00a0' },
  { x: 350, y: 300, w: 200, h: 16, color: '#00f5ff' },
  { x: 610, y: 375, w: 200, h: 16, color: '#ff00a0' },
  { x: 180, y: 205, w: 170, h: 16, color: '#a855f7' },
  { x: 550, y: 205, w: 170, h: 16, color: '#a855f7' }
];

const MAX_PARTICLES = 60;

const game = {
  state: 'playing',
  paused: false,
  score: 0,
  highScore: Number(localStorage.getItem('neon_striker_hi') || 0),
  wave: 1,
  shake: 0,
  player: new window.CyberPlayer(),
  bullets: [],
  enemies: [],
  cores: [],
  particles: [],
  texts: [],

  restart() {
    this.state = 'playing';
    this.paused = false;
    this.score = 0;
    this.wave = 1;
    this.shake = 0;
    this.player.reset();
    this.bullets.length = 0;
    this.enemies.length = 0;
    this.cores.length = 0;
    this.particles.length = 0;
    this.texts.length = 0;
    this.spawnWaveEntities();
  },

  spawnParticles(x, y, color, count = 8) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) break;
      const a = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 220;
      this.particles.push(new window.Particle(
        x, y, Math.cos(a) * spd, Math.sin(a) * spd - 50, color, 3 + Math.random() * 3, 0.3 + Math.random() * 0.25
      ));
    }
  },

  spawnBullet(x, y, angle, fromPlayer, color) {
    const speed = fromPlayer ? 740 : 320;
    this.bullets.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: fromPlayer ? 5 : 6,
      fromPlayer,
      color,
      life: 1.5
    });
  },

  spawnWaveEntities() {
    const droneCount = Math.min(10, 3 + this.wave);
    for (let i = 0; i < droneCount; i++) {
      const side = i % 2 === 0 ? 40 : 840;
      const isHeavy = i % 3 === 0 && this.wave >= 2;
      this.enemies.push({
        type: isHeavy ? 'heavy' : 'drone',
        x: side,
        y: 70 + (i * 55) % 220,
        w: isHeavy ? 38 : 28,
        h: isHeavy ? 38 : 28,
        hp: isHeavy ? 55 + this.wave * 10 : 24 + this.wave * 5,
        maxHp: isHeavy ? 55 + this.wave * 10 : 24 + this.wave * 5,
        fireCooldown: 1.0 + Math.random() * 1.4,
        phase: Math.random() * Math.PI * 2
      });
    }
  },

  update(dt) {
    if (this.state !== 'playing' || this.paused) return;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 28);

    this.player.update(
      dt,
      input,
      platforms,
      (x, y, a, fp, c) => this.spawnBullet(x, y, a, fp, c),
      (x, y, c, n) => this.spawnParticles(x, y, c, n)
    );

    if (this.enemies.length === 0) {
      this.wave++;
      this.texts.push(new window.FloatingText(380, 180, 'WAVE ' + this.wave + ' INCOMING!', '#ff00a0'));
      window.sfx.powerup();
      this.spawnWaveEntities();
    }

    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < -20 || b.x > 920 || b.y < -20 || b.y > 560) {
        this.bullets.splice(i, 1);
        continue;
      }

      if (b.fromPlayer) {
        for (let j = this.enemies.length - 1; j >= 0; j--) {
          const e = this.enemies[j];
          if (b.x > e.x && b.x < e.x + e.w && b.y > e.y && b.y < e.y + e.h) {
            e.hp -= 14;
            this.bullets.splice(i, 1);
            this.spawnParticles(b.x, b.y, '#00f5ff', 4);
            window.sfx.hit();
            if (e.hp <= 0) {
              this.score += e.type === 'heavy' ? 250 : 100;
              if (this.score > this.highScore) {
                this.highScore = this.score;
                localStorage.setItem('neon_striker_hi', String(this.highScore));
              }
              this.shake = 5;
              this.spawnParticles(e.x + e.w * 0.5, e.y + e.h * 0.5, '#ff00a0', 10);
              this.texts.push(new window.FloatingText(e.x, e.y, '+' + (e.type === 'heavy' ? 250 : 100), '#00f5ff'));
              if (Math.random() < 0.35) {
                this.cores.push({ x: e.x + e.w * 0.5, y: e.y + e.h * 0.5, vy: -140, r: 9 });
              }
              window.sfx.explosion();
              this.enemies.splice(j, 1);
            }
            break;
          }
        }
      } else {
        const p = this.player;
        if (p.invulnTimer <= 0 && b.x > p.x && b.x < p.x + p.w && b.y > p.y && b.y < p.y + p.h) {
          p.hp -= 14;
          p.invulnTimer = 0.45;
          this.shake = 7;
          this.bullets.splice(i, 1);
          this.spawnParticles(b.x, b.y, '#ff2a6d', 8);
          window.sfx.hit();
          if (p.hp <= 0) {
            p.hp = 0;
            this.state = 'gameover';
            window.sfx.explosion();
          }
        }
      }
    }

    const px = this.player.x + this.player.w * 0.5;
    const py = this.player.y + this.player.h * 0.5;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      e.phase += dt * 2.5;
      const angle = Math.atan2(py - (e.y + e.h * 0.5), px - (e.x + e.w * 0.5));
      const spd = e.type === 'heavy' ? 75 : 118;
      e.x += Math.cos(angle) * spd * dt;
      e.y += (Math.sin(angle) * spd * 0.65 + Math.sin(e.phase) * 40) * dt;

      e.fireCooldown -= dt;
      if (e.fireCooldown <= 0) {
        e.fireCooldown = e.type === 'heavy' ? 1.4 : 1.9;
        this.spawnBullet(e.x + e.w * 0.5, e.y + e.h * 0.5, angle, false, '#ff2a6d');
        if (e.type === 'heavy') {
          this.spawnBullet(e.x + e.w * 0.5, e.y + e.h * 0.5, angle - 0.25, false, '#ffae00');
          this.spawnBullet(e.x + e.w * 0.5, e.y + e.h * 0.5, angle + 0.25, false, '#ffae00');
        }
      }
    }

    for (let i = this.cores.length - 1; i >= 0; i--) {
      const c = this.cores[i];
      c.vy += 460 * dt;
      c.y += c.vy * dt;
      for (let j = 0; j < platforms.length; j++) {
        const p = platforms[j];
        if (c.x > p.x && c.x < p.x + p.w && c.y + c.r >= p.y && c.y - c.r <= p.y + p.h) {
          c.y = p.y - c.r;
          c.vy = -120;
        }
      }
      const dist = Math.hypot((this.player.x + 15) - c.x, (this.player.y + 21) - c.y);
      if (dist < 30) {
        this.player.hp = Math.min(this.player.maxHp, this.player.hp + 20);
        this.player.weaponLevel = Math.min(3, this.player.weaponLevel + 1);
        this.score += 150;
        this.texts.push(new window.FloatingText(c.x, c.y, 'OVERDRIVE +HP!', '#39ff14'));
        window.sfx.powerup();
        this.cores.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      this.particles[i].update(dt);
      if (this.particles[i].life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.texts.length - 1; i >= 0; i--) {
      this.texts[i].update(dt);
      if (this.texts[i].life <= 0) this.texts.splice(i, 1);
    }
  },

  draw() {
    ctx.save();
    if (this.shake > 0) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }

    ctx.fillStyle = '#070914';
    ctx.fillRect(0, 0, 900, 540);

    // Single batched grid path (1 stroke call instead of 35!)
    ctx.strokeStyle = 'rgba(0, 245, 255, 0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < 900; x += 45) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 540);
    }
    for (let y = 0; y < 540; y += 45) {
      ctx.moveTo(0, y);
      ctx.lineTo(900, y);
    }
    ctx.stroke();

    // Platforms (zero shadowBlur)
    for (let i = 0; i < platforms.length; i++) {
      const p = platforms[i];
      ctx.fillStyle = '#10172e';
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.strokeRect(p.x, p.y, p.w, p.h);
    }

    // Power cores
    ctx.fillStyle = '#39ff14';
    for (let i = 0; i < this.cores.length; i++) {
      const c = this.cores[i];
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
      ctx.fill();
    }

    this.player.draw(ctx);

    // Enemies
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      const col = e.type === 'heavy' ? '#ffae00' : '#ff2a6d';
      ctx.fillStyle = '#1b112c';
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.fillRect(e.x, e.y, e.w, e.h);
      ctx.strokeRect(e.x, e.y, e.w, e.h);

      ctx.fillStyle = col;
      ctx.fillRect(e.x + e.w * 0.5 - 5, e.y + e.h * 0.5 - 5, 10, 10);

      ctx.fillStyle = '#090d16';
      ctx.fillRect(e.x, e.y - 8, e.w, 4);
      ctx.fillStyle = col;
      ctx.fillRect(e.x, e.y - 8, (e.hp / e.maxHp) * e.w, 4);
    }

    // Bullets
    for (let i = 0; i < this.bullets.length; i++) {
      const b = this.bullets[i];
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let i = 0; i < this.particles.length; i++) this.particles[i].draw(ctx);
    ctx.font = 'bold 14px Segoe UI, sans-serif';
    for (let i = 0; i < this.texts.length; i++) this.texts[i].draw(ctx);
    ctx.globalAlpha = 1;

    // HUD
    ctx.fillStyle = 'rgba(8, 12, 26, 0.88)';
    ctx.fillRect(14, 12, 250, 56);
    ctx.strokeStyle = '#00f5ff';
    ctx.lineWidth = 1;
    ctx.strokeRect(14, 12, 250, 56);

    ctx.fillStyle = '#e2f1ff';
    ctx.font = 'bold 13px Segoe UI, sans-serif';
    ctx.fillText('HP: ' + Math.ceil(this.player.hp) + ' / ' + this.player.maxHp, 26, 31);
    ctx.fillStyle = '#1b264b';
    ctx.fillRect(26, 38, 160, 10);
    ctx.fillStyle = this.player.hp > 35 ? '#00f5ff' : '#ff2a6d';
    ctx.fillRect(26, 38, (this.player.hp / this.player.maxHp) * 160, 10);

    ctx.fillStyle = '#ff00a0';
    ctx.fillText('WPN LV.' + this.player.weaponLevel, 196, 47);

    ctx.textAlign = 'right';
    ctx.font = 'bold 18px Segoe UI, sans-serif';
    ctx.fillStyle = '#00f5ff';
    ctx.fillText('SCORE: ' + this.score, 880, 32);
    ctx.font = '13px Segoe UI, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('WAVE ' + this.wave + '  |  BEST: ' + this.highScore, 880, 52);
    ctx.textAlign = 'left';

    if (this.state === 'gameover') {
      ctx.fillStyle = 'rgba(5, 7, 17, 0.85)';
      ctx.fillRect(0, 0, 900, 540);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff2a6d';
      ctx.font = 'bold 40px Segoe UI, sans-serif';
      ctx.fillText('SYSTEM OVERLOAD // GAME OVER', 450, 230);
      ctx.fillStyle = '#e2f1ff';
      ctx.font = '20px Segoe UI, sans-serif';
      ctx.fillText('Final Score: ' + this.score + ' (Wave ' + this.wave + ')', 450, 275);
      ctx.fillStyle = '#00f5ff';
      ctx.font = 'bold 16px Segoe UI, sans-serif';
      ctx.fillText('Press [R] or Click Anywhere to Reboot', 450, 320);
      ctx.textAlign = 'left';
    }

    ctx.restore();
  }
};

game.spawnWaveEntities();

let lastTime = performance.now();
function loop(now) {
  if (!document.hidden) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    game.update(dt);
    game.draw();
  }
  lastTime = now;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);`
    }
  },

  {
    id: "aether-survivors",
    name: "Aether Survivors: Bullet Heaven",
    genre: "2D Roguelike Arena Survivor",
    description: "Hardware-optimized top-down 2D auto-shooter survivor with Aether Dash, orbiting plasma blades, boss waves, and level-up upgrade cards.",
    architecture: {
      title: "Aether Survivors: Bullet Heaven",
      genre: "2D Top-Down Roguelike Survivor",
      resolution: "900x540",
      controls: [
        "WASD or Arrow Keys: Move Survivor",
        "Space or Shift: Aether Dash (Invulnerable Burst)",
        "1 / 2 / 3 or Mouse Click: Choose Level-Up Upgrade Card",
        "P: Pause | R: Restart Run"
      ],
      core_loop: "Survive escalating waves, dodge with Aether Dash, vacuum XP crystals, draft weapon & passive upgrades on level-up, and defeat the Aether Warden Boss.",
      entities: ["Survivor", "EnemySwarm", "AetherWardenBoss", "OrbitalBlade", "ArcBolt", "XpGem", "UpgradeSystem"],
      files_plan: [
        { path: "index.html", responsibility: "Main 900x540 canvas entry" },
        { path: "style.css", responsibility: "Zero-blur hardware-accelerated dark arcane framing" },
        { path: "game.js", responsibility: "High-FPS survivor engine, dash, boss waves, and upgrade card drafting" }
      ]
    },
    files: {
      "index.html": `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Aether Survivors: Bullet Heaven</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <canvas id="arena" width="900" height="540"></canvas>
  <script src="game.js"></script>
</body>
</html>`,

      "style.css": `* { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
body {
  background: #060813;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100vh;
  overflow: hidden;
  font-family: 'Segoe UI', system-ui, sans-serif;
}
canvas {
  max-width: 100%;
  max-height: 100%;
  aspect-ratio: 900 / 540;
  border-radius: 8px;
  border: 1px solid #a855f7;
  cursor: crosshair;
}`,

      "game.js": `const canvas = document.getElementById('arena');
const ctx = canvas.getContext('2d', { alpha: false });

const keys = {};
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  if (!keys[e.code]) {
    if (state.levelUpChoices.length > 0) {
      if (e.code === 'Digit1') pickUpgrade(0);
      if (e.code === 'Digit2') pickUpgrade(1);
      if (e.code === 'Digit3') pickUpgrade(2);
    } else if (e.code === 'Space' || e.code === 'ShiftLeft') {
      triggerDash();
    } else if (e.code === 'KeyP') {
      state.paused = !state.paused;
    }
    if (e.code === 'KeyR') resetGame();
  }
  keys[e.code] = true;
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

canvas.addEventListener('mousedown', (e) => {
  const rect = canvas.getBoundingClientRect();
  const mx = ((e.clientX - rect.left) / rect.width) * canvas.width;
  const my = ((e.clientY - rect.top) / rect.height) * canvas.height;

  if (state.gameOver) {
    resetGame();
    return;
  }
  if (state.levelUpChoices.length > 0) {
    state.cardRects.forEach((r, idx) => {
      if (mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h) {
        pickUpgrade(idx);
      }
    });
  }
});

const UPGRADE_POOL = [
  { id: 'bolts', title: 'Multishot Bolt', desc: '+1 Arcane Bolt per volley', color: '#38bdf8' },
  { id: 'orbitals', title: 'Aether Blades', desc: '+1 Orbiting Plasma Blade', color: '#c084fc' },
  { id: 'haste', title: 'Hyper Caster', desc: '+25% Attack Speed & +15% Move Speed', color: '#4ade80' },
  { id: 'magnet', title: 'Void Magnet', desc: '+60% XP Pickup Radius & Heal 35 HP', color: '#facc15' },
  { id: 'nova', title: 'Solar Nova', desc: '+35% Bolt Damage & +1 Pierce', color: '#fb7185' }
];

let state = {};

function resetGame() {
  state = {
    time: 0,
    wave: 1,
    kills: 0,
    score: 0,
    highScore: Number(localStorage.getItem('aether_hi') || 0),
    paused: false,
    gameOver: false,
    bossSpawnedWave: 0,
    levelUpChoices: [],
    cardRects: [],
    player: {
      x: 450, y: 270, r: 14,
      hp: 100, maxHp: 100,
      xp: 0, nextXp: 25, level: 1,
      speed: 230,
      dashTimer: 0,
      dashCd: 0,
      lastDx: 1,
      lastDy: 0,
      boltCount: 1,
      boltDamage: 24,
      fireRate: 0.45,
      fireTimer: 0,
      pierce: 1,
      orbitals: 2,
      orbitalAngle: 0,
      magnetRadius: 120
    },
    enemies: [],
    bolts: [],
    gems: [],
    spawnTimer: 0.4
  };
}

function triggerDash() {
  const p = state.player;
  if (!p || p.dashCd > 0 || state.gameOver || state.paused) return;
  p.dashTimer = 0.16;
  p.dashCd = 1.1;
}

function triggerLevelUp() {
  const shuffled = [...UPGRADE_POOL].sort(() => Math.random() - 0.5);
  state.levelUpChoices = shuffled.slice(0, 3);
}

function pickUpgrade(idx) {
  const up = state.levelUpChoices[idx];
  if (!up) return;
  const p = state.player;
  if (up.id === 'bolts') p.boltCount++;
  if (up.id === 'orbitals') p.orbitals++;
  if (up.id === 'haste') { p.fireRate *= 0.8; p.speed *= 1.15; }
  if (up.id === 'magnet') { p.magnetRadius *= 1.6; p.hp = Math.min(p.maxHp, p.hp + 35); }
  if (up.id === 'nova') { p.boltDamage *= 1.35; p.pierce++; }
  state.levelUpChoices = [];
}

resetGame();

function update(dt) {
  if (state.gameOver || state.paused || state.levelUpChoices.length > 0) return;
  state.time += dt;
  state.wave = 1 + Math.floor(state.time / 25);
  const p = state.player;

  if (p.dashCd > 0) p.dashCd = Math.max(0, p.dashCd - dt);

  let dx = 0, dy = 0;
  if (keys['KeyW'] || keys['ArrowUp']) dy -= 1;
  if (keys['KeyS'] || keys['ArrowDown']) dy += 1;
  if (keys['KeyA'] || keys['ArrowLeft']) dx -= 1;
  if (keys['KeyD'] || keys['ArrowRight']) dx += 1;

  if (dx !== 0 || dy !== 0) {
    const len = Math.hypot(dx, dy);
    p.lastDx = dx / len;
    p.lastDy = dy / len;
  }

  if (p.dashTimer > 0) {
    p.dashTimer -= dt;
    p.x = Math.max(24, Math.min(876, p.x + p.lastDx * 680 * dt));
    p.y = Math.max(24, Math.min(516, p.y + p.lastDy * 680 * dt));
  } else if (dx !== 0 || dy !== 0) {
    p.x = Math.max(24, Math.min(876, p.x + p.lastDx * p.speed * dt));
    p.y = Math.max(24, Math.min(516, p.y + p.lastDy * p.speed * dt));
  }

  p.orbitalAngle += dt * 3.5;

  // Spawn Boss every 2 waves
  if (state.wave >= 2 && state.bossSpawnedWave !== state.wave && !state.enemies.some(e => e.isBoss)) {
    state.bossSpawnedWave = state.wave;
    state.enemies.push({
      x: 450, y: -35,
      r: 28,
      hp: 420 * state.wave,
      maxHp: 420 * state.wave,
      speed: 68,
      color: '#f43f5e',
      xpValue: 90,
      isBoss: true
    });
  }

  // Spawn Enemies (capped at 70 active enemies for locked 60FPS)
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0 && state.enemies.length < 70) {
    const difficulty = 1 + state.time / 25;
    state.spawnTimer = Math.max(0.2, 0.72 / difficulty);
    const edge = Math.floor(Math.random() * 4);
    let ex = 0, ey = 0;
    if (edge === 0) { ex = Math.random() * 900; ey = -20; }
    if (edge === 1) { ex = 920; ey = Math.random() * 540; }
    if (edge === 2) { ex = Math.random() * 900; ey = 560; }
    if (edge === 3) { ex = -20; ey = Math.random() * 540; }

    const isElite = Math.random() < 0.14;
    state.enemies.push({
      x: ex, y: ey,
      r: isElite ? 18 : 11,
      hp: (isElite ? 90 : 26) * difficulty,
      maxHp: (isElite ? 90 : 26) * difficulty,
      speed: isElite ? 80 : 95 + Math.random() * 35,
      color: isElite ? '#fb7185' : '#a855f7',
      xpValue: isElite ? 20 : 7,
      isBoss: false
    });
  }

  // Auto-fire at nearest enemy
  p.fireTimer -= dt;
  if (p.fireTimer <= 0 && state.enemies.length > 0) {
    p.fireTimer = p.fireRate;
    let nearest = null;
    let bestDist = Infinity;
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      const d = (e.x - p.x) * (e.x - p.x) + (e.y - p.y) * (e.y - p.y);
      if (d < bestDist) { bestDist = d; nearest = e; }
    }
    if (nearest) {
      const baseAngle = Math.atan2(nearest.y - p.y, nearest.x - p.x);
      for (let i = 0; i < p.boltCount; i++) {
        const spread = (i - (p.boltCount - 1) / 2) * 0.15;
        const a = baseAngle + spread;
        state.bolts.push({
          x: p.x, y: p.y,
          vx: Math.cos(a) * 560,
          vy: Math.sin(a) * 560,
          pierce: p.pierce,
          life: 1.3
        });
      }
    }
  }

  // Update Bolts
  for (let i = state.bolts.length - 1; i >= 0; i--) {
    const b = state.bolts[i];
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.life -= dt;
    if (b.life <= 0 || b.x < -20 || b.x > 920 || b.y < -20 || b.y > 560) {
      state.bolts.splice(i, 1);
      continue;
    }

    for (let j = state.enemies.length - 1; j >= 0; j--) {
      const e = state.enemies[j];
      const dxE = b.x - e.x;
      const dyE = b.y - e.y;
      if (dxE * dxE + dyE * dyE < (e.r + 6) * (e.r + 6)) {
        e.hp -= p.boltDamage;
        b.pierce--;
        if (b.pierce <= 0) { state.bolts.splice(i, 1); break; }
      }
    }
  }

  // Orbital Blades damage
  const orbRadius = 56;
  for (let k = 0; k < p.orbitals; k++) {
    const a = p.orbitalAngle + (k * Math.PI * 2) / p.orbitals;
    const ox = p.x + Math.cos(a) * orbRadius;
    const oy = p.y + Math.sin(a) * orbRadius;
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      if (Math.hypot(ox - e.x, oy - e.y) < e.r + 10) {
        e.hp -= 105 * dt;
      }
    }
  }

  // Update Enemies
  for (let i = state.enemies.length - 1; i >= 0; i--) {
    const e = state.enemies[i];
    if (e.hp <= 0) {
      state.kills++;
      state.score += e.isBoss ? 1000 : 25;
      if (state.score > state.highScore) {
        state.highScore = state.score;
        localStorage.setItem('aether_hi', String(state.highScore));
      }
      if (state.gems.length < 120) {
        state.gems.push({ x: e.x, y: e.y, val: e.xpValue });
      }
      state.enemies.splice(i, 1);
      continue;
    }
    const a = Math.atan2(p.y - e.y, p.x - e.x);
    e.x += Math.cos(a) * e.speed * dt;
    e.y += Math.sin(a) * e.speed * dt;

    if (p.dashTimer <= 0 && Math.hypot(p.x - e.x, p.y - e.y) < p.r + e.r) {
      p.hp -= (e.isBoss ? 40 : 24) * dt;
      if (p.hp <= 0) {
        p.hp = 0;
        state.gameOver = true;
      }
    }
  }

  // XP Gems
  for (let i = state.gems.length - 1; i >= 0; i--) {
    const g = state.gems[i];
    const d = Math.hypot(p.x - g.x, p.y - g.y);
    if (d < p.magnetRadius) {
      g.x += ((p.x - g.x) / d) * 440 * dt;
      g.y += ((p.y - g.y) / d) * 440 * dt;
    }
    if (d < p.r + 10) {
      p.xp += g.val;
      state.gems.splice(i, 1);
      if (p.xp >= p.nextXp) {
        p.xp -= p.nextXp;
        p.level++;
        p.nextXp = Math.floor(p.nextXp * 1.35 + 10);
        triggerLevelUp();
      }
    }
  }
}

function draw() {
  ctx.fillStyle = '#070a17';
  ctx.fillRect(0, 0, 900, 540);

  // Single batched grid path (1 stroke call instead of 25)
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x < 900; x += 60) {
    ctx.moveTo(x, 0); ctx.lineTo(x, 540);
  }
  for (let y = 0; y < 540; y += 60) {
    ctx.moveTo(0, y); ctx.lineTo(900, y);
  }
  ctx.stroke();

  const p = state.player;

  // XP Gems (batched by color)
  ctx.fillStyle = '#38bdf8';
  for (let i = 0; i < state.gems.length; i++) {
    const g = state.gems[i];
    ctx.fillRect(g.x - 3, g.y - 3, 6, 6);
  }

  // Orbital blades (zero shadowBlur)
  ctx.fillStyle = '#c084fc';
  for (let k = 0; k < p.orbitals; k++) {
    const a = p.orbitalAngle + (k * Math.PI * 2) / p.orbitals;
    const ox = p.x + Math.cos(a) * 56;
    const oy = p.y + Math.sin(a) * 56;
    ctx.beginPath();
    ctx.arc(ox, oy, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  // Player (fast translucent outer ring instead of shadowBlur)
  ctx.fillStyle = p.dashTimer > 0 ? 'rgba(103, 232, 249, 0.35)' : 'rgba(56, 189, 248, 0.2)';
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.r + 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = p.dashTimer > 0 ? '#ffffff' : '#38bdf8';
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
  ctx.fill();

  // Enemies
  let activeBoss = null;
  for (let i = 0; i < state.enemies.length; i++) {
    const e = state.enemies[i];
    if (e.isBoss) activeBoss = e;
    ctx.fillStyle = e.color;
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bolts
  ctx.fillStyle = '#facc15';
  for (let i = 0; i < state.bolts.length; i++) {
    const b = state.bolts[i];
    ctx.fillRect(b.x - 4, b.y - 4, 8, 8);
  }

  // Top XP Bar
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(20, 12, 860, 10);
  ctx.fillStyle = '#a855f7';
  ctx.fillRect(20, 12, Math.min(1, p.xp / p.nextXp) * 860, 10);

  // HUD Bar
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 14px Segoe UI, sans-serif';
  const dashText = p.dashCd <= 0 ? 'DASH: READY [SPACE]' : 'DASH: ' + p.dashCd.toFixed(1) + 's';
  ctx.fillText(
    'LV. ' + p.level + '  |  HP: ' + Math.ceil(p.hp) + '/' + p.maxHp + '  |  WAVE ' + state.wave + '  |  KILLS: ' + state.kills + '  |  ' + dashText,
    22, 42
  );

  // Boss HP Bar
  if (activeBoss) {
    ctx.fillStyle = '#1f1224';
    ctx.fillRect(250, 56, 400, 12);
    ctx.fillStyle = '#f43f5e';
    ctx.fillRect(250, 56, Math.max(0, activeBoss.hp / activeBoss.maxHp) * 400, 12);
    ctx.strokeStyle = '#fb7185';
    ctx.strokeRect(250, 56, 400, 12);
  }

  // Level-up Card Modal
  if (state.levelUpChoices.length > 0) {
    ctx.fillStyle = 'rgba(6, 8, 19, 0.86)';
    ctx.fillRect(0, 0, 900, 540);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 26px Segoe UI, sans-serif';
    ctx.fillText('LEVEL ' + p.level + '! CHOOSE AN AETHER UPGRADE', 450, 125);

    state.cardRects = [];
    state.levelUpChoices.forEach((u, idx) => {
      const x = 135 + idx * 220;
      const y = 170;
      const w = 190;
      const h = 210;
      state.cardRects.push({ x, y, w, h });

      ctx.fillStyle = '#111827';
      ctx.strokeStyle = u.color;
      ctx.lineWidth = 2;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);

      ctx.fillStyle = u.color;
      ctx.font = 'bold 17px Segoe UI, sans-serif';
      ctx.fillText('[' + (idx + 1) + '] ' + u.title, x + w * 0.5, y + 60);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '13px Segoe UI, sans-serif';
      ctx.fillText(u.desc, x + w * 0.5, y + 115);

      ctx.fillStyle = '#64748b';
      ctx.fillText('Click or Press ' + (idx + 1), x + w * 0.5, y + 175);
    });
    ctx.textAlign = 'left';
  }

  if (state.paused && !state.gameOver) {
    ctx.fillStyle = 'rgba(6, 8, 19, 0.78)';
    ctx.fillRect(0, 0, 900, 540);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#c084fc';
    ctx.font = 'bold 34px Segoe UI, sans-serif';
    ctx.fillText('PAUSED — PRESS [P] TO RESUME', 450, 270);
    ctx.textAlign = 'left';
  }

  if (state.gameOver) {
    ctx.fillStyle = 'rgba(6, 8, 19, 0.86)';
    ctx.fillRect(0, 0, 900, 540);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f43f5e';
    ctx.font = 'bold 40px Segoe UI, sans-serif';
    ctx.fillText('SURVIVOR FALLEN', 450, 235);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '18px Segoe UI, sans-serif';
    ctx.fillText('Score: ' + state.score + ' (Best: ' + state.highScore + ')  •  Kills: ' + state.kills + '  •  Level ' + p.level, 450, 280);
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('Press [R] or Click to Start New Run', 450, 325);
    ctx.textAlign = 'left';
  }
}

let last = performance.now();
function loop(now) {
  if (!document.hidden) {
    const dt = Math.min((now - last) / 1000, 0.05);
    update(dt);
    draw();
  }
  last = now;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);`
    }
  },

  {
    id: "astro-breaker",
    name: "Astro-Breaker Overdrive",
    genre: "2D Arcade Physics Brick-Breaker",
    description: "Synthwave 2D arcade brick-breaker with multi-ball chaos, plasma laser paddles, explosive bricks, and combo multipliers.",
    architecture: {
      title: "Astro-Breaker Overdrive",
      genre: "2D Arcade Physics Brick-Breaker",
      resolution: "900x540",
      controls: [
        "Mouse or Left / Right / A / D: Move Cyber Paddle",
        "Space or Click: Launch Plasma Ball & Fire Paddle Lasers",
        "R: Restart Stage"
      ],
      core_loop: "Deflect plasma balls, shatter reactive neon bricks, catch falling multi-ball & laser capsules, and clear the grid.",
      entities: ["Paddle", "PlasmaBall", "NeonBrick", "PowerCapsule", "LaserBeam"],
      files_plan: [
        { path: "index.html", responsibility: "Arcade canvas container" },
        { path: "style.css", responsibility: "Synthwave neon border & layout" },
        { path: "game.js", responsibility: "Hardware-optimized ball reflection physics, powerups, lasers, and particle bursts" }
      ]
    },
    files: {
      "index.html": `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Astro-Breaker Overdrive</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <canvas id="breaker" width="900" height="540"></canvas>
  <script src="game.js"></script>
</body>
</html>`,

      "style.css": `* { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
body {
  background: #05050d;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100vh;
  overflow: hidden;
  font-family: 'Segoe UI', system-ui, sans-serif;
}
canvas {
  max-width: 100%;
  max-height: 100%;
  aspect-ratio: 900 / 540;
  border-radius: 8px;
  border: 1px solid #38bdf8;
}`,

      "game.js": `const canvas = document.getElementById('breaker');
const ctx = canvas.getContext('2d', { alpha: false });

const keys = {};
let mouseX = 450;
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') { e.preventDefault(); launchOrShoot(); }
  if (e.code === 'KeyR') initGame();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
canvas.addEventListener('mousemove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouseX = ((e.clientX - r.left) / r.width) * canvas.width;
});
canvas.addEventListener('mousedown', () => launchOrShoot());

let paddle, balls, bricks, capsules, lasers, particles, score, combo, lives;

function initGame() {
  score = 0;
  combo = 1;
  lives = 3;
  paddle = { x: 380, y: 492, w: 140, h: 16, laserTimer: 0 };
  balls = [{ x: 450, y: 478, vx: 260, vy: -360, r: 8, stuck: true }];
  bricks = [];
  capsules = [];
  lasers = [];
  particles = [];

  const colors = ['#f43f5e', '#fb923c', '#facc15', '#4ade80', '#38bdf8', '#c084fc'];
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 11; col++) {
      bricks.push({
        x: 58 + col * 72,
        y: 68 + row * 32,
        w: 64,
        h: 22,
        hp: row < 2 ? 2 : 1,
        color: colors[row]
      });
    }
  }
}

function launchOrShoot() {
  if (lives <= 0 || bricks.length === 0) {
    initGame();
    return;
  }
  for (const b of balls) {
    if (b.stuck) b.stuck = false;
  }
  if (paddle.laserTimer > 0) {
    lasers.push({ x: paddle.x + 12, y: paddle.y, vy: -640 });
    lasers.push({ x: paddle.x + paddle.w - 12, y: paddle.y, vy: -640 });
  }
}

initGame();

function update(dt) {
  if (lives <= 0 || bricks.length === 0) return;

  if (keys['ArrowLeft'] || keys['KeyA']) mouseX -= 540 * dt;
  if (keys['ArrowRight'] || keys['KeyD']) mouseX += 540 * dt;
  paddle.x = Math.max(16, Math.min(900 - paddle.w - 16, mouseX - paddle.w * 0.5));
  if (paddle.laserTimer > 0) paddle.laserTimer -= dt;

  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i];
    if (b.stuck) {
      b.x = paddle.x + paddle.w * 0.5;
      b.y = paddle.y - b.r - 2;
      continue;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    if (b.x - b.r < 12) { b.x = 12 + b.r; b.vx = Math.abs(b.vx); }
    if (b.x + b.r > 888) { b.x = 888 - b.r; b.vx = -Math.abs(b.vx); }
    if (b.y - b.r < 12) { b.y = 12 + b.r; b.vy = Math.abs(b.vy); }

    if (b.vy > 0 && b.x >= paddle.x && b.x <= paddle.x + paddle.w && b.y + b.r >= paddle.y && b.y - b.r <= paddle.y + paddle.h) {
      const hitOffset = (b.x - (paddle.x + paddle.w * 0.5)) / (paddle.w * 0.5);
      const speed = Math.min(680, Math.hypot(b.vx, b.vy) * 1.02);
      const angle = hitOffset * 1.15 - Math.PI * 0.5;
      b.vx = Math.cos(angle) * speed;
      b.vy = Math.sin(angle) * speed;
      combo = 1;
    }

    for (let j = bricks.length - 1; j >= 0; j--) {
      const br = bricks[j];
      if (b.x + b.r > br.x && b.x - b.r < br.x + br.w && b.y + b.r > br.y && b.y - b.r < br.y + br.h) {
        b.vy *= -1;
        damageBrick(j);
        break;
      }
    }

    if (b.y > 555) {
      balls.splice(i, 1);
      if (balls.length === 0) {
        lives--;
        combo = 1;
        if (lives > 0) {
          balls.push({ x: paddle.x + paddle.w * 0.5, y: paddle.y - 10, vx: 260, vy: -360, r: 8, stuck: true });
        }
      }
    }
  }

  for (let i = lasers.length - 1; i >= 0; i--) {
    const l = lasers[i];
    l.y += l.vy * dt;
    if (l.y < 0) { lasers.splice(i, 1); continue; }
    for (let j = bricks.length - 1; j >= 0; j--) {
      const br = bricks[j];
      if (l.x > br.x && l.x < br.x + br.w && l.y > br.y && l.y < br.y + br.h) {
        damageBrick(j);
        lasers.splice(i, 1);
        break;
      }
    }
  }

  for (let i = capsules.length - 1; i >= 0; i--) {
    const c = capsules[i];
    c.y += 185 * dt;
    if (c.x >= paddle.x && c.x <= paddle.x + paddle.w && c.y >= paddle.y && c.y <= paddle.y + paddle.h + 12) {
      if (c.type === 'multiball' && balls.length < 6) {
        const ref = balls[0] || { x: paddle.x + 70, y: 470 };
        balls.push({ x: ref.x, y: ref.y, vx: -280, vy: -360, r: 8, stuck: false });
        balls.push({ x: ref.x, y: ref.y, vx: 280, vy: -360, r: 8, stuck: false });
      } else {
        paddle.laserTimer = 8;
      }
      capsules.splice(i, 1);
    } else if (c.y > 560) {
      capsules.splice(i, 1);
    }
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
    if (p.life <= 0) particles.splice(i, 1);
  }
}

function damageBrick(idx) {
  const br = bricks[idx];
  br.hp--;
  score += 50 * combo;
  combo = Math.min(8, combo + 1);
  for (let i = 0; i < 6; i++) {
    if (particles.length >= 48) break;
    particles.push({
      x: br.x + br.w * 0.5,
      y: br.y + br.h * 0.5,
      vx: (Math.random() - 0.5) * 240,
      vy: (Math.random() - 0.5) * 240,
      color: br.color,
      life: 0.35
    });
  }
  if (br.hp <= 0) {
    if (Math.random() < 0.22) {
      capsules.push({
        x: br.x + br.w * 0.5,
        y: br.y + br.h * 0.5,
        type: Math.random() < 0.5 ? 'multiball' : 'laser'
      });
    }
    bricks.splice(idx, 1);
  }
}

function draw() {
  ctx.fillStyle = '#070916';
  ctx.fillRect(0, 0, 900, 540);

  // Bricks (zero shadowBlur)
  for (let i = 0; i < bricks.length; i++) {
    const br = bricks[i];
    ctx.fillStyle = br.color;
    ctx.fillRect(br.x, br.y, br.w, br.h);
  }

  // Paddle
  ctx.fillStyle = paddle.laserTimer > 0 ? '#f43f5e' : '#38bdf8';
  ctx.fillRect(paddle.x, paddle.y, paddle.w, paddle.h);

  // Balls
  ctx.fillStyle = '#f8fafc';
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Lasers
  ctx.fillStyle = '#f43f5e';
  for (let i = 0; i < lasers.length; i++) {
    const l = lasers[i];
    ctx.fillRect(l.x - 2, l.y - 12, 4, 16);
  }

  // Capsules
  for (let i = 0; i < capsules.length; i++) {
    const c = capsules[i];
    ctx.fillStyle = c.type === 'multiball' ? '#4ade80' : '#f43f5e';
    ctx.fillRect(c.x - 18, c.y - 8, 36, 16);
    ctx.fillStyle = '#05050d';
    ctx.font = 'bold 10px Segoe UI, sans-serif';
    ctx.fillText(c.type === 'multiball' ? 'MULTI' : 'LASER', c.x - 15, c.y + 4);
  }

  // Particles
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, 4, 4);
  }

  // HUD
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 16px Segoe UI, sans-serif';
  ctx.fillText('SCORE: ' + score + '   |   COMBO: x' + combo + '   |   LIVES: ' + lives, 24, 34);

  if (lives <= 0 || bricks.length === 0) {
    ctx.fillStyle = 'rgba(5, 5, 13, 0.85)';
    ctx.fillRect(0, 0, 900, 540);
    ctx.textAlign = 'center';
    ctx.fillStyle = bricks.length === 0 ? '#4ade80' : '#f43f5e';
    ctx.font = 'bold 40px Segoe UI, sans-serif';
    ctx.fillText(bricks.length === 0 ? 'SECTOR CLEARED!' : 'GAME OVER', 450, 250);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '18px Segoe UI, sans-serif';
    ctx.fillText('Click or Press [Space] / [R] to Play Again', 450, 300);
    ctx.textAlign = 'left';
  }
}

let last = performance.now();
function loop(now) {
  if (!document.hidden) {
    const dt = Math.min((now - last) / 1000, 0.05);
    update(dt);
    draw();
  }
  last = now;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);`
    }
  }
];

function createBlankProjectTemplate(name, genre = "Custom 2D Game") {
  return {
    name,
    genre,
    description: "Custom 2D game project ready for DeepSeek Coding Agents.",
    architecture: {
      title: name,
      genre,
      resolution: "900x540",
      controls: ["WASD / Arrow Keys: Move", "Space / Click: Action", "R: Restart"],
      core_loop: "Ask the DeepSeek Coding Agents to design and build your 2D game!",
      entities: ["Player", "World"],
      files_plan: [
        { path: "index.html", responsibility: "HTML5 Canvas entry point" },
        { path: "style.css", responsibility: "Responsive dark arcade framing" },
        { path: "game.js", responsibility: "2D Canvas game loop" }
      ]
    },
    files: {
      "index.html": `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${name}</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <canvas id="gameCanvas" width="900" height="540"></canvas>
  <script src="game.js"></script>
</body>
</html>`,
      "style.css": `* { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
body {
  background: #070a14;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100vh;
  overflow: hidden;
  font-family: 'Segoe UI', system-ui, sans-serif;
}
canvas {
  max-width: 100%;
  max-height: 100%;
  aspect-ratio: 900 / 540;
  border-radius: 6px;
  border: 1px solid #00f5ff;
}`,
      "game.js": `const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d', { alpha: false });

let t = 0;
function loop() {
  if (!document.hidden) {
    t += 0.03;
    ctx.fillStyle = '#070a14';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#00f5ff';
    ctx.font = 'bold 28px Segoe UI, sans-serif';
    ctx.fillText('${name.replace(/'/g, "\\'")}', 450, 245);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '16px Segoe UI, sans-serif';
    ctx.fillText('Prompt the DeepSeek 2D Game Coding Agent on the left to build this game!', 450, 285);

    ctx.strokeStyle = '#ff00a0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(450, 355, 22 + Math.sin(t) * 6, 0, Math.PI * 2);
    ctx.stroke();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);`
    }
  };
}

module.exports = {
  STARTER_PROJECTS,
  createBlankProjectTemplate
};
