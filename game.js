'use strict';

/* ============================================================
   SPUD BRAWL · 土豆兄弟风格割草生存原型  v0.1
   ------------------------------------------------------------
   · 单文件、零依赖、Canvas 2D，双击 index.html 即玩
   · 可调数值集中在 CFG / WEAPONS / ENEMIES / LEVELS / UPGRADES / SHOP_POOL
   · 键盘：WASD / 方向键 移动，空格 冲刺，Esc 暂停，M 静音，F2 调试
   · 手柄：左摇杆移动，右摇杆瞄准，A 冲刺，Start 暂停
   ============================================================ */

// ============ 0. 常量 & 小工具 ============
const W = 1280, H = 720, TAU = Math.PI * 2;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const rndInt = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
const pick = arr => arr[(Math.random() * arr.length) | 0];
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const dist2 = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };
const angTo = (ax, ay, bx, by) => Math.atan2(by - ay, bx - ax);

// 颜色工具：把敌人压暗、给主角提亮，保证「主角是唯一主体」
function hex2rgb(h) {
  h = h.replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixHex(a, b, t) {
  const A = hex2rgb(a), B = hex2rgb(b);
  return 'rgb(' + Math.round(A[0] + (B[0] - A[0]) * t) + ',' +
    Math.round(A[1] + (B[1] - A[1]) * t) + ',' +
    Math.round(A[2] + (B[2] - A[2]) * t) + ')';
}
function rgbaHex(h, a) {
  const c = hex2rgb(h);
  return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')';
}


// ============ 1. 画布 ============
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
let INPUT_READY = false;   // INPUT 定义之前不要碰触屏布局（否则会撞上 TDZ）

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.floor(W * dpr);
  cv.height = Math.floor(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const s = Math.min(window.innerWidth / W, window.innerHeight / H);
  cv.style.width = (W * s) + 'px';
  cv.style.height = (H * s) + 'px';
  if (INPUT_READY) touchLayout();
}
window.addEventListener('resize', resize);
resize();

// ============ 2. 指针输入（鼠标 / 触屏 / 陀螺仪共用一个坐标系统） ============
const mouse = { x: -999, y: -999, down: false };

function canvasPos(clientX, clientY) {
  const r = cv.getBoundingClientRect();
  return {
    x: (clientX - r.left) / r.width * W,
    y: (clientY - r.top) / r.height * H,
  };
}

cv.addEventListener('mousemove', e => {
  const p = canvasPos(e.clientX, e.clientY);
  mouse.x = p.x;
  mouse.y = p.y;
});
cv.addEventListener('mousedown', e => {
  const p = canvasPos(e.clientX, e.clientY);
  mouse.x = p.x;
  mouse.y = p.y;
  mouse.down = true;
  if (e.button === 0) onLeftDown();
});
window.addEventListener('mouseup', () => { mouse.down = false; });
cv.addEventListener('contextmenu', e => e.preventDefault());

// —— 操作方式：key 键盘 / mouse 鼠标跟随 / touch 触屏摇杆 / gyro 陀螺仪 ——
const INPUT = {
  scheme: 'key',
  isTouch: false,
  joy: { active: false, id: null, ox: 0, oy: 0, x: 0, y: 0, vx: 0, vy: 0 },
  dashBtn: { x: 0, y: 0, r: 52, down: false, id: null },
  gyro: { on: false, base: null, x: 0, y: 0, need: false },
  touchDash: false,
};

const SCHEMES = [
  { id: 'key', name: '键盘', sub: 'WASD' },
  { id: 'mouse', name: '鼠标跟随', sub: '左键冲刺' },
  { id: 'touch', name: '触屏摇杆', sub: '左摇右冲' },
  { id: 'gyro', name: '陀螺仪', sub: '倾斜移动' },
];

function loadScheme() {
  INPUT.isTouch = (navigator.maxTouchPoints || 0) > 0 &&
    window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  let s = null;
  try { s = localStorage.getItem('spud_scheme'); } catch (e) { }
  if (s && SCHEMES.some(x => x.id === s)) INPUT.scheme = s;
  else INPUT.scheme = INPUT.isTouch ? 'touch' : 'key';
}
function setScheme(id) {
  if (!SCHEMES.some(x => x.id === id)) return;
  INPUT.scheme = id;
  try { localStorage.setItem('spud_scheme', id); } catch (e) { }
  INPUT.joy.active = false; INPUT.joy.vx = 0; INPUT.joy.vy = 0;
  applyCursorMode();
  if (id === 'gyro') requestGyro();
  SFX.pickup();
}

// 只在战斗中隐藏光标；菜单里必须能看到鼠标，否则点不了
let cursorModeOn = false;
function applyCursorMode() {
  if (!cv) return;
  const want = INPUT.scheme === 'mouse' && state && state.phase === 'playing';
  if (want === cursorModeOn) return;
  cursorModeOn = want;
  cv.classList.toggle('mouse-mode', want);
}

function cycleScheme(dir) {
  const i = SCHEMES.findIndex(s => s.id === INPUT.scheme);
  const n = SCHEMES.length;
  setScheme(SCHEMES[((i + (dir || 1)) % n + n) % n].id);
}

// —— 陀螺仪 ——
function requestGyro() {
  INPUT.gyro.base = null;
  if (typeof DeviceOrientationEvent === 'undefined') {
    INPUT.gyro.on = false;
    addText(W / 2, 200, '这台设备没有陀螺仪', '#ff9f68', 16);
    return;
  }
  // iOS 13+ 需要用户手势里申请权限
  if (typeof DeviceOrientationEvent.requestPermission === 'function') {
    DeviceOrientationEvent.requestPermission().then(r => {
      INPUT.gyro.on = (r === 'granted');
      if (!INPUT.gyro.on) addText(W / 2, 200, '陀螺仪权限被拒绝', '#ff9f68', 16);
    }).catch(() => { INPUT.gyro.on = false; });
  } else {
    INPUT.gyro.on = true;
  }
}
window.addEventListener('deviceorientation', e => {
  if (!INPUT.gyro.on || e.beta == null) return;
  const b = e.beta, g = e.gamma;
  if (!INPUT.gyro.base) { INPUT.gyro.base = { b, g }; return; }
  // 相对初始姿态的倾斜量，±26° 打满
  INPUT.gyro.x = clamp((g - INPUT.gyro.base.g) / 26, -1, 1);
  INPUT.gyro.y = clamp((b - INPUT.gyro.base.b) / 26, -1, 1);
});

// —— 触屏：左半屏摇杆，右半屏冲刺 ——
function touchLayout() {
  // 放高一点，别压住右下角的武器格
  INPUT.dashBtn.x = W - 112;
  INPUT.dashBtn.y = H - 196;
}

cv.addEventListener('touchstart', e => {
  if (state.phase === 'playing' && (INPUT.scheme === 'touch' || INPUT.scheme === 'gyro')) {
    e.preventDefault();
  }
  if (state.phase === 'playing' && INPUT.scheme !== 'key' && INPUT.scheme !== 'mouse') {
    for (const t of e.changedTouches) {
      const p = canvasPos(t.clientX, t.clientY);
      // 右下角冲刺按钮（右半屏随便点也算冲刺，手指好按）
      if (Math.hypot(p.x - INPUT.dashBtn.x, p.y - INPUT.dashBtn.y) < INPUT.dashBtn.r + 16) {
        INPUT.dashBtn.down = true; INPUT.dashBtn.id = t.identifier;
        tryDash();
        continue;
      }
      if (p.x > W * 0.58) {          // 右半屏：冲刺
        tryDash();
        continue;
      }
      if (INPUT.scheme === 'touch' && !INPUT.joy.active) {
        INPUT.joy.active = true;
        INPUT.joy.id = t.identifier;
        INPUT.joy.ox = p.x; INPUT.joy.oy = p.y;
        INPUT.joy.x = p.x; INPUT.joy.y = p.y;
        INPUT.joy.vx = 0; INPUT.joy.vy = 0;
      }
    }
  }
}, { passive: false });

cv.addEventListener('touchmove', e => {
  const j = INPUT.joy;
  if (!j.active) return;
  for (const t of e.changedTouches) {
    if (t.identifier !== j.id) continue;
    const p = canvasPos(t.clientX, t.clientY);
    j.x = p.x; j.y = p.y;
    let dx = p.x - j.ox, dy = p.y - j.oy;
    const len = Math.hypot(dx, dy);
    const R = 62;
    if (len > R) { dx = dx / len * R; dy = dy / len * R; }
    j.vx = dx / R; j.vy = dy / R;
    // 摇杆中心跟着手指走，避免手指跑出圈
    if (len > R) { j.ox = p.x - dx; j.oy = p.y - dy; }
  }
  if (state.phase === 'playing') e.preventDefault();
}, { passive: false });

function endTouch(e) {
  const j = INPUT.joy;
  for (const t of e.changedTouches) {
    if (t.identifier === j.id) {
      j.active = false; j.id = null; j.vx = 0; j.vy = 0;
    }
    if (t.identifier === INPUT.dashBtn.id) {
      INPUT.dashBtn.down = false; INPUT.dashBtn.id = null;
    }
  }
}
cv.addEventListener('touchend', endTouch);
cv.addEventListener('touchcancel', endTouch);

loadScheme();
INPUT_READY = true;
touchLayout();


// ============ 3. 音效（WebAudio 合成，零资源） ============
const SFX = (() => {
  let ac = null, muted = false, lastShoot = 0;
  function ensure() {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { } }
    if (ac && ac.state === 'suspended') ac.resume();
    return ac;
  }
  function tone(freq, dur, type, vol, slide, delay) {
    const c = ensure();
    if (!c || muted) return;
    const t = c.currentTime + (delay || 0);
    const o = c.createOscillator(), g = c.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(28, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.05, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t); o.stop(t + dur + 0.03);
  }
  return {
    unlock() { ensure(); },
    shoot() { const n = performance.now(); if (n - lastShoot < 45) return; lastShoot = n; tone(rnd(520, 640), 0.055, 'square', 0.022, -260); },
    hit() { tone(rnd(180, 240), 0.045, 'triangle', 0.026, -80); },
    kill() { tone(rnd(300, 380), 0.09, 'sawtooth', 0.024, -200); },
    hurt() { tone(150, 0.18, 'sawtooth', 0.06, -90); },
    pickup() { tone(940, 0.05, 'sine', 0.018, 280); },
    levelup() { [523, 659, 784].forEach((f, i) => tone(f, 0.14, 'sine', 0.045, 0, i * 0.075)); },
    buy() { tone(720, 0.08, 'sine', 0.045, 220); },
    deny() { tone(190, 0.1, 'square', 0.035, -60); },
    wave() { [392, 523].forEach((f, i) => tone(f, 0.16, 'triangle', 0.045, 0, i * 0.1)); },
    boom() { tone(95, 0.24, 'sawtooth', 0.07, -55); },
    death() {
      tone(220, 0.5, 'sawtooth', 0.08, -170);
      tone(110, 0.8, 'triangle', 0.06, -70, 0.08);
      tone(70, 1.1, 'sine', 0.05, -30, 0.16);
    },
    toggle() { muted = !muted; return muted; },
    get muted() { return muted; }
  };
})();

// ============ 4. 键盘 ============
const keys = Object.create(null);
window.addEventListener('keydown', e => {
  if (!keys[e.code]) SFX.unlock();
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'Tab'].includes(e.code)) e.preventDefault();
  handleKeyDown(e);
});
window.addEventListener('keyup', e => { keys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

// ============ 5. 配置 ============
const CFG = {
  player: { r: 18, speed: 300, maxHp: 100, iframes: 0.75, dashTime: 0.13, dashCd: 1.5, dashMul: 3.4, pickup: 120 },
  wave: { base: 40, perWave: 1.5 },      // 每波时长 = base + (wave-1)*perWave（40s → 53.5s）
  wavesPerLevel: 10,
  maxWeapons: 6,
  waveHeal: 0.18,                         // 每波开始回复最大生命的百分比
  spawn: { baseInterval: 0.68, maxEnemies: 44 },

  // —— 测试期开关 ——
  carryOverBetweenLevels: false,          // false = 每关重置（等级/武器/材料），true = 一路继承
  reviewEveryWave: true,                  // 每波结束弹「打分 + 反馈」面板
  levelupChargeTime: 1.05,               // 升级前的蓄力发光时长（秒）
  levelupAutoPick: 5,                    // 升级界面不点的话，几秒后自动拿"推荐"项

  // —— GM 后台 ——
  gmPassword: 'spudgm',                  // F9 打开后台，输入这个密码
  xpWarnAt: 0.72,                         // 经验到 72% 开始预警发光

  // —— 经验球存活时间：不捡会消失；消失前闪烁提醒 ——
  xp: { life: 13, blink: 4 },             // 13 秒后消失，最后 4 秒闪烁

  // —— 一波结束：没打死的怪直接逃走，不爆经验（只有击杀才有收益）——
  waveEnd: { fleeTime: 0.5, killMat: 0.6 },  // 每杀 1 只折 0.6 材料；逃跑的给 0
  introHold: 2.6,                          // 新怪登场后暂停刷怪，先看清它怎么打

  // —— 关卡切换的「遗产」：重置等级，但给足起跑资源 ——
  legacy: [
    { picks: 0, materials: 0, slots: 0 },      // 第 1 关
    { picks: 3, materials: 110, slots: 1 },    // 第 2 关：3 次免费升级 + 110 材料 + 1 槽
    { picks: 6, materials: 220, slots: 2 },    // 第 3 关
  ],

  // —— 鼠标跟随：光标即主角目标点 ——
  // follow 越大越贴手；speedMul 是速度上限倍数，0 = 不限制（手感优先）
  mouse: { follow: 30, speedMul: 0 },
  // —— 触屏摇杆死区与半径 ——
  touch: { joyR: 62, dead: 0.14 },

  // —— 护盾：不是白送的永久血量，撑 5 秒后开始漏 ——
  shield: { hold: 5, decay: 2.6 },        // 获得护盾 5 秒后，以 2.6 点/秒衰减
  // —— 吸血：必须压住，不然连发武器直接无敌 ——
  lifesteal: { cap: 0.25, perHit: 2.5 },  // 上限 25%，单次命中最多回 2.5 血
  dodge: { cap: 0.5 },                    // 闪避率上限 50%

  // —— 武器升级：同名武器再买一次就合并升级，不占槽 ——
  maxWeaponLv: 4,
  weaponLv: [1, 1.55, 2.35, 3.4],         // Lv1..Lv4 的伤害倍率
  slotCost: 26,                            // 武器槽从 40 降到 26
  hitStop: 0.055,                          // 击杀顿帧（秒）
};

// ============ 6. 武器表 ============
const WEAPONS = {
  knife: {
    name: '小刀', icon: '刀', kind: 'melee', cls: 'melee', tag: '近战 · 扇形',
    color: '#ffb066',
    dmg: 15, cd: 0.52, range: 84, arc: Math.PI * 0.95, knock: 26,
    desc: '近战扇形横扫，一次可砍中多个敌人',
  },
  pistol: {
    name: '手枪', icon: '枪', kind: 'bullet', cls: 'ranged', tag: '远程 · 单发',
    color: '#ffd166',
    dmg: 11, cd: 0.40, speed: 860, range: 560, r: 4, spread: 0.02,
    desc: '单发点射，稳定可靠的起手武器',
  },
  smg: {
    name: '冲锋枪', icon: '冲', kind: 'bullet', cls: 'ranged', tag: '远程 · 连发',
    color: '#ffe9a8',
    dmg: 4.6, cd: 0.115, speed: 920, range: 470, r: 3.2, spread: 0.10,
    desc: '连发扫射，弹幕密集但单发伤害低',
  },
  laser: {
    name: '激光枪', icon: '激', kind: 'beam', cls: 'ranged', tag: '远程 · 穿透',
    color: '#b388ff',
    dmg: 17, cd: 1.05, speed: 1500, range: 800, r: 5, pierce: 4, len: 46,
    desc: '高伤穿透光束，一发能串起一串敌人',
  },
  shotgun: {
    name: '霰弹枪', icon: '散', kind: 'bullet', cls: 'ranged', tag: '远程 · 散射',
    color: '#ff9f68',
    dmg: 7, cd: 0.88, speed: 740, range: 360, r: 3.6, pellets: 5, spread: 0.26,
    desc: '近距离散射，贴脸伤害爆炸',
  },
  orb: {
    name: '电球', icon: '电', kind: 'orbit', cls: 'aura', tag: '环绕 · 范围',
    color: '#6ef3c5',
    dmg: 8, cd: 0.38, radius: 104,
    desc: '绕身电球，持续电击靠近的敌人',
  },
  lance: {
    name: '长矛', icon: '矛', kind: 'melee', cls: 'melee', tag: '近战 · 直刺',
    color: '#ff8fa3',
    dmg: 26, cd: 0.85, range: 132, arc: Math.PI * 0.34, knock: 60,
    desc: '远距离直刺，穿透一条线上的敌人',
  },
};
const WEAPON_KEYS = Object.keys(WEAPONS);

// 武器大类配色：近战=橙、远程=蓝、环绕=绿。全局统一，一眼能分
const CLS_COLOR = { melee: '#ff9f68', ranged: '#5fb8ff', aura: '#6ef3c5' };
const CLS_LABEL = { melee: '近战', ranged: '远程', aura: '环绕' };

// ============ 7. 敌人表 ============
const ENEMIES = {
  grunt: { name: '土豆虫', hp: 22, speed: 78, r: 15, dmg: 8, xp: 1, mat: 1, color: '#7bd88f', kind: 'chase', shape: 'blob' },
  runner: { name: '跳跳鼠', hp: 13, speed: 168, r: 11, dmg: 6, xp: 1, mat: 1, color: '#ff8fa3', kind: 'chase', shape: 'tri' },
  brute: { name: '大块头', hp: 88, speed: 56, r: 27, dmg: 16, xp: 4, mat: 3, color: '#c58cff', kind: 'chase', shape: 'box', crit: 0.12, critMult: 2, onHit: { type: 'weak', amt: 0.3, dur: 3.5 } },
  shooter: {
    name: '投手', hp: 26, speed: 72, r: 14, dmg: 8, xp: 2, mat: 2, color: '#38d6c4',
    kind: 'ranged', shape: 'blob', keep: 250, shootCd: 1.7, projSpeed: 300, projDmg: 9,
    onHit: { type: 'slow', amt: 0.28, dur: 1.6, chance: 0.65 },
  },
  bomber: {
    name: '自爆菌', hp: 32, speed: 112, r: 14, dmg: 0, xp: 2, mat: 2, color: '#ff7043',
    kind: 'bomber', shape: 'blob', boomDmg: 26, boomR: 82,
    onHit: { type: 'poison', amt: 5, dur: 3 },
  },
  mage: {
    name: '幽火法师', hp: 44, speed: 62, r: 16, dmg: 10, xp: 3, mat: 3, color: '#66d9ff',
    kind: 'ranged', shape: 'box', keep: 300, shootCd: 2.4, projSpeed: 250, projDmg: 8, burst: 3, crit: 0.1,
    onHit: { type: 'poison', amt: 4, dur: 2.5, chance: 0.6 },
  },

  // —— 新增 ——
  charger: {
    name: '冲锋兽', hp: 34, speed: 96, r: 18, dmg: 12, xp: 2, mat: 2,
    color: '#ffb066', kind: 'charger', shape: 'tri',
    windup: 0.65, dashSpeed: 620, dashTime: 0.32, recover: 0.8,
    onHit: { type: 'slow', amt: 0.38, dur: 1.8 },
  },
  splitter: {
    name: '分裂菌', hp: 46, speed: 68, r: 20, dmg: 10, xp: 3, mat: 2,
    color: '#c6ff4d', kind: 'chase', shape: 'blob',
    onDeath: 'split', splitInto: 'runner', splitCount: 2,
  },
  shielder: {
    name: '盾甲虫', hp: 74, speed: 52, r: 22, dmg: 12, xp: 3, mat: 3,
    color: '#8fd0ff', kind: 'chase', shape: 'box',
    shieldArc: 1.5, shieldReduce: 0.7,
    aura: { type: 'slow', amt: 0.3, r: 96 },
  },
  summoner: {
    name: '孵卵者', hp: 96, speed: 44, r: 24, dmg: 8, xp: 6, mat: 5,
    color: '#ff9ff3', kind: 'summoner', shape: 'box',
    keep: 340, summonCd: 3.6, summonType: 'grunt', summonCount: 2,
  },

  // 大 BOSS：每关第 10 波出场，撞人 + 定期震地放出环形弹
  boss: {
    name: '土豆王', hp: 1150, speed: 52, r: 40, dmg: 26, xp: 40, mat: 26,
    color: '#ff5d6c', kind: 'boss', shape: 'box',
    crit: 0.28, critMult: 2.2, boss: true,
    slamCd: 4.2, slamCount: 12, slamSpeed: 210, slamDmg: 12,
    onHit: { type: 'weak', amt: 0.35, dur: 4 },
  },
};

// ============ 8. 关卡表 ============
// intro：第几波开始出现哪种新怪 + 出场横幅。每 1-2 波必定有新面孔。
const LEVELS = [
  {
    name: '菜地边缘', title: '第 1 关', sub: '怪少、伤害低，先把数值手感摸熟',
    bg: ['#0a1424', '#111d33'], hpMult: 1.0, dmgMult: 1.0, spdMult: 1.0, spawnRate: 1.0,
    base: [['grunt', 6]],
    intro: [
      { wave: 2, type: 'runner', w: 3 },
      { wave: 4, type: 'shooter', w: 1.4 },
      { wave: 6, type: 'brute', w: 1.2 },
      { wave: 8, type: 'bomber', w: 1.6 },
    ],
  },
  {
    name: '腐烂地窖', title: '第 2 关', sub: '冲锋兽会蓄力突进，盾甲虫正面免伤',
    bg: ['#1a1024', '#241033'], hpMult: 1.22, dmgMult: 1.15, spdMult: 1.06, spawnRate: 1.12,
    base: [['grunt', 5], ['runner', 3]],
    intro: [
      { wave: 2, type: 'charger', w: 1.2 },
      { wave: 3, type: 'shooter', w: 1.8 },
      { wave: 5, type: 'splitter', w: 1.4 },
      { wave: 6, type: 'brute', w: 1.2 },
      { wave: 8, type: 'shielder', w: 1.0 },
    ],
  },
  {
    name: '熔炉深渊', title: '第 3 关', sub: '幽火法师三连射、孵卵者不断孵小怪',
    bg: ['#241008', '#331408'], hpMult: 1.45, dmgMult: 1.3, spdMult: 1.1, spawnRate: 1.25,
    base: [['grunt', 4], ['runner', 3]],
    intro: [
      { wave: 2, type: 'mage', w: 1.6 },
      { wave: 3, type: 'charger', w: 2 },
      { wave: 4, type: 'summoner', w: 1.2 },
      { wave: 5, type: 'splitter', w: 1.4 },
      { wave: 6, type: 'shielder', w: 1.2 },
      { wave: 7, type: 'shooter', w: 1.6 },
      { wave: 8, type: 'bomber', w: 1.4 },
    ],
  },
];

// 当前波次能出现哪些怪（base + 已经登场的 intro）
function rosterFor(level, wave) {
  const out = level.base.map(x => [x[0], x[1]]);
  for (const it of level.intro) {
    if (wave >= it.wave) out.push([it.type, it.w || 1]);
  }
  return out;
}


// ============ 9. 升级选项（每次升级三选一） ============
const UPGRADES = [
  { id: 'u_dmg', name: '磨刀', icon: '⚔', color: '#ff9f68', desc: '伤害 +10%', apply: p => { p.stats.damage += 0.10; } },
  { id: 'u_atk', name: '快手', icon: '⚡', color: '#ffd166', desc: '攻击速度 +10%', apply: p => { p.stats.atkSpeed += 0.10; } },
  { id: 'u_hp', name: '壮实', icon: '✚', color: '#7bd88f', desc: '最大生命 +20，并回复 20', apply: p => { p.stats.maxHp += 20; p.hp += 20; } },
  { id: 'u_spd', name: '轻快', icon: '➤', color: '#9fe8ff', desc: '移动速度 +6%', apply: p => { p.stats.speed *= 1.06; } },
  { id: 'u_armor', name: '厚皮', icon: '◈', color: '#c58cff', desc: '护甲 +1（每次受击少掉 1 点）', apply: p => { p.stats.armor += 1; } },
  { id: 'u_crit', name: '精准', icon: '✸', color: '#ffe066', desc: '暴击率 +5%', apply: p => { p.stats.crit += 0.05; } },
  { id: 'u_critdmg', name: '致命', icon: '✹', color: '#ff7a45', desc: '暴击伤害 +20%', apply: p => { p.stats.critMult += 0.2; } },
  { id: 'u_pick', name: '磁力', icon: '◉', color: '#6ef3c5', desc: '拾取范围 +25%', apply: p => { p.stats.pickup *= 1.25; } },
  { id: 'u_regen', name: '再生', icon: '❤', color: '#ff8fa3', desc: '每秒回复 +0.4 生命', apply: p => { p.stats.regen += 0.4; } },
  { id: 'u_lifesteal', name: '嗜血', icon: '血', color: '#ff5d6c', desc: '吸血 +2%（单次命中最多回 2.5）', apply: p => { p.stats.lifesteal = Math.min(CFG.lifesteal.cap, p.stats.lifesteal + 0.02); } },
  { id: 'u_dodge', name: '滑步', icon: '影', color: '#9fb4cc', desc: '闪避 +3%（上限 50%）', apply: p => { p.stats.dodge = Math.min(CFG.dodge.cap, p.stats.dodge + 0.03); } },
  { id: 'u_shield', name: '护罩', icon: '盾', color: '#8fd0ff', desc: '护盾上限 +8（5 秒后开始衰减）', apply: p => { p.stats.shieldMax += 8; p.shield = p.stats.shieldMax; p.shieldHold = CFG.shield.hold; } },
  { id: 'u_luck', name: '好运', icon: '✦', color: '#ffe066', desc: '幸运 +1（商店更容易出稀有）', apply: p => { p.stats.luck += 1; } },
  { id: 'u_xp', name: '求知', icon: '书', color: '#b388ff', desc: '经验获取 +10%', apply: p => { p.stats.xpGain += 0.1; } },
  { id: 'u_mat', name: '理财', icon: '◆', color: '#ffd166', desc: '材料获取 +10%', apply: p => { p.stats.matGain += 0.1; } },
  { id: 'u_heal', name: '饱餐一顿', icon: '☘', color: '#7bd88f', desc: '立即回复 35% 最大生命', apply: p => { p.hp = Math.min(p.stats.maxHp, p.hp + p.stats.maxHp * 0.35); } },
  { id: 'u_slot', name: '扩容', icon: '▣', color: '#ffffff', desc: '武器槽 +1（最多 6）', apply: p => { p.slots = Math.min(CFG.maxWeapons, p.slots + 1); } },
  { id: 'u_weapon', name: '捡到武器', icon: '✦', color: '#ffffff', desc: '随机武器；已有同名会自动合并升级', apply: p => { giveWeapon(pick(WEAPON_KEYS)); } },
];

// ============ 9.5 稀有度（商店用） ============
const RARITY = {
  common: { id: 'common', name: '普通', color: '#9fb4cc', w: 62, power: 1.00, price: 1.00 },
  rare: { id: 'rare', name: '稀有', color: '#5fb8ff', w: 28, power: 1.42, price: 1.4 },
  epic: { id: 'epic', name: '史诗', color: '#c58cff', w: 10, power: 1.95, price: 1.9 },
};

function rarityWeights(luck) {
  const c = clamp(62 - luck * 9, 22, 92);
  const r = clamp(28 + luck * 5, 6, 55);
  const e = clamp(10 + luck * 4, 2, 40);
  const t = c + r + e;
  return { common: c / t, rare: r / t, epic: e / t };
}
function rollRarity(luck) {
  const w = rarityWeights(luck);
  let x = Math.random();
  if (x < w.epic) return RARITY.epic;
  x -= w.epic;
  if (x < w.rare) return RARITY.rare;
  return RARITY.common;
}

// ============ 9.7 武器联动（流派） ============
// 设计目标：两条路都能变强
//   A. 单一流派：把升级全怼同一把武器（Lv4 指数成长）→ 无脑但有效
//   B. 搭配流派：凑齐武器类型触发联动 → 上限更高，但要懂配合
const SYNERGIES = [
  {
    id: 'blade', name: '刀锋', need: '近战武器 ≥ 2',
    test: c => c.melee >= 2, desc: '近战伤害 +30%',
    fx: { melee: 0.30 },
  },
  {
    id: 'gunner', name: '枪械', need: '远程武器 ≥ 3',
    test: c => c.ranged >= 3, desc: '攻击速度 +15%，远程伤害 +15%',
    fx: { atk: 0.15, ranged: 0.15 },
  },
  {
    id: 'surge', name: '电涌', need: '电球 ≥ 1',
    test: c => c.aura >= 1, desc: '环绕伤害 +25%，电球范围 +20%',
    fx: { aura: 0.25, auraR: 0.20 },
  },
  {
    id: 'hybrid', name: '双修', need: '近战 ≥ 2 且 远程 ≥ 2',
    test: c => c.melee >= 2 && c.ranged >= 2, desc: '全部伤害 +18%',
    fx: { all: 0.18 },
  },
  {
    id: 'arsenal', name: '军火库', need: '6 把武器',
    test: c => c.total >= 6, desc: '全部伤害 +25%，攻击速度 +10%',
    fx: { all: 0.25, atk: 0.10 },
  },
  {
    id: 'mono', name: '专精', need: '任意武器 Lv3+',
    test: c => c.maxLv >= 3, desc: 'Lv3 以上的武器再 +25% 伤害（单流派路线）',
    fx: { mono: 0.25 },
  },
];

function calcSyn() {
  const p = player;
  let melee = 0, ranged = 0, aura = 0, maxLv = 1;
  for (const w of p.weapons) {
    const cls = WEAPONS[w.key].cls;
    if (cls === 'melee') melee++;
    else if (cls === 'ranged') ranged++;
    else aura++;
    maxLv = Math.max(maxLv, w.lv || 1);
  }
  const c = { melee, ranged, aura, total: p.weapons.length, maxLv };
  const s = { melee: 0, ranged: 0, aura: 0, auraR: 0, all: 0, atk: 0, mono: 0, list: [], counts: c };
  for (const def of SYNERGIES) {
    if (def.test(c)) {
      s.list.push(def);
      for (const k in def.fx) s[k] += def.fx[k];
    }
  }
  return s;
}
function syn() { return state.syn || calcSyn(); }

const STAT_DEFS = [
  { k: 'damage', n: '伤害', f: v => 'x' + v.toFixed(2), d: '所有武器伤害倍率' },
  { k: 'atkSpeed', n: '攻击速度', f: v => 'x' + v.toFixed(2), d: '武器冷却缩短' },
  { k: 'crit', n: '暴击率', f: v => Math.round(v * 100) + '%', d: '打怪出暴击的概率' },
  { k: 'critMult', n: '暴击伤害', f: v => 'x' + v.toFixed(1), d: '暴击时的伤害倍率' },
  { k: 'maxHp', n: '生命上限', f: v => Math.round(v), d: '血条长度' },
  { k: 'regen', n: '生命回复', f: v => v.toFixed(1) + '/s', d: '每秒自动回血' },
  { k: 'armor', n: '护甲', f: v => Math.round(v), d: '每次受击固定减伤' },
  { k: 'shieldMax', n: '护盾上限', f: v => Math.round(v), d: '先扣护盾再扣血；5 秒后开始衰减' },
  { k: 'lifesteal', n: '吸血', f: v => (v * 100).toFixed(1) + '%', d: '造成伤害时回血，单次最多 2.5' },
  { k: 'dodge', n: '闪避', f: v => Math.round(v * 100) + '%', d: '完全免伤的概率（上限 50%）' },
  { k: 'speed', n: '移动速度', f: v => Math.round(v), d: '像素 / 秒' },
  { k: 'pickup', n: '拾取范围', f: v => Math.round(v), d: '自动吸经验/材料的半径' },
  { k: 'luck', n: '幸运', f: v => Math.round(v), d: '提高商店稀有度概率' },
  { k: 'xpGain', n: '经验加成', f: v => 'x' + v.toFixed(2), d: '经验获取倍率' },
  { k: 'matGain', n: '材料加成', f: v => 'x' + v.toFixed(2), d: '材料获取倍率' },
];

// ============ 10. 商店商品池 ============
const SHOP_POOL = [
  // —— 武器（rarity 影响这把武器的伤害倍率）——
  { id: 'w_knife', kind: 'weapon', wk: 'knife', name: '小刀', icon: '刀', color: '#ffb066', cost: 20, desc: '近战扇形横扫，砍中多个敌人', apply: (p, m) => giveWeapon('knife', m) },
  { id: 'w_pistol', kind: 'weapon', wk: 'pistol', name: '手枪', icon: '枪', color: '#ffd166', cost: 22, desc: '单发点射，稳定输出', apply: (p, m) => giveWeapon('pistol', m) },
  { id: 'w_smg', kind: 'weapon', wk: 'smg', name: '冲锋枪', icon: '冲', color: '#ffe9a8', cost: 30, desc: '高射速连发，弹幕压制', apply: (p, m) => giveWeapon('smg', m) },
  { id: 'w_laser', kind: 'weapon', wk: 'laser', name: '激光枪', icon: '激', color: '#b388ff', cost: 36, desc: '高伤穿透光束，清直线', apply: (p, m) => giveWeapon('laser', m) },
  { id: 'w_shotgun', kind: 'weapon', wk: 'shotgun', name: '霰弹枪', icon: '散', color: '#ff9f68', cost: 32, desc: '五发散射，贴脸爆炸', apply: (p, m) => giveWeapon('shotgun', m) },
  { id: 'w_orb', kind: 'weapon', wk: 'orb', name: '电球', icon: '电', color: '#6ef3c5', cost: 34, desc: '绕身电球，持续电击', apply: (p, m) => giveWeapon('orb', m) },
  { id: 'w_lance', kind: 'weapon', wk: 'lance', name: '长矛', icon: '矛', color: '#ff8fa3', cost: 30, desc: '远距离直刺，穿透一条线', apply: (p, m) => giveWeapon('lance', m) },

  // —— 属性 ——
  { id: 's_dmg', kind: 'stat', name: '磨刀石', icon: '⚔', color: '#ff9f68', cost: 20, desc: m => '伤害 +' + Math.round(12 * m) + '%', apply: (p, m) => { p.stats.damage += 0.12 * m; } },
  { id: 's_atk', kind: 'stat', name: '弹匣弹簧', icon: '⚡', color: '#ffd166', cost: 22, desc: m => '攻击速度 +' + Math.round(12 * m) + '%', apply: (p, m) => { p.stats.atkSpeed += 0.12 * m; } },
  { id: 's_hp', kind: 'stat', name: '土豆罐头', icon: '✚', color: '#7bd88f', cost: 18, desc: m => '最大生命 +' + Math.round(25 * m) + '，并回复同量', apply: (p, m) => { const v = 25 * m; p.stats.maxHp += v; p.hp += v; } },
  { id: 's_spd', kind: 'stat', name: '跑鞋', icon: '➤', color: '#9fe8ff', cost: 16, desc: m => '移动速度 +' + Math.round(8 * m) + '%', apply: (p, m) => { p.stats.speed *= 1 + 0.08 * m; } },
  { id: 's_armor', kind: 'stat', name: '铁皮', icon: '◈', color: '#c58cff', cost: 24, desc: m => '护甲 +' + Math.round(2 * m), apply: (p, m) => { p.stats.armor += 2 * m; } },
  { id: 's_crit', kind: 'stat', name: '幸运硬币', icon: '✸', color: '#ffe066', cost: 24, desc: m => '暴击率 +' + (6 * m).toFixed(1) + '%', apply: (p, m) => { p.stats.crit += 0.06 * m; } },
  { id: 's_critdmg', kind: 'stat', name: '断头台', icon: '✹', color: '#ff7a45', cost: 26, desc: m => '暴击伤害 +' + Math.round(25 * m) + '%', apply: (p, m) => { p.stats.critMult += 0.25 * m; } },
  { id: 's_pick', kind: 'stat', name: '磁铁', icon: '◉', color: '#6ef3c5', cost: 14, desc: m => '拾取范围 +' + Math.round(35 * m) + '%', apply: (p, m) => { p.stats.pickup *= 1 + 0.35 * m; } },
  { id: 's_regen', kind: 'stat', name: '再生土豆', icon: '❤', color: '#ff8fa3', cost: 26, desc: m => '每秒回复 +' + (0.7 * m).toFixed(1) + ' 生命', apply: (p, m) => { p.stats.regen += 0.7 * m; } },
  { id: 's_lifesteal', kind: 'stat', name: '血袋', icon: '血', color: '#ff5d6c', cost: 34, desc: m => '吸血 +' + (2.5 * m).toFixed(1) + '%（上限 25%）', apply: (p, m) => { p.stats.lifesteal = Math.min(CFG.lifesteal.cap, p.stats.lifesteal + 0.025 * m); } },
  { id: 's_dodge', kind: 'stat', name: '烟雾弹', icon: '影', color: '#9fb4cc', cost: 30, desc: m => '闪避 +' + (4 * m).toFixed(1) + '%（上限 50%）', apply: (p, m) => { p.stats.dodge = Math.min(CFG.dodge.cap, p.stats.dodge + 0.04 * m); } },
  { id: 's_shield', kind: 'stat', name: '能量护罩', icon: '盾', color: '#8fd0ff', cost: 24, desc: m => '护盾上限 +' + Math.round(10 * m) + '（5 秒后开始衰减）', apply: (p, m) => { p.stats.shieldMax += 10 * m; p.shield = p.stats.shieldMax; p.shieldHold = CFG.shield.hold; } },
  { id: 's_luck', kind: 'stat', name: '四叶草', icon: '✦', color: '#ffe066', cost: 28, desc: m => '幸运 +' + Math.round(1.5 * m) + '（商店更容易出稀有）', apply: (p, m) => { p.stats.luck += 1.5 * m; } },
  { id: 's_xp', kind: 'stat', name: '笔记', icon: '书', color: '#b388ff', cost: 20, desc: m => '经验获取 +' + Math.round(12 * m) + '%', apply: (p, m) => { p.stats.xpGain += 0.12 * m; } },
  { id: 's_mat', kind: 'stat', name: '存钱罐', icon: '◆', color: '#ffd166', cost: 20, desc: m => '材料获取 +' + Math.round(12 * m) + '%', apply: (p, m) => { p.stats.matGain += 0.12 * m; } },

  // —— 特殊 ——
  { id: 's_slot', kind: 'special', name: '额外武器槽', icon: '▣', color: '#ffffff', cost: 40, desc: '武器槽 +1（最多 6）', apply: p => { p.slots = Math.min(CFG.maxWeapons, p.slots + 1); } },
  { id: 'heal', kind: 'special', name: '急救包', icon: '☘', color: '#7bd88f', cost: 12, desc: m => '立即回复 ' + Math.round(45 * m) + ' 生命', apply: (p, m) => { p.hp = Math.min(p.stats.maxHp, p.hp + 45 * m); } },
];

// ============ 11. 运行时状态 ============
let state = null;
let player = null;

function newState() {
  return {
    phase: 'title', time: 0, shake: 0,
    levelIndex: 0, wave: 1, waveTime: 0, waveDuration: CFG.wave.base,
    spawnTimer: 0.6, waveClearT: 0,
    enemies: [], bullets: [], pickups: [], particles: [], texts: [], slashes: [], blasts: [],
    materials: 0, level: 1, xp: 0, xpNext: 5, pendingLevelUps: 0,
    resumeTo: null, offer: [], shop: { items: [], rerolls: 0, history: [] },
    kills: 0, waveKills: 0, nextEnemyId: 1,
    hoverCard: -1, hoverBtn: null,
    lastLevelResult: null, fps: 0,
    // 测试期：升级蓄力 + 波次评分
    chargeT: 0, chargeMax: CFG.levelupChargeTime,
    review: null, waveDmgTaken: 0, runId: 0,
    infoTab: 'stats', infoBack: null,
    hitStop: 0, combo: 0, comboT: 0, comboBest: 0, sel: 0, syn: null,
    killer: null, dyingT: 0, runTime: 0, deathReview: false,
    banner: null, stageSelectIndex: 0, legacyPicks: 0, selTab: 0, tagIdx: 0, legacyMode: false,
    introHold: 0, lastEscaped: 0, lvFrom: 1, lvTo: 1, lvFx: 0, lvFxMax: 1.05, lvFxNew: false,
    lvT: 0, lvTMax: 5, recIdx: 0, lvPicked: 0, lvTotal: 1, lvPick: null,
    gmUnlocked: false, gmPass: '', gmErr: 0, gmBack: null, god: false,
    hazards: [], weather: null, bolts: [], boltCd: 3,
    mode: null, statue: null, ally: null,
  };
}

// 选关 / 通关进度（存 localStorage，file:// 也能用）
const PROGRESS = {
  cleared: {},          // { '0': true } 第几关通过
  best: {},             // { '0': { wave, level, kills } }
  load() {
    try {
      const raw = localStorage.getItem('spud_progress');
      if (raw) {
        const o = JSON.parse(raw);
        this.cleared = o.cleared || {};
        this.best = o.best || {};
      }
    } catch (e) { /* ignore */ }
  },
  save() {
    try {
      localStorage.setItem('spud_progress', JSON.stringify({ cleared: this.cleared, best: this.best }));
    } catch (e) { /* ignore */ }
  },
  isUnlocked(i) { return i === 0 || !!this.cleared[i - 1]; },
  record(i, info) {
    const cur = this.best[i];
    if (!cur || info.wave > cur.wave || (info.wave === cur.wave && info.kills > cur.kills)) {
      this.best[i] = info;
    }
    this.save();
  },
  clear(i) { this.cleared[i] = true; this.save(); },
};
PROGRESS.load();

function makePlayer() {
  return {
    x: W / 2, y: H / 2, r: CFG.player.r,
    hp: 100, invuln: 0, face: -Math.PI / 2,
    moveX: 0, moveY: 0, lastMove: { x: 0, y: 1 },
    dashT: 0, dashCd: 0, dashDir: { x: 1, y: 0 },
    stickAim: null,
    shield: 0, shieldHold: 0,
    // 负面状态：减速 / 中毒 / 虚弱（受伤增加）
    debuffs: { slow: 0, slowT: 0, poison: 0, poisonT: 0, weak: 0, weakT: 0, poisonAcc: 0 },
    weapons: [], slots: 3,
    stats: {
      maxHp: 100, speed: CFG.player.speed, damage: 1, atkSpeed: 1,
      crit: 0.05, critMult: 2, armor: 0,
      shieldMax: 0, regen: 0, lifesteal: 0, dodge: 0,
      pickup: CFG.player.pickup, luck: 0, xpGain: 1, matGain: 1,
    },
  };
}

// ============ 12. 通用小工具 ============
function angDiff(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}
function inRect(r, x, y) { return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }
function cardRects(n, cw, ch, gap, y) {
  cw = cw || 300; ch = ch || 220; gap = gap == null ? 26 : gap;
  if (y == null) y = H / 2 - ch / 2 + 26;
  const total = n * cw + (n - 1) * gap;
  const x0 = (W - total) / 2;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (cw + gap), y, w: cw, h: ch }));
}
function btnUndo() { return { x: W / 2 - 330, y: 540, w: 200, h: 56 }; }
function btnReroll() { return { x: W / 2 - 100, y: 540, w: 200, h: 56 }; }
function btnContinue() { return { x: W / 2 + 130, y: 540, w: 200, h: 56 }; }

