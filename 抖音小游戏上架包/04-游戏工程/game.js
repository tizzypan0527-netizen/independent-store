/* ============================================================
 * 抖音小游戏 Demo —— 点点亮块(Tap the Lit Tile)
 * 纯 Canvas 绘制,零外部资源,可直接导入抖音开发者工具
 * 必改项:AD_UNIT_ID(开通广告后填)+ project.config.json 里的 appid
 * ============================================================ */

'use strict';

var AD_UNIT_ID = '';              // 激励视频广告位 ID,留空则自动跳过广告逻辑
var GAME_TITLE = '点点亮块';

var canvas = tt.createCanvas();
var ctx = canvas.getContext('2d');
var sys = tt.getSystemInfoSync();
var DPR = Math.min(sys.pixelRatio || 1, 3);
var W = sys.windowWidth;
var H = sys.windowHeight;

canvas.width = Math.round(W * DPR);
canvas.height = Math.round(H * DPR);
ctx.scale(DPR, DPR);

var COLOR = {
  bg: '#0f1226',
  tile: '#1e2340',
  tileEdge: '#2b3158',
  lit: '#4de1c1',
  text: '#e8ecff',
  dim: '#8890b5',
  danger: '#ff6b6b',
  btn: '#4de1c1',
  btnText: '#0f1226'
};

var state = {
  mode: 'ready',
  score: 0,
  best: 0,
  lives: 3,
  lit: -1,
  litUntil: 0,
  litWindow: 1100,
  reviveUsed: false,
  fromSidebar: false,
  flash: 0
};

var buttons = {};

/* ---------------- 存储 ---------------- */

function loadBest() {
  try {
    var v = tt.getStorageSync('best_score');
    return typeof v === 'number' ? v : 0;
  } catch (e) {
    return 0;
  }
}

function saveBest(v) {
  try {
    tt.setStorageSync('best_score', v);
  } catch (e) {
    /* 忽略存储异常,不影响游戏 */
  }
}

/* ---------------- 布局 ---------------- */

function layout() {
  var pad = 28;
  var size = Math.min(W - pad * 2, H * 0.34);
  var gap = 12;
  var cell = (size - gap * 2) / 3;
  return {
    x0: (W - size) / 2,
    y0: H * 0.27,
    size: size,
    gap: gap,
    cell: cell
  };
}

