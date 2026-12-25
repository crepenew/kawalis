/* ============================================================
   شاشة الطلبات — كريب نيو
   لحظية (كل ٣ ثواني) · صوت + فلاش للطلب الجديد · تايمر · ٣ حالات
   ============================================================ */
(function () {
  "use strict";
  var S = SB.store, $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var SHOP = (SB.cfg && SB.cfg.restaurant) || "crepe-new";
  var KEY = "zizo_shop_v1:" + SHOP;     // جلسة كل محل لوحده
  var sess = S.get(KEY, null);          // {token, restaurant_id, name}
  // جلسة محل تاني مش بتشتغل على اللينك ده
  if (sess && sess.restaurant_id && sess.restaurant_id !== SHOP) { S.del(KEY); sess = null; }
  var state = { tab: "board", orders: [], open: [], stats: null, crm: [], hist: [], stages: {},
                sound: S.get("zizo_shop_sound", true),
                offline: false, savedAt: null, queue: [] };
  /* نسخة الطلبات على الجهاز — عشان الشاشة تفتح بالطلبات حتى لو النت واقف */
  var ORDCACHE = "kw_shop_orders_v1:" + SHOP;
  /* الحركات اللي اتعملت والنت واقف — بتتنفذ أول ما يرجع */
  var QUEUEKEY = "kw_shop_queue_v1:" + SHOP;
  /* نسخة المراحل على الجهاز — عشان أزرار «التالي» تفضل شغالة والنت واقف */
  var STAGESCACHE = "kw_shop_stages_v1:" + SHOP;
  /* كاش الأرقام والقوايم: الشاشة تفضل مليانة والنت واقف، من غير أي رسالة */
  var DASHCACHE = "kw_shop_dash_v1:" + SHOP;
  var HISTCACHE = "kw_shop_hist_v1:" + SHOP;
  var knownNew = {}, primed = false, pollTimer = null, tickTimer = null, alerting = false;

  var ST = { new: "جديد", preparing: "بيتعمل", done: "تم", cancelled: "ملغي" };
  var MODE = { delivery: "توصيل", pickup: "استلام", dinein: "في المحل" };

  /* ---------- صوت ---------- */
  var actx = null;
  function beep() {
    if (!state.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === "suspended") actx.resume();
      var now = actx.currentTime;
      [0, 0.18, 0.36].forEach(function (off, i) {
        var o = actx.createOscillator(), g = actx.createGain();
        o.type = "sine";
        o.frequency.value = i === 2 ? 1046 : 880;
        g.gain.setValueAtTime(0.0001, now + off);
        g.gain.exponentialRampToValueAtTime(0.28, now + off + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.16);
        o.connect(g); g.connect(actx.destination);
        o.start(now + off); o.stop(now + off + 0.18);
      });
      if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
    } catch (e) {}
  }

  function emsg(e) {
    var raw = e && e.message ? String(e.message) : "";
    return window.KWErr ? KWErr.say(raw) : (raw || "حصل خطأ — جرّب تاني");
  }

  function toast(m) {
    var t = $("#toast");
    t.textContent = m; t.classList.add("on");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove("on"); }, 2400);
  }

  /* ---------- دخول ---------- */
  var DEFKEY = "kw_shop_defpass_v1:" + SB.cfg.restaurant;
  function paintPwWarn(on) {
    var w = $("#pwWarn");
    if (w) w.hidden = !on;
  }
  function showDefWarn(on) {
    var w = $("#defWarn");
    if (w) w.hidden = !on;
    try { if (on) localStorage.setItem(DEFKEY, "1"); else localStorage.removeItem(DEFKEY); } catch (e) {}
  }

  function login() {
    var u = ($("#uUser").value || "").trim();
    var p = $("#uPass").value || "";
    var err = $("#uErr");
    if (!u) { err.textContent = "اكتب اسم المستخدم"; return; }
    if (!p) { err.textContent = "اكتب كلمة السر"; return; }
    err.textContent = "";
    var b = $("#uBtn");
    b.disabled = true; b.textContent = "بيدخل…";
    SB.rpc("shop_user_login", { p_restaurant_id: SB.cfg.restaurant, p_username: u, p_password: p })
      .then(function (r) {
        sess = { token: r.token, restaurant_id: r.restaurant_id, name: r.name, role: r.role, who: r.who,
                 perms: r.perms, username: r.username, is_default: r.is_default,
                 job_title: r.job_title, role_name: r.role_name };
        S.set(KEY, sess);
        showDefWarn(!!r.is_default);
        paintPwWarn(!!r.is_default);
        beep();
        start();
      })
      .catch(function (e) {
        var m = String(e && e.message || "");
        err.textContent = (m.indexOf("BADLOGIN") > -1) ? (window.KWErr ? KWErr.say("401") : m) : emsg(e);
      })
      .then(function () { b.disabled = false; b.textContent = "دخول"; });
  }

  /* ---------- دخول بأكونت المحل (Supabase Auth) ---------- */
  function accErr(m) { var e = $("#accErr"); if (e) e.textContent = m || ""; }
  function accBusy(on, id) { var b = $(id || "#accBtn"); if (b) { b.disabled = !!on; b.textContent = on ? "بيدخل…" : (id === "#linkBtn" ? "اربط المحل بالأكونت" : "دخول"); } }

  function afterAuth(jwt) {
    return SB.rpc("shop_login_auth", {}, jwt).then(function (r) {
      sess = { token: r.token, restaurant_id: r.restaurant_id, name: r.name, role: r.role, who: r.who, perms: r.perms };
      S.set(KEY, sess);
      beep();
      start();
    }).catch(function (e) {
      if (e.code === "NOMEMBER") { showLink(); return; }
      throw e;
    });
  }

  function showLink() {
    $("#accBox").hidden = true;
    $("#linkBox").hidden = false;
    $("#linkCode").focus();
  }

  function authLogin() {
    var mail = ($("#accEmail").value || "").trim();
    var pass = $("#accPass").value || "";
    if (!mail || !pass) { accErr("اكتب الإيميل والباسورد"); return; }
    accErr(""); accBusy(true);
    AUTH.email(mail, pass)
      .then(function () { return AUTH.token(); })
      .then(afterAuth)
      .catch(function (e) { accErr(emsg(e)); })
      .then(function () { accBusy(false); });
  }

  function googleLogin() {
    accErr("");
    AUTH.google().catch(function (e) { accErr(emsg(e)); });
  }

  function linkShop() {
    var code = ($("#linkCode").value || "").trim();
    if (!code) { $("#linkErr").textContent = "اكتب كود الربط"; return; }
    $("#linkErr").textContent = "";
    accBusy(true, "#linkBtn");
    AUTH.token().then(function (jwt) {
      return SB.rpc("shop_link_account", { p_restaurant_id: SB.cfg.restaurant, p_code: code }, jwt);
    }).then(function (r) {
      sess = { token: r.token, restaurant_id: r.restaurant_id, name: r.name, role: r.role, who: r.who, perms: r.perms };
      S.set(KEY, sess);
      beep();
      start();
    }).catch(function (e) { $("#linkErr").textContent = emsg(e); })
      .then(function () { accBusy(false, "#linkBtn"); });
  }

  function logout(msg, keepAuth) {
    if (!keepAuth) AUTH.signOut();
    sess = null; S.del(KEY);
    stopTimers();
    $("#app").hidden = true; $("#login").hidden = false;
    var pe = $("#uPass"); if (pe) pe.value = "";
    var le = $("#uErr"); if (le) le.textContent = msg || "";
  }

  function bindAuth() {
    var u = $("#uBtn"), pu = $("#uPass");
    if (u) u.addEventListener("click", login);
    if (pu) pu.addEventListener("keydown", function (e) { if (e.key === "Enter") login(); });

    var pw = $("#btnPw");
    if (pw) pw.addEventListener("click", function () {
      $("#pwModal").hidden = false;
      $("#pwErr").textContent = "";
      $("#pwOld").value = ""; $("#pwNew").value = ""; $("#pwNew2").value = "";
      $("#pwOld").focus();
    });
    var pc = $("#pwCancel");
    if (pc) pc.addEventListener("click", function () { $("#pwModal").hidden = true; });
    var ps = $("#pwSave");
    if (ps) ps.addEventListener("click", changePassword);
    var wb = $("#pwWarnBtn");
    if (wb) wb.addEventListener("click", function () { if (pw) pw.click(); });

    // التحذير بيفضل ظاهر على شاشة الدخول طول ما كلمة السر الافتراضية شغالة
    try { showDefWarn(localStorage.getItem(DEFKEY) === "1"); } catch (e) {}
  }

  function changePassword() {
    var oldp = $("#pwOld").value, np = $("#pwNew").value, np2 = $("#pwNew2").value;
    var err = $("#pwErr");
    if (!oldp || !np) { err.textContent = "اكتب كلمة السر الحالية والجديدة"; return; }
    if (np.length < 6) { err.textContent = "كلمة السر الجديدة ٦ حروف على الأقل"; return; }
    if (np !== np2) { err.textContent = "الجديدتين مش زي بعض"; return; }
    err.textContent = "";
    SB.rpc("shop_user_change_password", { p_token: sess.token, p_old: oldp, p_new: np })
      .then(function () {
        $("#pwModal").hidden = true;
        showDefWarn(false);
        paintPwWarn(false);
        if (sess) { sess.is_default = false; S.set(KEY, sess); }
        toast("كلمة السر اتغيرت");
      })
      .catch(function (e) {
        var m = String(e && e.message || "");
        err.textContent = (m.indexOf("BADPASS") > -1) ? "كلمة السر الحالية غلط"
          : (m.indexOf("WEAKPASS") > -1) ? "كلمة السر الجديدة قصيرة" : emsg(e);
      });
  }

  function onSessionLost() {
    logout("الجلسة انتهت — ادخل تاني");
  }

  /* ---------- التشغيل ---------- */
  function start() {
    $("#login").hidden = true;
    $("#app").hidden = false;
    paintPwWarn(!!(sess && sess.is_default));
    applyRole();
    $("#shopName").textContent = sess.name || "المحل";
    $("#whoTag").textContent = sess.who || (sess.role === "manager" ? "مدير" : "موظف");
    loadShift();
    $("#logo").textContent = (sess.name || "ن").trim().charAt(0);
    document.title = "كواليس — الطلبات · " + (sess.name || "");
    $("#btnSound").setAttribute("aria-pressed", String(state.sound));
    if (can("orders")) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) showFromCache();
      refreshBoard(true);
      loadStages();
      if (state.queue.length) setTimeout(replayQueue, 1200);
    } else {
      var liveEl = $("#live");
      if (liveEl) {
        liveEl.classList.add("off");
        var liveTxt = liveEl.querySelector("span");
        if (liveTxt) liveTxt.textContent = sess.job_title || "شاشة المحل";
      }
    }
    startTimers();
    if (window.SHOP_ADMIN && window.SHOP_ADMIN.refreshTabs) window.SHOP_ADMIN.refreshTabs();
    if (!applyHash()) paneLoad();
    showShopTips();
  }

  var PERM_TAB = { orders: "board", stats: "dash", crm: "crm", hist: "hist", settings: "settings", users: "users" };
  /* الاحتياطي بس — الأصل إن السيرفر بيبعت perms مع الجلسة */
  var ROLE_PERMS = {
    manager: { orders: 1, stats: 1, crm: 1, hist: 1, settings: 1, shop: 1, users: 1, export: 1 },
    admin:   { orders: 1, stats: 1, crm: 1, hist: 1, settings: 1, shop: 1, users: 1, export: 1 },
    cashier: { orders: 1 },
    orders:  { orders: 1 },
    menu:    { settings: 1 },
    reports: { stats: 1, hist: 1, export: 1 },
    custom:  {}
  };
  function can(k) {
    if (!sess) return false;
    if (sess.perms && sess.perms.all) return true;
    if (sess.role === "admin") return true;
    if (sess.perms && sess.perms[k]) return true;
    var rp = ROLE_PERMS[sess.role || "orders"] || {};
    return !!rp[k];
  }
  function allowedTabs() {
    var out = [];
    Object.keys(PERM_TAB).forEach(function (k) { if (can(k)) out.push(PERM_TAB[k]); });
    if (can("settings") || can("users")) out.push("admin");
    if (!out.length) out.push("board");
    return out;
  }
  function applyRole() {
    var allowed = allowedTabs();
    $$("#tabs button").forEach(function (b) { b.hidden = allowed.indexOf(b.dataset.tab) === -1; });
    if (allowed.indexOf(state.tab) === -1) { state.tab = allowed[0]; }
    var ex = can("export");
    ["#crmExport", "#histExport"].forEach(function (sel) { var n = $(sel); if (n) n.hidden = !ex; });
    paintTabs();
    if (window.SHOP_ADMIN && window.SHOP_ADMIN.refreshTabs) window.SHOP_ADMIN.refreshTabs();
  }

  /* ---------- اللينك المباشر (#users مثلاً) ----------
     لو حد كتب تاب مش مسموح له في العنوان، ما بنفتحهوش: بنرجّعه لأول تاب مسموح. */
  function hashTab() {
    var h = (location.hash || "").replace(/^#/, "").trim();
    if (!h) return null;
    if (h === "users" || h === "settings" || h === "menu" || h === "log") return "admin";
    if (h === "board" || h === "dash" || h === "crm" || h === "hist") return h;
    return null;
  }
  function applyHash() {
    var t = hashTab();
    if (!t || !sess) return false;
    if (allowedTabs().indexOf(t) === -1) {
      toast("مش مسموح لك تدخل القسم ده");
      paintTabs();
      return false;
    }
    state.tab = t;
    paintTabs();
    paneLoad();
    return true;
  }

  function loadShift() {
    if (!sess) return;
    SB.rpc("shop_shift", { p_token: sess.token }).then(function (sh) {
      var el = $("#shiftLine");
      if (!el) return;
      var ppl = (sh.working_now || []).join(" · ");
      el.innerHTML = '<b>الشفت النهاردة: ' + SB.esc(sh.who || "") + '</b>' +
        '<span>' + (sh.mine_orders || 0) + ' طلب استلمتهم · ' + SB.money(sh.mine_revenue) + '</span>' +
        (ppl ? '<span>شغالين دلوقتي: ' + SB.esc(ppl) + '</span>' : "");
      el.hidden = false;
    }).catch(function () {});
    setTimeout(loadShift, 120000);
  }

  /* تلميحات أول مرة لصاحب المحل — مرة واحدة بس */
  var TIPS_KEY = "kw_shop_tips_v1:" + SHOP;
  function showShopTips() {
    var box = $("#shopTips"), x = $("#shopTipsX");
    if (!box) return;
    var seen = false;
    try { seen = !!localStorage.getItem(TIPS_KEY); } catch (e) { seen = true; }
    if (seen) return;
    box.hidden = false;
    if (x) x.addEventListener("click", function () {
      box.hidden = true;
      try { localStorage.setItem(TIPS_KEY, "1"); } catch (e) {}
    });
  }

  function startTimers() {
    stopTimers();
    pollTimer = setInterval(function () {
      if (document.hidden) return;
      if (state.tab === "board" && can("orders")) refreshBoard(false);
      else if (state.tab === "dash" && Date.now() - (loadDash._at || 0) > 25000) loadDash();
    }, 3000);
    tickTimer = setInterval(tickTimers, 1000);
  }
  function stopTimers() { clearInterval(pollTimer); clearInterval(tickTimer); }

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && sess && state.tab === "board" && can("orders")) refreshBoard(false);
  });

  /* ---------- النت الواقف: كاش + طابور حركات ---------- */
  function saveOrdersCache(open, done) {
    try { S.set(ORDCACHE, { open: open, done: done, savedAt: Date.now() }); } catch (e) {}
  }
  function readOrdersCache() {
    try {
      var c = S.get(ORDCACHE, null);
      if (!c || (!(c.open || []).length && !(c.done || []).length)) return null;
      return c;
    } catch (e) { return null; }
  }
  function isNetError(e) {
    var m = String((e && (e.message || e.code)) || "");
    if (e && (e.code === "NET" || e.code === "NETWORK" || e.code === "101" || e.code === "102")) return true;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
    return /network|fetch|failed to fetch|offline|timeout/i.test(m);
  }
  /* ============================================================
     النت قاطع: تحذير واضح فوق (تحت الهيدر) + البيانات تفضل ظاهرة من الكاش.
     الاتنين مع بعض: الشاشة مليانة، والمستخدم عارف إنه مش لايف.
     ============================================================ */
  var NET_LINE = false;   /* السطر الصغير الرمادي: بديل هادي، مقفول دلوقتي */
  function netLine() {
    var b = document.getElementById("netLine");
    if (b) return b;
    b = document.createElement("div");
    b.id = "netLine";
    b.className = "net-line";
    b.hidden = true;
    document.body.appendChild(b);
    return b;
  }
  function netBar() {
    var b = document.getElementById("netBar");
    if (b) return b;
    b = document.createElement("div");
    b.id = "netBar";
    b.className = "net-bar";
    b.hidden = true;
    var app = document.getElementById("app") || document.body;
    var hdr = app.querySelector("header");
    if (hdr && hdr.nextSibling) app.insertBefore(b, hdr.nextSibling);
    else app.insertBefore(b, app.firstChild);
    return b;
  }
  function paintNet() {
    var line = netLine();
    if (line) { line.hidden = true; line.textContent = ""; }
    var b = netBar();
    if (!state.offline) { b.hidden = true; return; }
    var when = state.savedAt ? SB.clock(state.savedAt) : "—";
    var waiting = state.queue.length;
    b.innerHTML = '<b>النت قاطع — دي نسخة محفوظة.</b> آخر تحديث ' + when +
      '. اللي شايفه محفوظ على الجهاز، مش لايف.' +
      (waiting ? ' <span class="nb-q">' + waiting + ' حركة في الانتظار هتتنفذ أول ما النت يرجع.</span>' : '');
    b.hidden = false;
  }
  function showFromCache() {
    var c = readOrdersCache();
    if (!c) return false;
    state.open = c.open || [];
    state.orders = (c.open || []).concat(c.done || []);
    state.offline = true;
    state.savedAt = c.savedAt;
    renderBoard(c.open || [], c.done || [], []);
    paintNet();
    setLive(false);
    return true;
  }
  function saveQueue() {
    try { S.set(QUEUEKEY, state.queue); } catch (e) {}
  }
  function queueMove(order, stage, label) {
    var dup = state.queue.filter(function (q) { return q.orderId === order.id && q.stage === stage; })[0];
    if (dup) return;
    state.queue.push({ id: "q" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
                       orderId: order.id, orderNo: order.order_no, stage: stage, label: label, at: Date.now() });
    saveQueue();
    renderBoard(state.open, state.orders.filter(function (o) { return o.status === "done"; }), []);
    paintNet();
  }
  /* تنفيذ الحركات اللي في الانتظار — كل واحدة مرة واحدة بس */
  var replaying = false;
  function replayQueue() {
    if (replaying || !state.queue.length || !sess) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    replaying = true;
    var item = state.queue[0];
    SB.rpc("shop_orders", { p_token: sess.token, p_status: "open", p_limit: 200 })
      .then(function (open) {
        var o = (open || []).filter(function (x) { return x.id === item.orderId; })[0];
        if (!o) return { skip: true };
        if (o.stage === item.stage) return { skip: true };
        return SB.rpc("shop_set_stage", { p_token: sess.token, p_order_id: item.orderId, p_stage: item.stage })
          .then(function () { return { done: true }; });
      })
      .then(function (res) {
        state.queue = state.queue.filter(function (q) { return q.id !== item.id; });
        saveQueue();
        replaying = false;
        if (res && res.done) toast("اتنفذت: #" + item.orderNo + " → " + item.label);
        refreshBoard(false);
        if (state.queue.length) setTimeout(replayQueue, 800);
      })
      .catch(function (e) {
        replaying = false;
        if (isNetError(e)) { paintNet(); return; }
        state.queue = state.queue.filter(function (q) { return q.id !== item.id; });
        saveQueue();
        toast(emsg(e));
        paintNet();
      });
  }

  /* ---------- جلب الطلبات ---------- */
  function refreshBoard(first) {
    if (!sess) return;
    /* من غير صلاحية «الطلبات» مفيش لازمة نسأل السيرفر كل ٣ ثواني */
    if (!can("orders")) return;
    var today = new Date();
    var ymd = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    Promise.all([
      SB.rpc("shop_orders", { p_token: sess.token, p_status: "open", p_limit: 200 }),
      SB.rpc("shop_orders", { p_token: sess.token, p_status: "done", p_from: ymd, p_limit: 200 })
    ]).then(function (res) {
      var open = res[0] || [], done = res[1] || [];
      setLive(true);
      var all = open.concat(done);
      // كشف الطلب الجديد
      var fresh = [];
      all.forEach(function (o) {
        if (o.status !== "new") { knownNew[o.id] = true; return; }
        if (!knownNew[o.id]) {
          knownNew[o.id] = true;
          if (primed && !first) fresh.push(o);
        }
      });
      primed = true;
      state.open = open;
      state.orders = all;
      state.offline = false;
      state.savedAt = Date.now();
      saveOrdersCache(open, done);
      paintNet();
      renderBoard(open, done, fresh);
      if (state.queue.length) setTimeout(replayQueue, 400);
      if (fresh.length) {
        beep();
        alertTitle(fresh.length);
        if (state.tab !== "board") { state.tab = "board"; paintTabs(); }
      }
    }).catch(function (e) {
      if (e.code === "SESSION") return onSessionLost();
      setLive(false);
      if (isNetError(e)) {
        state.offline = true;
        if (!state.open.length) showFromCache(); else paintNet();
      }
    });
  }

  function setLive(ok) {
    var l = $("#live");
    l.classList.toggle("off", !ok);
    l.querySelector("span").textContent = ok ? "متصل" : "بيحاول…";
  }

  function alertTitle(n) {
    if (alerting) return;
    alerting = true;
    var base = document.title, i = 0;
    var t = setInterval(function () {
      document.title = i % 2 ? base : "🔔 طلب جديد (" + n + ")";
      if (++i > 12 || !document.hidden === false) { clearInterval(t); document.title = base; alerting = false; }
    }, 900);
    setTimeout(function () { clearInterval(t); document.title = base; alerting = false; }, 11000);
  }

  /* ---------- مراحل الطلب ---------- */
  function stagesFor(mode) {
    var list = (state.stages && state.stages[mode]) || [];
    return list.filter(function (x) { return x.active; }).sort(function (a, b) { return a.pos - b.pos; });
  }
  function stageOf(o) {
    var list = stagesFor(o.mode);
    if (!list.length) return null;
    var byKey = list.filter(function (x) { return x.key === o.stage; })[0];
    if (byKey) return byKey;
    return list.filter(function (x) { return x.status === o.status; })[0] || list[0];
  }
  function nextStage(o) {
    var list = stagesFor(o.mode), cur = stageOf(o);
    if (!cur) return null;
    var i = list.indexOf(cur);
    return (i > -1 && i < list.length - 1) ? list[i + 1] : null;
  }
  function loadStages() {
    if (!sess || !can("orders")) return;
    SB.rpc("shop_stages_get", { p_token: sess.token }).then(function (m) {
      state.stages = m || {};
      try { S.set(STAGESCACHE, state.stages); } catch (e) {}
      renderBoard(state.open, state.orders.filter(function (o) { return o.status === "done"; }), []);
    }).catch(function () {
      /* النت واقف: نستخدم آخر نسخة محفوظة من المراحل */
      try {
        var c = S.get(STAGESCACHE, null);
        if (c) {
          state.stages = c;
          renderBoard(state.open, state.orders.filter(function (o) { return o.status === "done"; }), []);
        }
      } catch (e) {}
    });
  }

  function pendingFor(o) {
    return (state.queue || []).filter(function (q) { return q.orderId === o.id; })[0] || null;
  }

  /* ---------- رسم البورد ---------- */
  function card(o) {
    var t = o.mode === "delivery"
      ? "توصيل · " + SB.esc(o.zone_name || "") + " · " + SB.esc(o.street || "") + " · " + SB.esc(o.building || "")
      : o.mode === "pickup" ? "استلام من المحل" : "في المحل · ترابيزة " + SB.esc(o.table_no || "");
    var items = (o.items || []).map(function (i) {
      var extra = [i.size].concat(i.addons || []).filter(Boolean).join(" · ");
      return '<li><span class="q">' + i.qty + '×</span><span class="nm">' + SB.esc(i.name) +
        (extra ? '<div class="sub">' + SB.esc(extra) + '</div>' : "") +
        (i.note ? '<div class="sub">ملاحظات: ' + SB.esc(i.note) + '</div>' : "") +
        '</span><span class="pr num">' + SB.money(i.line_total) + '</span></li>';
    }).join("");
    var st = stageOf(o), nx = nextStage(o), acts = "";
    if (o.status === "cancelled") {
      acts = '<span class="st">ملغي</span>';
    } else if (o.status === "done") {
      acts = '<span class="st done">تم</span>';
    } else if (nx) {
      acts = '<button class="btn primary" data-stage="' + SB.esc(nx.key) + '" data-id="' + SB.esc(o.id) + '">التالي: ' + SB.esc(nx.label) + '</button>';
    } else if (o.status === "new") {
      acts = '<button class="btn primary" data-act="preparing" data-id="' + o.id + '">استلمت الطلب</button>';
    } else {
      acts = '<button class="btn" data-act="done" data-id="' + o.id + '">تم التسليم</button>';
    }
    if (o.status !== "done" && o.status !== "cancelled") {
      acts += '<button class="c-cancel" data-act="cancelled" data-id="' + o.id + '">إلغاء</button>';
    }
    return '<article class="card ' + SB.esc(o.status) + '" data-oid="' + SB.esc(o.id) + '">' +
      '<div class="c-head"><span class="cno num">#' + o.order_no + '</span>' +
        (pendingFor(o) ? '<span class="c-pend">في الانتظار: ' + SB.esc(pendingFor(o).label) + '</span>' : '') +
        '<span class="timer num" data-at="' + o.created_at + '">0:00</span>' +
        (st && o.status !== "cancelled"
          ? '<span class="c-stage s-' + SB.esc(st.status) + '">' + SB.esc(st.label) + '</span>'
          : '<span class="badge ' + SB.esc(o.status) + '">' + (ST[o.status] || SB.esc(o.status)) + '</span>') + '</div>' +
      '<div class="c-cust"><b>' + SB.esc(o.name) + '</b>' +
        '<a href="tel:' + SB.esc(o.phone) + '" class="num">' + SB.esc(o.phone) + '</a>' +
        '<a class="c-wa" target="_blank" rel="noopener" href="https://wa.me/2' + SB.esc(o.phone) + '">واتساب</a></div>' +
      '<div class="c-addr">' + t + '</div>' +
      (o.received_by ? '<div class="c-by">استلمها: <b>' + SB.esc(o.received_by) + '</b>' +
        (o.received_at ? ' · ' + SB.clock(o.received_at) : '') + '</div>' : '') +
      '<ul class="c-items">' + items + '</ul>' +
      (o.note ? '<p class="c-note"><b>ملاحظات:</b> ' + SB.esc(o.note) + '</p>' : "") +
      '<div class="c-foot"><span class="c-total num">' + SB.money(o.total) + '</span>' +
        '<span class="acts">' + acts + '</span></div>' +
    '</article>';
  }

  function renderBoard(open, done, fresh) {
    var nw = open.filter(function (o) { return o.status === "new"; });
    var pr = open.filter(function (o) { return o.status === "preparing"; });
    $("#colNew").innerHTML = nw.map(card).join("");
    $("#colPrep").innerHTML = pr.map(card).join("");
    $("#colDone").innerHTML = done.map(card).join("");
    $("#nNew").textContent = nw.length;
    $("#nPrep").textContent = pr.length;
    $("#nDone").textContent = done.length;
    var total = open.length;
    var badge = $("#cntOpen");
    badge.hidden = !total;
    badge.textContent = total;
    $("#emptyBoard").hidden = total > 0 || done.length > 0;
    (fresh || []).forEach(function (o) {
      var c = $('[data-oid="' + o.id + '"]');
      if (c) c.classList.add("flash");
    });
    tickTimers();
  }

  function tickTimers() {
    var stale = 0;
    $$(".timer[data-at]").forEach(function (el) {
      var iso = el.dataset.at;
      var mins = (Date.now() - new Date(iso).getTime()) / 60000;
      el.textContent = SB.elapsed(iso);
      el.classList.toggle("warn", mins >= 10 && mins < 20);
      el.classList.toggle("late", mins >= 20);
      var card = el.closest(".card");
      if (card && mins >= 15 && !card.classList.contains("done")) {
        card.classList.add("stale");
        stale++;
      } else if (card) card.classList.remove("stale");
    });
    var b = $("#staleBar");
    if (b) {
      b.hidden = stale === 0;
      if (stale) b.textContent = "⚠️ " + stale + " طلب قعد أكتر من 15 دقيقة من غير حركة";
    }
  }

  /* ---------- المرحلة اللي بعدها ---------- */
  document.addEventListener("click", function (e) {
    var sb = e.target.closest("[data-stage]");
    if (!sb) return;
    var sid = sb.dataset.id, key = sb.dataset.stage;
    var label = (sb.textContent || "").replace(/^التالي:\s*/, "");
    sb.disabled = true;
    SB.rpc("shop_set_stage", { p_token: sess.token, p_order_id: sid, p_stage: key })
      .then(function () { toast("الطلب بقى: " + label); refreshBoard(false); })
      .catch(function (err) {
        sb.disabled = false;
        if (err.code === "SESSION") return onSessionLost();
        var ord = state.orders.filter(function (o) { return o.id === sid; })[0];
        if (ord && isNetError(err)) {
          state.offline = true;
          queueMove(ord, key, label);
          toast("النت قاطع — الحركة اتحفظت وهتتنفذ أول ما يرجع");
          paintNet();
          return;
        }
        toast(emsg(err));
      });
  });

  /* ---------- تغيير الحالة ---------- */
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]");
    if (!b) return;
    var id = b.dataset.id, to = b.dataset.act;
    if (to === "cancelled" && !confirm("تلغي الطلب ده؟")) return;
    b.disabled = true;
    SB.rpc("shop_set_status", { p_token: sess.token, p_order_id: id, p_status: to })
      .then(function () {
        toast(to === "preparing" ? "الطلب بدأ التحضير" : to === "done" ? "الطلب خلص ✅" : "الطلب اتلغى");
        refreshBoard(false);
      })
      .catch(function (err) {
        b.disabled = false;
        if (err.code === "SESSION") return onSessionLost();
        toast(emsg(err));
      });
  });

  /* ---------- تابات ---------- */
  function paintTabs() {
    $$("#tabs button").forEach(function (b) { b.classList.toggle("on", b.dataset.tab === state.tab); });
    $$(".tab-pane").forEach(function (p) { p.classList.toggle("on", p.id === "pane-" + state.tab); });
    try {
      if (state.tab && hashTab() !== state.tab) history.replaceState(null, "", "#" + state.tab);
    } catch (e) {}
  }

  function paneLoad() {
    if (state.tab === "dash") loadDash();
    if (state.tab === "crm") loadCrm();
    if (state.tab === "hist") loadHist();
    if (state.tab === "admin" && window.SHOP_ADMIN) window.SHOP_ADMIN.load();
  }
  $("#tabs").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-tab]");
    if (!b) return;
    if (allowedTabs().indexOf(b.dataset.tab) === -1) return;
    state.tab = b.dataset.tab;
    paintTabs();
    paneLoad();
  });

  /* ---------- الداشبورد ---------- */
  function loadDash() {
    if (!sess) return;
    loadDash._at = Date.now();
    SB.rpc("shop_stats", { p_token: sess.token }).then(function (s) {
      state.stats = s;
      try { S.set(DASHCACHE, s); } catch (err) {}
      renderDash(s);
    }).catch(function (e) {
      if (e.code === "SESSION") return onSessionLost();
      /* النت واقف: نعرض آخر أرقام محفوظة بدل شاشة فاضية */
      state.offline = true; paintNet();
      var c = null;
      try { c = S.get(DASHCACHE, null); } catch (err) {}
      if (c) { state.stats = c; renderDash(c); }
    });
  }

  function renderDash(s) {
    var t = s.today || {}, m = s.month || {}, c = s.customers || {};
    $("#kpis").innerHTML =
      '<div class="kpi dark"><div class="k">النهاردة</div><div class="v num">' + (t.orders || 0) + ' طلب</div>' +
        '<div class="s">' + SB.money(t.revenue) + '</div></div>' +
      '<div class="kpi"><div class="k">إيراد الشهر</div><div class="v num">' + SB.moneyHtml(m.revenue) + '</div>' +
        '<div class="s">' + (m.orders || 0) + ' طلب · متوسط ' + SB.money(m.avg) + '</div></div>' +
      '<div class="kpi"><div class="k">عملاء مسجلين</div><div class="v num">' + (c.total || 0) + '</div>' +
        '<div class="s">' + (c.new_month || 0) + ' جداد الشهر ده · ' + (s.repeat_customers || 0) + ' بيطلبوا أكتر من مرة</div></div>' +
      '<div class="kpi"><div class="k">شغالين دلوقتي</div><div class="v num">' + (s.open_orders || 0) + '</div>' +
        '<div class="s">متوسط الفاتورة النهاردة ' + SB.money(t.avg) + '</div></div>';

    var d7 = s.last7 || [];
    var max = Math.max.apply(null, d7.map(function (d) { return d.revenue || 0; }).concat([1]));
    var names = ["حد", "اتنين", "تلات", "أربع", "خميس", "جمعة", "سبت"];
    $("#bars").innerHTML = d7.map(function (d) {
      var h = Math.max(4, Math.round(((d.revenue || 0) / max) * 100));
      var day = new Date(d.day);
      return '<div class="bar"><div class="b" style="height:' + h + '%"><span>' +
        (d.orders || 0) + '</span></div><div class="d">' + names[day.getDay()] + '</div></div>';
    }).join("") || '<div class="rank"><div class="empty">مفيش بيانات</div></div>';

    var ti = s.top_items || [];
    $("#topItems").innerHTML = ti.length ? ti.map(function (x, i) {
      return '<div class="row"><span class="i">' + (i + 1) + '</span><span class="nm">' + SB.esc(x.name) +
        '</span><span class="v num">' + x.qty + '</span></div>';
    }).join("") : '<div class="empty">مفيش طلبات الشهر ده</div>';

    var tc = s.top_customers || [];
    $("#topCust").innerHTML = tc.length ? tc.map(function (x, i) {
      return '<div class="row"><span class="i">' + (i + 1) + '</span><span class="nm">' + SB.esc(x.name) +
        ' <small style="color:var(--muted)">' + SB.esc(x.phone) + '</small></span>' +
        '<span class="v num">' + x.orders + ' طلب</span></div>';
    }).join("") : '<div class="empty">مفيش عملاء لسه</div>';
  }

  /* ---------- العملاء ---------- */
  function loadCrm() {
    if (!sess) return;
    SB.rpc("shop_customers", { p_token: sess.token, p_q: $("#crmSearch").value || null,
      p_limit: can("export") ? 2000 : 200 })
      .then(function (list) { state.crm = list || []; renderCrm(); })
      .catch(function (e) { if (e.code === "SESSION") onSessionLost(); });
  }

  function renderCrm() {
    var q = ($("#crmSearch").value || "").trim();
    var list = state.crm.filter(function (c) {
      return !q || (c.name || "").indexOf(q) > -1 || (c.phone || "").indexOf(q) > -1;
    });
    $("#crmList").innerHTML = list.length ? list.map(function (c) {
      var addr = (c.addresses || []).map(function (a) {
        return [a.label, a.zone_name, a.street, a.building].filter(Boolean).join(" · ");
      }).join(" — ");
      return '<div class="cust"><div class="r1"><span class="av">' + SB.esc((c.name || "؟").trim().charAt(0)) + '</span>' +
        '<span class="nm"><b>' + SB.esc(c.name) + '</b><small class="num">' + SB.esc(c.phone) + '</small></span></div>' +
        '<div class="stats"><span><b class="num">' + (c.orders || 0) + '</b>طلب</span>' +
        '<span><b class="num">' + SB.money(c.avg) + '</b>معدل الطلب</span>' +
        '<span><b class="num">' + SB.money(c.spent) + '</b>إجمالي</span>' +
        '<span><b>' + (c.last_order ? SB.dayLabel(c.last_order) : "—") + '</b>آخر طلب</span></div>' +
        (addr ? '<div class="ad"><b>العنوان:</b> ' + SB.esc(addr) + '</div>' : "") + '</div>';
    }).join("") : '<div class="list-empty">مفيش عملاء مسجلين' + (q ? " بالاسم ده" : " لسه") + '</div>';
  }

  $("#crmSearch").addEventListener("input", function () {
    clearTimeout(loadCrm._t);
    loadCrm._t = setTimeout(loadCrm, 260);
    renderCrm();
  });

  /* ---------- الهيستوري ---------- */
  function rangeDates() {
    var v = $("#histRange").value, now = new Date();
    function ymd(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
    if (v === "today") return { from: ymd(now), to: ymd(now) };
    if (v === "yesterday") { var y = new Date(now.getTime() - 864e5); return { from: ymd(y), to: ymd(y) }; }
    if (v === "all") return { from: null, to: null };
    var n = parseInt(v, 10);
    return { from: ymd(new Date(now.getTime() - (n - 1) * 864e5)), to: ymd(now) };
  }

  function loadHist() {
    if (!sess) return;
    var r = rangeDates();
    SB.rpc("shop_orders", {
      p_token: sess.token, p_status: null, p_from: r.from, p_to: r.to,
      p_q: $("#histSearch").value || null, p_limit: can("export") ? 500 : 200
    }).then(function (list) {
      state.hist = list || [];
      try { S.set(HISTCACHE, state.hist); } catch (err) {}
      renderHist();
    })
      .catch(function (e) {
        if (e.code === "SESSION") return onSessionLost();
        state.offline = true; paintNet();
        var c = null;
        try { c = S.get(HISTCACHE, null); } catch (err) {}
        if (c && c.length) { state.hist = c; renderHist(); }
      });
  }

  function renderHist() {
    var list = state.hist;
    $("#histList").innerHTML = list.length ? list.map(function (o) {
      var items = (o.items || []).map(function (i) { return i.qty + "× " + i.name; }).join(" · ");
      return '<div class="hist"><div class="r1"><b class="num">#' + o.order_no + '</b>' +
        '<span class="st ' + SB.esc(o.status) + '">' + (ST[o.status] || SB.esc(o.status)) + '</span>' +
        '<span class="tm num">' + SB.dayLabel(o.created_at) + ' · ' + SB.clock(o.created_at) + '</span></div>' +
        '<div class="r2"><b>' + SB.esc(o.name) + '</b> · <span class="num">' + SB.esc(o.phone) + '</span> · ' +
        (MODE[o.mode] || o.mode) + (o.mode === "delivery" ? " · " + SB.esc(o.zone_name || "") : "") +
        '<br>' + SB.esc(items) + ' — <b class="num">' + SB.money(o.total) + '</b></div></div>';
    }).join("") : '<div class="list-empty">مفيش طلبات في الفترة دي</div>';
  }

  $("#histRange").addEventListener("change", loadHist);
  $("#histSearch").addEventListener("input", function () {
    clearTimeout(loadHist._t);
    loadHist._t = setTimeout(loadHist, 280);
  });

  /* ---------- تصدير CSV ---------- */
  function csv(rows) {
    return "\uFEFF" + rows.map(function (r) {
      return r.map(function (c) {
        var s = c == null ? "" : String(c);
        return '"' + s.replace(/"/g, '""') + '"';
      }).join(",");
    }).join("\r\n");
  }
  function download(name, text) {
    var blob = new Blob([text], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  function stamp() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  $("#crmExport").addEventListener("click", function () {
    if (!state.crm.length) { toast("مفيش عملاء تصدّرهم"); return; }
    if (!can("export")) { toast("التصدير محتاج صلاحية — كلم صاحب المحل"); return; }
    var rows = [["الاسم", "التليفون", "العنوان", "المنطقة", "عدد الطلبات", "معدل الطلب", "إجمالي المصروف", "أول طلب", "آخر طلب", "تاريخ التسجيل"]];
    state.crm.forEach(function (c) {
      var a = (c.addresses || [])[0] || {};
      rows.push([
        c.name, c.phone,
        [a.street, a.building].filter(Boolean).join(" · "),
        a.zone_name || "",
        c.orders || 0, c.avg || 0, c.spent || 0,
        c.first_order ? SB.dayLabel(c.first_order) : "",
        c.last_order ? SB.dayLabel(c.last_order) : "",
        c.created_at ? SB.dayLabel(c.created_at) : ""
      ]);
    });
    download("عملاء-" + (sess.name || "المحل") + "-" + stamp() + ".csv", csv(rows));
    toast("اتنزّل ملف العملاء");
  });

  $("#histExport").addEventListener("click", function () {
    if (!state.hist.length) { toast("مفيش طلبات تصدّرها"); return; }
    if (!can("export")) { toast("التصدير محتاج صلاحية — كلم صاحب المحل"); return; }
    var rows = [["رقم الطلب", "التاريخ", "الوقت", "الحالة", "الاسم", "التليفون", "الطريقة", "المنطقة", "العنوان", "الأصناف", "الإجمالي"]];
    state.hist.forEach(function (o) {
      rows.push([
        o.order_no, SB.dayLabel(o.created_at), SB.clock(o.created_at), ST[o.status] || o.status,
        o.name, o.phone, MODE[o.mode] || o.mode, o.zone_name || "",
        o.mode === "delivery" ? [o.street, o.building].filter(Boolean).join(" · ") : (o.address || ""),
        (o.items || []).map(function (i) { return i.qty + "× " + i.name; }).join(" | "),
        o.total
      ]);
    });
    download("طلبات-" + (sess.name || "المحل") + "-" + stamp() + ".csv", csv(rows));
    toast("اتنزّل ملف الطلبات");
  });

  /* ---------- أزرار الهيدر ---------- */
  $("#btnSound").addEventListener("click", function () {
    state.sound = !state.sound;
    S.set("zizo_shop_sound", state.sound);
    this.setAttribute("aria-pressed", String(state.sound));
    if (state.sound) beep();
    toast(state.sound ? "الصوت شغال" : "الصوت مقفول");
  });
  $("#btnOut").addEventListener("click", function () {
    if (confirm("تخرج من شاشة الطلبات؟")) logout("");
  });
  var lb = $("#loginBtn"); if (lb) lb.addEventListener("click", login);
  var cde = $("#code"); if (cde) cde.addEventListener("keydown", function (e) { if (e.key === "Enter") login(); });

  window.SHOP = {
    token: function () { return sess ? sess.token : null; },
    sess: function () { return sess; },
    toast: toast,
    whenReady: function (fn) { var t = setInterval(function () { if (sess) { clearInterval(t); fn(); } }, 120); }
  };

  /* ---------- إقلاع ---------- */
  window.addEventListener("hashchange", function () { if (sess) applyHash(); });
  try { state.queue = S.get(QUEUEKEY, []) || []; } catch (e) { state.queue = []; }
  window.addEventListener("online", function () {
    toast("النت رجع — بنحدّث");
    refreshBoard(false);
    if (state.queue.length) setTimeout(replayQueue, 600);
  });
  window.addEventListener("offline", function () { setLive(false); });
  bindAuth();
  if (sess && sess.token) {
    SB.rpc("shop_me", { p_token: sess.token })
      .then(function (r) {
        sess.name = r.name; sess.role = r.role; sess.who = r.who; sess.perms = r.perms;
        sess.job_title = r.job_title || sess.job_title; sess.role_name = r.role_name || sess.role_name;
        S.set(KEY, sess); start();
      })
      .catch(function (e) {
        /* النت واقف وقت الفتح: نكمل بالجلسة المحفوظة بدل ما نطرده لشاشة الدخول */
        if (isNetError(e)) { start(); return; }
        logout("");
      });
  } else {
    logout("", true);
  }
})();