// ============ 13. 特效：粒子 / 飘字 / 冲击波 ============
function addText(x, y, text, color, size) {
  // 屏幕上已经很多飘字时，只保留暴击这类重要的，避免糊成一片
  if (state.texts.length > 46) return;
  state.texts.push({ x, y, text, color: color || '#fff', size: size || 16, life: 0.7, max: 0.7, vy: -52 });
}
function burst(x, y, color, n, spd, size) {
  spd = spd || 180; size = size || 3;
  for (let i = 0; i < n; i++) {
    const a = rnd(0, TAU), s = rnd(spd * 0.25, spd);
    state.particles.push({
      x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
      life: rnd(0.22, 0.55), max: 0.55, color, size: rnd(size * 0.6, size),
    });
  }
  if (state.particles.length > 420) state.particles.splice(0, state.particles.length - 420);
}
function updateParticles(dt) {
  for (const p of state.particles) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 0.93; p.vy *= 0.93;
    p.life -= dt;
  }
  state.particles = state.particles.filter(p => p.life > 0);
}
function updateTexts(dt) {
  for (const t of state.texts) { t.life -= dt; t.y += t.vy * dt; t.vy *= 0.94; }
  state.texts = state.texts.filter(t => t.life > 0);
}
function updateFx(dt) {
  for (const s of state.slashes || []) s.life -= dt;
  state.slashes = (state.slashes || []).filter(s => s.life > 0);
  for (const b of state.blasts || []) b.life -= dt;
  state.blasts = (state.blasts || []).filter(b => b.life > 0);
}

// ============ 14. 玩家 / 武器 ============
function giveWeapon(key, power) {
  const p = player;
  if (!p || !WEAPONS[key]) return false;
  const base = power || 1;

  // 已有同名武器 → 合并升级（不占新槽），这是中后期变强的主要来源
  const same = p.weapons.find(w => w.key === key);
  if (same && (same.lv || 1) < CFG.maxWeaponLv) {
    same.lv = (same.lv || 1) + 1;
    same.base = Math.max(same.base || 1, base);
    same.upFlash = 1;
    addText(p.x, p.y - 46, WEAPONS[key].name + ' 升级 Lv' + same.lv, '#ffd166', 17);
    burst(p.x, p.y, '#ffd166', 16, 220, 3);
    SFX.levelup();
    logEvent({ type: 'weapon-merge', weapon: key, lv: same.lv });
    return 'merge';
  }
  if (p.weapons.length >= p.slots) return false;
  p.weapons.push({ key, cd: 0, aim: p.face, phase: rnd(0, TAU), lv: 1, base, upFlash: 0 });
  return 'new';
}