function tileRect(i) {
  var L = layout();
  var r = Math.floor(i / 3);
  var c = i % 3;
  return {
    x: L.x0 + c * (L.cell + L.gap),
    y: L.y0 + r * (L.cell + L.gap),
    w: L.cell,
    h: L.cell
  };
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/* ---------------- 玩法 ---------------- */

function resetGame() {
  state.mode = 'playing';
  state.score = 0;
  state.lives = 3;
  state.litWindow = 1100;
  state.reviveUsed = false;
  state.flash = 0;
  pickLit();
}

function pickLit() {
  var next = -1;
  do {
    next = Math.floor(Math.random() * 9);
  } while (next === state.lit);
  state.lit = next;
  state.litUntil = Date.now() + state.litWindow;
}

function onHit() {
  state.score += 1;
  state.litWindow = Math.max(420, state.litWindow * 0.965);
  if (state.score > state.best) {
    state.best = state.score;
    saveBest(state.best);
  }
  pickLit();
}

function onMiss() {
  state.lives -= 1;
  state.flash = 1;
  if (state.lives <= 0) {
    state.mode = 'over';
    state.lit = -1;
  } else {
    pickLit();
  }
}

function revive() {
  state.lives = 1;
  state.reviveUsed = true;
  state.mode = 'playing';
  state.flash = 0;
  pickLit();
}

/* ---------------- 广告 ---------------- */

var rewardedAd = null;

function initAd() {
  if (!AD_UNIT_ID || !tt.createRewardedVideoAd) {
    return;
  }
  try {
    rewardedAd = tt.createRewardedVideoAd({ adUnitId: AD_UNIT_ID });
    rewardedAd.onError(function (err) {
      console.warn('[ad] error', err);
    });
    rewardedAd.onClose(function (res) {
      var finished = !res || res.isEnded !== false;
      if (finished) {
        revive();
      }
    });
  } catch (e) {
    console.warn('[ad] init failed', e);
  }
}

function watchAdForRevive() {
  if (!rewardedAd) {
    toast('广告位未配置');
    return;
  }
  rewardedAd.show().catch(function () {
    return rewardedAd.load().then(function () {
      return rewardedAd.show();
    });
  }).catch(function () {
    toast('广告加载失败,请稍后再试');
  });
}

function toast(msg) {
  tt.showToast({ title: msg, icon: 'none', duration: 1500 });
}

/* ---------------- 交互 ---------------- */

function inRect(x, y, r) {
  return !!r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function handleTap(x, y) {
  if (state.mode === 'ready') {
    if (inRect(x, y, buttons.start)) {
      resetGame();
    }
    return;
  }

  if (state.mode === 'over') {
    if (inRect(x, y, buttons.again)) {
      resetGame();
      return;
    }
    if (inRect(x, y, buttons.revive)) {
      watchAdForRevive();
      return;
    }
    return;
  }

  if (state.mode === 'playing') {
    for (var i = 0; i < 9; i++) {
      if (inRect(x, y, tileRect(i))) {
        if (i === state.lit) {
          onHit();
        } else {
          onMiss();
        }
        return;
      }
    }
  }
}

tt.onTouchStart(function (e) {
  var t = e.touches && e.touches[0];
  if (t) {
    handleTap(t.clientX, t.clientY);
  }
});

tt.onShow(function () {
  if (state.mode === 'playing') {
    state.litUntil = Date.now() + state.litWindow;
  }
});

/* ---------------- 绘制 ---------------- */

function drawBackground() {
  ctx.fillStyle = COLOR.bg;
  ctx.fillRect(0, 0, W, H);
  if (state.flash > 0) {
    ctx.fillStyle = 'rgba(255,107,107,' + (state.flash * 0.25) + ')';
    ctx.fillRect(0, 0, W, H);
    state.flash = Math.max(0, state.flash - 0.06);
  }
}

function drawHUD() {
  ctx.textAlign = 'left';
  ctx.fillStyle = COLOR.dim;
  ctx.font = '13px sans-serif';
  ctx.fillText('得分', 28, 92);

  ctx.fillStyle = COLOR.text;
  ctx.font = 'bold 40px sans-serif';
  ctx.fillText(String(state.score), 28, 134);

  ctx.textAlign = 'right';
  ctx.fillStyle = COLOR.dim;
  ctx.font = '13px sans-serif';
  ctx.fillText('最高 ' + state.best, W - 28, 92);

  ctx.fillStyle = COLOR.lit;
  ctx.font = 'bold 18px sans-serif';
  var hearts = '';
  for (var i = 0; i < state.lives; i++) {
    hearts += '● ';
  }
  ctx.fillText(hearts.trim(), W - 28, 134);

  if (state.mode === 'playing' && state.litUntil > 0) {
    var total = state.litWindow;
    var left = Math.max(0, state.litUntil - Date.now());
    var ratio = Math.max(0, Math.min(1, left / total));
    var barW = W - 56;
    ctx.fillStyle = '#20264a';
    roundRect(28, H - 54, barW, 8, 4);
    ctx.fill();
    ctx.fillStyle = ratio > 0.35 ? COLOR.lit : COLOR.danger;
    roundRect(28, H - 54, barW * ratio, 8, 4);
    ctx.fill();
  }
}

function drawGrid() {
  for (var i = 0; i < 9; i++) {
    var r = tileRect(i);
    var isLit = (state.mode === 'playing' && i === state.lit);
    ctx.fillStyle = isLit ? COLOR.lit : COLOR.tile;
    roundRect(r.x, r.y, r.w, r.h, 16);
    ctx.fill();
    if (!isLit) {
      ctx.strokeStyle = COLOR.tileEdge;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
}

function drawTitle() {
  ctx.textAlign = 'center';
  ctx.fillStyle = COLOR.text;
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(GAME_TITLE, W / 2, 54);
  ctx.fillStyle = COLOR.dim;
  ctx.font = '13px sans-serif';
  ctx.fillText('点亮哪个就点哪个,别点错', W / 2, 78);
}

function drawButton(key, label, y, primary) {
  var w = Math.min(240, W - 96);
  var h = 52;
  var x = (W - w) / 2;
  buttons[key] = { x: x, y: y, w: w, h: h };

  ctx.fillStyle = primary ? COLOR.btn : '#242a4d';
  roundRect(x, y, w, h, 26);
  ctx.fill();

  ctx.fillStyle = primary ? COLOR.btnText : COLOR.text;
  ctx.font = 'bold 17px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, W / 2, y + h / 2);
  ctx.textBaseline = 'alphabetic';
}

function drawReady() {
  buttons = {};
  ctx.textAlign = 'center';
  ctx.fillStyle = COLOR.dim;
  ctx.font = '14px sans-serif';
  ctx.fillText('点亮哪个就点哪个 · 单机即玩', W / 2, H * 0.68);
  drawButton('start', '开 始 游 戏', H * 0.73, true);
}

function drawOver() {
  buttons = {};
  ctx.textAlign = 'center';
  ctx.fillStyle = COLOR.text;
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('本局得分 ' + state.score, W / 2, H * 0.66);
  ctx.fillStyle = COLOR.dim;
  ctx.font = '14px sans-serif';
  ctx.fillText('历史最高 ' + state.best, W / 2, H * 0.66 + 28);

  var showRevive = !state.reviveUsed && !!AD_UNIT_ID;
  var y = showRevive ? H * 0.735 : H * 0.76;
  if (showRevive) {
    drawButton('revive', '看广告复活', y, false);
    y += 64;
  }
  drawButton('again', '再 来 一 局', y, true);
}

function draw() {
  drawBackground();
  drawTitle();
  drawHUD();
  drawGrid();

  if (state.mode === 'playing') {
    if (state.litUntil > 0 && Date.now() > state.litUntil) {
      onMiss();
    }
  } else if (state.mode === 'ready') {
    drawReady();
  } else if (state.mode === 'over') {
    drawOver();
  }

  requestAnimationFrame(draw);
}

/* ---------------- 启动 ---------------- */

function bootstrap() {
  state.best = loadBest();
  initAd();

  if (tt.checkScene) {
    try {
      tt.checkScene({
        scene: 'sidebar',
        success: function (res) {
          state.fromSidebar = !!(res && res.isExist);
        },
        fail: function () {}
      });
    } catch (e) {
      /* 老版本基础库不支持,忽略 */
    }
  }

  if (tt.showFavoriteGuide) {
    try {
      tt.showFavoriteGuide({ type: 'bar', content: '玩得开心就收藏一下吧' });
    } catch (e) {
      /* 忽略 */
    }
  }

  draw();
}

bootstrap();
