/* ============================================================
   LongwaySite 页面加载遮罩（loading.js）

   放在 <body> 一开始、遮罩标记之后同步执行：
   这样字体请求能和后续脚本/数据并行，遮罩也不会晚一步才出现。

   进度计算：每个任务有 weight，整体百分比 = Σ(weight × frac) / Σweight。
   - 只等字体：余繁离形体、JetBrains Mono 各一项（各 2 份权重）
   - 页面数据不参与首屏遮罩，各模块自己加载自己的进度条
   - 全部完成后淡出；右上角关闭按钮可随时手动关掉（加载继续）
   ============================================================ */
(function () {
    'use strict';

    var overlay = document.getElementById('pageLoading');
    if (!overlay) return;

    var bar = document.getElementById('pageLoadingBar');
    var textEl = document.getElementById('pageLoadingText');
    var closeBtn = document.getElementById('pageLoadingClose');

    var tasks = Object.create(null);
    var closed = false;          // 用户手动关闭（或已淡出）
    var finished = false;        // 进度已到 100%
    var hideTimer = null;
    var FONT_TIMEOUT = 6000;     // 单个字体最多等 6 秒
    var GLOBAL_TIMEOUT = 15000;  // 无论如何 15 秒后收起，别把页面永远盖住

    document.body.classList.add('is-page-loading');

    function setText(t) {
        if (t && textEl) textEl.textContent = t;
    }

    function percent() {
        var total = 0;
        var done = 0;
        for (var id in tasks) {
            var t = tasks[id];
            total += t.weight;
            done += t.weight * t.frac;
        }
        if (!total) return 0;
        return Math.max(0, Math.min(100, Math.round((done / total) * 100)));
    }

    function render() {
        if (closed || finished) return;
        if (bar) bar.style.width = percent() + '%';
    }

    function allDone() {
        for (var id in tasks) {
            if (tasks[id].frac < 1) return false;
        }
        return true;
    }

    function removeOverlay() {
        overlay.hidden = true;
        overlay.classList.remove('is-done');
        document.body.classList.remove('is-page-loading');
    }

    function hide() {
        if (closed) return;
        closed = true;
        if (hideTimer) {
            clearTimeout(hideTimer);
            hideTimer = null;
        }
        overlay.classList.add('is-done');
        setTimeout(removeOverlay, 300);
        if (closeBtn && document.activeElement === closeBtn) closeBtn.blur();
    }

    function finish() {
        if (closed || finished) return;
        finished = true;
        if (bar) bar.style.width = '100%';
        setText('加载完成');
        hideTimer = setTimeout(function () {
            overlay.classList.add('is-done');
            setTimeout(removeOverlay, 300);
        }, 280);
    }

    function maybeFinish() {
        if (closed || finished) return;
        if (allDone()) finish();
    }

    var api = {
        // 登记 / 更新一个任务的权重与文案（不会把已有进度清零）
        task: function (id, weight, label) {
            if (closed) return;
            var w = Number(weight) || 1;
            if (tasks[id]) {
                tasks[id].weight = w;
            } else {
                tasks[id] = { weight: w, frac: 0 };
            }
            setText(label);
            render();
        },
        // 上报进度：frac 0~1，只增不减，防止并发回调让进度条倒退
        progress: function (id, frac, label) {
            if (closed || finished) return;
            if (!tasks[id]) return;          // 未登记的任务不参与（加载遮罩只管字体）
            var f = Number(frac);
            if (!(f >= 0)) f = 0;
            if (f > 1) f = 1;
            if (f > tasks[id].frac) tasks[id].frac = f;
            setText(label);
            render();
            maybeFinish();
        },
        complete: function (id, label) {
            if (closed || finished) return;
            if (!tasks[id]) return;
            tasks[id].frac = 1;
            if (label) setText(label);
            render();
            maybeFinish();
        },
        fail: function (id, label) {
            api.complete(id, label || '部分内容加载失败');
        },
        close: hide,
        isOpen: function () {
            return !closed && !finished;
        }
    };
    window.PageLoader = api;

    // 右上角关闭 + Esc
    if (closeBtn) closeBtn.addEventListener('click', hide);
    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && !closed) hide();
    });

    /* 字体：两个字体各自一项任务（页面数据不参与遮罩） */
    function loadFont(id, spec, label) {
        api.task(id, 2, label);
        var p = (document.fonts && typeof document.fonts.load === 'function')
            ? document.fonts.load(spec)
            : Promise.resolve();
        var timeout = new Promise(function (resolve) {
            setTimeout(resolve, FONT_TIMEOUT);
        });
        Promise.race([p, timeout]).then(function () {
            api.complete(id, '字体就绪');
        }, function () {
            api.complete(id, '字体加载失败，已跳过');
        });
    }
    loadFont('font-yufan', '16px "YuFanLiXing"', '正在加载字体：余繁离形体…');
    loadFont('font-mono', '400 16px "JetBrains Mono"', '正在加载字体：JetBrains Mono…');

    // 兜底：任何异常都不能让遮罩永远盖住页面
    setTimeout(function () {
        if (!closed && !finished) finish();
    }, GLOBAL_TIMEOUT);
})();