// 武器实际伤害倍率 = 等级倍率 × 稀有度倍率 ×（专精联动）
function wMult(w) {
  const lv = w.lv || 1;
  let m = (CFG.weaponLv[lv - 1] || 1) * (w.base || 1);
  const s = state && state.syn;
  if (s && s.mono && lv >= 3) m *= 1 + s.mono;
  return m;
}
function nearestEnemy(x, y, maxD) {
  let best = null, bd = (maxD || 99999) * (maxD || 99999);
  for (const e of state.enemies) {
    if (e.dead) continue;
    const d = dist2(x, y, e.x, e.y);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

// 按距离排序后贪心分配给每把武器：6 把武器就朝 6 个不同方向打，四面八方都能覆盖
function assignTargets(n) {
  const list = [];
  for (const e of state.enemies) {
    if (e.dead) continue;
    list.push({ e, d: dist2(e.x, e.y, player.x, player.y) });
  }
  list.sort((a, b) => a.d - b.d);
  const used = new Set();
  const out = [];
  for (let i = 0; i < n; i++) {
    let chosen = null;
    for (const it of list) {
      if (!used.has(it.e.id)) { chosen = it.e; break; }
    }
    if (!chosen && list.length) chosen = list[0].e;
    if (chosen) used.add(chosen.id);
    out.push(chosen || null);
  }
  return out;
}

function updateWeapons(dt) {
  const p = player;
  const s = syn();
  const targets = assignTargets(p.weapons.length);

  for (let i = 0; i < p.weapons.length; i++) {
    const w = p.weapons[i];
    const def = WEAPONS[w.key];
    const mult = wMult(w);
    w.cd -= dt * p.stats.atkSpeed * (1 + s.atk);

    if (def.kind === 'orbit') {
      w.aim += dt * 3.4;
      if (w.cd <= 0) {
        const rad = def.radius * (1 + s.auraR);
        let hitAny = false;
        for (const e of state.enemies) {
          if (e.dead) continue;
          if (dist2(e.x, e.y, p.x, p.y) < (rad + e.r) * (rad + e.r)) {
            damageEnemy(e, def.dmg * mult * (1 + s.aura + s.all), 0, 0, 0);
            hitAny = true;
          }
        }
        if (hitAny) { w.cd = def.cd; burst(p.x, p.y, def.color, 3, 90, 2.5); }
      }
      continue;
    }

    // 优先打分配到的目标；超出射程就退回"射程内最近的"
    const range = def.range || 600;
    let target = targets[i];
    if (target && dist(p.x, p.y, target.x, target.y) > range + target.r) target = null;
    if (!target) target = nearestEnemy(p.x, p.y, range);

    if (target) {
      const ta = (p.stickAim !== null) ? p.stickAim : angTo(p.x, p.y, target.x, target.y);
      w.aim += angDiff(ta, w.aim) * Math.min(1, dt * 14);
    }
    if (w.cd > 0 || !target) continue;
    const d = dist(p.x, p.y, target.x, target.y);
    if (d > (def.range || 900) + target.r) continue;
    const a = w.aim;
    if (def.kind === 'melee') { fireMelee(def, a, mult, s); w.cd = def.cd; }
    else { fireBullet(def, a, mult, s); w.cd = def.cd; }
  }
}

function fireMelee(def, a, mult, s) {
  const p = player;
  mult = (mult || 1) * (1 + ((s && s.melee) || 0) + ((s && s.all) || 0));
  let hit = 0;
  for (const e of state.enemies) {
    if (e.dead) continue;
    const d = dist(p.x, p.y, e.x, e.y);
    if (d > def.range + e.r) continue;
    if (Math.abs(angDiff(angTo(p.x, p.y, e.x, e.y), a)) > def.arc / 2) continue;
    damageEnemy(e, def.dmg * mult, Math.cos(a) * 0.4, Math.sin(a) * 0.4, def.knock || 0);
    hit++;
  }
  if (!state.slashes) state.slashes = [];
  state.slashes.push({ x: p.x, y: p.y, a, arc: def.arc, range: def.range, life: 0.18, max: 0.18, color: def.color });
  SFX.shoot();
  if (hit) SFX.hit();
}

function fireBullet(def, a, mult, s) {
  const p = player;
  mult = (mult || 1) * (1 + ((s && s.ranged) || 0) + ((s && s.all) || 0));
  const n = def.pellets || 1;
  for (let i = 0; i < n; i++) {
    const ang = a + rnd(-(def.spread || 0), def.spread || 0);
    state.bullets.push({
      x: p.x + Math.cos(ang) * 20, y: p.y + Math.sin(ang) * 20,
      vx: Math.cos(ang) * def.speed, vy: Math.sin(ang) * def.speed,
      r: def.r || 5, dmg: def.dmg * mult, pierce: def.pierce || 0,
      hits: [], life: (def.range || 600) / def.speed,
      color: def.color, friendly: true, len: def.len || 0, kind: def.kind, a: ang,
    });
  }
  SFX.shoot();
}

// ============ 15. 伤害结算 ============
function damageEnemy(e, base, dirx, diry, knock) {
  if (e.dead) return;
  // 登场展示期：无敌，但会显示"展示中"，让玩家先观察它怎么打
  if (e.showT > 0) {
    if (Math.random() < 0.25) addText(e.x + rnd(-8, 8), e.y - e.r - 6, '展示中', '#8fb3d9', 11);
    burst(e.x, e.y, '#8fb3d9', 1, 60, 2);
    return;
  }
  const p = player;
  const crit = Math.random() < p.stats.crit;
  let dmg = Math.max(1, base * p.stats.damage * (crit ? p.stats.critMult : 1));

  // 盾甲虫：从正面打进来会被大幅减伤，绕到背后才痛
  let blocked = false;
  if (e.shieldArc > 0) {
    const incoming = Math.atan2(-(diry || 0), -(dirx || 0));
    const facing = angTo(e.x, e.y, p.x, p.y);
    if (Math.abs(angDiff(incoming, facing)) < e.shieldArc / 2) {
      dmg *= (1 - e.shieldReduce);
      blocked = true;
    }
  }

  e.hp -= dmg;
  e.flash = 0.1;
  if (knock && !blocked) { e.x += (dirx || 0) * knock; e.y += (diry || 0) * knock; }
  addText(e.x + rnd(-6, 6), e.y - e.r - 4,
    blocked ? '格挡' : Math.round(dmg),
    blocked ? '#8fd0ff' : (crit ? '#ffe066' : '#ffffff'), crit ? 17 : 13);
  burst(e.x, e.y, blocked ? '#8fd0ff' : (crit ? '#ffe066' : '#ffffff'), crit ? 4 : 2, 130, 2.4);

  // 吸血：单次命中回血封顶，避免冲锋枪吸血无脑刷
  if (p.stats.lifesteal > 0 && p.hp < p.stats.maxHp) {
    const heal = Math.min(dmg * p.stats.lifesteal, CFG.lifesteal.perHit);
    p.hp = Math.min(p.stats.maxHp, p.hp + heal);
  }

  if (e.hp <= 0) killEnemy(e);
}

// 敌人打人：走暴击判定，命中后附加该怪的负面状态
function enemyAttack(e, amount) {
  const def = ENEMIES[e.type] || {};
  const crit = e.crit ? Math.random() < e.crit : false;
  damagePlayer(amount * (crit ? (e.critMult || 2) : 1), crit, e.type);
  const oh = def.onHit;
  if (oh && (!oh.chance || Math.random() < oh.chance)) {
    applyDebuff(oh.type, oh.amt, oh.dur);
    addText(player.x, player.y - 44, debuffName(oh.type), debuffColor(oh.type), 13);
  }
}

function debuffName(t) { return t === 'slow' ? '减速' : t === 'poison' ? '中毒' : '虚弱'; }
function debuffColor(t) { return t === 'slow' ? '#9fe8ff' : t === 'poison' ? '#9be36a' : '#c58cff'; }

function killEnemy(e) {
  if (e.dead) return;
  e.dead = true;
  state.kills++; state.waveKills++;
  burst(e.x, e.y, e.color, 10, 220, 3.4);
  SFX.kill();
  state.shake = Math.max(state.shake, 2.2);

  // 连杀 + 击杀顿帧（爽感主要来自这两个）
  state.combo++;
  state.comboT = 2.6;
  state.comboBest = Math.max(state.comboBest, state.combo);
  state.hitStop = e.boss ? 0.22 : CFG.hitStop;
  const gems = Math.min(e.xp, 4);
  for (let i = 0; i < gems; i++) {
    state.pickups.push({
      kind: 'xp', x: e.x + rnd(-8, 8), y: e.y + rnd(-8, 8),
      vx: rnd(-70, 70), vy: rnd(-70, 70), value: e.xp > 4 ? 2 : 1,
      r: 6, magnet: false, t: rnd(0, TAU), dead: false,
      life: CFG.xp.life, maxLife: CFG.xp.life,
    });
  }
  for (let i = 0; i < e.mat; i++) {
    if (Math.random() < 0.85) {
      state.pickups.push({
        kind: 'mat', x: e.x + rnd(-8, 8), y: e.y + rnd(-8, 8),
        vx: rnd(-80, 80), vy: rnd(-80, 80), value: 1,
        r: 5, magnet: false, t: rnd(0, TAU), dead: false,
        life: CFG.xp.life * 1.6, maxLife: CFG.xp.life * 1.6,
      });
    }
  }

  // 分裂菌：死后裂成小怪
  if (e.onDeath === 'split' && e.splitInto) {
    const n = e.splitCount || 2;
    for (let i = 0; i < n; i++) {
      if (state.enemies.length >= CFG.spawn.maxEnemies + 10) break;
      const a = (i / n) * TAU + rnd(-0.3, 0.3);
      spawnEnemy(e.splitInto, e.x + Math.cos(a) * (e.r + 10), e.y + Math.sin(a) * (e.r + 10));
    }
    addText(e.x, e.y - e.r - 16, '分裂!', '#a0e86a', 14);
  }
}

function damagePlayer(amount, isCrit, src) {
  const p = player;
  if (state.god) return;
  if (p.invuln > 0 || state.phase !== 'playing') return;

  // 闪避：完全免伤
  if (p.stats.dodge > 0 && Math.random() < p.stats.dodge) {
    p.invuln = 0.25;
    addText(p.x, p.y - 30, '闪避', '#9fe8ff', 15);
    return;
  }

  let dmg = Math.max(1, amount - p.stats.armor);
  // 虚弱：受到的伤害增加
  if (p.debuffs && p.debuffs.weakT > 0) dmg *= (1 + p.debuffs.weak);

  // 护盾先吃伤害（注意：受击不刷新护盾保持时间，否则护盾就是无敌）
  if (p.shield > 0) {
    const absorbed = Math.min(p.shield, dmg);
    p.shield -= absorbed;
    dmg -= absorbed;
    addText(p.x + 16, p.y - 16, '-' + Math.round(absorbed) + ' 盾', '#8fd0ff', 13);
  }
  if (dmg <= 0.5) {
    p.invuln = 0.3;
    state.shake = Math.max(state.shake, 3);
    SFX.hit();
    return;
  }

  p.hp -= dmg;
  state.waveDmgTaken += dmg;
  p.invuln = CFG.player.iframes;
  state.shake = Math.max(state.shake, isCrit ? 13 : 9);
  addText(p.x, p.y - 30, (isCrit ? '暴击 -' : '-') + Math.round(dmg), '#ff5d6c', isCrit ? 20 : 16);
  burst(p.x, p.y, '#ff5d6c', isCrit ? 12 : 8, 180, 3);
  SFX.hurt();
  if (p.hp <= 0) {
    p.hp = 0;
    state.killer = { type: src || '', dmg: Math.round(dmg), crit: !!isCrit };
    startDying();
  }
}

// 死亡演出：慢放 + 炸开 + 红屏，然后进入战绩复盘
function startDying() {
  state.phase = 'dying';
  state.dyingT = 1.9;
  burst(player.x, player.y, '#ffd166', 42, 430, 5);
  burst(player.x, player.y, '#ff5d6c', 30, 300, 4);
  state.shake = 24;
  state.combo = 0;
  SFX.death();
  logEvent({
    type: 'death', killer: state.killer ? state.killer.type : '',
    wave: state.wave, charLevel: state.level, kills: state.kills,
    comboBest: state.comboBest, runTime: Math.round(state.runTime),
  });
}

function finishDying() {
  state.phase = 'dead';
  openDeathReview();
}

function addXp(v) {
  state.xp += v * (player.stats.xpGain || 1);
  while (state.xp >= state.xpNext) {
    state.xp -= state.xpNext;
    state.level++;
    state.xpNext = Math.round(4 + state.level * 2.6);
    state.pendingLevelUps++;
    state.lvFxNew = true;
  }
}

// ============ 16. 生成敌人 ============
function pickWeighted(list) {
  let total = 0;
  for (const it of list) total += it[1];
  let r = Math.random() * total;
  for (const it of list) { r -= it[1]; if (r <= 0) return it[0]; }
  return list[list.length - 1][0];
}

function spawnEnemy(forceType, atX, atY) {
  const lv = LEVELS[state.levelIndex];
  const type = forceType || pickWeighted(rosterFor(lv, state.wave));
  const def = ENEMIES[type];
  // 冲锋兽同屏最多 4 只，避免一波全是冲锋怪
  if (type === 'charger') {
    let n = 0;
    for (const e of state.enemies) if (!e.dead && e.type === 'charger') n++;
    if (n >= 4) return null;
  }
  const pad = 46;
  let x, y;
  if (atX != null) { x = atX; y = atY; }
  else {
    const side = rndInt(0, 3);
    if (side === 0) { x = rnd(20, W - 20); y = -pad; }
    else if (side === 1) { x = W + pad; y = rnd(20, H - 20); }
    else if (side === 2) { x = rnd(20, W - 20); y = H + pad; }
    else { x = -pad; y = rnd(20, H - 20); }
  }

  const hpScale = lv.hpMult * (1 + 0.11 * (state.wave - 1));
  const dmgScale = lv.dmgMult * (1 + 0.05 * (state.wave - 1));
  state.enemies.push({
    id: state.nextEnemyId++, type, kind: def.kind, shape: def.shape || 'blob',
    x, y, r: def.r,
    hp: def.hp * hpScale, maxHp: def.hp * hpScale,
    speed: def.speed * (1 + 0.012 * (state.wave - 1)) * lv.spdMult,
    dmg: def.dmg * dmgScale,
    xp: def.xp, mat: def.mat, color: def.color,
    crit: def.crit || 0, critMult: def.critMult || 2, boss: !!def.boss,
    flash: 0, fuse: 0, wob: rnd(0, TAU),
    shootCd: rnd(0.5, 1.8), keep: def.keep || 0, shootInterval: def.shootCd || 1.8,
    // 新怪的行为状态
    state: 0, stateT: rnd(0.4, 1.4), dashA: 0,
    shieldArc: def.shieldArc || 0, shieldReduce: def.shieldReduce || 0,
    onDeath: def.onDeath || null, splitInto: def.splitInto || null, splitCount: def.splitCount || 0,
    summonType: def.summonType || null, summonCount: def.summonCount || 0,
    summonCd: def.summonCd || 0, summonCd0: def.summonCd || 0,
    slam: def.boss ? 2.2 : 0,
    showT: 0, showMax: 0,
    dead: false,
  });
}

function updateSpawn(dt) {
  const lv = LEVELS[state.levelIndex];
  // 新怪登场的观察窗口：先别刷别的，让你看清它的攻击方式
  if (state.introHold > 0) {
    state.introHold -= dt;
    return;
  }
  state.spawnTimer -= dt;
  if (state.spawnTimer > 0) return;
  const waveScale = 1 + (state.wave - 1) * 0.26;
  const interval = Math.max(0.26, CFG.spawn.baseInterval / lv.spawnRate / waveScale);
  state.spawnTimer = interval * rnd(0.7, 1.3);
  if (state.enemies.length >= CFG.spawn.maxEnemies) return;
  spawnEnemy();
  if (state.wave >= 5 && Math.random() < 0.35) spawnEnemy();
}

// ============ 17. 敌人更新 ============
function def_interval(e) { return (e.summonCd0 || 3.6) * rnd(0.85, 1.2); }
function DEFBOSS() { return ENEMIES.boss; }

// BOSS 震地：一圈环形弹 + 地面冲击环，攻击方式一眼可读
function bossSlam(e) {
  const d = DEFBOSS();
  const n = d.slamCount || 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rnd(-0.05, 0.05);
    state.bullets.push({
      x: e.x + Math.cos(a) * (e.r + 6), y: e.y + Math.sin(a) * (e.r + 6),
      vx: Math.cos(a) * d.slamSpeed, vy: Math.sin(a) * d.slamSpeed,
      r: 5, dmg: d.slamDmg, pierce: 0, hits: [], life: 2.6,
      color: e.color, friendly: false, len: 0, kind: 'bullet', a, src: 'boss',
      crit: Math.random() < 0.15,
    });
  }
  if (!state.blasts) state.blasts = [];
  state.blasts.push({ x: e.x, y: e.y, r: 120, life: 0.4, max: 0.4 });
  state.shake = Math.max(state.shake, 6);
  SFX.boom();
  if (dist(e.x, e.y, player.x, player.y) < 120 + player.r) {
    applyDebuff('slow', 0.35, 1.6);
    if (ENEMIES.boss.onHit) applyDebuff('weak', 0.35, 3);
  }
}

function enemyShoot(e) {
  const def = ENEMIES[e.type];
  const p = player;
  const base = angTo(e.x, e.y, p.x, p.y);
  const n = def.burst || 1;
  for (let i = 0; i < n; i++) {
    const a = base + (n > 1 ? (i - (n - 1) / 2) * 0.2 : 0);
    state.bullets.push({
      x: e.x + Math.cos(a) * (e.r + 4), y: e.y + Math.sin(a) * (e.r + 4),
      vx: Math.cos(a) * (def.projSpeed || 280), vy: Math.sin(a) * (def.projSpeed || 280),
      r: 3.8, dmg: def.projDmg || 8, pierce: 0, hits: [], life: 2.8,
      color: e.color, friendly: false, len: 0, kind: 'bullet', a, src: e.type,
      crit: Math.random() < (def.crit || 0),
      debuff: def.onHit && (!def.onHit.chance || Math.random() < def.onHit.chance) ? def.onHit : null,
    });
  }
  SFX.shoot();
}

function explode(e) {
  const def = ENEMIES[e.type];
  const R = def.boomR || 82;
  if (!state.blasts) state.blasts = [];
  state.blasts.push({ x: e.x, y: e.y, r: R, life: 0.32, max: 0.32 });
  burst(e.x, e.y, '#ff7043', 24, 320, 4.6);
  state.shake = Math.max(state.shake, 8);
  SFX.boom();
  if (dist(e.x, e.y, player.x, player.y) < R + player.r) {
    enemyAttack(e, def.boomDmg || 26);
    if (def.onHit) {
      applyDebuff(def.onHit.type, def.onHit.amt, def.onHit.dur);
      addText(player.x, player.y - 44, debuffName(def.onHit.type), debuffColor(def.onHit.type), 13);
    }
  }
  // 展示中的自爆菌只演示爆炸，不死
  if (e.showT > 0) { e.fuse = 0; return; }
  killEnemy(e);
}

function updateEnemies(dt) {
  const p = player;
  for (const e of state.enemies) {
    if (e.dead) continue;
    if (e.showT > 0) {
      e.showT -= dt;
      if (e.showT <= 0) {
        addText(e.x, e.y - e.r - 18, '演示结束', '#8fb3d9', 13);
        e.dead = false;
      }
    }
    e.flash = Math.max(0, e.flash - dt);
    e.wob += dt * 6;
    const dx = p.x - e.x, dy = p.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d, uy = dy / d;

    if (e.kind === 'chase') {
      e.x += ux * e.speed * dt; e.y += uy * e.speed * dt;
    } else if (e.kind === 'ranged') {
      if (d > e.keep + 30) { e.x += ux * e.speed * dt; e.y += uy * e.speed * dt; }
      else if (d < e.keep - 60) { e.x -= ux * e.speed * 0.8 * dt; e.y -= uy * e.speed * 0.8 * dt; }
      else { e.x += -uy * e.speed * 0.45 * dt; e.y += ux * e.speed * 0.45 * dt; }
      e.shootCd -= dt;
      if (e.shootCd <= 0 && d < 740) {
        e.shootCd = e.shootInterval * rnd(0.85, 1.15);
        enemyShoot(e);
      }
    } else if (e.kind === 'bomber') {
      e.x += ux * e.speed * dt; e.y += uy * e.speed * dt;
      if (d < e.r + p.r + 14) {
        e.fuse += dt;
        if (e.fuse > 0.45) { explode(e); continue; }
      } else {
        e.fuse = Math.max(0, e.fuse - dt * 2);
      }
    } else if (e.kind === 'charger') {
      // 三段：接近 → 蓄力（停下、闪红光）→ 直线冲锋 → 硬直
      const def = ENEMIES.charger;
      if (e.state === 0) {
        e.x += ux * e.speed * dt; e.y += uy * e.speed * dt;
        if (d < 300) { e.state = 1; e.stateT = def.windup; e.dashA = angTo(e.x, e.y, p.x, p.y); }
      } else if (e.state === 1) {
        e.stateT -= dt;
        e.dashA += angDiff(angTo(e.x, e.y, p.x, p.y), e.dashA) * Math.min(1, dt * 3);
        if (e.stateT <= 0) { e.state = 2; e.stateT = def.dashTime; }
      } else if (e.state === 2) {
        e.stateT -= dt;
        e.x += Math.cos(e.dashA) * def.dashSpeed * dt;
        e.y += Math.sin(e.dashA) * def.dashSpeed * dt;
        if (Math.random() < 0.6) burst(e.x, e.y, '#ffb066', 1, 60, 2.4);
        if (e.stateT <= 0) { e.state = 3; e.stateT = def.recover; }
      } else {
        e.stateT -= dt;
        if (e.stateT <= 0) e.state = 0;
      }
    } else if (e.kind === 'boss') {
      // 慢慢逼近 + 定期震地：放一圈环形弹
      e.x += ux * e.speed * dt; e.y += uy * e.speed * dt;
      e.slam -= dt;
      if (e.slam <= 0) {
        e.slam = DEFBOSS().slamCd;
        bossSlam(e);
      }
    } else if (e.kind === 'summoner') {
      if (d > e.keep + 30) { e.x += ux * e.speed * dt; e.y += uy * e.speed * dt; }
      else if (d < e.keep - 80) { e.x -= ux * e.speed * 0.7 * dt; e.y -= uy * e.speed * 0.7 * dt; }
      e.summonCd -= dt;
      if (e.summonCd <= 0) {
        e.summonCd = def_interval(e);
        for (let k = 0; k < (e.summonCount || 1); k++) {
          if (state.enemies.length >= CFG.spawn.maxEnemies + 8) break;
          const a = rnd(0, TAU);
          spawnEnemy(e.summonType || 'grunt', e.x + Math.cos(a) * (e.r + 18), e.y + Math.sin(a) * (e.r + 18));
        }
        burst(e.x, e.y, e.color, 10, 150, 3);
        SFX.shoot();
      }
    }

    if (e.dmg > 0 && d < e.r + p.r) {
      enemyAttack(e, e.dmg);
      e.x -= ux * 24; e.y -= uy * 24;
    }

    // 光环类怪：待在附近就一直给你上状态（盾甲虫的减速圈）
    if (e.aura && d < e.aura.r + p.r) {
      applyDebuff(e.aura.type, e.aura.amt, 0.3);
    }
  }

  // 简单分离，避免完全重叠
  const es = state.enemies;
  for (let i = 0; i < es.length; i++) {
    const a = es[i]; if (a.dead) continue;
    for (let j = i + 1; j < es.length; j++) {
      const b = es[j]; if (b.dead) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const min = a.r + b.r;
      const d2 = dx * dx + dy * dy;
      if (d2 > 0.01 && d2 < min * min) {
        const d = Math.sqrt(d2);
        const push = (min - d) * 0.5;
        const nx = dx / d, ny = dy / d;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
      }
    }
  }
  state.enemies = es.filter(e => !e.dead);
}

// ============ 18. 子弹 / 拾取物 ============
function updateBullets(dt) {
  const p = player;
  for (const b of state.bullets) {
    if (b.dead) continue;
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.life -= dt;
    if (b.life <= 0 || b.x < -50 || b.x > W + 50 || b.y < -50 || b.y > H + 50) { b.dead = true; continue; }
    if (b.friendly) {
      for (const e of state.enemies) {
        if (e.dead) continue;
        if (b.hits.indexOf(e.id) >= 0) continue;
        const rr = e.r + b.r;
        if (dist2(b.x, b.y, e.x, e.y) < rr * rr) {
          b.hits.push(e.id);
          damageEnemy(e, b.dmg, b.vx / 900, b.vy / 900, 9);
          if (b.hits.length > b.pierce) { b.dead = true; break; }
        }
      }
    } else {
      const rr = p.r + b.r;
      if (dist2(b.x, b.y, p.x, p.y) < rr * rr) {
        b.dead = true;
        damagePlayer(b.dmg, b.crit, b.src);
        if (b.debuff) {
          applyDebuff(b.debuff.type, b.debuff.amt, b.debuff.dur);
          addText(p.x, p.y - 44, debuffName(b.debuff.type), debuffColor(b.debuff.type), 13);
        }
      }
    }
  }
  state.bullets = state.bullets.filter(b => !b.dead);
}

function updatePickups(dt) {
  const p = player;
  const pr = p.stats.pickup;
  for (const k of state.pickups) {
    if (k.dead) continue;
    k.t += dt;
    // 存活时间：不捡会消失（磁力吸过来的不算，快到了会闪）
    if (k.life != null) {
      k.life -= dt;
      if (k.life <= 0) {
        k.dead = true;
        burst(k.x, k.y, k.kind === 'xp' ? '#6ef3c5' : '#ffd166', 4, 70, 2);
        continue;
      }
    }
    if (!k.magnet && dist2(k.x, k.y, p.x, p.y) < pr * pr) k.magnet = true;
    if (k.magnet) {
      const a = angTo(k.x, k.y, p.x, p.y);
      const sp = 640;
      k.vx = lerp(k.vx, Math.cos(a) * sp, 0.28);
      k.vy = lerp(k.vy, Math.sin(a) * sp, 0.28);
    } else {
      k.vx *= 0.9; k.vy *= 0.9;
    }
    k.x += k.vx * dt; k.y += k.vy * dt;
    if (dist2(k.x, k.y, p.x, p.y) < (p.r + 13) * (p.r + 13)) {
      k.dead = true;
      if (k.kind === 'xp') addXp(k.value);
      else state.materials += k.value * (p.stats.matGain || 1);
      SFX.pickup();
    }
  }
  state.pickups = state.pickups.filter(k => !k.dead);
}

// ============ 18.5 天气与地形（给主角制造"走位不舒服"的东西） ============
const WEATHER = {
  clear: { id: 'clear', name: '晴天', color: '#ffe066', desc: '全场缓慢回血', regen: 1.2, hazard: null },
  snow: { id: 'snow', name: '暴风雪', color: '#9fe8ff', desc: '移动速度 -18%', moveMul: 0.82, hazard: 'ice' },
  storm: { id: 'storm', name: '雷雨', color: '#8fb3ff', desc: '随机落雷，移速 -8%', moveMul: 0.92, hazard: 'puddle' },
  lava: { id: 'lava', name: '熔岩', color: '#ff7a45', desc: '地面有岩浆，踩上去持续掉血', hazard: 'lava' },
  toxic: { id: 'toxic', name: '毒雾', color: '#9be36a', desc: '毒池会中毒并减速', hazard: 'toxic' },
};

const HAZARD_DEF = {
  lava: { r: 74, color: '#ff7a45', dmg: 9, slow: 0, poison: 0 },
  toxic: { r: 80, color: '#9be36a', dmg: 2, slow: 0.25, poison: 3.5 },
  ice: { r: 92, color: '#9fe8ff', dmg: 0, slow: 0.45, poison: 0 },
  puddle: { r: 70, color: '#8fb3ff', dmg: 0, slow: 0.3, poison: 0 },
};

function spawnWeather() {
  const ids = Object.keys(WEATHER);
  // 前期以晴天为主，后面越来越脏
  let id = 'clear';
  const r = Math.random();
  if (state.wave >= 4 && r < 0.75) id = pick(['lava', 'toxic', 'snow', 'storm']);
  else if (r < 0.35) id = 'clear';
  state.weather = WEATHER[id];
  state.hazards = [];

  const def = WEATHER[id].hazard ? HAZARD_DEF[WEATHER[id].hazard] : null;
  if (def) {
    const n = state.wave >= 7 ? 5 : 3;
    for (let i = 0; i < n; i++) {
      state.hazards.push({
        type: WEATHER[id].hazard,
        x: rnd(140, W - 140), y: rnd(140, H - 140),
        r: def.r * rnd(0.8, 1.2),
        seed: rnd(0, TAU),
        life: 999,
      });
    }
  }
  state.bolts = [];
  state.boltCd = 3.2;
  // 天气只写在 HUD 左上角，不再弹居中提示（会和"新怪登场"横幅打架）
}

function updateHazards(dt) {
  const p = player;
  // 雷雨：定期在主角附近落雷（先有预警圈）
  if (state.weather && state.weather.id === 'storm') {
    state.boltCd -= dt;
    if (state.boltCd <= 0) {
      state.boltCd = rnd(2.6, 4.2);
      const a = rnd(0, TAU), d = rnd(80, 260);
      state.bolts.push({
        x: clamp(p.x + Math.cos(a) * d, 60, W - 60),
        y: clamp(p.y + Math.sin(a) * d, 60, H - 60),
        t: 1.0, r: 78,
      });
    }
  }
  for (const b of state.bolts || []) {
    b.t -= dt;
    if (b.t <= 0 && !b.hit) {
      b.hit = true;
      state.blasts.push({ x: b.x, y: b.y, r: b.r, life: 0.35, max: 0.35 });
      burst(b.x, b.y, '#8fb3ff', 18, 300, 4);
      state.shake = Math.max(state.shake, 7);
      SFX.boom();
      if (dist(b.x, b.y, p.x, p.y) < b.r + p.r) {
        damagePlayer(14, false, 'storm');
        applyDebuff('slow', 0.3, 1.2);
      }
    }
  }
  state.bolts = (state.bolts || []).filter(b => b.t > -0.3);
}

// 站在地形里会怎样
function applyHazards(dt, p) {
  if (!state.hazards || !state.hazards.length) return;
  for (const h of state.hazards) {
    const def = HAZARD_DEF[h.type];
    if (!def) continue;
    if (dist(h.x, h.y, p.x, p.y) > h.r * 0.92) continue;
    if (def.dmg > 0) {
      h.tick = (h.tick || 0) + dt;
      if (h.tick > 0.5) {
        h.tick = 0;
        // 地形伤害不吃无敌帧，但也不会瞬间打死人
        p.hp -= def.dmg;
        addText(p.x + rnd(-6, 6), p.y - 28, '-' + def.dmg, def.color, 12);
        if (p.hp <= 0) {
          p.hp = 0;
          state.killer = { type: h.type, dmg: def.dmg, crit: false };
          startDying();
          return;
        }
      }
    }
    if (def.slow) applyDebuff('slow', def.slow, 0.35);
    if (def.poison) applyDebuff('poison', def.poison, 1.6);
  }
}

function drawHazards() {
  if (!state.hazards) return;
  for (const h of state.hazards) {
    const def = HAZARD_DEF[h.type];
    if (!def) continue;
    const pulse = 1 + Math.sin(state.time * 2 + h.seed) * 0.04;
    ctx.save();
    ctx.globalAlpha = 0.20;
    ctx.fillStyle = def.color;
    ctx.beginPath(); ctx.arc(h.x, h.y, h.r * pulse, 0, TAU); ctx.fill();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.arc(h.x, h.y, h.r * pulse, 0, TAU); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.35;
    ctx.beginPath(); ctx.arc(h.x, h.y, h.r * 0.55, 0, TAU); ctx.fill();
    ctx.restore();
  }
  // 落雷预警
  for (const b of state.bolts || []) {
    if (b.hit) continue;
    const k = clamp(b.t, 0, 1);
    ctx.save();
    ctx.globalAlpha = 0.25 + 0.5 * (1 - k);
    ctx.strokeStyle = '#8fb3ff';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (1.0 - k * 0.35), 0, TAU); ctx.stroke();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = '#8fb3ff';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
    ctx.restore();
  }
}

// ============ 18.6 特殊波：守卫 / 友军 ============
function updateMode(dt) {
  // —— 守卫战：雕像被靠近的怪啃 ——
  if (state.statue) {
    const s = state.statue;
    let dps = 0;
    for (const e of state.enemies) {
      if (e.dead || e.showT > 0) continue;
      if (dist(e.x, e.y, s.x, s.y) < s.r + e.r + 22) {
        dps += e.boss ? 40 : 12;
      }
    }
    if (dps > 0) {
      s.hp -= dps * dt;
      s.hit = 0.12;
      if (Math.random() < 0.4) burst(s.x + rnd(-10, 10), s.y + rnd(-10, 10), '#ffd166', 2, 80, 2);
    }
    s.hit = Math.max(0, s.hit - dt);
    if (s.hp <= 0) {
      s.hp = 0;
      state.statue = null;
      damagePlayer(player.stats.maxHp * 0.25, false, 'statue');
      addText(W / 2, H / 2 - 40, '雕像被摧毁！', '#ff5d6c', 20);
      state.shake = Math.max(state.shake, 14);
      SFX.boom();
    }
  }

  // —— 友军：跟着你打 ——
  if (state.ally) {
    const a = state.ally;
    const targetX = player.x + Math.cos(state.time * 1.2) * 46;
    const targetY = player.y + Math.sin(state.time * 1.2) * 46;
    a.x = lerp(a.x, targetX, Math.min(1, dt * 4));
    a.y = lerp(a.y, targetY, Math.min(1, dt * 4));
    a.cd -= dt;
    if (a.cd <= 0) {
      const tgt = nearestEnemy(a.x, a.y, 520);
      if (tgt) {
        a.cd = 0.45;
        const ang = angTo(a.x, a.y, tgt.x, tgt.y);
        state.bullets.push({
          x: a.x + Math.cos(ang) * 16, y: a.y + Math.sin(ang) * 16,
          vx: Math.cos(ang) * 760, vy: Math.sin(ang) * 760,
          r: 4, dmg: 14 * (player.stats.damage || 1), pierce: 0, hits: [],
          life: 0.8, color: '#6ef3c5', friendly: true, len: 0, kind: 'bullet', a: ang,
        });
        SFX.shoot();
      }
    }
  }
}

function drawModeObjects() {
  // 雕像
  if (state.statue) {
    const s = state.statue;
    ctx.save();
    ctx.translate(s.x, s.y);
    const pulse = 0.5 + 0.5 * Math.abs(Math.sin(state.time * 2));
    ctx.globalAlpha = 0.2 + 0.15 * pulse;
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(0, 0, s.r + 18, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    const g = ctx.createRadialGradient(-6, -8, 3, 0, 0, s.r);
    g.addColorStop(0, '#fff2c4');
    g.addColorStop(1, s.hit > 0 ? '#ff8a8a' : '#c99a3c');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(0, 0, s.r * 0.8, s.r, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(90,60,20,0.9)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    // 眼睛
    ctx.fillStyle = '#3a2508';
    ctx.beginPath(); ctx.arc(-7, -6, 3, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(7, -6, 3, 0, TAU); ctx.fill();
    // 血条
    const bw = 76, bh = 6;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    rr(-bw / 2, -s.r - 18, bw, bh, 3); ctx.fill();
    ctx.fillStyle = '#ffd166';
    rr(-bw / 2, -s.r - 18, Math.max(2, bw * clamp(s.hp / s.maxHp, 0, 1)), bh, 3); ctx.fill();
    ctx.restore();
    txt('守卫目标', s.x, s.y - s.r - 30, 11, 700, 'rgba(255,209,102,0.9)', 'center');
  }

  // 友军
  if (state.ally) {
    const a = state.ally;
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.fillStyle = '#6ef3c5';
    ctx.beginPath(); ctx.arc(0, 0, a.r, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(6,40,30,0.9)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#0b2a22';
    ctx.beginPath(); ctx.arc(-4, -3, 2.2, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(4, -3, 2.2, 0, TAU); ctx.fill();
    ctx.restore();
    txt('友军', a.x, a.y - a.r - 12, 10, 700, 'rgba(110,243,197,0.85)', 'center');
  }
}

// ============ 19. 玩家更新 ============
// 负面状态：much 只是强度，dur 是持续秒数，同一类型取更强的那个
function applyDebuff(type, amount, dur) {
  const p = player;
  if (!p || !p.debuffs) return;
  const key = type === 'slow' ? 'slow' : type === 'poison' ? 'poison' : 'weak';
  const tKey = key + 'T';
  p.debuffs[key] = Math.max(p.debuffs[key] * (p.debuffs[tKey] > 0 ? 1 : 0), amount);
  p.debuffs[tKey] = Math.max(p.debuffs[tKey], dur);
  if (type === 'poison') p.debuffs.poison = Math.max(p.debuffs.poison, amount);
}

function tickDebuffs(dt, p) {
  const d = p.debuffs;
  if (!d) return;
  for (const k of ['slow', 'poison', 'weak']) {
    if (d[k + 'T'] > 0) {
      d[k + 'T'] -= dt;
      if (d[k + 'T'] <= 0) { d[k] = 0; }
    }
  }
  // 中毒：按秒掉血，不吃护甲不吃无敌帧
  if (d.poisonT > 0 && d.poison > 0) {
    p.hp -= d.poison * dt;
    d.poisonAcc = (d.poisonAcc || 0) + dt;
    if (d.poisonAcc > 0.7) {
      d.poisonAcc = 0;
      addText(p.x + rnd(-8, 8), p.y - 26, '中毒', '#9be36a', 12);
      burst(p.x, p.y, '#9be36a', 2, 60, 2);
    }
    if (p.hp <= 0) {
      p.hp = 0;
      state.killer = { type: 'poison', dmg: 0, crit: false };
      startDying();
    }
  }
}

function tryDash() {
  const p = player;
  if (!p || state.phase !== 'playing' || p.dashCd > 0) return;
  p.dashT = CFG.player.dashTime;
  p.dashCd = CFG.player.dashCd;
  p.dashDir = { x: p.lastMove.x, y: p.lastMove.y };
  p.invuln = Math.max(p.invuln, CFG.player.dashTime + 0.1);
  SFX.pickup();
}

// 移动速度的总倍率：负面减速 + 天气影响
function moveMul(p) {
  let m = 1;
  if (p.debuffs && p.debuffs.slowT > 0) m *= (1 - clamp(p.debuffs.slow, 0, 0.75));
  if (state.weather && state.weather.moveMul) m *= state.weather.moveMul;
  return m;
}

function updatePlayer(dt) {
  const p = player;

  p.dashCd = Math.max(0, p.dashCd - dt);
  p.invuln = Math.max(0, p.invuln - dt);

  // —— 鼠标跟随：光标就是主角目标点（跟手优先）——
  if (INPUT.scheme === 'mouse' && !INPUT.isTouch && mouse.x > -500) {
    const tx = clamp(mouse.x, p.r + 8, W - p.r - 8);
    const ty = clamp(mouse.y, p.r + 8, H - p.r - 8);
    const k = 1 - Math.exp(-dt * (CFG.mouse.follow || 30));
    let dx = (tx - p.x) * k;
    let dy = (ty - p.y) * k;
    // speedMul = 0 表示不限制速度，完全贴手（默认）
    const mul = CFG.mouse.speedMul || 0;
    if (mul > 0) {
      const maxStep = p.stats.speed * mul * moveMul(p) * dt;
      const stepLen = Math.hypot(dx, dy);
      if (stepLen > maxStep && stepLen > 0.0001) {
        dx = dx / stepLen * maxStep;
        dy = dy / stepLen * maxStep;
      }
    }
    p.x = clamp(p.x + dx, p.r + 8, W - p.r - 8);
    p.y = clamp(p.y + dy, p.r + 8, H - p.r - 8);
    const stepLen2 = Math.hypot(dx, dy);
    if (stepLen2 > 0.01) {
      p.lastMove.x = dx / stepLen2; p.lastMove.y = dy / stepLen2;
      p.face = Math.atan2(dy, dx);
    }
    finishPlayerTick(dt, p);
    return;
  }

  // 键盘：所有操作方式下都保留，作为兜底
  let mx = 0, my = 0;
  if (keys['KeyA'] || keys['ArrowLeft']) mx -= 1;
  if (keys['KeyD'] || keys['ArrowRight']) mx += 1;
  if (keys['KeyW'] || keys['ArrowUp']) my -= 1;
  if (keys['KeyS'] || keys['ArrowDown']) my += 1;

  // —— 触屏摇杆 / 陀螺仪（有输入时覆盖键盘）——
  if (INPUT.scheme === 'touch' && INPUT.joy.active) {
    mx = INPUT.joy.vx; my = INPUT.joy.vy;
  } else if (INPUT.scheme === 'gyro' && INPUT.gyro.on) {
    const gx = INPUT.gyro.x, gy = INPUT.gyro.y;
    if (Math.hypot(gx, gy) > 0.16) { mx = gx; my = gy; }
  }

  const pad = padState();
  if (pad) {
    const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
    if (Math.hypot(ax, ay) > 0.22) { mx = ax; my = ay; }
    // 十字键也能走
    if (pad.buttons[12] && pad.buttons[12].pressed) my -= 1;
    if (pad.buttons[13] && pad.buttons[13].pressed) my += 1;
    if (pad.buttons[14] && pad.buttons[14].pressed) mx -= 1;
    if (pad.buttons[15] && pad.buttons[15].pressed) mx += 1;
    const rx = pad.axes[2] || 0, ry = pad.axes[3] || 0;
    p.stickAim = (Math.hypot(rx, ry) > 0.4) ? Math.atan2(ry, rx) : null;
  } else {
    p.stickAim = null;
  }

  let len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; len = 1; }
  if (len > 0.15) { p.lastMove.x = mx; p.lastMove.y = my; p.face = Math.atan2(my, mx); }

  let speed = p.stats.speed * moveMul(p);
  if (p.dashT > 0) {
    p.dashT -= dt;
    speed = p.stats.speed * CFG.player.dashMul;
    mx = p.dashDir.x; my = p.dashDir.y;
    if (Math.random() < 0.8) burst(p.x, p.y, '#9fe8ff', 1, 40, 3);
  }
  p.x = clamp(p.x + mx * speed * dt, p.r + 8, W - p.r - 8);
  p.y = clamp(p.y + my * speed * dt, p.r + 8, H - p.r - 8);

  finishPlayerTick(dt, p);
}

// 两种移动分支共用的收尾：冲刺计时、回血、护盾衰减
function finishPlayerTick(dt, p) {
  if (p.dashT > 0) {
    p.dashT -= dt;
    if (Math.random() < 0.8) burst(p.x, p.y, '#9fe8ff', 1, 40, 3);
  }
  tickDebuffs(dt, p);
  applyHazards(dt, p);

  let regen = p.stats.regen;
  if (state.weather && state.weather.regen) regen += state.weather.regen;
  if (regen > 0) p.hp = Math.min(p.stats.maxHp, p.hp + regen * dt);

  // 护盾：保持时间过后开始衰减 —— 这就是"给盾加个时间"
  if (p.shield > 0) {
    if (p.shieldHold > 0) p.shieldHold -= dt;
    else p.shield = Math.max(0, p.shield - CFG.shield.decay * dt);
  }
}

// ============ 20. 波次流程 ============
function startWave() {
  state.phase = 'playing';
  state.waveTime = 0;
  state.waveDuration = CFG.wave.base + (state.wave - 1) * CFG.wave.perWave;
  state.spawnTimer = 0.5;
  state.waveKills = 0;
  state.waveDmgTaken = 0;
  state.lastEscaped = 0;
  state.enemies.length = 0;
  state.bullets.length = 0;
  state.pickups.length = 0;
  state.slashes = [];
  state.blasts = [];
  player.hp = Math.min(player.stats.maxHp, player.hp + player.stats.maxHp * CFG.waveHeal);
  player.shield = player.stats.shieldMax;
  player.shieldHold = CFG.shield.hold;
  player.x = W / 2; player.y = H / 2;
  player.invuln = 1.0;
  // 每波换天气 + 铺地形
  spawnWeather();

  // 特殊波：第 4 / 8 波来点不一样的
  state.mode = null;
  state.statue = null;
  state.ally = null;
  if (state.wave === 4 || state.wave === 8) {
    const pickMode = state.wave === 4 ? (Math.random() < 0.5 ? 'guard' : 'ally')
      : (Math.random() < 0.5 ? 'guard' : 'ally');
    if (pickMode === 'guard') {
      const hp = 260 * (1 + state.levelIndex * 0.7) * (1 + (state.wave - 4) * 0.25);
      state.statue = { x: W / 2, y: H / 2, r: 34, hp, maxHp: hp, hit: 0 };
      // 别让主角和雕像叠在中心
      player.x = W / 2; player.y = H / 2 + 165;
      state.mode = { id: 'guard', name: '守卫战', color: '#ffd166' };
      state.banner = {
        t: 3.0, max: 3.0, title: '特 殊 波', name: '守卫战',
        color: '#ffd166',
        tip: '中央的土豆雕像不能被怪啃掉：靠过去的怪会持续掉它的血',
      };
    } else {
      state.ally = { x: player.x - 40, y: player.y, r: 15, cd: 0, hp: 1 };
      state.mode = { id: 'ally', name: '友军支援', color: '#6ef3c5' };
      state.banner = {
        t: 3.0, max: 3.0, title: '特 殊 波', name: '友军支援',
        color: '#6ef3c5',
        tip: '来了个帮手，它会自动开火帮你清怪',
      };
    }
    logEvent({ type: 'special-wave', mode: state.mode.id, wave: state.wave });
  }

  // 本波新登场的怪物 → 只放 1 只，暂停刷怪让你先看清它怎么打
  const lvl = LEVELS[state.levelIndex];
  const fresh = lvl.intro.filter(it => it.wave === state.wave);
  state.introHold = 0;
  if (fresh.length) {
    const first = fresh[0];
    state.banner = {
      t: 2.6, max: 2.6,
      title: '新 怪 登 场　·　先看它怎么打',
      name: ENEMIES[first.type].name,
      color: ENEMIES[first.type].color,
      tip: enemyTip(first.type),
      key: state.levelIndex + '-' + state.wave,
    };
    spawnEnemy(first.type);
    state.introHold = CFG.introHold;
    // 展示中的怪不会被打死：先让你看清它怎么出手
    const last = state.enemies[state.enemies.length - 1];
    if (last) { last.showT = CFG.introHold + 1.4; last.showMax = last.showT; }
    logEvent({ type: 'enemy-intro', enemy: first.type, wave: state.wave });
  }

  // 第 10 波放 BOSS：先弹横幅 + 停刷 2 秒
  if (state.wave >= CFG.wavesPerLevel) {
    state.banner = {
      t: 2.8, max: 2.8, title: '本 关 BOSS',
      name: '土豆王', color: '#ff5d6c',
      tip: '会震地放一圈环形弹：贴脸躲不开，看到它抬起就往外拉',
    };
    spawnEnemy('boss');
    state.introHold = 1.8;
  }
  SFX.wave();
}

// 新怪的"一句话攻略"，用来降低初见挫败感
function enemyTip(type) {
  const T = {
    runner: '跑得比你快，别直线跑——绕圈甩它',
    shooter: '停在远处丢弹，看到它抬手就侧移；先清它',
    brute: '血厚、会暴击，别贴脸站桩',
    bomber: '贴到你会自爆；看到身上冒红圈就跑开',
    mage: '三连扇形弹，横向走位轻松躲',
    charger: '停住 → 地面拉出虚线 → 直线冲锋；横向一步就能闪过',
    splitter: '打碎会裂成两只小跳跳鼠，别在它堆里停',
    shielder: '正面有蓝色护盾，减伤 70%；绕到背后打',
    summoner: '站在远处不断孵小怪，优先点掉',
    grunt: '基础杂兵，慢慢磨',
    boss: '会暴击、血很厚；血条在屏幕上方',
  };
  return T[type] || '';
}

// 一波结束：活着的怪「撤退」，不掉任何东西。
// 这是关键设计——想拿经验和钱，就必须真的打死它们，光躲是没收益的。
function endWave() {
  // 升级卡还开着就自动收掉（拿推荐），别卡在波次切换
  if (state.lvPick) chooseInline(state.lvPick.recIdx || 0);
  state.phase = 'waveclear';
  state.waveClearT = CFG.waveEnd.fleeTime + 0.7;

  let escaped = 0;
  for (const e of state.enemies) {
    if (e.dead) continue;
    e.fleeing = true;
    e.fleeT = CFG.waveEnd.fleeTime;
    escaped++;
  }
  state.lastEscaped = escaped;

  state.bullets.length = 0;
  for (const k of state.pickups) k.magnet = true;

  // 结算只看你打死了多少
  const gain = (8 + Math.round(state.waveKills * CFG.waveEnd.killMat)) * (player.stats.matGain || 1);
  state.materials += gain;
  addText(W / 2, H / 2 - 60, '本波击杀 ' + state.waveKills +
    (escaped ? '　逃跑 ' + escaped : '') + '　获得 ◆' + Math.round(gain),
    state.waveKills > 0 ? '#ffd166' : '#ff8a8a', 18);
  SFX.wave();
}

function updateWaveClear(dt) {
  state.waveClearT -= dt;
  // 逃跑的怪往外跑并淡出，不给任何掉落
  for (const e of state.enemies) {
    if (!e.fleeing) continue;
    const a = angTo(player.x, player.y, e.x, e.y);
    e.x += Math.cos(a) * 300 * dt;
    e.y += Math.sin(a) * 300 * dt;
    e.fleeT -= dt;
    if (e.fleeT <= 0) { e.dead = true; }
  }
  state.enemies = state.enemies.filter(e => !e.dead);
  updatePickups(dt);
  if (state.waveClearT <= 0) finishWaveClear();
}

function finishWaveClear() {
  state.review = {
    levelIndex: state.levelIndex,
    wave: state.wave,
    kills: state.waveKills,
    escaped: state.lastEscaped || 0,
    dmgTaken: Math.round(state.waveDmgTaken),
    hpPct: Math.round(clamp(player.hp / player.stats.maxHp, 0, 1) * 100),
    weapons: player.weapons.length,
    slots: player.slots,
    level: state.level,
    lastWave: state.wave >= CFG.wavesPerLevel,
    rating: 0,
    tags: {},
    text: '',
    submitted: false,
  };
  if (CFG.reviewEveryWave) openReview();
  else continueFromReview();
}

function openReview() {
  state.phase = 'review';
  state.hoverCard = -1;
  state.sel = 0;
  showFeedbackInput();
}

function continueFromReview() {
  hideFeedbackInput();
  submitReview();
  const rv = state.review;
  state.review = null;
  if (!rv) return;

  if (rv.lastWave) {
    state.lastLevelResult = { level: state.levelIndex + 1, kills: state.kills };
    logEvent({ type: 'level-clear', level: state.levelIndex + 1, level_: state.level, kills: state.kills });
    if (state.pendingLevelUps > 0) { state.resumeTo = 'levelclear'; openLevelUp(); }
    else onLevelClear();
    return;
  }
  state.wave++;
  if (state.pendingLevelUps > 0) { state.resumeTo = 'shop'; openLevelUp(); }
  else openShop();
}

function startLevel(idx) {
  state.levelIndex = idx;
  state.wave = 1;
  state.review = null;
  state.waveKills = 0;
  state.waveDmgTaken = 0;
  state.pendingLevelUps = 0;
  state.resumeTo = null;
  state.banner = null;

  if (!CFG.carryOverBetweenLevels) {
    // 每关重置等级/武器，但发一份「遗产」当起跑资源
    state.level = 1;
    state.xp = 0;
    state.xpNext = 5;
    player = makePlayer();

    const lg = CFG.legacy[Math.min(idx, CFG.legacy.length - 1)] || CFG.legacy[0];
    player.slots = 3 + (lg.slots || 0);
    giveWeapon('knife');
    giveWeapon('pistol');
    state.materials = lg.materials || 0;
    state.legacyPicks = lg.picks || 0;
  } else {
    player.x = W / 2;
    player.y = H / 2;
    player.invuln = 1;
    state.legacyPicks = 0;
  }
  logEvent({
    type: 'level-start', level: idx + 1, slots: player.slots,
    materials: Math.round(state.materials), charLevel: state.level,
    legacyPicks: state.legacyPicks,
  });

  // 遗产 = 开局白送的强化次数，先选完再进商店
  if (state.legacyPicks > 0) {
    state.pendingLevelUps = state.legacyPicks;
    state.legacyPicks = 0;
    state.legacyMode = true;
    state.resumeTo = 'shop';
    openLevelUp();
  } else {
    openShop();
  }
}

function nextLevel() {
  const idx = state.levelIndex + 1;
  if (idx >= LEVELS.length) {
    logEvent({ type: 'run-win', kills: state.kills, level_: state.level });
    PROGRESS.clear(state.levelIndex);
    state.phase = 'win';
    return;
  }
  startLevel(idx);
}

// 过关：解锁下一关 + 记录最佳
function onLevelClear() {
  const i = state.levelIndex;
  PROGRESS.clear(i);
  PROGRESS.record(i, { wave: CFG.wavesPerLevel, level: state.level, kills: state.kills });
  state.phase = 'levelclear';
}

// ============ 21. 升级三选一 ============
function rollUpgrades(n) {
  const pool = UPGRADES.filter(u => {
    if (u.id === 'u_weapon') {
      return player.weapons.length < player.slots ||
        player.weapons.some(w => (w.lv || 1) < CFG.maxWeaponLv);
    }
    if (u.id === 'u_slot') return player.slots < CFG.maxWeapons;
    return true;
  }).slice();
  const out = [];
  while (out.length < n && pool.length) out.push(pool.splice((Math.random() * pool.length) | 0, 1)[0]);
  return out;
}
// 给每个升级打个分，用来做"推荐"
function scoreUpgrade(u) {
  const p = player;
  const hpPct = p.hp / p.stats.maxHp;
  const missingWeapons = p.slots - p.weapons.length;
  const lowDmg = p.stats.damage < 1.6;
  let s = 10;
  switch (u.id) {
    case 'u_dmg': s += lowDmg ? 8 : 4; break;
    case 'u_atk': s += 5; break;
    case 'u_hp': s += hpPct < 0.55 ? 9 : 3; break;
    case 'u_heal': s += hpPct < 0.45 ? 12 : 0; break;
    case 'u_weapon': s += missingWeapons > 0 ? 11 : 5; break;
    case 'u_slot': s += missingWeapons === 0 && p.slots < 6 ? 10 : 2; break;
    case 'u_regen': s += hpPct < 0.6 ? 6 : 3; break;
    case 'u_armor': s += 4; break;
    case 'u_crit': s += 3; break;
    case 'u_critdmg': s += 2; break;
    case 'u_lifesteal': s += p.stats.lifesteal < 0.05 ? 5 : 1; break;
    case 'u_dodge': s += 3; break;
    case 'u_shield': s += 4; break;
    case 'u_spd': s += 3; break;
    case 'u_pick': s += 2; break;
    case 'u_luck': s += 2; break;
    case 'u_xp': s += 3; break;
    case 'u_mat': s += 3; break;
  }
  return s;
}

// ============ 21. 升级：战斗内非阻塞三选一 ============
// 混战里不暂停、只把时间放慢，让"手可以慢一点、脑子还在跑"
function startInlinePick() {
  if (state.pendingLevelUps <= 0) return;
  const offer = rollUpgrades(3);
  let best = 0, bestScore = -1;
  offer.forEach((u, i) => {
    const s = scoreUpgrade(u);
    u._score = s;
    if (s > bestScore) { bestScore = s; best = i; }
  });
  state.lvPick = {
    offer,
    t: CFG.levelupAutoPick,
    max: CFG.levelupAutoPick,
    recIdx: best,
    sel: best,
  };
  state.sel = best;
  SFX.levelup();
}

function chooseInline(i) {
  const p = state.lvPick;
  if (!p) return;
  const up = p.offer[i];
  if (!up) return;
  up.apply(player);
  player.hp = Math.min(player.hp, player.stats.maxHp);
  logEvent({ type: 'upgrade-pick', id: up.id, charLevel: state.level, inline: true });
  state.pendingLevelUps = Math.max(0, state.pendingLevelUps - 1);
  state.lvPick = null;
  state.lvPicked = (state.lvPicked || 0) + 1;
  state.hitStop = Math.max(state.hitStop, 0.05);
  burst(player.x, player.y, '#ffe066', 10, 160, 3);
  SFX.buy();
}

function pickCardRects() {
  const n = 3, w = 268, gap = 16, h = 96;
  const total = n * w + (n - 1) * gap;
  const x0 = (W - total) / 2;
  const y = H - 226;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (w + gap), y, w, h }));
}

function drawInlinePick() {
  const p = state.lvPick;
  if (!p) return;
  const rects = pickCardRects();

  // 顶部一条细提示
  ctx.save();
  ctx.globalAlpha = 0.92;
  ctx.fillStyle = 'rgba(6,10,18,0.86)';
  rr(W / 2 - 210, 86, 420, 30, 15); ctx.fill();
  ctx.strokeStyle = 'rgba(255,209,102,0.6)';
  ctx.lineWidth = 1.4;
  rr(W / 2 - 210, 86, 420, 30, 15); ctx.stroke();
  ctx.restore();
  txt('升级！选一个　1 / 2 / 3　·　' + Math.max(1, Math.ceil(p.t)) + 's 后自动选推荐',
    W / 2, 101, 12.5, 700, '#ffe066', 'center');

  // 倒计时小环（放在提示条右端，别压住角色）
  const k = clamp(p.t / (p.max || 5), 0, 1);
  const cx = W / 2 + 196, cy = 101, rr2 = 9;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(cx, cy, rr2, 0, TAU); ctx.stroke();
  ctx.strokeStyle = k > 0.35 ? '#ffd166' : '#ff8a8a';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(cx, cy, rr2, -Math.PI / 2, -Math.PI / 2 + TAU * k); ctx.stroke();
  ctx.restore();

  p.offer.forEach((it, i) => {
    const r = rects[i];
    const rec = i === p.recIdx;
    const hov = inRect(r, mouse.x, mouse.y) || (PAD.connected && (state.sel || 0) === i);
    ctx.save();
    ctx.fillStyle = hov ? 'rgba(255,209,102,0.20)' : 'rgba(255,209,102,0.07)';
    rr(r.x, r.y, r.w, r.h, 12); ctx.fill();
    ctx.lineWidth = rec ? 2.4 : (hov ? 2 : 1.2);
    ctx.strokeStyle = rec ? '#ffd166' : (hov ? 'rgba(255,209,102,0.8)' : 'rgba(255,209,102,0.3)');
    rr(r.x, r.y, r.w, r.h, 12); ctx.stroke();
    if (rec) {
      ctx.fillStyle = '#ffd166';
      rr(r.x + r.w - 58, r.y - 6, 52, 17, 6); ctx.fill();
      txt('★推荐', r.x + r.w - 32, r.y + 2.5, 9.5, 800, '#06121c', 'center');
    }
    // 图标 + 名字 + 描述
    txt(it.icon || '★', r.x + 26, r.y + 30, 22, 700, it.color || '#ffd166', 'center');
    txt(it.name, r.x + 50, r.y + 28, 15, 800, '#eaf4ff');
    setFont(11.5, 400);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(198,216,236,0.85)';
    wrapText(typeof it.desc === 'function' ? it.desc(1) : it.desc, r.x + 50, r.y + 54, r.w - 66, 15);
    txt('[' + (i + 1) + ']', r.x + 10, r.y + r.h - 12, 10, 700, 'rgba(255,209,102,0.6)');
    ctx.restore();
  });

  // 倒计时条（细线，贴卡片上沿，别压在角色身上）
  const bw = 300, bx = W / 2 - bw / 2, by = H - 232;
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  rr(bx, by, bw, 3, 1.5); ctx.fill();
  ctx.fillStyle = p.t / p.max > 0.35 ? '#ffd166' : '#ff8a8a';
  rr(bx, by, Math.max(2, bw * clamp(p.t / p.max, 0, 1)), 3, 1.5); ctx.fill();
  ctx.restore();
}

function openLevelUp() {
  if (state.pendingLevelUps <= 0) { resumeAfterOverlay(); return; }
  state.phase = 'levelup';
  state.offer = rollUpgrades(3);
  state.hoverCard = -1;
  state.sel = 0;
  // 推荐 + 5 秒倒计时（不选就自动拿推荐）
  let best = 0, bestScore = -1;
  state.offer.forEach((u, i) => {
    const s = scoreUpgrade(u);
    u._score = s;
    if (s > bestScore) { bestScore = s; best = i; }
  });
  state.recIdx = best;
  state.lvT = CFG.levelupAutoPick;
  state.lvTMax = CFG.levelupAutoPick;
  state.lvTotal = state.pendingLevelUps + (state.lvPicked || 0);
}
function chooseUpgrade(i) {
  const up = state.offer[i];
  if (!up) return;
  up.apply(player);
  player.hp = Math.min(player.hp, player.stats.maxHp);
  SFX.levelup();
  burst(player.x, player.y, '#ffe066', 14, 200, 3);
  logEvent({ type: 'upgrade-pick', id: up.id, charLevel: state.level, legacy: !!state.legacyMode });
  state.lvPicked = (state.lvPicked || 0) + 1;
  state.pendingLevelUps = Math.max(0, state.pendingLevelUps - 1);
  if (state.pendingLevelUps > 0) openLevelUp();
  else resumeAfterOverlay();
}
function resumeAfterOverlay() {
  const to = state.resumeTo;
  state.resumeTo = null;
  state.legacyMode = false;
  if (to === 'shop') openShop();
  else if (to === 'levelclear') state.phase = 'levelclear';
  else state.phase = 'playing';
}

// ============ 22. 随机商店 ============
function shopCandidates() {
  return SHOP_POOL.filter(it => {
    if (it.kind === 'weapon') {
      const own = player.weapons.find(w => w.key === it.wk);
      if (own && (own.lv || 1) < CFG.maxWeaponLv) return true;  // 能合成就一直有卖
      return player.weapons.length < player.slots;
    }
    if (it.id === 's_slot') return player.slots < CFG.maxWeapons;
    return true;
  });
}

// 这件商品现在能不能买（同名武器满级且没槽位时不能买）
function canBuy(it) {
  if (!it) return false;
  if (it.kind === 'weapon') {
    const own = player.weapons.find(w => w.key === it.wk);
    if (own && (own.lv || 1) < CFG.maxWeaponLv) return true;
    return player.weapons.length < player.slots;
  }
  if (it.id === 's_slot') return player.slots < CFG.maxWeapons;
  return true;
}
function makeShopItem(def) {
  const rar = rollRarity(player.stats.luck);
  const base = def.id === 's_slot' ? CFG.slotCost : def.cost;
  const cost = Math.round(base * rar.price * (1 + 0.06 * (state.wave - 1) + 0.12 * state.levelIndex));
  const own = def.wk ? player.weapons.find(w => w.key === def.wk) : null;
  return Object.assign({}, def, {
    cost, sold: false, rarity: rar, power: rar.power,
    ownedLv: own ? (own.lv || 1) : 0,
  });
}

function rollShop(n) {
  const pool = shopCandidates().slice();
  const out = [];
  while (out.length < n && pool.length) {
    const def = pool.splice((Math.random() * pool.length) | 0, 1)[0];
    out.push(makeShopItem(def));
  }
  // 保底：只要能买武器，商店里至少给一件 —— 不然玩家永远攒不出 build
  const hasWeapon = out.some(i => i.kind === 'weapon');
  if (!hasWeapon && out.length) {
    const wp = shopCandidates().filter(i => i.kind === 'weapon');
    if (wp.length) out[out.length - 1] = makeShopItem(pick(wp));
  }
  return out;
}
function openShop() {
  state.phase = 'shop';
  state.shop.rerolls = 0;
  state.shop.items = rollShop(4);
  state.shop.history = [];       // 可撤销的购买记录
  state.hoverCard = -1;
  state.sel = 0;
}

// 买之前拍一张快照，撤销时整张还原（数值/武器/槽位一起回去）
function snapPlayer() {
  return {
    stats: JSON.parse(JSON.stringify(player.stats)),
    weapons: player.weapons.map(w => Object.assign({}, w)),
    slots: player.slots,
    hp: player.hp,
    shield: player.shield,
  };
}
function restorePlayer(s) {
  player.stats = s.stats;
  player.weapons = s.weapons;
  player.slots = s.slots;
  player.hp = Math.min(s.hp, player.stats.maxHp);
  player.shield = s.shield || 0;
}

function buyItem(i) {
  const it = state.shop.items[i];
  if (!it || it.sold) return;
  if (!canBuy(it)) { SFX.deny(); return; }
  if (state.materials < it.cost) { SFX.deny(); return; }
  const snap = snapPlayer();
  const cost = it.cost;
  state.materials -= it.cost;
  it.apply(player, it.power || 1);
  it.sold = true;
  player.hp = Math.min(player.hp, player.stats.maxHp);
  state.shop.history.push({ index: i, cost, snap, name: it.name });
  SFX.buy();
  logEvent({ type: 'buy', item: it.id, rarity: it.rarity ? it.rarity.id : '', cost: it.cost, ownedLv: it.ownedLv || 0 });
}

// 撤销上一次购买：退钱 + 还原角色 + 商品回到货架
function undoPurchase() {
  const h = state.shop.history;
  if (!h || !h.length) { SFX.deny(); addText(W / 2, 250, '没有可撤销的购买', '#ff9f68', 15); return; }
  const last = h.pop();
  restorePlayer(last.snap);
  state.materials += last.cost;
  const it = state.shop.items[last.index];
  if (it) it.sold = false;
  SFX.pickup();
  addText(W / 2, 250, '已取消「' + last.name + '」　退回 ◆' + last.cost, '#6ef3c5', 16);
  logEvent({ type: 'buy-undo', item: last.name, refund: last.cost });
}
function rerollShop() {
  const cost = 5 + state.shop.rerolls * 4;
  if (state.materials < cost) { SFX.deny(); return; }
  state.materials -= cost;
  state.shop.rerolls++;
  state.shop.items = rollShop(4);
  SFX.buy();
}

// ============ 23. 开局 / 主更新 ============
let RUN_COUNTER = 0;
function startRun(stageIdx) {
  hideFeedbackInput();
  state = newState();
  state.gmUnlocked = GM_UNLOCKED;
  state.runId = ++RUN_COUNTER;
  player = makePlayer();
  const idx = clamp(stageIdx || 0, 0, LEVELS.length - 1);
  logEvent({ type: 'run-start', level: idx + 1, runId: state.runId });
  if (idx === 0) {
    giveWeapon('knife');
    giveWeapon('pistol');
    startWave();
  } else {
    // 直接从选关进：走完整开局流程（遗产强化 → 商店）
    startLevel(idx);
  }
}
function togglePause() {
  if (state.phase === 'playing') state.phase = 'paused';
  else if (state.phase === 'paused') state.phase = 'playing';
}

// —— 选关 ——
function gotoStageSelect() {
  state.phase = 'stageselect';
  // 默认停在上次能玩到的最远一关
  let idx = 0;
  for (let i = 0; i < LEVELS.length; i++) if (PROGRESS.isUnlocked(i)) idx = i;
  state.stageSelectIndex = idx;
  SFX.unlock();
}
function moveStageSelect(d) {
  const n = LEVELS.length;
  state.stageSelectIndex = (state.stageSelectIndex + d + n) % n;
  SFX.pickup();
}
function confirmStageSelect() {
  const i = state.stageSelectIndex || 0;
  if (!PROGRESS.isUnlocked(i)) { SFX.deny(); return; }
  startRun(i);
}

function update(dt) {
  state.time += dt;
  state.shake = Math.max(0, state.shake - dt * 22);
  state.syn = calcSyn();
  if (state.banner) {
    state.banner.t -= dt;
    if (state.banner.t <= 0) state.banner = null;
  }
  if (state.comboT > 0) {
    state.comboT -= dt;
    if (state.comboT <= 0) state.combo = 0;
  }

  if (state.phase === 'playing') {
    state.waveTime += dt;
    state.runTime += dt;
    updateSpawn(dt);
    updatePlayer(dt);
    updateWeapons(dt);
    updateEnemies(dt);
    updateBullets(dt);
    updatePickups(dt);
    updateHazards(dt);
    updateMode(dt);
    if (state.phase === 'playing' && state.waveTime >= state.waveDuration) endWave();
    // 升级：先让主角蓄力发光，再弹选择面板
    if (state.phase === 'playing' && state.lvFxNew) {
      // 升级不打断战斗：主角先放个特效，随后弹出非阻塞的三选一
      state.lvFxNew = false;
      state.lvFx = 1.05;
      state.lvFxMax = 1.05;
      state.lvFrom = Math.max(1, state.level - 1);
      state.lvTo = state.level;
      SFX.levelup();
    }
    // 特效放完还没选，就弹战斗内三选一（游戏继续，只是变慢）
    if (state.phase === 'playing' && state.pendingLevelUps > 0 && !state.lvPick && state.lvFx <= 0) {
      startInlinePick();
    }
  } else if (state.phase === 'waveclear') {
    updateWaveClear(dt);
  } else if (state.phase === 'charging') {
    state.chargeT -= dt;
    if (state.chargeT <= 0) openLevelUp();
  }
  // 升级界面：不点选就倒计时自动拿推荐
  if (state.phase === 'levelup') {
    state.lvT -= dt;
    if (state.lvT <= 0) {
      addText(W / 2, 236, '超时，自动选择推荐', '#ffd166', 15);
      chooseUpgrade(state.recIdx || 0);
    }
  }
  if (state.lvFx > 0) state.lvFx -= dt;
  updateParticles(dt);
  updateTexts(dt);
  updateFx(dt);
}

// ============ 24. 绘制基础工具 ============
function rr(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function setFont(size, weight) {
  ctx.font = (weight || 400) + ' ' + size + 'px "Segoe UI","Microsoft YaHei",system-ui,sans-serif';
}
function txt(s, x, y, size, weight, color, align) {
  setFont(size, weight);
  ctx.fillStyle = color || '#fff';
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}
function wrapText(text, cx, y, maxW, lh) {
  const chars = [...String(text)];
  let line = '';
  const lines = [];
  for (const ch of chars) {
    if (ch === '\n') { lines.push(line); line = ''; continue; }
    const test = line + ch;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = ch; }
    else line = test;
  }
  if (line) lines.push(line);
  lines.forEach((l, i) => ctx.fillText(l, cx, y + i * lh));
}

// ============ 25. 场景绘制 ============
function drawArena() {
  const lv = LEVELS[state.levelIndex] || LEVELS[0];
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, lv.bg[0]);
  g.addColorStop(1, lv.bg[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(140,200,255,0.055)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 64) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
  for (let y = 0; y <= H; y += 64) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(120,200,255,0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(5, 5, W - 10, H - 10);

  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.32, W / 2, H / 2, H * 0.9);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.6)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

function drawPickups() {
  for (const k of state.pickups) {
    const bob = Math.sin(k.t * 5 + k.x * 0.01) * 1.6;
    // 快消失：闪烁 + 缩水，明确告诉玩家"再不吃就没了"
    let alpha = 1, scale = 1;
    if (k.life != null && k.maxLife) {
      const t = k.life / k.maxLife;
      if (k.life < CFG.xp.blink) {
        const f = 0.45 + 0.55 * Math.abs(Math.sin(k.life * 13));
        alpha = f;
        scale = 0.75 + 0.25 * (k.life / CFG.xp.blink);
      } else if (t < 0.5) {
        alpha = 0.85;
      }
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'lighter';
    const s = scale;
    if (k.kind === 'xp') {
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath(); ctx.arc(k.x, k.y + bob, 11 * s, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(150,240,255,0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(k.x, k.y + bob, 8.5 * s, 0, TAU); ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(k.x, k.y - 6 * s + bob); ctx.lineTo(k.x + 4.6 * s, k.y + bob);
      ctx.lineTo(k.x, k.y + 6 * s + bob); ctx.lineTo(k.x - 4.6 * s, k.y + bob);
      ctx.closePath(); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255,209,102,0.2)';
      ctx.beginPath(); ctx.arc(k.x, k.y + bob, 9 * s, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffd166';
      ctx.beginPath(); ctx.arc(k.x, k.y + bob, 4 * s, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
}

function drawEnemies() {
  const p = player;
  for (const e of state.enemies) {
    const flash = e.flash > 0;
    // 敌人统一压暗：深色实心 + 自身颜色描边。屏幕上只有主角是"亮的实心块"
    const fill = flash ? '#ffffff' : mixHex(e.color, '#070b12', 0.55);
    const edge = flash ? '#ffffff' : e.color;

    ctx.save();
    ctx.translate(e.x, e.y);
    // 逃跑中的怪淡出（不掉落，看得见地"溜了"）
    if (e.fleeing) ctx.globalAlpha = clamp(e.fleeT / CFG.waveEnd.fleeTime, 0, 1) * 0.7;

    ctx.globalAlpha = 0.2;
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.ellipse(0, e.r * 0.9, e.r * 0.85, e.r * 0.3, 0, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;

    if (e.kind === 'bomber' && e.fuse > 0) {
      const t = e.fuse / 0.45;
      ctx.strokeStyle = rgbaHex('#ff5a3c', 0.3 + 0.35 * Math.abs(Math.sin(state.time * 30)));
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, e.r + 5 + t * 12, 0, TAU); ctx.stroke();
    }

    ctx.save();
    ctx.fillStyle = fill;
    ctx.strokeStyle = edge;
    if (e.shape === 'tri') {
      ctx.rotate(angTo(e.x, e.y, p.x, p.y));
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(e.r * 1.25, 0); ctx.lineTo(-e.r * 0.8, e.r * 0.85); ctx.lineTo(-e.r * 0.8, -e.r * 0.85);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (e.shape === 'box') {
      ctx.lineWidth = 2.2;
      rr(-e.r, -e.r, e.r * 2, e.r * 2, 7); ctx.fill(); ctx.stroke();
    } else {
      const wob = 1 + Math.sin(e.wob) * 0.06;
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.ellipse(0, 0, e.r * wob, e.r / wob, 0, 0, TAU); ctx.fill(); ctx.stroke();
    }
    ctx.restore();

    // 眼睛：用敌人自己的颜色，小一点，别抢主角
    const ea = angTo(e.x, e.y, p.x, p.y);
    const fx = Math.cos(ea) * e.r * 0.3, fy = Math.sin(ea) * e.r * 0.3;
    const sx = Math.cos(ea + Math.PI / 2) * e.r * 0.36, sy = Math.sin(ea + Math.PI / 2) * e.r * 0.36;
    ctx.fillStyle = edge;
    const er = Math.max(1.5, e.r * 0.13);
    ctx.beginPath(); ctx.arc(fx + sx, fy + sy, er, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(fx - sx, fy - sy, er, 0, TAU); ctx.fill();

    // 远程怪：口部亮点，让"这发子弹是谁打的"有出处
    if (e.kind === 'ranged') {
      ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.arc(fx * 1.55, fy * 1.55, Math.max(1.8, e.r * 0.17), 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 盾甲虫：正面弧形护盾（告诉玩家"要绕后")
    if (e.shieldArc > 0) {
      const fa = angTo(e.x, e.y, p.x, p.y);
      ctx.save();
      ctx.rotate(fa);
      ctx.strokeStyle = rgbaHex('#8fd0ff', 0.85);
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, e.r + 6, -e.shieldArc / 2, e.shieldArc / 2);
      ctx.stroke();
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.restore();
    }

    // 孵卵者：身体外面绕着三颗卵
    if (e.kind === 'summoner') {
      for (let k = 0; k < 3; k++) {
        const a = state.time * 1.6 + k * TAU / 3;
        ctx.fillStyle = rgbaHex(e.color, 0.85);
        ctx.beginPath();
        ctx.arc(Math.cos(a) * (e.r + 10), Math.sin(a) * (e.r + 10), 4.2, 0, TAU);
        ctx.fill();
      }
    }

    // 冲锋兽蓄力：朝冲锋方向拉一条预警线
    if (e.kind === 'charger' && e.state === 1) {
      const t = 0.35 + 0.35 * Math.abs(Math.sin(state.time * 22));
      ctx.save();
      ctx.rotate(e.dashA);
      ctx.strokeStyle = rgbaHex('#ffb066', t);
      ctx.lineWidth = 3;
      ctx.setLineDash([9, 7]);
      ctx.beginPath();
      ctx.moveTo(e.r + 6, 0);
      ctx.lineTo(e.r + 210, 0);
      ctx.stroke();
      ctx.restore();
    }

    // 登场展示：金色虚线圈 + 提示，正常血条不显示
    if (e.showT > 0) {
      const pulse = 0.5 + 0.4 * Math.abs(Math.sin(state.time * 7));
      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 6]);
      ctx.beginPath(); ctx.arc(0, 0, e.r + 14, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      txt('展示中', 0, -e.r - 22, 11, 800, 'rgba(255,209,102,0.9)', 'center');
    }

    // 血条：掉血才显示，很细
    if (e.hp < e.maxHp && !(e.showT > 0)) {
      const bw = e.r * 1.8, bh = 3;
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(-bw / 2, -e.r - 10, bw, bh);
      ctx.fillStyle = rgbaHex(e.color, 0.85);
      ctx.fillRect(-bw / 2, -e.r - 10, Math.max(1, bw * clamp(e.hp / e.maxHp, 0, 1)), bh);
    }
    ctx.restore();
  }
}

function drawPlayer() {
  const p = player;
  if (state.phase === 'dying' || state.phase === 'dead') return;
  const xpPct = state.xp / state.xpNext;
  const charging = state.lvFx > 0;
  const near = xpPct >= CFG.xpWarnAt;

  ctx.save();
  ctx.translate(p.x, p.y);

  // 主角地面光晕：全屏唯一的光源感，把注意力钉在主角身上
  const gr = ctx.createRadialGradient(0, 0, 4, 0, 0, 64);
  gr.addColorStop(0, 'rgba(255,214,120,0.20)');
  gr.addColorStop(0.5, 'rgba(255,214,120,0.07)');
  gr.addColorStop(1, 'rgba(255,214,120,0)');
  ctx.fillStyle = gr;
  ctx.beginPath(); ctx.arc(0, 0, 64, 0, TAU); ctx.fill();

  // 快升级 / 蓄力：脉冲光圈
  if (near || charging) {
    const t = charging ? clamp(1 - state.lvFx / (state.lvFxMax || 1.05), 0, 1) : 0;
    const pulse = charging
      ? 0.5 + 0.45 * Math.abs(Math.sin(state.time * 24))
      : 0.22 + 0.18 * Math.sin(state.time * 7);
    ctx.strokeStyle = rgbaHex('#ffe066', pulse);
    ctx.lineWidth = charging ? 3.5 : 2;
    ctx.beginPath(); ctx.arc(0, 0, 32 + t * 26 + (charging ? 0 : Math.sin(state.time * 7) * 3), 0, TAU); ctx.stroke();

    // 快升级时头顶一个小箭头，提醒"经验快满了"
    if (!charging) {
      const bob = Math.sin(state.time * 6) * 3;
      const a = 0.35 + 0.35 * Math.abs(Math.sin(state.time * 6));
      ctx.strokeStyle = rgbaHex('#ffe066', a);
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const yy = -p.r - 16 + bob;
      ctx.beginPath();
      ctx.moveTo(-7, yy + 5); ctx.lineTo(0, yy - 2); ctx.lineTo(7, yy + 5);
      ctx.stroke();
    }
  }

  ctx.globalAlpha = 0.3;
  ctx.fillStyle = '#000';
  ctx.beginPath(); ctx.ellipse(0, p.r * 0.95, p.r * 0.9, p.r * 0.32, 0, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;

  const blink = p.invuln > 0 && p.dashT <= 0 && Math.floor(state.time * 22) % 2 === 0;
  ctx.globalAlpha = blink ? 0.6 : 1;

  const grd = ctx.createRadialGradient(-7, -10, 3, 0, 0, p.r * 1.45);
  grd.addColorStop(0, '#fff8e6');
  grd.addColorStop(0.5, '#f2c578');
  grd.addColorStop(1, '#bd8433');
  ctx.fillStyle = grd;
  ctx.beginPath(); ctx.ellipse(0, 0, p.r * 1.05, p.r * 1.15, 0, 0, TAU); ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = 'rgba(255,246,220,0.9)';
  ctx.stroke();

  const fx = Math.cos(p.face), fy = Math.sin(p.face);
  const sx = Math.cos(p.face + Math.PI / 2) * 5.4, sy = Math.sin(p.face + Math.PI / 2) * 5.4;
  ctx.fillStyle = '#2a1a08';
  ctx.beginPath(); ctx.arc(fx * 4.5 + sx, fy * 4.5 + sy, 2.8, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.arc(fx * 4.5 - sx, fy * 4.5 - sy, 2.8, 0, TAU); ctx.fill();

  ctx.globalAlpha = 1;
  ctx.restore();

  drawWeaponsOnPlayer();
}

function drawWeaponsOnPlayer() {
  const p = player;
  const n = p.weapons.length;
  p.weapons.forEach((w, i) => {
    const def = WEAPONS[w.key];
    if (def.kind === 'orbit') {
      for (let k = 0; k < 3; k++) {
        const a = w.aim + k * TAU / 3;
        const x = p.x + Math.cos(a) * def.radius, y = p.y + Math.sin(a) * def.radius;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = def.color;
        ctx.beginPath(); ctx.arc(x, y, 15, 0, TAU); ctx.fill();
        ctx.globalAlpha = 0.95;
        ctx.beginPath(); ctx.arc(x, y, 6.5, 0, TAU); ctx.fill();
        ctx.restore();
      }
      return;
    }
    const a = w.aim;
    const ox = Math.cos(a), oy = Math.sin(a);
    const perp = (i - (n - 1) / 2) * 8;
    const bx = p.x + ox * 6 - oy * perp;
    const by = p.y + oy * 6 + ox * perp;
    const L = def.kind === 'melee' ? (def.range > 100 ? 32 : 27) : 26;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(a);
    if (def.kind === 'melee') {
      // 刀刃：细长带尖的刀片
      ctx.fillStyle = def.color;
      ctx.beginPath();
      ctx.moveTo(0, -3.6); ctx.lineTo(L - 5, -2.2); ctx.lineTo(L + 5, 0);
      ctx.lineTo(L - 5, 2.2); ctx.lineTo(0, 3.6);
      ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.moveTo(0, -7); ctx.lineTo(L - 5, -3.4); ctx.lineTo(L + 5, 0);
      ctx.lineTo(L - 5, 3.4); ctx.lineTo(0, 7);
      ctx.closePath(); ctx.fill();
    } else {
      // 枪身 + 枪口亮光
      ctx.fillStyle = def.color;
      ctx.globalAlpha = 0.95;
      rr(0, -3.2, L, 6.4, 2.6); ctx.fill();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#ffffff';
      rr(L - 4.5, -1.8, 4.5, 3.6, 1.4); ctx.fill();
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = def.color;
      rr(0, -6.5, L * 0.55, 13, 5); ctx.fill();
    }
    ctx.restore();
  });
}

function drawBullets() {
  for (const b of state.bullets) {
    ctx.save();
    if (b.len) {
      // 激光束：唯一允许"长条发光"的玩家攻击
      const a = Math.atan2(b.vy, b.vx);
      ctx.strokeStyle = b.color;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = b.r;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - Math.cos(a) * b.len, b.y - Math.sin(a) * b.len);
      ctx.stroke();
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = b.r * 2.2;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - Math.cos(a) * b.len * 0.8, b.y - Math.sin(a) * b.len * 0.8);
      ctx.stroke();
    } else {
      const a = Math.atan2(b.vy, b.vx);
      const tail = b.friendly ? 13 : 9;
      // 尾迹：让弹道方向一眼可读
      ctx.strokeStyle = b.color;
      ctx.lineCap = 'round';
      ctx.lineWidth = b.r * 1.05;
      ctx.globalAlpha = b.friendly ? 0.5 : 0.35;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x - Math.cos(a) * tail, b.y - Math.sin(a) * tail);
      ctx.stroke();
      // 弹头：小、实心，不再有 2.5 倍的爆炸光晕
      ctx.globalAlpha = b.friendly ? 1 : 0.88;
      ctx.fillStyle = b.color;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
      // 敌方弹：加一圈极淡的白边，和己方弹区分
      if (!b.friendly) {
        ctx.globalAlpha = 0.3;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 1.6, 0, TAU); ctx.stroke();
      }
    }
    ctx.restore();
  }
}

function drawSlashes() {
  for (const s of state.slashes || []) {
    const t = 1 - s.life / s.max;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (1 - t) * 0.55;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 6 * (1 - t) + 1.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.range * (0.75 + t * 0.3), s.a - s.arc / 2, s.a + s.arc / 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawBlasts() {
  for (const b of state.blasts || []) {
    const t = 1 - b.life / b.max;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (1 - t) * 0.8;
    ctx.strokeStyle = '#ff8a5c';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (0.35 + t * 0.75), 0, TAU); ctx.stroke();
    ctx.globalAlpha = (1 - t) * 0.25;
    ctx.fillStyle = '#ff7043';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (0.35 + t * 0.75), 0, TAU); ctx.fill();
    ctx.restore();
  }
}

function drawParticles() {
  ctx.save();
  for (const p of state.particles) {
    const a = clamp(p.life / p.max, 0, 1);
    ctx.globalAlpha = a * 0.55;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * a * 0.85 + 0.3, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

function drawTexts() {
  for (const t of state.texts) {
    const a = clamp(t.life / t.max, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    setFont(t.size, 800);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.strokeText(t.text, t.x, t.y);
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, t.x, t.y);
    ctx.restore();
  }
}

// ============ 25.5 武器小图标（真画成武器，不用汉字代替） ============
function drawWeaponGlyph(key, cx, cy, s, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s / 24, s / 24);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;

  if (key === 'knife') {
    ctx.beginPath();
    ctx.moveTo(-9, 8); ctx.lineTo(-4, 3); ctx.lineTo(2, -8); ctx.lineTo(8, -9);
    ctx.lineTo(3, -2); ctx.lineTo(-2, 6);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-11, 10); ctx.lineTo(-6, 5); ctx.stroke();
  } else if (key === 'lance') {
    ctx.strokeStyle = '#9a7b4f'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-10, 10); ctx.lineTo(4, -4); ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(3, -3); ctx.lineTo(11, -11); ctx.lineTo(6, -2); ctx.closePath(); ctx.fill();
  } else if (key === 'pistol') {
    ctx.fillStyle = color;
    ctx.fillRect(-6, -8, 14, 5);
    ctx.fillRect(-8, -3, 6, 11);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillRect(-5, -6.5, 10, 1.6);
  } else if (key === 'smg') {
    ctx.fillStyle = color;
    ctx.fillRect(-9, -7, 16, 5);
    ctx.fillRect(-4, -2, 5, 9);
    ctx.fillRect(-12, -4, 3, 7);
  } else if (key === 'shotgun') {
    ctx.fillStyle = color;
    ctx.fillRect(-8, -8, 16, 3.4);
    ctx.fillRect(-8, -3.4, 16, 3.4);
    ctx.fillRect(-11, 1, 5, 9);
  } else if (key === 'laser') {
    ctx.fillStyle = color;
    ctx.fillRect(-7, -6, 12, 8);
    ctx.fillRect(-9, 2, 5, 8);
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.arc(7, -2, 3.2, 0, TAU); ctx.fill();
    ctx.globalAlpha = 0.3;
    ctx.beginPath(); ctx.arc(7, -2, 6.5, 0, TAU); ctx.fill();
  } else if (key === 'orb') {
    ctx.globalAlpha = 0.9;
    ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, TAU); ctx.fill();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = color; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(0, 0, 9, 4, -0.5, 0, TAU); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.arc(0, 0, 7, 0, TAU); ctx.fill();
  }
  ctx.restore();
}

// ============ 25.8 触屏控件 + 操作方式切换 ============
const SCHEME_Y = 596;
const SCHEME_Y_TITLE = 420;
const SCHEME_Y_PAUSE = 556;

function schemeRects(y) {
  const n = SCHEMES.length, w = 152, gap = 12, h = 46;
  const total = n * w + (n - 1) * gap;
  const x0 = (W - total) / 2;
  const yy = y == null ? SCHEME_Y : y;
  return SCHEMES.map((s, i) => ({ x: x0 + i * (w + gap), y: yy, w, h, id: s.id, name: s.name, sub: s.sub }));
}

function drawSchemeRow(y, label) {
  txt(label || '操作方式', W / 2, (y == null ? SCHEME_Y : y) - 16, 12.5, 700, 'rgba(150,180,210,0.7)', 'center');
  schemeRects(y).forEach(r => {
    const on = INPUT.scheme === r.id;
    const hov = inRect(r, mouse.x, mouse.y);
    ctx.save();
    ctx.fillStyle = on ? 'rgba(95,184,255,0.22)' : hov ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.035)';
    rr(r.x, r.y, r.w, r.h, 11); ctx.fill();
    ctx.lineWidth = on ? 2.2 : 1.2;
    ctx.strokeStyle = on ? '#5fb8ff' : 'rgba(140,190,255,0.22)';
    rr(r.x, r.y, r.w, r.h, 11); ctx.stroke();
    txt(r.name, r.x + r.w / 2, r.y + 17, 14, 700, on ? '#cfe8ff' : 'rgba(200,220,240,0.85)', 'center');
    txt(r.sub, r.x + r.w / 2, r.y + 33, 10.5, 500, on ? 'rgba(160,210,255,0.9)' : 'rgba(150,180,210,0.6)', 'center');
    ctx.restore();
  });
}

function hitSchemeRow(y) {
  for (const r of schemeRects(y)) {
    if (inRect(r, mouse.x, mouse.y)) { setScheme(r.id); return true; }
  }
  return false;
}

// 触屏：左摇杆 + 右冲刺
function drawTouchControls() {
  const p = player;
  if (!p) return;

  if (INPUT.scheme === 'touch') {
    const j = INPUT.joy;
    if (j.active) {
      const R = CFG.touch.joyR;
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = 'rgba(140,190,255,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(j.ox, j.oy, R, 0, TAU); ctx.stroke();
      ctx.fillStyle = 'rgba(140,190,255,0.10)';
      ctx.beginPath(); ctx.arc(j.ox, j.oy, R, 0, TAU); ctx.fill();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = '#5fb8ff';
      ctx.beginPath(); ctx.arc(j.ox + j.vx * R, j.oy + j.vy * R, 24, 0, TAU); ctx.fill();
      ctx.restore();
    } else {
      // 静止时给个淡提示圈
      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.strokeStyle = '#8fb3d9';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(150, H - 150, CFG.touch.joyR, 0, TAU); ctx.stroke();
      ctx.restore();
      txt('触摸左侧拖动', 150, H - 150, 11, 600, 'rgba(150,180,210,0.35)', 'center');
    }
  }

  // 冲刺按钮
  const b = INPUT.dashBtn;
  const ready = p.dashCd <= 0;
  const prog = 1 - clamp(p.dashCd / CFG.player.dashCd, 0, 1);
  ctx.save();
  ctx.globalAlpha = ready ? 0.85 : 0.5;
  ctx.fillStyle = ready ? 'rgba(95,184,255,0.30)' : 'rgba(95,184,255,0.12)';
  ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
  ctx.strokeStyle = ready ? '#9fe8ff' : 'rgba(159,232,255,0.5)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.stroke();
  // 冷却扇形
  if (!ready) {
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r - 4, -Math.PI / 2, -Math.PI / 2 + TAU * prog);
    ctx.stroke();
  }
  txt('冲刺', b.x, b.y, 15, 800, ready ? '#eaf4ff' : 'rgba(200,225,245,0.6)', 'center');
  ctx.restore();
}

// 竖屏提示
function drawPortraitHint() {
  if (window.innerWidth > window.innerHeight * 0.95) return;
  if (!INPUT.isTouch) return;
  ctx.save();
  ctx.fillStyle = 'rgba(4,7,12,0.88)';
  ctx.fillRect(0, 0, W, H);
  txt('请横屏拿着手机', W / 2, H / 2 - 20, 34, 800, '#eaf4ff', 'center');
  txt('横过来才能看清战场', W / 2, H / 2 + 28, 16, 600, 'rgba(170,200,230,0.8)', 'center');
  ctx.restore();
}

// ============ 26. HUD ============
function drawHUD() {
  const p = player;
  const lv = LEVELS[state.levelIndex] || LEVELS[0];

  // —— 左上：关卡 + 波次 + 倒计时条（按反馈把计时挪到左上）——
  txt(lv.title + ' · ' + lv.name, 26, 30, 13, 600, 'rgba(150,185,225,0.9)');
  txt('波次 ' + state.wave + ' / ' + CFG.wavesPerLevel, 26, 60, 26, 800, '#eaf4ff');

  const bw = 210, bx = 26, by = 84;
  const remain = Math.max(0, state.waveDuration - state.waveTime);
  const prog = clamp(state.waveTime / state.waveDuration, 0, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  rr(bx, by, bw, 8, 4); ctx.fill();
  const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
  g.addColorStop(0, '#5fb8ff'); g.addColorStop(1, '#b388ff');
  ctx.fillStyle = g;
  rr(bx, by, Math.max(3, bw * prog), 8, 4); ctx.fill();
  txt('倒计时 ' + Math.ceil(remain) + 's', bx + bw + 12, by + 4, 12, 700, 'rgba(190,215,240,0.85)');

  // 天气
  if (state.weather && state.weather.id !== 'clear') {
    txt('天气 ' + state.weather.name + '　' + state.weather.desc, 26, 106, 12, 700, rgbaHex(state.weather.color, 0.95));
  } else if (state.weather) {
    txt('天气 ' + state.weather.name + '　' + state.weather.desc, 26, 106, 12, 600, 'rgba(255,224,102,0.6)');
  }

  // 负面状态
  const db = p.debuffs || {};
  let dx0 = 26, dy0 = H - 96;
  const chips = [];
  if (db.slowT > 0) chips.push(['减速', '#9fe8ff', db.slowT]);
  if (db.poisonT > 0) chips.push(['中毒', '#9be36a', db.poisonT]);
  if (db.weakT > 0) chips.push(['虚弱', '#c58cff', db.weakT]);
  for (const c of chips) {
    const w = 62;
    ctx.save();
    ctx.fillStyle = rgbaHex(c[1], 0.18);
    rr(dx0, dy0, w, 20, 6); ctx.fill();
    ctx.strokeStyle = rgbaHex(c[1], 0.7);
    ctx.lineWidth = 1;
    rr(dx0, dy0, w, 20, 6); ctx.stroke();
    ctx.restore();
    txt(c[0] + ' ' + c[2].toFixed(1), dx0 + w / 2, dy0 + 10, 10.5, 700, c[1], 'center');
    dx0 += w + 6;
  }

  // —— 顶部正中：经验条（按反馈移到中间，最显眼）——
  const xw = 420, xx = (W - xw) / 2, xy = 26;
  const xpPct = clamp(state.xp / state.xpNext, 0, 1);
  const xpWarn = xpPct >= CFG.xpWarnAt;

  txt('Lv.' + state.level, xx - 46, xy + 8, 20, 800, xpWarn ? '#ffe066' : '#eaf4ff', 'center');

  if (xpWarn) {
    const pulse = 0.35 + 0.45 * Math.abs(Math.sin(state.time * 10));
    ctx.save();
    ctx.shadowColor = '#ffe066';
    ctx.shadowBlur = 18;
    ctx.strokeStyle = rgbaHex('#ffe066', pulse);
    ctx.lineWidth = 2.4;
    rr(xx - 4, xy - 4, xw + 8, 20, 10); ctx.stroke();
    ctx.restore();
    txt('即 将 升 级 !', W / 2, xy + 34, 18, 800,
      rgbaHex('#ffe066', 0.55 + 0.45 * Math.abs(Math.sin(state.time * 10))), 'center');
  }
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  rr(xx - 2, xy - 2, xw + 4, 16, 8); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  rr(xx, xy, xw, 12, 6); ctx.fill();
  ctx.fillStyle = xpWarn ? '#ffe066' : '#6ef3c5';
  rr(xx, xy, Math.max(3, xw * xpPct), 12, 6); ctx.fill();
  txt(Math.round(xpPct * 100) + '%', xx + xw + 30, xy + 7, 12, 700, 'rgba(160,210,230,0.75)', 'center');

  // 待分配的升级（升级不再打断战斗，攒着波末一起选）
  if (state.pendingLevelUps > 0 && !state.lvPick) {
    const pulse = 0.6 + 0.4 * Math.abs(Math.sin(state.time * 5));
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.fillStyle = 'rgba(255,209,102,0.16)';
    rr(xx - 4, xy + 20, 150, 22, 11); ctx.fill();
    ctx.strokeStyle = 'rgba(255,209,102,0.7)';
    ctx.lineWidth = 1.2;
    rr(xx - 4, xy + 20, 150, 22, 11); ctx.stroke();
    ctx.restore();
    txt('★ ' + state.pendingLevelUps + ' 次升级待选（波末）', xx + 71, xy + 31, 11.5, 700, '#ffe066', 'center');
  }

  // BOSS 血条
  const boss = state.enemies.find(e => e.boss && !e.dead);
  if (boss) {
    const bbw = 560, bbx = (W - bbw) / 2, bby = 74;
    txt('土 豆 王', W / 2, bby + 7, 13, 800, '#ff9aa5', 'center');
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    rr(bbx, bby + 17, bbw, 12, 6); ctx.fill();
    const bp = clamp(boss.hp / boss.maxHp, 0, 1);
    const bg2 = ctx.createLinearGradient(bbx, 0, bbx + bbw, 0);
    bg2.addColorStop(0, '#ff5d6c'); bg2.addColorStop(1, '#ffb066');
    ctx.fillStyle = bg2;
    rr(bbx, bby + 17, Math.max(3, bbw * bp), 12, 6); ctx.fill();
    txt(Math.ceil(boss.hp) + ' / ' + Math.round(boss.maxHp), W / 2, bby + 23, 10.5, 800, 'rgba(10,14,22,0.92)', 'center');
  }

  // 连杀计数（有横幅时下移，避免遮挡）
  if (state.combo >= 3) {
    const a = clamp(state.comboT / 2.6, 0, 1);
    const size = 22 + Math.min(state.combo, 45) * 0.75;
    const cy0 = state.banner ? 330 : 150;
    txt('×' + state.combo, W / 2, cy0, size, 800, rgbaHex('#ffe066', 0.3 + 0.7 * a), 'center');
    txt('连 杀', W / 2, cy0 + size * 0.62, 11, 700, rgbaHex('#ffd166', 0.55 * a), 'center');
  }

  // 材料
  txt('◆ ' + Math.round(state.materials), W - 26, 40, 26, 800, '#ffd166', 'right');
  txt('击杀 ' + state.kills, W - 26, 72, 14, 600, 'rgba(150,185,225,0.8)', 'right');

  // 生命
  const hw = 300, hx = 26, hy = H - 54;

  // 护盾条（在血条上方，蓝色；衰减时变暗闪烁）
  if (p.stats.shieldMax > 0) {
    const sp = clamp(p.shield / p.stats.shieldMax, 0, 1);
    const decaying = p.shield > 0 && p.shieldHold <= 0;
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    rr(hx - 4, hy - 17, hw + 8, 12, 6); ctx.fill();
    ctx.fillStyle = 'rgba(143,208,255,0.12)';
    rr(hx, hy - 14, hw, 6, 3); ctx.fill();
    ctx.fillStyle = decaying ? rgbaHex('#8fd0ff', 0.45 + 0.3 * Math.abs(Math.sin(state.time * 10))) : '#8fd0ff';
    rr(hx, hy - 14, Math.max(1, hw * sp), 6, 3); ctx.fill();
    txt('盾 ' + Math.round(p.shield) + (decaying ? ' ↓' : ''), hx + hw + 8, hy - 11, 11, 700, 'rgba(143,208,255,0.85)');
  }

  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  rr(hx - 5, hy - 5, hw + 10, 28, 9); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  rr(hx, hy, hw, 18, 9); ctx.fill();
  const hpp = clamp(p.hp / p.stats.maxHp, 0, 1);
  ctx.fillStyle = hpp > 0.5 ? '#7bd88f' : hpp > 0.25 ? '#ffd166' : '#ff5d6c';
  rr(hx, hy, Math.max(6, hw * hpp), 18, 9); ctx.fill();
  txt(Math.ceil(p.hp) + ' / ' + Math.round(p.stats.maxHp), hx + hw / 2, hy + 9, 13, 800, 'rgba(4,14,20,0.85)', 'center');

  // 冲刺冷却
  const dc = 1 - clamp(p.dashCd / CFG.player.dashCd, 0, 1);
  txt('冲刺', hx, hy + 34, 11, 700, 'rgba(150,190,230,0.65)');
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  rr(hx + 34, hy + 31, 110, 5, 2.5); ctx.fill();
  ctx.fillStyle = dc >= 1 ? '#9fe8ff' : 'rgba(159,232,255,0.5)';
  rr(hx + 34, hy + 31, Math.max(2, 110 * dc), 5, 2.5); ctx.fill();

  // 武器栏（底部色条：近战=橙 / 远程=蓝 / 环绕=绿）
  let wx = W - 30;
  for (let i = p.weapons.length - 1; i >= 0; i--) {
    const w = p.weapons[i];
    const def = WEAPONS[w.key];
    const cc = CLS_COLOR[def.cls] || '#8fb3d9';
    wx -= 40;
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.055)';
    rr(wx, H - 62, 36, 38, 9); ctx.fill();
    ctx.strokeStyle = rgbaHex(cc, 0.5);
    ctx.lineWidth = 1.5;
    rr(wx, H - 62, 36, 38, 9); ctx.stroke();
    drawWeaponGlyph(w.key, wx + 18, H - 44, 20, def.color);
    ctx.fillStyle = cc;
    rr(wx + 7, H - 31, 22, 3, 1.5); ctx.fill();
    if ((w.lv || 1) > 1) txt('Lv' + w.lv, wx + 33, H - 56, 8.5, 800, '#ffd166', 'right');
    ctx.restore();
  }
  // 空槽
  for (let i = p.weapons.length; i < p.slots; i++) {
    wx -= 40;
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    rr(wx, H - 62, 36, 38, 9); ctx.fill();
    ctx.strokeStyle = 'rgba(140,190,255,0.14)';
    ctx.lineWidth = 1.4;
    rr(wx, H - 62, 36, 38, 9); ctx.stroke();
  }
}

// ============ 27. 覆盖层 UI ============
function dimBackdrop() {
  ctx.fillStyle = 'rgba(4,7,12,0.965)';
  ctx.fillRect(0, 0, W, H);
}

// theme: 'upgrade' = 金色免费卡（升级） / 'shop' = 蓝青购买卡（商店）
function drawCard(r, item, hovered, idx, opts) {
  opts = opts || {};
  const theme = opts.theme || 'shop';
  const accent = theme === 'upgrade' ? '#ffd166' : '#5fb8ff';
  const dimmed = !!opts.dimmed;
  const x = r.x, y = r.y, w = r.w, h = r.h;
  const rar = item.rarity;
  const edgeCol = rar ? rar.color : accent;

  ctx.save();
  ctx.fillStyle = theme === 'upgrade'
    ? (hovered ? 'rgba(255,209,102,0.15)' : 'rgba(255,209,102,0.05)')
    : (hovered ? 'rgba(80,160,255,0.15)' : 'rgba(255,255,255,0.04)');
  rr(x, y, w, h, 16); ctx.fill();
  ctx.lineWidth = hovered ? 2.6 : (rar && rar.id !== 'common' ? 2 : 1.5);
  ctx.strokeStyle = hovered ? edgeCol : rgbaHex(edgeCol, rar && rar.id !== 'common' ? 0.6 : 0.26);
  rr(x, y, w, h, 16); ctx.stroke();

  // 顶部类型条：升级=金「免费」/ 商店=蓝「购买」——两种卡一眼分得开
  ctx.fillStyle = rgbaHex(accent, hovered ? 0.95 : 0.6);
  rr(x + w / 2 - 46, y - 2, 92, 20, 6); ctx.fill();
  txt(theme === 'upgrade' ? '免费 · 升级' : '商店 · 购买', x + w / 2, y + 8, 10.5, 800, '#06121c', 'center');

  // 推荐标记
  if (opts.recommend) {
    const pulse = 0.75 + 0.25 * Math.abs(Math.sin(state.time * 5));
    ctx.save();
    ctx.shadowColor = '#ffd166';
    ctx.shadowBlur = 18 * pulse;
    ctx.strokeStyle = rgbaHex('#ffd166', 0.95);
    ctx.lineWidth = 3;
    rr(x, y, w, h, 16); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#ffd166';
    rr(x + w - 74, y + 8, 66, 20, 6); ctx.fill();
    txt('★ 推荐', x + w - 41, y + 18, 11, 800, '#06121c', 'center');
  }

  if (dimmed) ctx.globalAlpha = 0.4;
  const iy = y + h * 0.32, ny = y + h * 0.53, dy = y + h * 0.70;

  // 图标：武器直接画成武器形状，其他用符号
  if (item.wk && WEAPONS[item.wk]) drawWeaponGlyph(item.wk, x + w / 2, iy, 46, item.color || '#ffd166');
  else txt(item.icon || '★', x + w / 2, iy, 34, 700, item.color || '#ffd166', 'center');

  txt(item.name, x + w / 2, ny, 20, 700, '#eaf4ff', 'center');

  // 武器卡：类别标签（近战 / 远程 / 环绕）
  if (item.wk && WEAPONS[item.wk]) {
    const def = WEAPONS[item.wk];
    const cc = CLS_COLOR[def.cls];
    ctx.fillStyle = rgbaHex(cc, 0.16);
    rr(x + w / 2 - 44, ny + 15, 88, 17, 8); ctx.fill();
    txt(def.tag, x + w / 2, ny + 23.5, 10.5, 700, cc, 'center');
  }

  let descText = typeof item.desc === 'function' ? item.desc(item.power || 1) : item.desc;
  if (item.ownedLv) {
    descText = '已有 Lv' + item.ownedLv + ' → 升级 Lv' +
      Math.min(CFG.maxWeaponLv, item.ownedLv + 1) + '\n' + descText;
  }
  setFont(13, 400);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(198,216,236,0.82)';
  wrapText(descText, x + w / 2, dy + 6, w - 34, 17);

  ctx.globalAlpha = dimmed ? 0.4 : 1;
  txt('[' + (idx + 1) + ']', x + 15, y + h - 18, 12, 700, rgbaHex(accent, 0.6));
  if (rar) txt(rar.name, x + 44, y + h - 18, 11, 700, rgbaHex(rar.color, 0.9));
  if (opts.note) txt(opts.note, x + w - 18, y + h - 18, 13, 700, 'rgba(150,190,230,0.7)', 'right');
  else if (opts.price != null) txt('◆' + opts.price, x + w - 18, y + h - 18, 16, 800, dimmed ? '#ff5d6c' : '#ffd166', 'right');
  ctx.restore();
}

function drawButton(r, label, enabled, hovered, key) {
  ctx.save();
  ctx.globalAlpha = enabled ? 1 : 0.42;
  ctx.fillStyle = (hovered && enabled) ? 'rgba(95,184,255,0.24)' : 'rgba(255,255,255,0.06)';
  rr(r.x, r.y, r.w, r.h, 12); ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = (hovered && enabled) ? '#5fb8ff' : 'rgba(140,190,255,0.28)';
  rr(r.x, r.y, r.w, r.h, 12); ctx.stroke();
  txt(label, r.x + r.w / 2, r.y + r.h / 2, 18, 700, '#eaf4ff', 'center');
  if (key) txt(key, r.x + r.w - 12, r.y + 15, 11, 700, 'rgba(150,190,230,0.6)', 'right');
  ctx.restore();
}

function drawTitle() {
  ctx.fillStyle = 'rgba(5,8,14,0.42)';
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.5;
  const g = ctx.createRadialGradient(W / 2, 190, 10, W / 2, 190, 420);
  g.addColorStop(0, 'rgba(95,184,255,0.22)');
  g.addColorStop(1, 'rgba(95,184,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  txt('SPUD BRAWL', W / 2, 132, 66, 800, '#eaf4ff', 'center');
  txt('土豆兄弟风格 · 割草生存原型 v0.11', W / 2, 182, 18, 600, 'rgba(150,190,230,0.9)', 'center');

  const lines = [
    '武器自动开火　·　每关 10 波，第 10 波有 BOSS',
    '每波结束打分 + 随机商店　·　Tab 看属性 / 流派 / 手柄自检',
  ];
  lines.forEach((l, i) => txt(l, W / 2, 226 + i * 26, 14, 500, 'rgba(180,205,230,0.85)', 'center'));

  const r = { x: W / 2 - 150, y: 296, w: 300, h: 62 };
  drawButton(r, '选择关卡  →', true, inRect(r, mouse.x, mouse.y), 'Enter / A');

  drawSchemeRow(SCHEME_Y_TITLE, '操作方式（点一下切换，会记住）');
  txt(schemeHint(), W / 2, 500, 12.5, 600, 'rgba(150,190,225,0.75)', 'center');
  txt(padLabel(), W / 2, 536, 12, 600, PAD.connected ? 'rgba(110,243,197,0.8)' : 'rgba(255,190,120,0.6)', 'center');
}

function schemeHint() {
  switch (INPUT.scheme) {
    case 'mouse': return '鼠标跟随：光标就是主角，左键冲刺（手机上没法用）';
    case 'touch': return '触屏：左侧拖动当摇杆，右下角圆钮冲刺';
    case 'gyro': return '陀螺仪：倾斜手机移动（首次会申请权限），右下角冲刺';
    default: return '键盘：WASD 移动，空格冲刺　·　手柄：左摇杆 + A 冲刺';
  }
}

// ============ 26.5 选关界面 ============
function stageRects() {
  const n = LEVELS.length, w = 330, gap = 26, h = 300;
  const total = n * w + (n - 1) * gap;
  const x0 = (W - total) / 2, y = 214;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (w + gap), y, w, h }));
}

function drawStageSelect() {
  ctx.fillStyle = 'rgba(5,8,14,0.72)';
  ctx.fillRect(0, 0, W, H);

  txt('选 择 关 卡', W / 2, 92, 44, 800, '#eaf4ff', 'center');
  txt('通关一关才会解锁下一关　·　每关 10 波，第 10 波 BOSS', W / 2, 138, 14, 600, 'rgba(160,195,225,0.8)', 'center');

  const rects = stageRects();
  const sel = state.stageSelectIndex || 0;
  const padSel = PAD.connected ? sel : -1;

  LEVELS.forEach((lv, i) => {
    const r = rects[i];
    const unlocked = PROGRESS.isUnlocked(i);
    const cleared = !!PROGRESS.cleared[i];
    const best = PROGRESS.best[i];
    const on = i === sel || i === padSel;
    const hov = inRect(r, mouse.x, mouse.y);

    ctx.save();
    ctx.globalAlpha = unlocked ? 1 : 0.42;
    ctx.fillStyle = on ? 'rgba(95,184,255,0.16)' : hov ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.035)';
    rr(r.x, r.y, r.w, r.h, 18); ctx.fill();
    ctx.lineWidth = on ? 2.6 : 1.5;
    ctx.strokeStyle = on ? '#5fb8ff' : (cleared ? 'rgba(110,243,197,0.55)' : 'rgba(140,190,255,0.22)');
    rr(r.x, r.y, r.w, r.h, 18); ctx.stroke();

    // 关卡色块
    const gg = ctx.createLinearGradient(r.x, r.y, r.x, r.y + 90);
    gg.addColorStop(0, rgbaHex(lv.bg[1], 0.85));
    gg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gg;
    rr(r.x, r.y, r.w, 90, 18); ctx.fill();

    txt(lv.title, r.x + r.w / 2, r.y + 44, 30, 800, '#eaf4ff', 'center');
    txt(lv.name, r.x + r.w / 2, r.y + 78, 16, 700, 'rgba(180,210,240,0.95)', 'center');

    setFont(12.5, 400);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(170,200,225,0.8)';
    wrapText(lv.sub, r.x + r.w / 2, r.y + 116, r.w - 44, 19);

    // 怪物名单
    const roster = lv.base.concat(lv.intro.map(x => [x.type, 1])).map(x => x[0]);
    txt('出场怪物', r.x + 26, r.y + 172, 11, 700, 'rgba(140,175,205,0.7)');
    let mx = r.x + 26;
    let my = r.y + 190;
    for (const t of roster) {
      const def = ENEMIES[t];
      if (!def) continue;
      ctx.fillStyle = rgbaHex(def.color, 0.16);
      rr(mx, my - 11, 26, 22, 7); ctx.fill();
      ctx.strokeStyle = rgbaHex(def.color, 0.5);
      ctx.lineWidth = 1;
      rr(mx, my - 11, 26, 22, 7); ctx.stroke();
      txt(def.name.slice(0, 1), mx + 13, my, 11, 700, def.color, 'center');
      mx += 31;
      if (mx > r.x + r.w - 40) { mx = r.x + 26; my += 26; }
    }

    if (!unlocked) {
      txt('未解锁', r.x + r.w / 2, r.y + r.h - 62, 17, 800, 'rgba(200,215,235,0.7)', 'center');
      txt('先通关上一关', r.x + r.w / 2, r.y + r.h - 40, 11.5, 500, 'rgba(150,180,210,0.6)', 'center');
    } else if (best) {
      txt((cleared ? '✓ 已通关' : '最佳') + '　第 ' + best.wave + ' 波　Lv.' + (best.level || 1) +
        '　击杀 ' + (best.kills || 0), r.x + r.w / 2, r.y + r.h - 46, 12, 600,
        cleared ? 'rgba(110,243,197,0.9)' : 'rgba(190,215,240,0.75)', 'center');
    } else {
      txt('还没打过', r.x + r.w / 2, r.y + r.h - 46, 12, 600, 'rgba(150,180,210,0.55)', 'center');
    }
    ctx.restore();
  });

  const go = { x: W / 2 - 150, y: 552, w: 300, h: 58 };
  const unlockedSel = PROGRESS.isUnlocked(sel);
  drawButton(go, unlockedSel ? '开始这一关' : '尚未解锁', unlockedSel,
    inRect(go, mouse.x, mouse.y), 'Enter / A');
  txt('←→ / AD 选关　·　Enter / A 开始　·　Esc / B 返回', W / 2, 632, 12.5, 600, 'rgba(150,180,210,0.62)', 'center');
}

function drawLevelUpScreen() {
  dimBackdrop();
  const legacy = !!state.legacyMode;
  txt(legacy ? '遗 产 强 化' : '升 级 !', W / 2, 88, 42, 800, '#ffe066', 'center');

  const total = state.lvTotal || 1;
  const done = Math.max(0, total - (state.pendingLevelUps || 1));
  txt((legacy ? '继承上一关的战力　·　' : '') +
    '免费强化　Lv.' + state.level +
    (total > 1 ? '　·　第 ' + (done + 1) + ' / ' + total + ' 次' : ''),
    W / 2, 136, 16, 600, 'rgba(190,215,240,0.92)', 'center');
  txt('不需要花 ◆，点一下就拿走　·　不点会倒计时自动拿「推荐」',
    W / 2, 160, 12, 500, 'rgba(150,180,210,0.65)', 'center');

  const rects = cardRects(state.offer.length);
  const padSel = PAD.connected ? (state.sel || 0) : -1;
  state.offer.forEach((it, i) => {
    drawCard(rects[i], it, inRect(rects[i], mouse.x, mouse.y) || i === padSel, i, {
      theme: 'upgrade',
      recommend: i === state.recIdx,
    });
  });

  // 倒计时环
  const k = clamp(state.lvT / (state.lvTMax || 5), 0, 1);
  const cx = W / 2, cy = 560, r = 26;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
  ctx.strokeStyle = k > 0.35 ? '#ffd166' : '#ff8a8a';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + TAU * k);
  ctx.stroke();
  ctx.restore();
  txt(Math.max(1, Math.ceil(state.lvT)) + '', cx, cy, 18, 800, '#ffe066', 'center');

  txt('按 1 / 2 / 3 或点击卡片　·　手柄 ←→ 选　A 确认', W / 2, 612, 13, 600, 'rgba(150,180,210,0.7)', 'center');
}

function drawShopScreen() {
  dimBackdrop();
  txt('补 给 站', W / 2, 82, 38, 800, '#eaf4ff', 'center');
  txt('第 ' + (state.levelIndex + 1) + ' 关 · ' + (state.wave === 1 ? '出发前补给' : '第 ' + state.wave + ' 波结算') + '　（蓝色卡 = 花 ◆ 购买）', W / 2, 124, 15, 600, 'rgba(180,205,230,0.85)', 'center');
  txt('◆ ' + Math.round(state.materials), W / 2, 164, 26, 800, '#ffd166', 'center');

  const st = player.stats;
  txt('伤害 x' + st.damage.toFixed(2) + '　攻速 x' + st.atkSpeed.toFixed(2) +
    '　生命 ' + Math.round(st.maxHp) + '　护甲 ' + st.armor +
    '　暴击 ' + Math.round(st.crit * 100) + '%　武器 ' + player.weapons.length + '/' + player.slots,
    W / 2, 198, 13, 600, 'rgba(160,195,225,0.8)', 'center');

  const rects = cardRects(4, 258, 238, 20);
  const padSel = PAD.connected ? (state.sel || 0) : -1;
  state.shop.items.forEach((it, i) => {
    const hov = (inRect(rects[i], mouse.x, mouse.y) || i === padSel) && !it.sold;
    drawCard(rects[i], it, hov, i, {
      theme: 'shop',
      price: it.cost,
      note: it.sold ? '已购' : null,
      dimmed: it.sold || state.materials < it.cost,
    });
  });

  const rc = 5 + state.shop.rerolls * 4;
  const canUndo = state.shop.history && state.shop.history.length > 0;
  const bu = btnUndo(), rr1 = btnReroll(), rr2 = btnContinue();
  drawButton(bu, '撤销购买', canUndo, inRect(bu, mouse.x, mouse.y) || padSel === 4, 'B');
  drawButton(rr1, '刷新 ◆' + rc, state.materials >= rc, inRect(rr1, mouse.x, mouse.y) || padSel === 5, 'R');
  drawButton(rr2, '直接开打', true, inRect(rr2, mouse.x, mouse.y) || padSel === 6, 'Y');

  txt('A / 1-4 购买　·　B 撤销上一次　·　R 刷新　·　Y 或 Enter 跳过商店直接开打', W / 2, 614, 12.5, 600, 'rgba(150,180,210,0.72)', 'center');
  txt('手柄：←→ 选卡 · A 买 · B 撤销 · Y 跳过 · Tab 看属性', W / 2, 638, 12, 600, 'rgba(110,243,197,0.62)', 'center');
}

function drawPauseScreen() {
  dimBackdrop();
  txt('已 暂 停', W / 2, 150, 46, 800, '#eaf4ff', 'center');

  const rows = [
    ['移动', 'WASD / 方向键', '左摇杆 / 十字键'],
    ['冲刺（无敌帧）', '空格', 'A'],
    ['自动开火', '—', '—'],
    ['右摇杆瞄准', '—', '右摇杆'],
    ['属性 / 商店 / 流派 / 手柄自检', 'Tab（再按关闭）', 'X / B 返回'],
    ['暂停 / 继续', 'Esc', 'Start'],
    ['静音', 'M', '—'],
  ];
  const x0 = 300, y0 = 220, rh = 34;
  txt('操作', x0, y0 - 18, 12, 700, 'rgba(150,180,210,0.6)');
  txt('键盘', x0 + 300, y0 - 18, 12, 700, 'rgba(150,180,210,0.6)');
  txt('手柄', x0 + 480, y0 - 18, 12, 700, 'rgba(150,180,210,0.6)');
  rows.forEach((r, i) => {
    const y = y0 + i * rh;
    txt(r[0], x0, y, 13, 600, 'rgba(205,222,240,0.9)');
    txt(r[1], x0 + 300, y, 13, 600, 'rgba(150,210,255,0.95)');
    txt(r[2], x0 + 480, y, 13, 600, 'rgba(110,243,197,0.95)');
  });

  txt('Esc / Start 继续', W / 2, 448, 14, 600, 'rgba(180,205,230,0.8)', 'center');

  // 日志：导出给作者用
  let logCount = 0;
  try { logCount = (JSON.parse(localStorage.getItem('spud_logs') || '[]')).length; } catch (e) { }
  const el = btnExportLogs(), cl = btnClearLogs();
  drawButton(el, '导出反馈 (' + logCount + ')', true, inRect(el, mouse.x, mouse.y), '');
  drawButton(cl, '清空本地反馈', logCount > 0, inRect(cl, mouse.x, mouse.y), '');
  txt('把对局日志导出成文件发回给作者，就能参与调参', W / 2, 514, 11.5, 500, 'rgba(150,180,210,0.6)', 'center');

  drawSchemeRow(SCHEME_Y_PAUSE, '操作方式（点一下切换）');
  txt(schemeHint(), W / 2, 628, 12, 600, 'rgba(150,190,225,0.7)', 'center');
  txt(padLabel(), W / 2, 654, 11.5, 600, PAD.connected ? 'rgba(110,243,197,0.8)' : 'rgba(255,190,120,0.55)', 'center');
}

function btnExportLogs() { return { x: W / 2 - 250, y: 466, w: 230, h: 34 }; }
function btnClearLogs() { return { x: W / 2 + 20, y: 466, w: 230, h: 34 }; }

// ============ 27.5 死亡演出 + 战绩复盘 ============
const DEATH_RATINGS = ['憋屈', '冤枉', '一般', '值了', '死得其所'];
const DEATH_TAGS = ['死得冤', '太难', '我菜', '差一点', '死得值', '再来一把'];

function killerText(k) {
  if (!k || !k.type) return '你被乱军淹没了';
  const nm = (ENEMIES[k.type] && ENEMIES[k.type].name) || '不知名的东西';
  return '被 ' + nm + (k.crit ? ' 的暴击' : '') + ' 打死（-' + (k.dmg || 0) + '）';
}

function drawDyingOverlay() {
  const t = clamp(1 - state.dyingT / 1.9, 0, 1);

  ctx.fillStyle = 'rgba(90,0,12,' + (0.12 + 0.3 * t) + ')';
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, H * 0.85);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(120,0,16,' + (0.6 * t) + ')');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  ctx.translate(W / 2, H / 2 - 40);
  const s = 1 + (1 - t) * 0.7;
  ctx.scale(s, s);
  ctx.globalAlpha = clamp(t * 1.8, 0, 1);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  setFont(64, 800);
  ctx.fillStyle = '#ff5d6c';
  ctx.fillText('你 倒 下 了', 0, 0);
  ctx.restore();

  if (t > 0.5) {
    ctx.save();
    ctx.globalAlpha = clamp((t - 0.5) * 2, 0, 1);
    txt(killerText(state.killer), W / 2, H / 2 + 30, 18, 700, 'rgba(255,170,180,0.9)', 'center');
    ctx.restore();
  }
}

function openDeathReview() {
  state.review = {
    death: true,
    wave: state.wave,
    levelIndex: state.levelIndex,
    charLevel: state.level,
    kills: state.kills,
    comboBest: state.comboBest,
    runTime: state.runTime,
    killer: state.killer || {},
    weapons: player.weapons.map(w => ({ key: w.key, lv: w.lv || 1 })),
    rating: 0, tags: {}, text: '', submitted: false,
  };
  state.sel = 0;
  showFeedbackInput({ x: 340, y: 386, w: 600, h: 92 });
}

function submitDeathReview(skip) {
  const rv = state.review;
  if (!rv || rv.submitted) return;
  rv.submitted = true;
  logEvent({
    type: 'death-review',
    rating: rv.rating,
    skipped: !!skip || rv.rating === 0,
    tags: Object.keys(rv.tags).filter(k => rv.tags[k]),
    text: (rv.text || '').slice(0, 600),
    killer: rv.killer ? rv.killer.type : '',
    wave: rv.wave,
    charLevel: rv.charLevel,
    kills: rv.kills,
    comboBest: rv.comboBest,
    runTime: Math.round(rv.runTime || 0),
  });
}

function restartFromDeath(skip) {
  submitDeathReview(skip);
  hideFeedbackInput();
  startRun();
}

function btnDeathSubmit() { return { x: W / 2 - 235, y: 492, w: 220, h: 56 }; }
function btnDeathSkip() { return { x: W / 2 + 15, y: 492, w: 220, h: 56 }; }

function drawDeadScreen() {
  dimBackdrop();
  const rv = state.review || {};

  const g = ctx.createRadialGradient(W / 2, 110, 20, W / 2, 110, 520);
  g.addColorStop(0, 'rgba(255,60,80,0.16)');
  g.addColorStop(1, 'rgba(255,60,80,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  txt('阵 亡', W / 2, 56, 44, 800, '#ff5d6c', 'center');
  txt(killerText(rv.killer), W / 2, 102, 17, 700, 'rgba(255,170,180,0.95)', 'center');

  const mm = Math.floor((rv.runTime || 0) / 60);
  const ss = Math.floor((rv.runTime || 0) % 60);
  txt('第 ' + ((rv.levelIndex || 0) + 1) + ' 关 · 第 ' + rv.wave + ' 波　·　Lv.' + rv.charLevel +
    '　·　击杀 ' + rv.kills + '　·　最高连杀 ×' + (rv.comboBest || 0) +
    '　·　存活 ' + mm + ':' + String(ss).padStart(2, '0'),
    W / 2, 138, 14, 600, 'rgba(200,220,240,0.9)', 'center');

  // 本局 build
  const ws = rv.weapons || [];
  let wx = W / 2 - (ws.length * 76) / 2;
  for (const w of ws) {
    const def = WEAPONS[w.key];
    if (!def) continue;
    const cc = CLS_COLOR[def.cls];
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    rr(wx, 158, 68, 46, 10); ctx.fill();
    ctx.strokeStyle = rgbaHex(cc, 0.4);
    ctx.lineWidth = 1.2;
    rr(wx, 158, 68, 46, 10); ctx.stroke();
    drawWeaponGlyph(w.key, wx + 34, 178, 22, def.color);
    txt('Lv' + w.lv, wx + 34, 196, 9.5, 700, '#ffd166', 'center');
    ctx.restore();
    wx += 76;
  }

  txt('这次死得服不服？（按 1-5 或点击）', W / 2, 226, 16, 700, 'rgba(220,235,255,0.95)', 'center');
  drawRatingRow(246, rv, DEATH_RATINGS);
  drawTagRow(330, rv, DEATH_TAGS);

  txt('想说什么写两句（可选）', W / 2, 374, 12, 600, 'rgba(150,180,210,0.6)', 'center');

  const b = btnDeathSubmit();
  const kb = btnDeathSkip();
  drawButton(b, '提交并重开', true, inRect(b, mouse.x, mouse.y), 'A / Enter');
  drawButton(kb, '跳过', true, inRect(kb, mouse.x, mouse.y), 'B / Esc');
  txt('手柄 A 提交　·　B 跳过　　键盘 Enter 提交　·　Esc 跳过　·　R 直接重开',
    W / 2, 572, 12, 600, 'rgba(140,170,200,0.55)', 'center');
}

function drawLevelClearScreen() {
  dimBackdrop();
  txt('第 ' + (state.levelIndex + 1) + ' 关 · 通 过 !', W / 2, 236, 46, 800, '#6ef3c5', 'center');
  txt('10 波全部撑过　·　累计击杀 ' + state.kills, W / 2, 300, 19, 600, 'rgba(230,240,255,0.9)', 'center');
  txt('Lv.' + state.level + '　武器 ' + player.weapons.length + ' / ' + player.slots, W / 2, 338, 16, 500, 'rgba(180,205,230,0.8)', 'center');

  if (state.levelIndex + 1 < LEVELS.length) {
    txt('已解锁：' + LEVELS[state.levelIndex + 1].title + ' · ' + LEVELS[state.levelIndex + 1].name,
      W / 2, 380, 15, 700, 'rgba(255,209,102,0.9)', 'center');
    const r = { x: W / 2 - 235, y: 428, w: 220, h: 58 };
    const r2 = { x: W / 2 + 15, y: 428, w: 220, h: 58 };
    drawButton(r, '进入下一关', true, inRect(r, mouse.x, mouse.y), 'Enter / A');
    drawButton(r2, '回到选关', true, inRect(r2, mouse.x, mouse.y), 'Esc / B');
  } else {
    const r = { x: W / 2 - 150, y: 420, w: 300, h: 60 };
    drawButton(r, '回到选关', true, inRect(r, mouse.x, mouse.y), 'Enter / A');
  }
}

function drawWinScreen() {
  dimBackdrop();
  txt('全 部 通 关 !', W / 2, 240, 54, 800, '#ffe066', 'center');
  txt('三关三十波，你活下来了　·　累计击杀 ' + state.kills, W / 2, 308, 19, 600, 'rgba(230,240,255,0.9)', 'center');
  txt('可以回选关挑一关重打，或者试试更难的关卡', W / 2, 348, 14, 500, 'rgba(170,200,230,0.75)', 'center');
  const r = { x: W / 2 - 130, y: 408, w: 260, h: 60 };
  drawButton(r, '回到选关', true, inRect(r, mouse.x, mouse.y), 'Enter / A');
}

// ============ 28. 主渲染 ============
function render() {
  ctx.save();
  if (state.shake > 0.1) ctx.translate(rnd(-state.shake, state.shake), rnd(-state.shake, state.shake));

  drawArena();
  const showField = state.phase !== 'title' && state.phase !== 'stageselect';
  if (showField) {
    drawHazards();
    drawModeObjects();
    drawPickups();
    drawEnemies();
    drawBlasts();
    drawBullets();
    drawPlayer();
    if (state.lvFx > 0) drawLevelUpFx();
    drawSlashes();
    drawParticles();
    drawTexts();
  }
  ctx.restore();

  if (state.phase === 'title') { drawTitle(); return; }
  if (state.phase === 'stageselect') { drawStageSelect(); return; }
  if (state.phase === 'gmpass') { drawGmPass(); return; }
  if (state.phase === 'gm') { drawGm(); return; }

  if (state.phase !== 'shop' && state.phase !== 'levelup' && state.phase !== 'review' && state.phase !== 'info') drawHUD();

  // 触屏控件只在战斗中画
  if (state.phase === 'playing' && (INPUT.scheme === 'touch' || INPUT.scheme === 'gyro')) {
    drawTouchControls();
  }
  // 战斗内升级三选一
  if (state.phase === 'playing' && state.lvPick) drawInlinePick();

  switch (state.phase) {
    case 'levelup': drawLevelUpScreen(); break;
    case 'shop': drawShopScreen(); break;
    case 'review': drawReviewScreen(); break;
    case 'info': drawInfoPanel(); break;
    case 'paused': drawPauseScreen(); break;
    case 'dying': drawDyingOverlay(); break;
    case 'dead': drawDeadScreen(); break;
    case 'levelclear': drawLevelClearScreen(); break;
    case 'win': drawWinScreen(); break;
  }
  drawBanner();
  drawToast();
  drawPortraitHint();
}

// 升级演出：全部画在主角身上（玩家眼睛一直盯着角色，不看顶部文字）
function drawLevelUpFx() {
  const p = player;
  const t = clamp(1 - state.lvFx / (state.lvFxMax || 1.05), 0, 1);

  ctx.save();
  ctx.translate(p.x, p.y);

  // 1. 身体整体发光（白色内芯 + 金色外扩）
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g1 = ctx.createRadialGradient(0, 0, 4, 0, 0, 90 * (0.6 + t * 0.9));
  g1.addColorStop(0, 'rgba(255,240,190,' + (0.55 * (1 - t * 0.3)) + ')');
  g1.addColorStop(0.45, 'rgba(255,209,102,' + (0.3 * (1 - t * 0.4)) + ')');
  g1.addColorStop(1, 'rgba(255,209,102,0)');
  ctx.fillStyle = g1;
  ctx.beginPath(); ctx.arc(0, 0, 90 * (0.6 + t * 0.9), 0, TAU); ctx.fill();
  ctx.restore();

  // 2. 地面光环快速收缩 → 像"吸能"
  for (let k = 0; k < 3; k++) {
    const kt = (t + k / 3) % 1;
    ctx.strokeStyle = rgbaHex('#ffe066', 0.6 * (1 - kt));
    ctx.lineWidth = 3 * (1 - kt) + 1;
    ctx.beginPath(); ctx.arc(0, 0, 20 + (1 - kt) * 70, 0, TAU); ctx.stroke();
  }

  // 3. 向上的箭头
  for (let k = 0; k < 3; k++) {
    const off = (t * 2.2 - k * 0.33);
    if (off < 0 || off > 1.3) continue;
    const yy = -74 - off * 40;
    const a = (1 - off / 1.3) * 0.9;
    ctx.strokeStyle = rgbaHex('#ffe066', a);
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const cw = 13;
    ctx.beginPath();
    ctx.moveTo(-cw, yy + 7); ctx.lineTo(0, yy - 3); ctx.lineTo(cw, yy + 7);
    ctx.stroke();
  }

  // 4. 头顶 LV 变化
  const lvY = -52 - t * 8;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  setFont(13, 800);
  ctx.fillStyle = 'rgba(170,200,230,0.9)';
  ctx.fillText('LV.' + (state.lvFrom || state.level), -26, lvY);
  setFont(15, 800);
  ctx.fillStyle = 'rgba(200,220,240,0.8)';
  ctx.fillText('→', 2, lvY);
  setFont(22, 800);
  ctx.fillStyle = '#ffe066';
  ctx.fillText('LV.' + (state.lvTo || state.level), 30, lvY);

  // 5. 闪白闪光
  if (t > 0.55) {
    const f = Math.sin((t - 0.55) / 0.45 * Math.PI);
    ctx.globalAlpha = f * 0.55;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, 0, p.r * 1.4, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

// 新怪登场横幅
function drawBanner() {
  const b = state.banner;
  if (!b) return;
  const t = 1 - b.t / b.max;
  const a = b.t > b.max - 0.3 ? (b.max - b.t) / 0.3 : (b.t < 0.5 ? b.t / 0.5 : 1);
  const y = 210 - (1 - clamp(t * 4, 0, 1)) * 30;
  ctx.save();
  ctx.globalAlpha = clamp(a, 0, 1);

  ctx.fillStyle = 'rgba(6,10,18,0.82)';
  rr(W / 2 - 250, y - 52, 500, 104, 16); ctx.fill();
  ctx.strokeStyle = rgbaHex(b.color, 0.7);
  ctx.lineWidth = 2;
  rr(W / 2 - 250, y - 52, 500, 104, 16); ctx.stroke();

  txt(b.title, W / 2, y - 24, 13, 800, rgbaHex(b.color, 0.9), 'center');
  txt(b.name, W / 2, y + 6, 30, 800, '#eaf4ff', 'center');
  txt(b.tip, W / 2, y + 36, 13, 600, 'rgba(190,215,240,0.85)', 'center');
  ctx.restore();
}

// ============ 28.5 波次评分面板（测试期用） ============
const REVIEW_TAGS = ['太简单', '难度刚好', '太难', '看不清', '怪太多', '很爽'];
const RATING_LABELS = ['憋屈', '平淡', '一般', '不错', '爆炸爽'];

function ratingRects(y) {
  const n = 5, w = 170, gap = 16, h = 62;
  const total = n * w + (n - 1) * gap;
  const x0 = (W - total) / 2;
  const yy = y == null ? 176 : y;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (w + gap), y: yy, w, h }));
}
function tagRects(y) {
  const n = REVIEW_TAGS.length, w = 148, gap = 12, h = 36;
  const total = n * w + (n - 1) * gap;
  const x0 = (W - total) / 2;
  const yy = y == null ? 266 : y;
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (w + gap), y: yy, w, h }));
}
function btnReviewSubmit() { return { x: W / 2 - 235, y: 468, w: 220, h: 56 }; }
function btnReviewSkip() { return { x: W / 2 + 15, y: 468, w: 220, h: 56 }; }

function setRating(n) {
  if (!state.review) return;
  state.review.rating = n;
  SFX.pickup();
}

// 评分 / 标签两行，波次复盘和死亡复盘共用
function drawRatingRow(y, rv, labels) {
  ratingRects(y).forEach((r, i) => {
    const on = rv.rating === i + 1;
    const hov = inRect(r, mouse.x, mouse.y);
    ctx.save();
    ctx.fillStyle = on ? 'rgba(255,209,102,0.22)' : hov ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.04)';
    rr(r.x, r.y, r.w, r.h, 12); ctx.fill();
    ctx.lineWidth = on ? 2.5 : 1.4;
    ctx.strokeStyle = on ? '#ffd166' : 'rgba(140,190,255,0.25)';
    rr(r.x, r.y, r.w, r.h, 12); ctx.stroke();
    txt(String(i + 1), r.x + r.w / 2, r.y + 22, 21, 800, on ? '#ffd166' : '#eaf4ff', 'center');
    txt(labels[i], r.x + r.w / 2, r.y + 45, 12, 600, on ? 'rgba(255,209,102,0.95)' : 'rgba(180,205,230,0.8)', 'center');
    ctx.restore();
  });
}

function drawTagRow(y, rv, tags) {
  tagRects(y).forEach((r, i) => {
    const key = tags[i];
    const on = !!rv.tags[key];
    const hov = inRect(r, mouse.x, mouse.y) || (PAD.connected && (state.tagIdx || 0) === i);
    ctx.save();
    ctx.fillStyle = on ? 'rgba(95,184,255,0.25)' : hov ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.03)';
    rr(r.x, r.y, r.w, r.h, 18); ctx.fill();
    ctx.lineWidth = on ? 2 : 1.2;
    ctx.strokeStyle = on ? '#5fb8ff' : 'rgba(140,190,255,0.22)';
    rr(r.x, r.y, r.w, r.h, 18); ctx.stroke();
    txt(key, r.x + r.w / 2, r.y + r.h / 2, 13, 600, on ? '#cfe8ff' : 'rgba(180,205,230,0.85)', 'center');
    ctx.restore();
  });
}

function drawReviewScreen() {
  dimBackdrop();
  const rv = state.review;
  if (!rv) return;

  txt('第 ' + rv.wave + ' 波 · 结 算', W / 2, 58, 32, 800, '#eaf4ff', 'center');
  txt('击杀 ' + rv.kills + (rv.escaped ? '　·　逃跑 ' + rv.escaped + '（没收益）' : '') +
    '　·　受伤 ' + rv.dmgTaken + '　·　剩余生命 ' + rv.hpPct +
    '%　·　Lv.' + rv.level + '　·　武器 ' + rv.weapons + '/' + rv.slots,
    W / 2, 98, 13.5, 600, 'rgba(170,200,230,0.9)', 'center');

  txt('这波打起来怎么样？（按 1-5 或点击）', W / 2, 142, 17, 700, 'rgba(220,235,255,0.95)', 'center');

  drawRatingRow(176, rv, RATING_LABELS);
  drawTagRow(266, rv, REVIEW_TAGS);

  txt('想说什么写两句（可选）', W / 2, 320, 12, 600, 'rgba(150,180,210,0.6)', 'center');

  const sb = btnReviewSubmit();
  const kb = btnReviewSkip();
  drawButton(sb, '提交并继续', true, inRect(sb, mouse.x, mouse.y), 'A / Enter');
  drawButton(kb, '跳过', true, inRect(kb, mouse.x, mouse.y), 'B / Esc');
  txt('手柄 A 提交　·　B 跳过　　键盘 Enter 提交　·　Esc 跳过', W / 2, 552, 12.5, 600, 'rgba(150,180,210,0.65)', 'center');
}

// ============ 28.55 属性页 / 商店概率页（Tab 打开） ============
function infoTabRects() {
  const w = 150, gap = 14, n = 4;
  const total = n * w + (n - 1) * gap;
  const x0 = (W - total) / 2;
  return [
    { x: x0, y: 96, w, h: 38, id: 'stats' },
    { x: x0 + (w + gap), y: 96, w, h: 38, id: 'pool' },
    { x: x0 + 2 * (w + gap), y: 96, w, h: 38, id: 'syn' },
    { x: x0 + 3 * (w + gap), y: 96, w, h: 38, id: 'pad' },
  ];
}

function openInfo(from) {
  state.infoBack = from || state.phase;
  state.phase = 'info';
  state.infoTab = state.infoTab || 'stats';
}
function closeInfo() {
  state.phase = state.infoBack || 'playing';
  state.infoBack = null;
}

function drawTabBtn(r, label, on, hov) {
  ctx.save();
  ctx.fillStyle = on ? 'rgba(255,209,102,0.18)' : hov ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.035)';
  rr(r.x, r.y, r.w, r.h, 10); ctx.fill();
  ctx.lineWidth = on ? 2 : 1.2;
  ctx.strokeStyle = on ? '#ffd166' : 'rgba(140,190,255,0.25)';
  rr(r.x, r.y, r.w, r.h, 10); ctx.stroke();
  txt(label, r.x + r.w / 2, r.y + r.h / 2, 14, 700, on ? '#ffd166' : 'rgba(200,220,240,0.85)', 'center');
  ctx.restore();
}

function drawStatsTab() {
  const cols = 3, cw = 360, ch = 78, gap = 16;
  const x0 = (W - (cols * cw + (cols - 1) * gap)) / 2;
  const y0 = 152;
  STAT_DEFS.forEach((d, i) => {
    const cx = x0 + (i % cols) * (cw + gap);
    const cy = y0 + Math.floor(i / cols) * (ch + 10);
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    rr(cx, cy, cw, ch, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(140,190,255,0.16)';
    ctx.lineWidth = 1.2;
    rr(cx, cy, cw, ch, 12); ctx.stroke();
    txt(d.n, cx + 16, cy + 22, 15, 700, '#cfe0f2');
    txt(d.f(player.stats[d.k]), cx + cw - 16, cy + 22, 20, 800, '#eaf4ff', 'right');
    txt(d.d, cx + 16, cy + 50, 11.5, 400, 'rgba(150,180,210,0.72)');
    ctx.restore();
  });

  // 当前武器
  const wy = y0 + 5 * (ch + 10) + 6;
  txt('武器 ' + player.weapons.length + ' / ' + player.slots, 84, wy + 14, 14, 700, 'rgba(180,205,230,0.9)');
  const synList = calcSyn().list;
  txt('联动：' + (synList.length ? synList.map(s => s.name).join(' · ') : '无（凑武器类型可触发）'),
    W - 84, wy + 14, 13, 700, synList.length ? 'rgba(110,243,197,0.9)' : 'rgba(150,180,210,0.6)', 'right');
  let wx = 84;
  for (const w of player.weapons) {
    const def = WEAPONS[w.key];
    const cc = CLS_COLOR[def.cls];
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    rr(wx, wy + 28, 168, 44, 10); ctx.fill();
    ctx.strokeStyle = rgbaHex(cc, 0.4);
    ctx.lineWidth = 1.2;
    rr(wx, wy + 28, 168, 44, 10); ctx.stroke();
    drawWeaponGlyph(w.key, wx + 26, wy + 50, 24, def.color);
    txt(def.name, wx + 50, wy + 42, 13, 700, '#eaf4ff');
    txt('Lv' + (w.lv || 1) + '　' + def.tag + '　x' + wMult(w).toFixed(2), wx + 50, wy + 60, 10.5, 600, cc);
    ctx.restore();
    wx += 178;
  }
}

function drawPoolTab() {
  const luck = player.stats.luck;
  const w = rarityWeights(luck);
  txt('当前幸运 ' + Math.round(luck) + '　→　普通 ' + Math.round(w.common * 100) + '%　·　稀有 ' +
    Math.round(w.rare * 100) + '%　·　史诗 ' + Math.round(w.epic * 100) + '%',
    W / 2, 156, 15, 700, '#ffd166', 'center');
  txt('幸运越高，稀有/史诗权重越大；权重 = 基础值 + 幸运加成后归一化',
    W / 2, 178, 11.5, 400, 'rgba(150,180,210,0.7)', 'center');

  const list = [RARITY.common, RARITY.rare, RARITY.epic];
  const probs = [w.common, w.rare, w.epic];
  const cw = 300, gap = 20;
  const x0 = (W - (3 * cw + 2 * gap)) / 2;
  list.forEach((r, i) => {
    const cx = x0 + i * (cw + gap), cy = 196;
    ctx.save();
    ctx.fillStyle = rgbaHex(r.color, 0.08);
    rr(cx, cy, cw, 86, 12); ctx.fill();
    ctx.strokeStyle = rgbaHex(r.color, 0.55);
    ctx.lineWidth = 1.6;
    rr(cx, cy, cw, 86, 12); ctx.stroke();
    txt(r.name, cx + 16, cy + 24, 17, 800, r.color);
    txt(Math.round(probs[i] * 100) + '%', cx + cw - 16, cy + 24, 22, 800, r.color, 'right');
    txt('效果 x' + r.power.toFixed(2) + '　价格 x' + r.price.toFixed(1), cx + 16, cy + 54, 12, 600, 'rgba(200,220,240,0.85)');
    txt('基础权重 ' + r.w, cx + 16, cy + 72, 11, 400, 'rgba(150,180,210,0.7)');
    ctx.restore();
  });

  txt('商品池　' + SHOP_POOL.length + ' 项（武器 ' +
    SHOP_POOL.filter(i => i.kind === 'weapon').length + ' · 属性 ' +
    SHOP_POOL.filter(i => i.kind === 'stat').length + ' · 特殊 ' +
    SHOP_POOL.filter(i => i.kind === 'special').length +
    '）　价格随波次/关卡上浮', W / 2, 312, 13, 700, 'rgba(200,220,240,0.9)', 'center');

  const cols = 4, iw = 288, ih = 44, gx = 12, gy = 8;
  const ix0 = (W - (cols * iw + (cols - 1) * gx)) / 2;
  const iy0 = 336;
  SHOP_POOL.forEach((it, i) => {
    const cx = ix0 + (i % cols) * (iw + gx);
    const cy = iy0 + Math.floor(i / cols) * (ih + gy);
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.035)';
    rr(cx, cy, iw, ih, 9); ctx.fill();
    if (it.wk) drawWeaponGlyph(it.wk, cx + 20, cy + ih / 2, 20, it.color);
    else txt(it.icon || '★', cx + 20, cy + ih / 2, 15, 700, it.color, 'center');
    txt(it.name, cx + 40, cy + 16, 13, 700, '#e6f0fa');
    txt(it.kind === 'weapon' ? '武器' : it.kind === 'stat' ? '属性' : '特殊', cx + 40, cy + 32, 10, 500, 'rgba(150,180,210,0.75)');
    txt('◆' + it.cost, cx + iw - 14, cy + ih / 2, 13, 800, '#ffd166', 'right');
    ctx.restore();
  });
}

function drawSynergyTab() {
  const s = calcSyn();
  const c = s.counts;
  txt('近战 ' + c.melee + '　远程 ' + c.ranged + '　环绕 ' + c.aura +
    '　总武器 ' + c.total + '　最高武器等级 Lv' + c.maxLv,
    W / 2, 152, 14, 700, 'rgba(200,220,240,0.9)', 'center');

  const cw = 620, ch = 60, gap = 11;
  const x0 = (W - cw) / 2;
  SYNERGIES.forEach((d, i) => {
    const on = s.list.indexOf(d) >= 0;
    const y = 174 + i * (ch + gap);
    ctx.save();
    ctx.fillStyle = on ? 'rgba(110,243,197,0.10)' : 'rgba(255,255,255,0.03)';
    rr(x0, y, cw, ch, 12); ctx.fill();
    ctx.lineWidth = on ? 2 : 1.2;
    ctx.strokeStyle = on ? 'rgba(110,243,197,0.7)' : 'rgba(140,190,255,0.18)';
    rr(x0, y, cw, ch, 12); ctx.stroke();
    txt(d.name, x0 + 18, y + 21, 16, 800, on ? '#6ef3c5' : 'rgba(180,205,230,0.75)');
    txt(on ? '已激活' : '未激活', x0 + cw - 18, y + 21, 12, 700,
      on ? '#6ef3c5' : 'rgba(150,180,210,0.55)', 'right');
    txt(d.need, x0 + 18, y + 42, 11.5, 600, 'rgba(150,180,210,0.85)');
    txt(d.desc, x0 + 230, y + 42, 12.5, 600,
      on ? 'rgba(110,243,197,0.95)' : 'rgba(190,210,230,0.7)');
    ctx.restore();
  });

  txt('两条路都能变强：把升级全怼同一把武器（专精，指数成长），或凑武器类型触发联动（上限更高）',
    W / 2, 660, 12, 600, 'rgba(150,180,210,0.65)', 'center');
}

function drawInfoPanel() {
  dimBackdrop();
  const tab = state.infoTab || 'stats';
  const titles = { stats: '角 色 属 性', pool: '商 店 与 概 率', syn: '流 派 联 动', pad: '手 柄 自 检' };
  txt(titles[tab] || titles.stats, W / 2, 58, 30, 800, '#eaf4ff', 'center');

  infoTabRects().forEach(r => {
    const label = r.id === 'stats' ? '1 属性'
      : r.id === 'pool' ? '2 商店'
        : r.id === 'syn' ? '3 流派' : '4 手柄';
    drawTabBtn(r, label, tab === r.id, inRect(r, mouse.x, mouse.y));
  });

  if (tab === 'stats') drawStatsTab();
  else if (tab === 'pool') drawPoolTab();
  else if (tab === 'syn') drawSynergyTab();
  else drawPadTab();

  hintBar('Tab / Esc 关闭　·　1-4 切页');
}

// ============ 28.57 手柄自检页 ============
const PAD_BTN_NAMES = {
  0: 'A', 1: 'B', 2: 'X', 3: 'Y',
  4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT',
  8: 'Back', 9: 'Start', 10: 'L3', 11: 'R3',
  12: '↑', 13: '↓', 14: '←', 15: '→', 16: 'Home',
};
const PAD_BINDINGS = [
  ['A（0）', '确认 / 冲刺 / 选择'],
  ['B（1）', '返回 / 跳过'],
  ['X（2）', '打开属性页'],
  ['Y（3）', '—'],
  ['十字键 ←→', '菜单左右选择'],
  ['左摇杆', '移动 / 菜单选择'],
  ['右摇杆', '瞄准（覆盖自动锁敌）'],
  ['Start（9）', '暂停 / 继续'],
];

function drawPadTab() {
  const connected = PAD.connected;

  ctx.save();
  ctx.fillStyle = connected ? 'rgba(110,243,197,0.10)' : 'rgba(255,190,120,0.10)';
  rr(W / 2 - 380, 148, 760, 42, 10); ctx.fill();
  ctx.strokeStyle = connected ? 'rgba(110,243,197,0.6)' : 'rgba(255,190,120,0.6)';
  ctx.lineWidth = 1.4;
  rr(W / 2 - 380, 148, 760, 42, 10); ctx.stroke();
  txt(connected ? '✓ 已连接：' + PAD.id : '✗ 未检测到手柄 —— 按一下手柄任意键，或换个 USB 口 / 用有线模式',
    W / 2, 169, 14, 700, connected ? '#6ef3c5' : '#ffbe78', 'center');
  ctx.restore();

  // 实时按键灯
  txt('按下按键，对应格子会亮', W / 2, 214, 13, 600, 'rgba(180,205,230,0.85)', 'center');
  const keys = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  const bw2 = 72, bh2 = 46, gap = 10;
  const cols = 8;
  const x0 = (W - (cols * bw2 + (cols - 1) * gap)) / 2;
  keys.forEach((k, i) => {
    const cx = x0 + (i % cols) * (bw2 + gap);
    const cy = 236 + Math.floor(i / cols) * (bh2 + gap);
    const v = (PAD.raw && PAD.raw[k]) || 0;
    const on = v > 0.5;
    ctx.save();
    ctx.fillStyle = on ? 'rgba(255,209,102,0.35)' : 'rgba(255,255,255,0.04)';
    rr(cx, cy, bw2, bh2, 10); ctx.fill();
    ctx.lineWidth = on ? 2.4 : 1.2;
    ctx.strokeStyle = on ? '#ffd166' : 'rgba(140,190,255,0.2)';
    rr(cx, cy, bw2, bh2, 10); ctx.stroke();
    txt(PAD_BTN_NAMES[k] || ('#' + k), cx + bw2 / 2, cy + 17, 13, 800, on ? '#ffe066' : 'rgba(190,210,230,0.75)', 'center');
    txt(String(k), cx + bw2 / 2, cy + 33, 10, 600, 'rgba(150,180,210,0.6)', 'center');
    ctx.restore();
  });

  // 摇杆
  const ax = (PAD.axes && PAD.axes[0]) || 0;
  const ay = (PAD.axes && PAD.axes[1]) || 0;
  const rx = (PAD.axes && PAD.axes[2]) || 0;
  const ry = (PAD.axes && PAD.axes[3]) || 0;
  [['左摇杆', ax, ay, 300], ['右摇杆', rx, ry, 460]].forEach(([nm, vx, vy, cx]) => {
    const cy = 430;
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    ctx.beginPath(); ctx.arc(cx, cy, 40, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(140,190,255,0.25)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, 40, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(140,190,255,0.12)';
    ctx.beginPath(); ctx.moveTo(cx - 40, cy); ctx.lineTo(cx + 40, cy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, cy - 40); ctx.lineTo(cx, cy + 40); ctx.stroke();
    ctx.fillStyle = '#5fb8ff';
    ctx.beginPath(); ctx.arc(cx + vx * 32, cy + vy * 32, 7, 0, TAU); ctx.fill();
    txt(nm, cx, cy + 56, 12, 700, 'rgba(180,205,230,0.85)', 'center');
    txt(vx.toFixed(2) + ' , ' + vy.toFixed(2), cx, cy + 72, 10.5, 600, 'rgba(150,180,210,0.65)', 'center');
    ctx.restore();
  });

  // 键位表
  const lx = 640;
  txt('当前键位', lx, 366, 13, 800, 'rgba(200,220,240,0.9)');
  PAD_BINDINGS.forEach((row, i) => {
    txt(row[0], lx, 392 + i * 26, 12, 700, '#5fb8ff');
    txt(row[1], lx + 96, 392 + i * 26, 12, 500, 'rgba(190,210,230,0.85)');
  });
  txt('如果你的手柄 A/B 反了（任天堂布局），告诉我，我加个交换开关',
    W / 2, 640, 11.5, 600, 'rgba(150,180,210,0.55)', 'center');
}

// 玩家把本地日志导出成一个文件，发给作者（下载版没有本地服务端时用这个）
function exportLogs() {
  let arr = [];
  try { arr = JSON.parse(localStorage.getItem('spud_logs') || '[]'); } catch (e) { }
  if (!arr.length) {
    addText(W / 2, H / 2, '本地还没有日志记录', '#ff9f68', 16);
    return;
  }
  const lines = arr.map(o => JSON.stringify(o)).join('\n');
  const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'spud-feedback-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.jsonl';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
  addText(W / 2, H / 2, '已导出 ' + arr.length + ' 条日志', '#6ef3c5', 16);
  SFX.pickup();
}

function clearLogs() {
  try { localStorage.setItem('spud_logs', '[]'); } catch (e) { }
  addText(W / 2, H / 2, '本地日志已清空', '#ff9f68', 15);
  SFX.deny();
}

// ============ 28.58 GM 后台（F9 + 密码） ============
let GM_UNLOCKED = false;   // 本次会话内解锁过就一直有效（开局重置也要保留）
const GM_STATS = [
  { k: 'damage', n: '伤害倍率', step: 0.1, dec: 2 },
  { k: 'atkSpeed', n: '攻击速度', step: 0.1, dec: 2 },
  { k: 'crit', n: '暴击率', step: 0.05, dec: 0, pct: true },
  { k: 'critMult', n: '暴击伤害', step: 0.25, dec: 2 },
  { k: 'maxHp', n: '生命上限', step: 20, dec: 0 },
  { k: 'regen', n: '回血/秒', step: 0.5, dec: 1 },
  { k: 'armor', n: '护甲', step: 1, dec: 0 },
  { k: 'shieldMax', n: '护盾上限', step: 10, dec: 0 },
  { k: 'lifesteal', n: '吸血', step: 0.02, dec: 0, pct: true },
  { k: 'dodge', n: '闪避', step: 0.05, dec: 0, pct: true },
  { k: 'speed', n: '移动速度', step: 20, dec: 0 },
  { k: 'pickup', n: '拾取范围', step: 20, dec: 0 },
  { k: 'luck', n: '幸运', step: 1, dec: 0 },
  { k: 'xpGain', n: '经验加成', step: 0.1, dec: 2 },
  { k: 'matGain', n: '材料加成', step: 0.1, dec: 2 },
];

function toggleGm() {
  if (state.phase === 'gm') { closeGm(); return; }
  if (state.gmUnlocked) { openGm(); return; }
  state.gmBack = state.phase;
  state.gmPass = '';
  state.gmErr = 0;
  state.phase = 'gmpass';
}

function submitGmPass() {
  if (state.gmPass === CFG.gmPassword) {
    state.gmUnlocked = true;
    GM_UNLOCKED = true;
    state.gmErr = 0;
    openGm();
    SFX.levelup();
  } else {
    state.gmErr = 1;
    state.gmPass = '';
    SFX.deny();
  }
}

function openGm() {
  state.gmBack = state.phase === 'gm' ? state.gmBack : state.phase;
  state.phase = 'gm';
}

function closeGm() {
  state.phase = state.gmBack && state.gmBack !== 'gm' ? state.gmBack : 'paused';
  if (state.phase === 'gmpass') state.phase = 'title';
}

// 布局：所有可点区域在这里算，画和点用同一份
function gmLayout() {
  const L = { levels: [], wave: [], stats: [], tools: [] };
  const lx = 70, ly = 120;
  LEVELS.forEach((lv, i) => {
    L.levels.push({ x: lx, y: ly + i * 52, w: 300, h: 42, i, name: lv.title + ' · ' + lv.name });
  });
  const wy = ly + LEVELS.length * 52 + 16;
  L.wave.push({ x: lx, y: wy, w: 42, h: 34, d: -1 });
  L.wave.push({ x: lx + 50, y: wy, w: 90, h: 34, d: 0 });
  L.wave.push({ x: lx + 148, y: wy, w: 42, h: 34, d: 1 });
  L.tools.push({ x: lx, y: wy + 50, w: 300, h: 40, id: 'jump', name: '立刻进入（用当前波次）' });

  const sx = 420, sy = 120, rowH = 31, colW = 244;
  GM_STATS.forEach((s, i) => {
    const col = i < 8 ? 0 : 1;
    const row = i < 8 ? i : i - 8;
    const x = sx + col * colW, y = sy + row * rowH;
    L.stats.push({
      k: s.k, def: s, labelX: x + 4,
      minus: { x: x + 150, y: y + 3, w: 26, h: 22 },
      plus: { x: x + 180, y: y + 3, w: 26, h: 22 },
      y,
    });
  });

  const tx = 910, ty = 120;
  const tools = [
    ['mat', '材料 +500'],
    ['mat2', '材料 +5000'],
    ['xp', '经验 +50'],
    ['lvl', '等级 +1（送一次升级）'],
    ['heal', '回满血 + 满护盾'],
    ['god', '无敌：' + (state.god ? '开' : '关')],
    ['clear', '清空场上敌人'],
    ['boss', '立刻刷一只 BOSS'],
    ['clearlvl', '一键过关（进入下一关）'],
    ['unlock', '解锁全部关卡'],
    ['close', '关闭后台（Esc）'],
  ];
  tools.forEach((t, i) => {
    L.tools.push({ x: tx, y: ty + i * 44, w: 300, h: 36, id: t[0], name: t[1] });
  });
  return L;
}

function gmAdjust(k, dir) {
  const def = GM_STATS.find(s => s.k === k);
  if (!def) return;
  const st = player.stats;
  let v = st[k] + def.step * dir;
  const clampMap = {
    crit: [0, 1], dodge: [0, 0.9], lifesteal: [0, 0.6], maxHp: [10, 99999],
    speed: [60, 3000], armor: [0, 999], shieldMax: [0, 9999], regen: [0, 200],
    damage: [0.1, 99], atkSpeed: [0.1, 20], critMult: [1, 50], pickup: [20, 4000],
    luck: [0, 99], xpGain: [0.1, 50], matGain: [0.1, 50],
  };
  const c = clampMap[k];
  if (c) v = clamp(v, c[0], c[1]);
  st[k] = v;
  if (k === 'maxHp') player.hp = Math.min(player.hp, st.maxHp);
  if (k === 'shieldMax') player.shield = Math.min(player.shield, st.shieldMax);
  SFX.pickup();
}

function gmTool(id) {
  switch (id) {
    case 'mat': state.materials += 500; break;
    case 'mat2': state.materials += 5000; break;
    case 'xp': addXp(50); break;
    case 'lvl': state.level++; state.pendingLevelUps++; state.lvFxNew = true; break;
    case 'heal':
      player.hp = player.stats.maxHp;
      player.shield = player.stats.shieldMax;
      player.shieldHold = CFG.shield.hold;
      break;
    case 'god': state.god = !state.god; break;
    case 'clear':
      for (const e of state.enemies) { burst(e.x, e.y, e.color, 6, 180, 3); e.dead = true; }
      state.enemies.length = 0;
      break;
    case 'boss': spawnEnemy('boss'); break;
    case 'clearlvl':
      if (state.levelIndex + 1 < LEVELS.length) { closeGm(); nextLevel(); }
      else { closeGm(); gotoStageSelect(); }
      return;
    case 'unlock':
      LEVELS.forEach((l, i) => { PROGRESS.cleared[i] = true; });
      PROGRESS.save();
      break;
    case 'close': closeGm(); return;
  }
  SFX.buy();
}

function drawGmPass() {
  dimBackdrop();
  txt('GM 后 台', W / 2, 250, 40, 800, '#eaf4ff', 'center');
  txt('输入密码（Esc 取消）', W / 2, 306, 14, 600, 'rgba(170,200,230,0.85)', 'center');
  const r = { x: W / 2 - 180, y: 336, w: 360, h: 60 };
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  rr(r.x, r.y, r.w, r.h, 12); ctx.fill();
  ctx.lineWidth = state.gmErr ? 2.5 : 1.6;
  ctx.strokeStyle = state.gmErr ? '#ff5d6c' : 'rgba(140,190,255,0.5)';
  rr(r.x, r.y, r.w, r.h, 12); ctx.stroke();
  ctx.restore();
  const shown = '●'.repeat(state.gmPass.length) || '';
  txt(shown, W / 2, r.y + 30, 22, 700, '#eaf4ff', 'center');
  if (!state.gmPass.length) txt('· · · · · ·', W / 2, r.y + 30, 18, 500, 'rgba(150,180,210,0.35)', 'center');
  if (state.gmErr) txt('密码不对', W / 2, r.y + 80, 14, 700, '#ff5d6c', 'center');
  txt('F9 也可以打开这个框', W / 2, 470, 12, 600, 'rgba(140,170,200,0.5)', 'center');
}

function drawGm() {
  dimBackdrop();
  const L = gmLayout();
  txt('GM 后 台', 70, 66, 30, 800, '#eaf4ff');
  txt('F9 / Esc 关闭　·　改完立刻生效', W - 70, 66, 12.5, 600, 'rgba(150,180,210,0.7)', 'right');

  // 关卡
  txt('自由选关', 70, 104, 13, 800, 'rgba(150,190,225,0.9)');
  L.levels.forEach(b => {
    const on = state.levelIndex === b.i;
    const hov = inRect(b, mouse.x, mouse.y);
    ctx.save();
    ctx.fillStyle = on ? 'rgba(95,184,255,0.22)' : hov ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.04)';
    rr(b.x, b.y, b.w, b.h, 10); ctx.fill();
    ctx.strokeStyle = on ? '#5fb8ff' : 'rgba(140,190,255,0.22)';
    ctx.lineWidth = on ? 2 : 1.2;
    rr(b.x, b.y, b.w, b.h, 10); ctx.stroke();
    ctx.restore();
    txt(b.name, b.x + 14, b.y + b.h / 2, 13, 700, on ? '#cfe8ff' : 'rgba(200,220,240,0.85)');
  });

  // 波次
  const wy = L.wave[0].y;
  txt('波次', 70, wy - 12, 12, 700, 'rgba(150,190,225,0.8)');
  L.wave.forEach(b => {
    if (b.d === 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      rr(b.x, b.y, b.w, b.h, 8); ctx.fill();
      ctx.restore();
      txt(String(state.wave) + ' / ' + CFG.wavesPerLevel, b.x + b.w / 2, b.y + b.h / 2, 14, 800, '#eaf4ff', 'center');
    } else {
      drawButton({ x: b.x, y: b.y, w: b.w, h: b.h }, b.d < 0 ? '−' : '+', true, inRect(b, mouse.x, mouse.y), '');
    }
  });

  // 立刻进入
  L.tools.filter(t => t.id === 'jump').forEach(b => {
    drawButton(b, b.name, true, inRect(b, mouse.x, mouse.y), '');
  });

  // 属性
  txt('属性直接改', 420, 104, 13, 800, 'rgba(150,190,225,0.9)');
  L.stats.forEach(s => {
    const v = player.stats[s.def.k];
    const shown = s.def.pct ? Math.round(v * 100) + '%' : v.toFixed(s.def.dec || 0);
    txt(s.def.n, s.labelX, s.y + 14, 12.5, 600, 'rgba(205,222,240,0.92)');
    txt(shown, s.minus.x - 10, s.y + 14, 13, 800, '#ffe066', 'right');
    ['minus', 'plus'].forEach(key => {
      const r = s[key];
      const hov = inRect(r, mouse.x, mouse.y);
      ctx.save();
      ctx.fillStyle = hov ? 'rgba(95,184,255,0.3)' : 'rgba(255,255,255,0.07)';
      rr(r.x, r.y, r.w, r.h, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(140,190,255,0.35)';
      ctx.lineWidth = 1;
      rr(r.x, r.y, r.w, r.h, 6); ctx.stroke();
      ctx.restore();
      txt(key === 'minus' ? '−' : '+', r.x + r.w / 2, r.y + r.h / 2, 15, 800, '#cfe0f2', 'center');
    });
  });

  // 工具
  txt('工具', 910, 104, 13, 800, 'rgba(150,190,225,0.9)');
  L.tools.filter(t => t.id !== 'jump').forEach(b => {
    const on = b.id === 'god' && state.god;
    drawButton(b, b.name, true, inRect(b, mouse.x, mouse.y), '');
    if (on) txt('●', b.x + b.w - 16, b.y + b.h / 2, 12, 800, '#6ef3c5', 'center');
  });

  // 状态
  txt('角色 Lv.' + state.level + '　血 ' + Math.round(player.hp) + '/' + Math.round(player.stats.maxHp) +
    '　◆' + Math.round(state.materials) + '　无敌 ' + (state.god ? '开' : '关'),
    W / 2, H - 28, 12.5, 600, 'rgba(150,180,210,0.7)', 'center');
}

// ============ 28.6 日志采集 ============
const LOG = { endpoint: '/feedback', enabled: true, pending: 0, count: 0, lastOk: 0, lastFail: 0 };

function logEvent(obj) {
  if (!LOG.enabled) return;
  const base = {
    ts: new Date().toISOString(),
    runId: state ? state.runId : 0,
    stage: state ? state.levelIndex + 1 : 0,
    wave: state ? state.wave : 0,
    build: 'v0.4',
  };
  const rec = Object.assign(base, obj);

  // 1) localStorage 兜底（file:// 也能存）
  try {
    const raw = localStorage.getItem('spud_logs') || '[]';
    const arr = JSON.parse(raw);
    arr.push(rec);
    if (arr.length > 800) arr.splice(0, arr.length - 800);
    localStorage.setItem('spud_logs', JSON.stringify(arr));
  } catch (e) { /* 隐私模式忽略 */ }

  // 2) 有本地服务端就直接落盘到 logs/feedback.jsonl
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    LOG.pending++;
    fetch(LOG.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(rec),
    }).then(() => {
      LOG.pending--;
      LOG.count++;
      LOG.lastOk = performance.now();
    }).catch(() => {
      LOG.pending--;
      LOG.lastFail = performance.now();
    });
  }
}

// 右下角的记录提示，让玩家确认"我的反馈真的被记下来了"
function drawToast() {
  const now = performance.now();
  let msg = null, color = 'rgba(110,243,197,0.9)';
  if (LOG.lastOk && now - LOG.lastOk < 2400) msg = '反馈已记录 ✓  共 ' + LOG.count + ' 条';
  else if (LOG.lastFail && now - LOG.lastFail < 2400) { msg = '日志未连上服务端，已存本地'; color = 'rgba(255,190,120,0.9)'; }
  if (!msg) return;
  const age = Math.min((now - Math.max(LOG.lastOk, LOG.lastFail)) / 1000, 2.4);
  ctx.save();
  ctx.globalAlpha = clamp((2.4 - age) / 0.6, 0, 1);
  txt(msg, W - 26, H - 92, 13, 700, color, 'right');
  ctx.restore();
}

function submitReview() {
  const rv = state.review;
  if (!rv || rv.submitted) return;
  rv.submitted = true;
  logEvent({
    type: 'wave-review',
    wave: rv.wave,
    stage: rv.levelIndex + 1,
    charLevel: rv.level,
    kills: rv.kills,
    escaped: rv.escaped || 0,
    dmgTaken: rv.dmgTaken,
    hpPct: rv.hpPct,
    weapons: rv.weapons,
    slots: rv.slots,
    rating: rv.rating,
    skipped: rv.rating === 0,
    tags: Object.keys(rv.tags).filter(k => rv.tags[k]),
    text: (rv.text || '').slice(0, 600),
    lastWave: !!rv.lastWave,
    syn: state.syn ? state.syn.list.map(s => s.id) : [],
    weaponLv: player.weapons.map(w => w.key + w.lv).join(','),
    comboBest: state.comboBest,
  });
}

// 反馈输入框：真正的 <textarea> 盖在 canvas 上，中文输入法才正常
const fbEl = document.getElementById('fb');
if (fbEl) {
  fbEl.addEventListener('input', () => { if (state && state.review) state.review.text = fbEl.value; });
  fbEl.addEventListener('keydown', e => {
    if (e.key === 'Escape') { fbEl.blur(); e.preventDefault(); }
  });
}

let FB_BOX = { x: 340, y: 334, w: 600, h: 106 };
let FB_VISIBLE = false;
function showFeedbackInput(box) {
  if (!fbEl) return;
  if (box) FB_BOX = box;
  FB_VISIBLE = true;
  const b = FB_BOX;
  const r = cv.getBoundingClientRect();
  const x = b.x, y = b.y, w = b.w, h = b.h;
  fbEl.style.display = 'block';
  fbEl.style.left = (r.left + r.width * x / W) + 'px';
  fbEl.style.top = (r.top + r.height * y / H) + 'px';
  fbEl.style.width = (r.width * w / W) + 'px';
  fbEl.style.height = (r.height * h / H) + 'px';
  fbEl.style.fontSize = Math.max(11, (r.height / H) * 14) + 'px';
  fbEl.value = state.review ? state.review.text : '';
}
function hideFeedbackInput() {
  if (!fbEl) return;
  FB_VISIBLE = false;
  if (state && state.review) state.review.text = fbEl.value;
  fbEl.style.display = 'none';
  fbEl.blur();
}

window.addEventListener('resize', () => {
  if (state && (state.phase === 'review' || state.phase === 'dead')) showFeedbackInput();
});

// 画布尺寸变化后自动重新贴合输入框（首帧布局未稳定时也能自愈）
let FB_RECT = null;
function syncFeedbackPos() {
  if (!FB_VISIBLE || !fbEl) return;
  // 兜底：输入框只允许出现在复盘面板上，绝不允许飘到战斗中
  if (state.phase !== 'review' && state.phase !== 'dead') { hideFeedbackInput(); return; }
  const r = cv.getBoundingClientRect();
  if (FB_RECT && FB_RECT.left === r.left && FB_RECT.top === r.top &&
    FB_RECT.width === r.width && FB_RECT.height === r.height) return;
  FB_RECT = { left: r.left, top: r.top, width: r.width, height: r.height };
  showFeedbackInput();
}

// ============ 29. 输入处理 ============
const PAD = { connected: false, id: '', prev: [], stickLock: false, raw: [], axes: [] };

function padState() {
  if (!navigator.getGamepads) return null;
  const pads = navigator.getGamepads();
  for (const p of pads) { if (p && p.connected) return p; }
  return null;
}

function padLabel() {
  if (!PAD.connected) return '手柄：未检测到 —— 按一下手柄任意键即可激活，然后按 Tab → 4 手柄自检';
  const id = PAD.id.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
  return '手柄：已连接　' + (id.length > 30 ? id.slice(0, 30) + '…' : id) + '　（Tab → 4 可自检）';
}

// 手柄确认（A）：等价于各界面里的 Enter
function padConfirm() {
  const ph = state.phase;
  if (ph === 'title') gotoStageSelect();
  else if (ph === 'stageselect') confirmStageSelect();
  else if (ph === 'levelup') chooseUpgrade(state.sel || 0);
  else if (ph === 'shop') {
    const s = state.sel || 0;
    if (s < 4) buyItem(s);
    else if (s === 4) undoPurchase();
    else if (s === 5) rerollShop();
    else startWave();
  } else if (ph === 'review') continueFromReview();
  else if (ph === 'levelclear') {
    if (state.levelIndex + 1 < LEVELS.length) nextLevel();
    else gotoStageSelect();
  } else if (ph === 'dead') restartFromDeath(false);
  else if (ph === 'win') gotoStageSelect();
  else if (ph === 'info') closeInfo();
  else if (ph === 'paused') togglePause();
}

// 手柄返回（B）：等价于 Esc
function padBack() {
  const ph = state.phase;
  if (ph === 'title') return;
  if (ph === 'stageselect') { state.phase = 'title'; return; }
  if (ph === 'info') return closeInfo();
  if (ph === 'paused') return togglePause();
  if (ph === 'playing') return togglePause();
  if (ph === 'shop') return undoPurchase();
  if (ph === 'review') return continueFromReview();
  if (ph === 'dead') return restartFromDeath(true);
  if (ph === 'levelclear') return gotoStageSelect();
  if (ph === 'win') return gotoStageSelect();
}

function padMove(dir) {
  const ph = state.phase;
  if (ph === 'playing' && state.lvPick) {
    state.lvPick.sel = clamp((state.lvPick.sel || 0) + dir, 0, 2);
    SFX.pickup();
    return;
  }
  if (ph === 'stageselect') {
    moveStageSelect(dir);
    return;
  }
  // 复盘界面：左右直接改评分
  if ((ph === 'review' || ph === 'dead') && state.review) {
    const cur = state.review.rating || 0;
    state.review.rating = clamp(cur + dir, 1, 5);
    SFX.pickup();
    return;
  }
  const max = ph === 'levelup' ? Math.max(0, state.offer.length - 1)
    : ph === 'shop' ? 6
      : 0;
  if (max <= 0) return;
  state.sel = clamp((state.sel || 0) + dir, 0, max);
  SFX.pickup();
}

function padPoll() {
  const pad = padState();
  PAD.connected = !!pad;
  if (!pad) { PAD.prev = []; PAD.raw = []; return; }
  PAD.id = pad.id || '手柄';

  // 有些手柄把按键报成模拟量，pressed 为 false 但 value 已经 1
  const raw = pad.buttons.map(x => {
    const v = (typeof x === 'object' && x) ? (x.value != null ? x.value : (x.pressed ? 1 : 0)) : (x ? 1 : 0);
    return Math.max(v, (x && x.pressed) ? 1 : 0);
  });
  PAD.raw = raw;
  PAD.axes = (pad.axes || []).slice();
  const b = raw.map(v => v > 0.5);
  const press = i => !!b[i] && !PAD.prev[i];

  if (press(9)) togglePause();

  if (press(0)) {
    if (state.phase === 'playing') {
      if (state.lvPick) chooseInline(state.lvPick.sel || 0);
      else tryDash();
    } else padConfirm();
  }
  if (press(1)) padBack();
  if (press(3)) {
    // Y：商店里直接跳过开打
    if (state.phase === 'shop') startWave();
  }
  if (press(2)) {
    // X：随时打开/关闭属性面板
    if (state.phase === 'info') closeInfo();
    else if (['playing', 'paused', 'shop'].includes(state.phase)) openInfo(state.phase);
  }

  // 十字键 / 左摇杆左右：菜单选择
  const reviewish = (state.phase === 'review' || state.phase === 'dead');
  if (reviewish) {
    // 复盘界面：←→ 改评分，↑↓ 选标签，X 勾选标签
    if (press(14)) padMove(-1);
    if (press(15)) padMove(1);
    if (press(12)) moveTagCursor(-1);
    if (press(13)) moveTagCursor(1);
    if (press(3)) toggleTagAtCursor();
  } else {
    if (press(12) || press(14)) padMove(-1);
    if (press(13) || press(15)) padMove(1);
  }
  const ax = pad.axes[0] || 0;
  if (Math.abs(ax) > 0.65 && !PAD.stickLock) { padMove(ax > 0 ? 1 : -1); PAD.stickLock = true; }
  if (Math.abs(ax) < 0.3) PAD.stickLock = false;

  PAD.prev = b;
}

// 复盘界面的标签光标（手柄 ↑↓ 选，X 勾）
function currentTags() {
  return state.review && state.review.death ? DEATH_TAGS : REVIEW_TAGS;
}
function moveTagCursor(dir) {
  if (!state.review) return;
  const n = currentTags().length;
  state.tagIdx = ((state.tagIdx || 0) + dir + n) % n;
  SFX.pickup();
}
function toggleTagAtCursor() {
  if (!state.review) return;
  const tags = currentTags();
  const k = tags[state.tagIdx || 0];
  state.review.tags[k] = !state.review.tags[k];
  SFX.pickup();
}

// 界面底部的操作提示条（跟着当前界面变）
function hintBar(lines) {
  const y = H - 22;
  txt(lines, W / 2, y, 12, 600, 'rgba(140,175,210,0.7)', 'center');
}

function handleKeyDown(e) {
  // 焦点在反馈输入框里时，按键归输入框
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT')) {
    if (e.code === 'Escape') ae.blur();
    return;
  }

  if (e.code === 'KeyM') { SFX.toggle(); return; }
  if (e.code === 'F4') { cycleScheme(1); addText(W / 2, 120, '操作方式：' + INPUT.scheme, '#5fb8ff', 16); return; }

  // F9：GM 后台（第一次要输密码）
  if (e.code === 'F9') {
    toggleGm();
    e.preventDefault();
    return;
  }

  // 密码框独占键盘
  if (state.phase === 'gmpass') {
    if (e.code === 'Enter') { submitGmPass(); return; }
    if (e.code === 'Escape') { state.phase = state.gmBack || 'title'; return; }
    if (e.code === 'Backspace') { state.gmPass = state.gmPass.slice(0, -1); return; }
    const ch = e.key;
    if (ch && ch.length === 1 && /[\w@#!\-.]/.test(ch)) {
      state.gmPass = (state.gmPass + ch).slice(0, 24);
    }
    return;
  }

  // GM 面板里只处理 Esc 关闭
  if (state.phase === 'gm') {
    if (e.code === 'Escape') closeGm();
    return;
  }

  // Tab：属性 / 商店概率 / 流派 / 手柄自检
  if (e.code === 'Tab') {
    if (state.phase === 'info') closeInfo();
    else if (['playing', 'paused', 'shop', 'stageselect', 'title'].includes(state.phase)) openInfo(state.phase);
    return;
  }
  if (e.code === 'F2') { state.materials += 200; state.pendingLevelUps += 1; return; }

  const ph = state.phase;
  if (ph === 'title') {
    if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyA') gotoStageSelect();
  } else if (ph === 'stageselect') {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') moveStageSelect(-1);
    if (e.code === 'ArrowRight' || e.code === 'KeyD') moveStageSelect(1);
    if (e.code === 'Enter' || e.code === 'Space') confirmStageSelect();
    if (e.code === 'Escape' || e.code === 'Backspace') state.phase = 'title';
  } else if (ph === 'playing') {
    if (e.code === 'Escape') togglePause();
    if (e.code === 'Space') tryDash();
    // 战斗内三选一：数字键直接拿
    if (state.lvPick) {
      if (e.code === 'Digit1') chooseInline(0);
      if (e.code === 'Digit2') chooseInline(1);
      if (e.code === 'Digit3') chooseInline(2);
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') state.lvPick.sel = Math.max(0, (state.lvPick.sel || 0) - 1);
      if (e.code === 'ArrowRight' || e.code === 'KeyD') state.lvPick.sel = Math.min(2, (state.lvPick.sel || 0) + 1);
      if (e.code === 'Enter') chooseInline((state.lvPick.sel || 0));
    }
  } else if (ph === 'paused') {
    if (e.code === 'Escape') togglePause();
  } else if (ph === 'levelup') {
    if (e.code === 'Digit1') chooseUpgrade(0);
    if (e.code === 'Digit2') chooseUpgrade(1);
    if (e.code === 'Digit3') chooseUpgrade(2);
  } else if (ph === 'review') {
    if (e.code === 'Digit1') setRating(1);
    if (e.code === 'Digit2') setRating(2);
    if (e.code === 'Digit3') setRating(3);
    if (e.code === 'Digit4') setRating(4);
    if (e.code === 'Digit5') setRating(5);
    if (e.code === 'Enter') continueFromReview();
    if (e.code === 'Escape') continueFromReview();
  } else if (ph === 'info') {
    if (e.code === 'Digit1') state.infoTab = 'stats';
    if (e.code === 'Digit2') state.infoTab = 'pool';
    if (e.code === 'Digit3') state.infoTab = 'syn';
    if (e.code === 'Digit4') state.infoTab = 'pad';
    if (e.code === 'Escape') closeInfo();
  } else if (ph === 'shop') {
    if (e.code === 'Digit1') buyItem(0);
    if (e.code === 'Digit2') buyItem(1);
    if (e.code === 'Digit3') buyItem(2);
    if (e.code === 'Digit4') buyItem(3);
    if (e.code === 'KeyR') rerollShop();
    if (e.code === 'KeyB' || e.code === 'Backspace' || e.code === 'KeyU') undoPurchase();
    if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyY') startWave();
  } else if (ph === 'levelclear') {
    if (e.code === 'Enter' || e.code === 'Space') {
      if (state.levelIndex + 1 < LEVELS.length) nextLevel();
      else gotoStageSelect();
    }
    if (e.code === 'Escape') gotoStageSelect();
  } else if (ph === 'dead') {
    if (e.code === 'Digit1') setRating(1);
    if (e.code === 'Digit2') setRating(2);
    if (e.code === 'Digit3') setRating(3);
    if (e.code === 'Digit4') setRating(4);
    if (e.code === 'Digit5') setRating(5);
    if (e.code === 'Enter') restartFromDeath(false);
    if (e.code === 'Escape') restartFromDeath(true);
    if (e.code === 'KeyR') restartFromDeath(true);
  } else if (ph === 'win') {
    if (e.code === 'Enter' || e.code === 'KeyR' || e.code === 'Space') gotoStageSelect();
  }
}

// 鼠标左键：战斗中如果选了"鼠标跟随"，就是冲刺；其他情况都是菜单点击
function onLeftDown() {
  if (state.phase === 'playing') {
    // 升级卡开着的时候，点卡片 = 选它
    if (state.lvPick) {
      const rects = pickCardRects();
      for (let i = 0; i < rects.length; i++) {
        if (inRect(rects[i], mouse.x, mouse.y)) { chooseInline(i); return; }
      }
    }
    if (INPUT.scheme === 'mouse') { tryDash(); return; }
  }
  onPointerDown();
}

function onPointerDown() {
  const mx = mouse.x, my = mouse.y;
  const ph = state.phase;
  if (ph === 'title') {
    if (hitSchemeRow(SCHEME_Y_TITLE)) return;
    gotoStageSelect();
    return;
  }

  if (ph === 'gm') {
    const L = gmLayout();
    for (const b of L.levels) {
      if (inRect(b, mouse.x, mouse.y)) {
        const wantWave = state.wave;
        closeGm();
        startRun(b.i);
        state.wave = clamp(wantWave, 1, CFG.wavesPerLevel);
        if (state.phase === 'shop' || state.phase === 'levelup') {
          state.pendingLevelUps = 0;
          state.legacyPicks = 0;
          startWave();
        }
        return;
      }
    }
    for (const b of L.wave) {
      if (b.d === 0) continue;
      if (inRect(b, mouse.x, mouse.y)) {
        state.wave = clamp(state.wave + b.d, 1, CFG.wavesPerLevel);
        SFX.pickup();
        return;
      }
    }
    for (const s of L.stats) {
      if (inRect(s.minus, mouse.x, mouse.y)) { gmAdjust(s.k, -1); return; }
      if (inRect(s.plus, mouse.x, mouse.y)) { gmAdjust(s.k, 1); return; }
    }
    for (const b of L.tools) {
      if (inRect(b, mouse.x, mouse.y)) {
        if (b.id === 'jump') {
          const lvl = state.levelIndex, w = state.wave;
          closeGm();
          startRun(lvl);
          state.wave = clamp(w, 1, CFG.wavesPerLevel);
          if (state.phase === 'shop' || state.phase === 'levelup') {
            state.pendingLevelUps = 0;
            state.legacyPicks = 0;
            startWave();
          }
          return;
        }
        gmTool(b.id);
        return;
      }
    }
    return;
  }

  if (ph === 'gmpass') {
    // 点一下等于确认（方便触屏）
    submitGmPass();
    return;
  }

  if (ph === 'paused') {
    if (inRect(btnExportLogs(), mx, my)) { exportLogs(); return; }
    if (inRect(btnClearLogs(), mx, my)) { clearLogs(); return; }
    if (hitSchemeRow(SCHEME_Y_PAUSE)) return;
    togglePause();
    return;
  }

  if (ph === 'stageselect') {
    const rects = stageRects();
    for (let i = 0; i < rects.length; i++) {
      if (inRect(rects[i], mx, my)) {
        if (state.stageSelectIndex === i) confirmStageSelect();
        else { state.stageSelectIndex = i; SFX.pickup(); }
        return;
      }
    }
    const go = { x: W / 2 - 150, y: 552, w: 300, h: 58 };
    if (inRect(go, mx, my)) confirmStageSelect();
    return;
  }

  if (ph === 'info') {
    for (const r of infoTabRects()) {
      if (inRect(r, mx, my)) { state.infoTab = r.id; SFX.pickup(); return; }
    }
    return;
  }

  if (ph === 'review') {
    const rr0 = ratingRects();
    for (let i = 0; i < rr0.length; i++) if (inRect(rr0[i], mx, my)) { setRating(i + 1); return; }
    const tr = tagRects();
    for (let i = 0; i < tr.length; i++) {
      if (inRect(tr[i], mx, my)) {
        const k = REVIEW_TAGS[i];
        state.review.tags[k] = !state.review.tags[k];
        SFX.pickup();
        return;
      }
    }
    if (inRect(btnReviewSubmit(), mx, my)) { continueFromReview(); return; }
    if (inRect(btnReviewSkip(), mx, my)) { continueFromReview(); return; }
    return;
  }

  if (ph === 'levelup') {
    const rects = cardRects(state.offer.length);
    for (let i = 0; i < rects.length; i++) if (inRect(rects[i], mx, my)) { chooseUpgrade(i); return; }
    return;
  }
  if (ph === 'shop') {
    const rects = cardRects(4, 258, 238, 20);
    for (let i = 0; i < rects.length; i++) if (inRect(rects[i], mx, my)) { buyItem(i); return; }
    if (inRect(btnUndo(), mx, my)) { undoPurchase(); return; }
    if (inRect(btnReroll(), mx, my)) { rerollShop(); return; }
    if (inRect(btnContinue(), mx, my)) { startWave(); return; }
    return;
  }
  if (ph === 'levelclear') {
    const clearGo = { x: W / 2 - 235, y: 428, w: 220, h: 58 };
    const clearBack = { x: W / 2 + 15, y: 428, w: 220, h: 58 };
    if (state.levelIndex + 1 < LEVELS.length) {
      if (inRect(clearGo, mx, my)) nextLevel();
      else if (inRect(clearBack, mx, my)) gotoStageSelect();
    } else {
      gotoStageSelect();
    }
    return;
  }
  if (ph === 'paused') { togglePause(); return; }
  if (ph === 'dead') {
    const dr = ratingRects(246);
    for (let i = 0; i < dr.length; i++) if (inRect(dr[i], mx, my)) { setRating(i + 1); return; }
    const dt2 = tagRects(330);
    for (let i = 0; i < dt2.length; i++) {
      if (inRect(dt2[i], mx, my)) {
        const k = DEATH_TAGS[i];
        if (state.review) state.review.tags[k] = !state.review.tags[k];
        SFX.pickup();
        return;
      }
    }
    if (inRect(btnDeathSubmit(), mx, my)) { restartFromDeath(false); return; }
    if (inRect(btnDeathSkip(), mx, my)) { restartFromDeath(true); return; }
    return;
  }
  if (ph === 'win') { gotoStageSelect(); return; }
}

// ============ 30. 主循环 ============
let lastT = 0;
function loop(t) {
  requestAnimationFrame(loop);
  if (!lastT) lastT = t;
  let dt = (t - lastT) / 1000;
  lastT = t;
  if (dt > 1 / 25) dt = 1 / 25;
  if (dt < 0) dt = 0;
  const realDt = dt;
  // 击杀顿帧：短暂慢放；死亡演出：更慢
  if (state.hitStop > 0) {
    state.hitStop -= realDt;
    dt *= 0.12;
  } else if (state.phase === 'dying') {
    dt *= 0.28;
  }
  // 战斗内选升级：全世界慢下来（手可以慢，脑子不停）
  if (state.lvPick && state.phase === 'playing') {
    dt *= 0.4;
    state.lvPick.t -= realDt;
    if (state.lvPick.t <= 0) {
      chooseInline(state.lvPick.recIdx || 0);
    }
  }
  padPoll();
  update(dt);
  applyCursorMode();
  if (state.phase === 'dying' && !QS.has('freeze')) {
    state.dyingT -= realDt;
    if (state.dyingT <= 0) finishDying();
  }
  syncFeedbackPos();
  render();
}

// ============ 31. 启动 ============
state = newState();
player = makePlayer();
giveWeapon('knife');
giveWeapon('pistol');

// 开发自检用 URL 钩子（正常玩不需要）：
//   ?auto=1        直接开局（无头截图/快速自测）
//   &screen=shop   直接打开商店界面
//   &screen=levelup 直接打开升级界面
const QS = new URLSearchParams(location.search);
// 选关界面可以直接测
if (QS.get('screen') === 'stages' && !QS.has('auto')) {
  PROGRESS.cleared[0] = true;
  PROGRESS.record(0, { wave: 10, level: 25, kills: 721 });
  state.phase = 'title';
  gotoStageSelect();
}
if (QS.has('auto')) {
  // 指定操作方式（自检用）
  const schemeQ = QS.get('scheme');
  if (schemeQ && SCHEMES.some(s => s.id === schemeQ)) setScheme(schemeQ);
  const stageQ = parseInt(QS.get('stage') || '0', 10);
  if (stageQ > 0) {
    // 直接从第 N 关开局，自动吃掉遗产强化，然后进入战斗（用于自检）
    startRun(stageQ);
    let guard = 0;
    while (state.phase === 'levelup' && guard++ < 12) chooseUpgrade(0);
    if (state.phase === 'shop') startWave();
  } else {
    startRun();
  }
  // 同步快进 N 秒，用于无头截图自检（不依赖 rAF 时钟）
  const sim = parseFloat(QS.get('sim') || '0');
  const steps = Math.min(Math.floor(sim * 60), 60 * 180);
  const walk = QS.has('walk');
  for (let i = 0; i < steps; i++) {
    if (walk) {
      const ang = i / 60 * 1.5;
      if (INPUT.scheme === 'mouse') {
        // 鼠标跟随模式：模拟光标绕圈
        mouse.x = W / 2 + Math.cos(ang) * 200;
        mouse.y = H / 2 + Math.sin(ang) * 120;
      } else {
        player.x = W / 2 + Math.cos(ang) * 190;
        player.y = H / 2 + Math.sin(ang) * 110;
      }
    }
    if (INPUT.scheme === 'touch') {
      // 模拟摇杆推着走
      INPUT.joy.active = true;
      INPUT.joy.ox = 150; INPUT.joy.oy = H - 150;
      const ang2 = i / 60 * 1.2;
      INPUT.joy.vx = Math.cos(ang2) * 0.9;
      INPUT.joy.vy = Math.sin(ang2) * 0.9;
    }
    // 自检时自动吃掉升级 / 商店，让长跑不卡住
    if (QS.has('autoplay')) {
      let g = 0;
      while (state.phase === 'levelup' && g++ < 8) chooseUpgrade(0);
      if (state.phase === 'shop') startWave();
      if (state.phase === 'review') continueFromReview();
      if (state.phase === 'dying') { state.phase = 'playing'; state.dyingT = 0; }
      if (state.phase === 'dead') { state.phase = 'playing'; player.hp = player.stats.maxHp; }
    }
    update(1 / 60);
  }
  const sc = QS.get('screen');
  // 自检：强制某种天气 + 铺地形
  const wxq = QS.get('wx');
  if (wxq && WEATHER[wxq]) {
    state.weather = WEATHER[wxq];
    state.hazards = [];
    const hz = WEATHER[wxq].hazard;
    if (hz && HAZARD_DEF[hz]) {
      for (let i = 0; i < 4; i++) {
        state.hazards.push({
          type: hz, x: rnd(220, W - 220), y: rnd(200, H - 200),
          r: HAZARD_DEF[hz].r, seed: rnd(0, TAU), life: 999,
        });
      }
    }
  }
  // 自检：强制某种特殊波
  const mq = QS.get('mode');
  if (mq === 'guard' || mq === 'ally') {
    state.wave = 4; startWave();
    state.mode = null; state.statue = null; state.ally = null;
    if (mq === 'guard') {
      const hp = 600;
      state.statue = { x: W / 2, y: H / 2, r: 34, hp, maxHp: hp, hit: 0 };
      player.x = W / 2; player.y = H / 2 + 165;
      state.banner = { t: 3, max: 3, title: '特 殊 波', name: '守卫战', color: '#ffd166', tip: '中央的土豆雕像不能被啃掉' };
    } else {
      state.ally = { x: player.x - 60, y: player.y, r: 15, cd: 0, hp: 1 };
      state.banner = { t: 3, max: 3, title: '特 殊 波', name: '友军支援', color: '#6ef3c5', tip: '来了个帮手，它会自动开火' };
    }
  }
  if (sc === 'shop') { state.materials = 260; openShop(); }
  else if (sc === 'levelup') { state.pendingLevelUps = 1; openLevelUp(); }
  else if (sc === 'review') {
    state.waveKills = 17; state.waveDmgTaken = 24; finishWaveClear();
    if (QS.has('autoreview')) {
      setRating(4);
      state.review.tags['很爽'] = true;
      if (fbEl) fbEl.value = '无头自动测试：这波怪有点多';
      continueFromReview();
    }
  }
  else if (sc === 'level2') { startLevel(1); }
  else if (sc === 'level3') { startLevel(2); }
  else if (sc === 'stats') { state.materials = 200; openInfo('playing'); state.infoTab = 'stats'; }
  else if (sc === 'pool') { state.materials = 200; openInfo('playing'); state.infoTab = 'pool'; }
  else if (sc === 'syn') {
    state.materials = 200;
    player.slots = 6;
    giveWeapon('smg'); giveWeapon('laser'); giveWeapon('shotgun');
    openInfo('playing'); state.infoTab = 'syn';
  }
  else if (sc === 'death') {
    player.invuln = 0; player.hp = 1;
    state.kills = 137; state.comboBest = 41; state.runTime = 214;
    damagePlayer(52, true, 'brute');
    state.dyingT = 0.01;
  }
  else if (sc === 'dying') {
    player.invuln = 0; player.hp = 1;
    state.kills = 137; state.comboBest = 41;
    damagePlayer(52, true, 'brute');
    state.dyingT = 0.85;
  }
  else if (sc === 'boss') { state.wave = 10; state.waveTime = 0; spawnEnemy('boss'); }
  else if (sc === 'shopmerge') {
    state.materials = 200;
    openShop();
    state.shop.items[0] = makeShopItem(SHOP_POOL.find(i => i.id === 'w_pistol'));
  }
  else if (sc === 'pad') { openInfo('playing'); state.infoTab = 'pad'; }
  else if (sc === 'pause') { state.phase = 'paused'; }
  else if (sc === 'flee') {
    for (let i = 0; i < 8; i++) spawnEnemy();
    state.waveKills = 7;
    endWave();
  }
  else if (sc === 'shopundo') {
    state.materials = 200;
    openShop();
    buyItem(0);
    state.sel = 4;
  }
  else if (sc === 'charge') {
    state.phase = 'charging';
    state.chargeT = 0.55;
    state.chargeMax = CFG.levelupChargeTime;
    state.lvFrom = 3; state.lvTo = 4;
    state.level = 4;
    state.xp = 0;
  }
  else if (sc === 'banner') { state.banner = { t: 2.0, max: 2.4, title: '新 怪 登 场', name: '冲锋兽', color: '#ffb066', tip: enemyTip('charger') }; }
  else if (sc === 'clear') { state.kills = 129; onLevelClear(); }
  else if (sc === 'stages') { PROGRESS.cleared[0] = true; PROGRESS.record(0, { wave: 10, level: 25, kills: 721 }); gotoStageSelect(); }
  else if (sc === 'enemies') {
    // 造一排新怪做视觉检查
    state.levelIndex = 1;
    state.wave = 6;
    state.phase = 'playing';
    const types = ['charger', 'splitter', 'shielder', 'summoner', 'brute', 'shooter'];
    types.forEach((t, i) => {
      const e = spawnEnemy(t);
      const ent = state.enemies[state.enemies.length - 1];
      ent.x = 200 + i * 175; ent.y = 250; ent.wob = i;
    });
  }
  if (QS.get('test') === 'deathrestart') {
    // 复现"手柄 A 跳过反馈后输入框残留"的路径
    player.invuln = 0; player.hp = 1;
    damagePlayer(50, true, 'brute');
    finishDying();
    restartFromDeath(false);
  }
  if (QS.get('test') === 'merge') {
    const before = player.weapons.length;
    giveWeapon('pistol');
    giveWeapon('pistol');
    const w = player.weapons.find(x => x.key === 'pistol');
    state.phase = 'playing';
    addText(W / 2, 210, 'pistol Lv' + w.lv + '  x' + wMult(w).toFixed(2) +
      '  weapons ' + before + '->' + player.weapons.length, '#6ef3c5', 20);
    if (state.texts[0]) { state.texts[0].life = 9999; state.texts[0].max = 9999; state.texts[0].vy = 0; }
  }
}

// GM：直接开后门（自检用）
if (QS.get('gm') === 'pass') {
  state.phase = 'gmpass';
  state.gmBack = 'title';
  state.gmPass = '';
} else if (QS.has('gm')) {
  GM_UNLOCKED = true;
  state.gmUnlocked = true;
  state.gmBack = 'playing';
  state.phase = 'gm';
  if (QS.has('gmtest')) {
    gmAdjust('damage', 3);
    gmAdjust('crit', 2);
    gmAdjust('maxHp', 2);
    gmTool('mat');
    gmTool('lvl');
  }
}

requestAnimationFrame(loop);
