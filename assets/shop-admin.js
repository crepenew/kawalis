/* ============================================================
   الإدارة جوه شاشة المحل: القايمة · الإعدادات · المستخدمين · سجل النشاط
   كل نداء بيتحقق على السيرفر من صلاحية المستخدم (توكن الجلسة).
   ============================================================ */
(function () {
  "use strict";
  var doc = null, tab = "menu", users = [], openPerm = null;
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(v) { return SB.esc(v); }
  function tok() { return window.SHOP && window.SHOP.token(); }
  function toast(m) { window.SHOP && window.SHOP.toast(m); }
  function can(k) { var s = window.SHOP && window.SHOP.sess && window.SHOP.sess(); return !!(s && s.perms && s.perms[k]); }

  var PERMS = [
    ["orders", "الطلبات"], ["stats", "الأرقام"], ["crm", "العملاء"], ["hist", "الهيستوري"],
    ["export", "التصدير"], ["settings", "القايمة والأسعار"], ["shop", "إعدادات المحل"], ["users", "المستخدمين"]
  ];
  var ACT = { new: "رجّع الطلب جديد", preparing: "استلم الطلب", done: "سلّم الطلب", cancelled: "لغى الطلب", menu_saved: "حفظ القايمة",
    user_added: "ضاف مستخدم", user_updated: "عدّل مستخدم", user_password: "غيّر كلمة سر", user_on: "شغّل مستخدم", user_off: "وقف مستخدم", user_deleted: "حذف مستخدم", customer_deleted: "حذف عميل" };

  function load() {
    if (!$("#admDenied")) {
      var dz = document.createElement("div");
      dz.className = "list-empty";
      dz.id = "admDenied";
      dz.hidden = true;
      dz.textContent = "مش مسموح لك تدخل القسم ده — اطلب من المدير يفعّل الصلاحية";
      var pane = $("#pane-admin");
      if (pane) pane.appendChild(dz);
    }
    if (!doc) {
      $("#menuEdit").innerHTML = '<div class="list-empty">بيحمّل…</div>';
      fetch(SB.cfg.url + "/rest/v1/restaurant_menus?restaurant_id=eq." + encodeURIComponent(SB.cfg.restaurant) + "&select=menu,version", {
        headers: { apikey: SB.cfg.anon, Authorization: "Bearer " + SB.cfg.anon }
      }).then(function (r) { return r.json(); }).then(function (rows) {
        if (!rows || !rows.length) throw new Error("مفيش قايمة");
        doc = { menu: rows[0].menu || {}, version: rows[0].version || 0 };
        ["items", "categories", "zones"].forEach(function (k) { if (!doc.menu[k]) doc.menu[k] = []; });
        if (!doc.menu.shop) doc.menu.shop = {};
        showTab(tab);
      }).catch(function (e) { $("#menuEdit").innerHTML = '<div class="list-empty">' + esc(e.message) + '</div>'; });
    } else showTab(tab);
  }

  /* كل تاب جوه الإدارة وله صلاحية: القايمة=settings · إعدادات المحل=shop · المستخدمين=users · السجل=hist */
  function admCan(t) {
    if (t === "menu") return can("settings");
    if (t === "settings") return can("shop");
    if (t === "stages") return can("shop");
    if (t === "users") return can("users");
    if (t === "log") return can("hist") || can("users") || can("stats");
    return false;
  }
  function refreshAdmTabs() {
    $$("#admTabs2 button").forEach(function (b) { b.hidden = !admCan(b.dataset.adm); });
    if (!admCan(tab)) {
      var first = ["menu", "settings", "stages", "users", "log"].filter(admCan)[0];
      if (first) tab = first;
    }
    $$("#admTabs2 button").forEach(function (b) { b.classList.toggle("on", b.dataset.adm === tab); });
    return admCan(tab);
  }

  function showTab(t) {
    tab = t;
    var ok = refreshAdmTabs();
    /* لو القايمة لسه مجاش من السيرفر: نحمّله الأول وبعدين نعرض التاب — بدل ما الشاشة توقع */
    if (!doc) { load(); return; }
    if (!ok) {
      ["#admMenu", "#admSettings", "#admStages", "#admUsers", "#admLog"].forEach(function (s) { var n = $(s); if (n) n.hidden = true; });
      if ($("#admDenied")) $("#admDenied").hidden = false;
      return;
    }
    if ($("#admDenied")) $("#admDenied").hidden = true;
    $("#admMenu").hidden = tab !== "menu";
    $("#admSettings").hidden = tab !== "settings";
    $("#admStages").hidden = tab !== "stages";
    $("#admUsers").hidden = tab !== "users";
    $("#admLog").hidden = tab !== "log";
    if (tab === "menu") renderMenu();
    if (tab === "settings") renderSettings();
    if (tab === "stages") loadStages();
    if (tab === "users") loadUsers();
    if (tab === "log") loadLog();
  }

  /* ---------- القايمة ---------- */
  function renderMenu() {
    var m = doc.menu, q = ($("#menuSearch") ? $("#menuSearch").value : "").trim(), html = "";
    m.categories.forEach(function (c, ci) {
      var items = m.items.map(function (it, ii) { return { it: it, ii: ii }; })
        .filter(function (x) { return x.it.cat === c.id; })
        .filter(function (x) { return !q || (x.it.name || "").indexOf(q) > -1; });
      if (q && !items.length) return;
      html += '<div class="ed-cat"><div class="ed-cat-h"><input class="ed-catname" data-cat="' + ci + '" value="' + esc(c.name) + '">' +
        '<span class="ed-count">' + items.length + ' صنف</span></div><div class="ed-items">' +
        items.map(function (x) {
          return '<div class="ed-row ed-row-item"><input class="ed-name" data-i="' + x.ii + '" data-f="name" value="' + esc(x.it.name) + '">' +
            '<input class="ed-price num" inputmode="numeric" data-i="' + x.ii + '" data-f="price" value="' + (x.it.price || 0) + '">' +
            '<button class="ed-photo' + (x.it.img ? " has" : "") + '" data-photo="' + x.ii + '" title="صورة الصنف">' + (x.it.img ? "🖼" : "📷") + '</button>' +
            '<button class="ed-del" data-del="' + x.ii + '">✕</button>' +
            '<input class="ed-desc" maxlength="60" data-i="' + x.ii + '" data-f="desc" placeholder="وصف قصير يظهر تحت الاسم (٦٠ حرف)" value="' + esc(x.it.desc || "") + '"></div>';
        }).join("") + '</div><button class="ed-add" data-add="' + ci + '">+ أضف صنف في «' + esc(c.name) + '»</button></div>';
    });
    $("#menuEdit").innerHTML = html || '<div class="list-empty">مفيش نتايج</div>';
  }

  /* ---------- الإعدادات ---------- */
  var HORDER = [6, 0, 1, 2, 3, 4, 5];
  var HNAME = { 0: "الأحد", 1: "الاتنين", 2: "التلات", 3: "الأربع", 4: "الخميس", 5: "الجمعة", 6: "السبت" };

  function hoursState() {
    var o = {}, hs = (doc.menu.shop.hours || []);
    hs.forEach(function (h) {
      (h.days || [0, 1, 2, 3, 4, 5, 6]).forEach(function (d) { o[d] = { from: h.from, to: h.to }; });
    });
    return o;
  }

  function commitHours(st) {
    var out = [], seen = {};
    HORDER.forEach(function (d) {
      var v = st[d];
      if (!v || !v.from || !v.to) return;
      var key = v.from + "|" + v.to;
      if (seen[key]) { seen[key].days.push(d); }
      else { var e = { days: [d], from: v.from, to: v.to }; seen[key] = e; out.push(e); }
    });
    doc.menu.shop.hours = out;
  }

  function minMode(s) {
    if (s && s.minOrderMode) return s.minOrderMode;
    return (+((s || {}).minOrder) || 0) > 0 ? "amount" : "none";
  }
  function dm0(s) { var d = s.deliveryMinutes; return (d && d[0] != null) ? d[0] : ""; }
  function dm1(s) { var d = s.deliveryMinutes; return (d && d[1] != null) ? d[1] : ""; }

  function renderSettings() {
    var s = doc.menu.shop || {}, m = doc.menu;
    function f(label, key, val, type) {
      return '<div class="ed-f"><label>' + label + '</label><input data-s="' + key + '" type="' + (type || "text") +
        '" ' + (type === "number" ? 'inputmode="numeric"' : "") + ' value="' + esc(val == null ? "" : val) + '"></div>';
    }
    $("#setEdit").innerHTML =
      '<div class="panel"><div class="panel-h">بيانات المحل</div>' +
      f("اسم المحل", "name", s.name) + f("السطر تحت الاسم", "tagline", s.tagline) +
      f("التليفون", "phone", s.phone, "tel") + f("واتساب (2010…)", "whatsapp", s.whatsapp) +
      f("العنوان", "address", s.address) +
      (function () {
        var mo = minMode(s);
        var h = '<div class="ed-f"><label>الحد الأدنى للطلب</label><select data-s="minOrderMode">' +
          '<option value="none"' + (mo === "none" ? " selected" : "") + '>مفيش حد أدنى</option>' +
          '<option value="amount"' + (mo === "amount" ? " selected" : "") + '>بمبلغ (ج.م)</option>' +
          '<option value="pieces"' + (mo === "pieces" ? " selected" : "") + '>بعدد الساندوتشات</option>' +
          '</select></div>';
        if (mo === "amount") h += '<div class="ed-f"><label>الحد الأدنى (ج.م)</label><input data-s="minOrder" type="number" inputmode="numeric" value="' + esc(+(s.minOrder || 0) || "") + '"></div>';
        if (mo === "pieces") h += '<div class="ed-f"><label>أقل عدد ساندوتشات</label><input data-s="minPieces" type="number" inputmode="numeric" value="' + esc(+(s.minPieces || 0) || "") + '"></div>';
        h += '<p class="ed-note">المحل هو اللي بيحدد: مفيش حد أدنى، أو مبلغ، أو عدد ساندوتشات. العميل بيشوف السبب بكلام المحل، والسيرفر بيرفض بنفس القاعدة.</p>';
        return h;
      })() +
      '<div class="ed-f"><label>التوصيل من (دقيقة) — سيبه فاضي لو مش عايز تعرض وقت</label><input data-s="dmin" type="number" inputmode="numeric" value="' + esc(dm0(s)) + '"></div>' +
      '<div class="ed-f"><label>التوصيل لـ (دقيقة)</label><input data-s="dmax" type="number" inputmode="numeric" value="' + esc(dm1(s)) + '"></div>' +
      '<p class="ed-note">لو الاتنين فاضيين، الصفحة مش هتقول للعميل وقت توصيل خالص.</p>' +
      f("الاستلام (دقيقة) — فاضي = مش بيظهر", "pickupMinutes", (s.pickupMinutes ? s.pickupMinutes : ""), "number") +
      f("لوجو المحل (لينك صورة أو assets/img/logo.png)", "logo", s.logo) +
      f("لون المحل (مثلاً #B5342A)", "brandColor", s.brandColor || "#B5342A") + '</div>' +
      '<div class="panel"><div class="panel-h">حالة المحل</div>' +
      '<label class="ed-switch"><input type="checkbox" id="swClosed" ' + (s.closed ? "checked" : "") + '><span>المحل مقفول دلوقتي</span></label>' +
      '<div class="ed-f"><label>نص يظهر للعميل وهو مقفول</label><input data-s="closedNote" value="' + esc(s.closedNote || "مقفول دلوقتي") + '"></div>' +
      '<label class="ed-switch"><input type="checkbox" id="sw24" ' + (s.open24 ? "checked" : "") + '><span>مفتوح ٢٤ ساعة</span></label>' +
      '<label class="ed-switch"><input type="checkbox" id="swFee" ' + (s.showDeliveryFee ? "checked" : "") + '><span>العميل يشوف سعر التوصيل</span></label>' +
      '<label class="ed-switch"><input type="checkbox" id="swDemo" ' + (s.showDemoBar === false ? "" : "checked") + '><span>شريط «نسخة تجريبية» فوق الصفحة</span></label>' +
      '<p class="ed-note">شريط النسخة التجريبية بيقول للعميل إن دي نسخة تجريبية مش الصفحة الرسمية — اقفله قبل ما تسلّم الصفحة للمطعم.</p>' +
      '</div>' +
      '<div class="panel"><div class="panel-h">مواعيد العمل — لكل يوم</div>' +
      '<p class="ed-note">لو «مفتوح ٢٤ ساعة» شغال، ده بيتجاهل. الوقت اللي بعد نص الليل اكتبه زي 02:00.</p>' +
      (function () {
        var st = hoursState();
        return HORDER.map(function (d) {
          var v = st[d] || {}, closed = !st[d];
          return '<div class="ed-row ed-hours"><span class="ed-day">' + HNAME[d] + '</span>' +
            '<input type="time" data-hd="' + d + '" data-hf="from" value="' + (v.from || "12:00") + '"' + (closed ? " disabled" : "") + '>' +
            '<input type="time" data-hd="' + d + '" data-hf="to" value="' + (v.to || "02:00") + '"' + (closed ? " disabled" : "") + '>' +
            '<label class="ed-switch ed-mini"><input type="checkbox" data-hd="' + d + '" data-hf="closed"' + (closed ? " checked" : "") + '><span>مقفول</span></label></div>';
        }).join("");
      })() +
      '</div>' +
      '<div class="panel"><div class="panel-h">المناطق وسعر التوصيل</div>' +
      (m.zones || []).map(function (z, zi) {
        return '<div class="ed-row ed-zone"><input class="ed-name" data-z="' + zi + '" data-f="name" value="' + esc(z.name) + '">' +
          '<input class="ed-price num" inputmode="numeric" data-z="' + zi + '" data-f="fee" value="' + (z.fee || 0) + '">' +
          '<input class="ed-price num" inputmode="numeric" data-z="' + zi + '" data-f="minutes" value="' + (z.minutes || 0) + '">' +
          '<button class="ed-del" data-zdel="' + zi + '">✕</button></div>';
      }).join("") + '<p class="ed-note">الاسم · سعر التوصيل · المدة</p>' +
      '<button class="ed-add" data-zadd="1">+ أضف منطقة</button></div>';
  }

  /* ---------- مراحل الطلب ---------- */
  var MODE_LABEL = { delivery: "توصيل", pickup: "استلام من المحل", dinein: "في المحل" };
  var SROLE = [["manager", "مدير"], ["cashier", "كاشير"], ["menu", "قايمة"], ["reports", "تقارير"], ["custom", "مخصص"]];
  var STAGE_DEFAULTS = {
    delivery: [
      { key: "new", label: "جديد", status: "new", active: true, roles: ["manager", "cashier"] },
      { key: "prep", label: "بيتحضّر", status: "preparing", active: true, roles: ["manager", "cashier"] },
      { key: "ready", label: "جاهز", status: "preparing", active: true, roles: ["manager", "cashier"] },
      { key: "road", label: "مع المندوب", status: "preparing", active: true, roles: ["manager", "cashier"] },
      { key: "done", label: "تم التسليم", status: "done", active: true, roles: ["manager", "cashier"] }
    ],
    pickup: [
      { key: "new", label: "جديد", status: "new", active: true, roles: ["manager", "cashier"] },
      { key: "prep", label: "بيتحضّر", status: "preparing", active: true, roles: ["manager", "cashier"] },
      { key: "ready", label: "جاهز للاستلام", status: "preparing", active: true, roles: ["manager", "cashier"] },
      { key: "done", label: "تم الاستلام", status: "done", active: true, roles: ["manager", "cashier"] }
    ],
    dinein: [
      { key: "new", label: "جديد", status: "new", active: true, roles: ["manager", "cashier"] },
      { key: "prep", label: "بيتحضّر", status: "preparing", active: true, roles: ["manager", "cashier"] },
      { key: "served", label: "على الترابيزة", status: "preparing", active: true, roles: ["manager", "cashier"] },
      { key: "done", label: "تم", status: "done", active: true, roles: ["manager", "cashier"] }
    ]
  };
  var stages = null;

  function loadStages() {
    var box = $("#stagesBox");
    if (!can("shop")) { box.innerHTML = '<div class="list-empty">مش مسموح لك تدخل هنا</div>'; return; }
    if (stages) { renderStages(); return; }
    box.innerHTML = '<div class="list-empty">بيحمّل…</div>';
    SB.rpc("shop_stages_get", { p_token: tok() }).then(function (m) {
      stages = m || {};
      renderStages();
    }).catch(function (e) { box.innerHTML = '<div class="list-empty">' + esc(e.message) + '</div>'; });
  }

  function renderStages() {
    var box = $("#stagesBox");
    var html = '<p class="ed-note">مسارات الطلب جوه المحل. كل نوع طلب له مراحله، والعميل مش شايفها. ' +
      'أول مرحلة وآخر مرحلة ثابتين — لو قفلت مرحلة في النص الطلبات بتعديها.</p>';
    ["delivery", "pickup", "dinein"].forEach(function (mode) {
      var list = (stages && stages[mode]) || [];
      html += '<div class="panel st-panel"><div class="panel-h">' + MODE_LABEL[mode] + '</div><div class="st-list">' +
        list.map(function (st, i) {
          var isFirst = i === 0, isLast = i === list.length - 1, roles = st.roles || [];
          var chips = SROLE.map(function (r) {
            var on = r[0] === "manager" || roles.indexOf(r[0]) > -1;
            return '<button type="button" class="chip' + (on ? " on" : "") + (r[0] === "manager" ? " lock" : "") +
              '" data-srole="' + r[0] + '" data-mode="' + mode + '" data-idx="' + i + '">' + r[1] + '</button>';
          }).join("");
          return '<div class="st-row" data-mode="' + mode + '" data-idx="' + i + '">' +
            '<div class="st-n">' + (i + 1) + '</div>' +
            '<input class="st-name" data-mode="' + mode + '" data-idx="' + i + '" value="' + esc(st.label) + '">' +
            '<button class="st-on' + (st.active === false ? "" : " on") + '" data-stoggle="1" data-mode="' + mode + '" data-idx="' + i + '"' +
              ((isFirst || isLast) ? ' disabled title="أول وآخر مرحلة ثابتين"' : '') + '>' + (st.active === false ? "مقفولة" : "شغالة") + '</button>' +
            '<div class="perm-chips st-roles">' + chips + '</div></div>';
        }).join("") + '</div>' +
        '<div class="st-acts"><button class="btn primary" data-ssave="' + mode + '">حفظ ' + MODE_LABEL[mode] + '</button>' +
        '<button class="btn ghost" data-sreset="' + mode + '">رجّع الافتراضي</button></div></div>';
    });
    box.innerHTML = html;
  }

  function saveStages(mode) {
    var list = (stages[mode] || []).map(function (st) {
      return { key: st.key, label: (st.label || "").trim(), status: st.status,
               active: st.active !== false, roles: (st.roles || []).slice() };
    });
    SB.rpc("shop_stages_save", { p_token: tok(), p_mode: mode, p_stages: list })
      .then(function (m) { stages = m || stages; renderStages(); toast("مراحل " + MODE_LABEL[mode] + " اتحفظت"); })
      .catch(function (e) { toast(uemsg(e)); });
  }

  function stagesClick(e) {
    if (!e.target.closest) return false;
    var tg = e.target.closest("[data-stoggle]");
    if (tg) {
      var m1 = tg.dataset.mode, i1 = +tg.dataset.idx;
      var st1 = (stages[m1] || [])[i1];
      if (st1) { st1.active = st1.active === false; renderStages(); }
      return true;
    }
    var rl = e.target.closest("[data-srole]");
    if (rl) {
      if (rl.dataset.srole === "manager") { toast("المدير بيمشي أي مرحلة دايماً"); return true; }
      var m2 = rl.dataset.mode, i2 = +rl.dataset.idx, st2 = (stages[m2] || [])[i2];
      if (st2) {
        var roles = (st2.roles || []).slice(), k = rl.dataset.srole, at = roles.indexOf(k);
        if (at > -1) roles.splice(at, 1); else roles.push(k);
        st2.roles = roles;
        renderStages();
      }
      return true;
    }
    var sv = e.target.closest("[data-ssave]");
    if (sv) { saveStages(sv.dataset.ssave); return true; }
    var rs = e.target.closest("[data-sreset]");
    if (rs) {
      var m3 = rs.dataset.sreset;
      if (!confirm("ترجّع مراحل " + MODE_LABEL[m3] + " زي الأول؟")) return true;
      stages[m3] = JSON.parse(JSON.stringify(STAGE_DEFAULTS[m3]));
      saveStages(m3);
      return true;
    }
    return false;
  }

  /* ---------- المستخدمين ---------- */
  var ROLE_LABEL = { manager: "مدير", cashier: "كاشير", menu: "قايمة", reports: "تقارير", custom: "مخصص" };
  var ROLE_NOTE = {
    manager: "كل حاجة: الطلبات والتقارير والقايمة والمستخدمين",
    cashier: "شاشة الطلبات والشفت بس",
    menu: "القايمة والأسعار بس",
    reports: "الأرقام والهيستوري والتصدير بس",
    custom: "انت اللي بتحدد كل صلاحية"
  };
  var ROLE_PRESET = {
    manager: { orders: 1, stats: 1, crm: 1, hist: 1, export: 1, settings: 1, shop: 1, users: 1 },
    cashier: { orders: 1 },
    menu: { settings: 1 },
    reports: { stats: 1, hist: 1, export: 1 },
    custom: {}
  };
  var um = { mode: "add", id: null, role: "cashier", passId: null };

  function uemsg(er) { return window.KWErr ? KWErr.say(er && er.message) : ((er && er.message) || "حصل خطأ"); }
  function roleLabel(r) { return ROLE_LABEL[r] || "مخصص"; }
  function seenText(ts) {
    if (!ts) return "ما دخلش لسه";
    var diff = (Date.now() - new Date(ts).getTime()) / 60000;
    if (diff < 2) return "داخل دلوقتي";
    if (diff < 60) return "آخر دخول من " + Math.round(diff) + " دقيقة";
    if (diff < 1440) return "آخر دخول من " + Math.round(diff / 60) + " ساعة";
    if (diff < 10080) return "آخر دخول من " + Math.round(diff / 1440) + " يوم";
    return "آخر دخول " + SB.dayLabel(ts);
  }
  function permNames(u) {
    var o = [];
    PERMS.forEach(function (p) { if (u.perms && u.perms[p[0]] === true) o.push(p[1]); });
    return o.length ? o : ["بدون صلاحيات"];
  }
  function myUsername() {
    var me = window.SHOP && window.SHOP.sess ? window.SHOP.sess() : null;
    return me && me.username;
  }

  function loadUsers() {
    var box = $("#usersBox");
    if (!can("users")) { box.innerHTML = '<div class="list-empty">مش مسموح لك تدخل هنا</div>'; return; }
    box.innerHTML = '<div class="list-empty">بيحمّل…</div>';
    SB.rpc("shop_staff_list", { p_token: tok() }).then(function (list) {
      users = list || [];
      renderUsers();
    }).catch(function (e) { box.innerHTML = '<div class="list-empty">' + esc(e.message) + '</div>'; });
  }

  function renderUsers() {
    var box = $("#usersBox");
    var mine = myUsername();
    var head = '<div class="u-top"><div class="u-top-h"><b>المستخدمين</b><span class="u-count">' + users.length + '</span></div>' +
      '<button class="btn primary" data-unew="1">+ مستخدم جديد</button></div>' +
      '<p class="ed-note">كل واحد بيدخل باسمه وكلمة السر بتاعته، وبيشوف اللي انت سامح له بيه بس.</p>';
    var rows = users.map(function (u) {
      var isDef = u.is_default === true;
      var isMe = mine && u.username && mine === u.username;
      var perms = permNames(u).map(function (n) { return '<span class="u-pc">' + esc(n) + '</span>'; }).join("");
      return '<div class="u-card' + (u.active ? "" : " off") + '">' +
        '<div class="u-av">' + esc((u.name || "?").trim().charAt(0)) + '</div>' +
        '<div class="u-main">' +
          '<div class="u-line"><b>' + esc(u.name) + '</b>' +
            (u.job_title ? '<span class="u-job">' + esc(u.job_title) + '</span>' : "") +
            '<span class="u-role r-' + esc(u.role) + '">' + roleLabel(u.role) + '</span>' +
            (isDef ? '<span class="u-def">الأساسي</span>' : "") +
            '<span class="u-st ' + (u.active ? "on" : "off") + '">' + (u.active ? "شغال" : "موقوف") + '</span>' +
          '</div>' +
          '<div class="u-sub">@' + esc(u.username || "—") + ' · ' + seenText(u.last_seen) + (isMe ? " · ده حسابك" : "") + '</div>' +
          '<div class="u-perms">' + perms + '</div>' +
        '</div>' +
        '<div class="u-btns">' +
          '<button class="ed-mini" data-uedit="' + u.id + '">تعديل</button>' +
          '<button class="ed-mini" data-upass="' + u.id + '">كلمة السر</button>' +
          (isDef ? "" : '<button class="ed-mini" data-utoggle="' + u.id + '" data-on="' + (u.active ? "1" : "0") + '">' + (u.active ? "إيقاف" : "تشغيل") + '</button>') +
          (isDef ? "" : '<button class="ed-del" data-udel="' + u.id + '" title="حذف">✕</button>') +
        '</div></div>';
    }).join("");
    box.innerHTML = head + (users.length ? '<div class="u-list">' + rows + '</div>' : '<div class="list-empty">مفيش مستخدمين لسه</div>');
  }

  /* ---------- مودال المستخدم ---------- */
  function ensureUserModal() {
    if ($("#uModal")) return;
    var opts = Object.keys(ROLE_LABEL).map(function (k) { return '<option value="' + k + '">' + ROLE_LABEL[k] + '</option>'; }).join("");
    var html = '<div class="u-modal" id="uModal" hidden><div class="u-sheet" role="dialog" aria-modal="true">' +
      '<div class="u-mh"><b id="uMTitle">مستخدم جديد</b><button class="u-x" id="uMClose" aria-label="إغلاق">✕</button></div>' +
      '<div class="u-f"><label for="uFUser">اسم المستخدم (إنجليزي)</label><input id="uFUser" autocomplete="off" spellcheck="false" placeholder="sayed"></div>' +
      '<div class="u-f"><label for="uFName">الاسم الظاهر</label><input id="uFName" autocomplete="off" placeholder="سيد"></div>' +
      '<div class="u-f"><label for="uFJob">المسمى الوظيفي</label><input id="uFJob" autocomplete="off" placeholder="كاشير وردية الصبح"></div>' +
      '<div class="u-f" id="uFPassWrap"><label for="uFPass">كلمة السر</label><input id="uFPass" type="password" autocomplete="new-password" placeholder="٦ حروف على الأقل"></div>' +
      '<div class="u-f"><label for="uFRole">الدور</label><select id="uFRole">' + opts + '</select><small id="uFRoleNote"></small></div>' +
      '<div class="u-f"><label>الصلاحيات</label><div class="perm-chips" id="uFPerms"></div>' +
        '<small class="u-hint">لو غيّرت صلاحية بنفسك، الدور بيتحول لـ«مخصص».</small></div>' +
      '<div class="u-err" id="uMErr" hidden></div>' +
      '<div class="u-macts"><button class="btn primary" id="uMSave">حفظ</button>' +
      '<button class="btn ghost" id="uMCancel">إلغاء</button></div>' +
      '</div></div>' +
      '<div class="u-modal" id="uPassModal" hidden><div class="u-sheet small" role="dialog" aria-modal="true">' +
      '<div class="u-mh"><b id="uPTitle">كلمة سر جديدة</b><button class="u-x" id="uPClose" aria-label="إغلاق">✕</button></div>' +
      '<p class="u-pnote" id="uPNote"></p>' +
      '<div class="u-f"><label for="uPNew">كلمة السر الجديدة</label><input id="uPNew" type="password" autocomplete="new-password" placeholder="٦ حروف على الأقل"></div>' +
      '<div class="u-f"><label for="uPNew2">تأكيد كلمة السر</label><input id="uPNew2" type="password" autocomplete="new-password"></div>' +
      '<div class="u-err" id="uPErr" hidden></div>' +
      '<div class="u-macts"><button class="btn primary" id="uPSave">غيّر كلمة السر</button>' +
      '<button class="btn ghost" id="uPCancel">إلغاء</button></div>' +
      '</div></div>';
    var d = document.createElement("div");
    d.innerHTML = html;
    while (d.firstChild) document.body.appendChild(d.firstChild);
  }

  function permChipsHTML(perms) {
    return PERMS.map(function (p) {
      var on = perms && perms[p[0]] === true;
      return '<button type="button" class="chip' + (on ? " on" : "") + '" data-fperm="' + p[0] + '">' + p[1] + '</button>';
    }).join("");
  }
  function applyPreset(role) {
    um.role = role;
    var sel = $("#uFRole"); if (sel) sel.value = role;
    var note = $("#uFRoleNote"); if (note) note.textContent = ROLE_NOTE[role] || "";
    var box = $("#uFPerms"); if (box) box.innerHTML = permChipsHTML(ROLE_PRESET[role] || {});
  }
  function openUserModal(u) {
    ensureUserModal();
    um.mode = u ? "edit" : "add";
    um.id = u ? u.id : null;
    $("#uMTitle").textContent = u ? "تعديل مستخدم" : "مستخدم جديد";
    $("#uFUser").value = u ? (u.username || "") : "";
    $("#uFUser").disabled = !!(u && u.is_default);
    $("#uFName").value = u ? (u.name || "") : "";
    $("#uFJob").value = u ? (u.job_title || "") : "";
    $("#uFPass").value = "";
    $("#uFPassWrap").hidden = !!u;
    $("#uMErr").hidden = true;
    applyPreset(u ? (u.role || "custom") : "cashier");
    if (u) $("#uFPerms").innerHTML = permChipsHTML(u.perms || {});
    $("#uModal").hidden = false;
    setTimeout(function () { (u ? $("#uFName") : $("#uFUser")).focus(); }, 30);
  }
  function closeUserModal() { var m = $("#uModal"); if (m) m.hidden = true; }
  function collectPerms() {
    var o = {};
    $$("#uFPerms .chip.on").forEach(function (c) { o[c.dataset.fperm] = true; });
    return o;
  }
  function uerr(msg) { var el = $("#uMErr"); el.textContent = msg; el.hidden = !msg; }
  function saveUser() {
    var un = ($("#uFUser").value || "").trim().toLowerCase();
    var nm = ($("#uFName").value || "").trim();
    var jt = ($("#uFJob").value || "").trim();
    var pw = $("#uFPass").value || "";
    var role = $("#uFRole").value || "custom";
    var perms = collectPerms();
    uerr("");
    if (um.mode === "add" && !/^[a-z0-9._-]{3,32}$/.test(un)) return uerr("اسم المستخدم: حروف إنجليزي وأرقام، من ٣ لـ ٣٢");
    if (nm.length < 2) return uerr("اكتب الاسم الظاهر");
    if (um.mode === "add" && pw.length < 6) return uerr("كلمة السر ٦ حروف على الأقل");
    var b = $("#uMSave"), old = b.textContent;
    b.disabled = true; b.textContent = "بيحفظ…";
    var call = um.mode === "add"
      ? SB.rpc("shop_staff_add", { p_token: tok(), p_username: un, p_name: nm, p_job_title: jt, p_role: role, p_password: pw, p_perms: perms })
      : SB.rpc("shop_staff_update", { p_token: tok(), p_id: um.id, p_name: nm, p_job_title: jt, p_role: role, p_perms: perms });
    call.then(function () {
      b.disabled = false; b.textContent = old;
      closeUserModal();
      toast(um.mode === "add" ? "اتضاف " + nm : "اتحفظ");
      loadUsers();
    }).catch(function (er) {
      b.disabled = false; b.textContent = old;
      uerr(uemsg(er));
    });
  }
  function openPassModal(u) {
    ensureUserModal();
    um.passId = u.id;
    $("#uPTitle").textContent = "كلمة سر جديدة — " + u.name;
    $("#uPNote").textContent = "هيتقفل حسابه على الأجهزة التانية، وهيدخل بكلمة السر دي من جديد.";
    $("#uPNew").value = ""; $("#uPNew2").value = "";
    $("#uPErr").hidden = true;
    $("#uPassModal").hidden = false;
    setTimeout(function () { $("#uPNew").focus(); }, 30);
  }
  function savePass() {
    var a = $("#uPNew").value || "", b2 = $("#uPNew2").value || "";
    var err = $("#uPErr");
    err.hidden = true;
    if (a.length < 6) { err.textContent = "كلمة السر ٦ حروف على الأقل"; err.hidden = false; return; }
    if (a !== b2) { err.textContent = "كلمتين السر مش زي بعض"; err.hidden = false; return; }
    var btn = $("#uPSave"), old = btn.textContent;
    btn.disabled = true; btn.textContent = "بيغيّر…";
    SB.rpc("shop_staff_reset", { p_token: tok(), p_id: um.passId, p_password: a })
      .then(function () {
        btn.disabled = false; btn.textContent = old;
        $("#uPassModal").hidden = true;
        toast("كلمة السر اتغيرت");
        loadUsers();
      })
      .catch(function (er) {
        btn.disabled = false; btn.textContent = old;
        err.textContent = uemsg(er); err.hidden = false;
      });
  }
  function usersClick(e) {
    if (!e.target.closest) return false;
    if (e.target.closest("[data-unew]")) { openUserModal(null); return true; }
    var ed = e.target.closest("[data-uedit]");
    if (ed) {
      var u1 = users.filter(function (x) { return x.id === ed.dataset.uedit; })[0];
      if (u1) openUserModal(u1);
      return true;
    }
    var ps = e.target.closest("[data-upass]");
    if (ps) {
      var u2 = users.filter(function (x) { return x.id === ps.dataset.upass; })[0];
      if (u2) openPassModal(u2);
      return true;
    }
    var tg = e.target.closest("[data-utoggle]");
    if (tg) {
      var on = tg.dataset.on === "1";
      tg.disabled = true;
      SB.rpc("shop_staff_set_active", { p_token: tok(), p_id: tg.dataset.utoggle, p_active: !on })
        .then(function () { toast(on ? "اتوقف" : "اتشغّل"); loadUsers(); })
        .catch(function (er) { tg.disabled = false; toast(uemsg(er)); });
      return true;
    }
    var dl = e.target.closest("[data-udel]");
    if (dl) {
      var u3 = users.filter(function (x) { return x.id === dl.dataset.udel; })[0];
      if (!confirm("تحذف " + (u3 ? u3.name : "المستخدم") + " خالص؟ مش هيرجع.")) return true;
      SB.rpc("shop_staff_del", { p_token: tok(), p_id: dl.dataset.udel })
        .then(function () { toast("اتحذف"); loadUsers(); })
        .catch(function (er) { toast(uemsg(er)); });
      return true;
    }
    var fp = e.target.closest("[data-fperm]");
    if (fp) {
      fp.classList.toggle("on");
      var sel = collectPerms(), role = $("#uFRole").value, pre = ROLE_PRESET[role] || {}, same = true;
      PERMS.forEach(function (p) { if ((sel[p[0]] === true) !== (pre[p[0]] === true)) same = false; });
      if (!same && role !== "custom") { applyPreset("custom"); $("#uFPerms").innerHTML = permChipsHTML(sel); }
      return true;
    }
    if (e.target.id === "uMSave") { saveUser(); return true; }
    if (e.target.id === "uMCancel" || e.target.id === "uMClose") { closeUserModal(); return true; }
    if (e.target.id === "uPSave") { savePass(); return true; }
    if (e.target.id === "uPCancel" || e.target.id === "uPClose") { $("#uPassModal").hidden = true; return true; }
    if (e.target.id === "uModal" || e.target.id === "uPassModal") { e.target.hidden = true; return true; }
    return false;
  }

  document.addEventListener("change", function (e) {
    if (e.target && e.target.id === "uFRole") applyPreset(e.target.value);
  });
  document.addEventListener("input", function (e) {
    if (!e.target || !e.target.classList || !e.target.classList.contains("st-name")) return;
    var m = e.target.dataset.mode, i = +e.target.dataset.idx;
    if (stages && stages[m] && stages[m][i]) stages[m][i].label = e.target.value;
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    var m = $("#uModal"), p = $("#uPassModal");
    if (p && !p.hidden) { p.hidden = true; return; }
    if (m && !m.hidden) m.hidden = true;
  });

  /* ---------- سجل النشاط ---------- */
  function loadLog() {
    var box = $("#logBox");
    box.innerHTML = '<div class="list-empty">بيحمّل…</div>';
    SB.rpc("shop_activity", { p_token: tok(), p_limit: 80 }).then(function (list) {
      if (!list || !list.length) { box.innerHTML = '<div class="list-empty">مفيش نشاط لسه</div>'; return; }
      box.innerHTML = '<div class="panel">' + list.map(function (e) {
        return '<div class="log-row"><span class="lw">' + SB.clock(e.at) + ' · ' + SB.dayLabel(e.at) + '</span>' +
          '<span class="la">' + esc(e.actor || "—") + '</span>' +
          '<span class="lx">' + (ACT[e.action] || e.action) + (e.order_no ? ' <b>#' + e.order_no + '</b>' : '') + '</span></div>';
      }).join("") + '</div>';
    }).catch(function (e) { box.innerHTML = '<div class="list-empty">' + esc(e.message) + '</div>'; });
  }

  /* ---------- أحداث ---------- */
  document.addEventListener("input", function (e) {
    if (!doc) return;
    var t = e.target, m = doc.menu;
    if (t.id === "menuSearch") { clearTimeout(renderMenu._t); renderMenu._t = setTimeout(renderMenu, 120); return; }
    if (t.dataset.i != null && t.dataset.f) {
      var it = m.items[+t.dataset.i]; if (!it) return;
      it[t.dataset.f] = t.dataset.f === "price" ? (+t.value || 0) : t.value;
    } else if (t.dataset.z != null && t.dataset.f) {
      var z = m.zones[+t.dataset.z]; if (!z) return;
      z[t.dataset.f] = t.dataset.f === "name" ? t.value : (+t.value || 0);
    } else if (t.dataset.cat != null) {
      m.categories[+t.dataset.cat].name = t.value;
    } else if (t.dataset.s) {
      var k = t.dataset.s, sh = m.shop;
      if (k === "dmin" || k === "dmax") {
        var cur = sh.deliveryMinutes || [null, null];
        var val = t.value === "" ? null : (+t.value || 0);
        sh.deliveryMinutes = k === "dmin" ? [val, cur[1] == null ? null : cur[1]] : [cur[0] == null ? null : cur[0], val];
        if (sh.deliveryMinutes[0] == null && sh.deliveryMinutes[1] == null) sh.deliveryMinutes = null;
      }
      else if (k === "minOrder" || k === "minPieces" || k === "pickupMinutes") sh[k] = t.value === "" ? 0 : (+t.value || 0);
      if (k === "minOrderMode") setTimeout(renderSettings, 0);
      else sh[k] = t.value;
    } else if (t.dataset.hd != null) {
      var st = hoursState(), d = +t.dataset.hd;
      if (t.dataset.hf === "closed") {
        if (t.checked) delete st[d];
        else st[d] = { from: (st[d] || {}).from || "12:00", to: (st[d] || {}).to || "02:00" };
        commitHours(st); renderSettings();
      } else {
        st[d] = st[d] || { from: "12:00", to: "02:00" };
        st[d][t.dataset.hf] = t.value;
        commitHours(st);
      }
    } else if (t.id === "swClosed") m.shop.closed = t.checked;
    else if (t.id === "sw24") m.shop.open24 = t.checked;
    else if (t.id === "swFee") m.shop.showDeliveryFee = t.checked;
    else if (t.id === "swDemo") m.shop.showDemoBar = t.checked;
  });

  var photoIdx = null;

  document.addEventListener("change", function (e) {
    if (e.target.id !== "imgFile") return;
    var f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f || photoIdx == null) return;
    var it = doc.menu.items[photoIdx];
    if (!it) return;
    if (!window.ImageUpload) { toast("موديول الصور مش محمّل"); return; }
    toast("بنضغط الصورة…");
    ImageUpload.processImage(f, { aspect: "4:3" }).then(function (res) {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () { resolve({ res: res, b64: String(fr.result).split(",")[1] }); };
        fr.onerror = reject;
        fr.readAsDataURL(res.blob);
      });
    }).then(function (o) {
      return SB.rpc("shop_upload_image", { p_token: tok(), p_b64: o.b64, p_mime: o.res.type }).then(function (r) {
        it.img = r.ref;
        renderMenu();
        toast("الصورة اتظبطت · " + ImageUpload.describeChange(o.res));
      });
    }).catch(function (er) { toast(er && er.message ? er.message : "فشل رفع الصورة"); });
  });

  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-adm]");
    if (b) { showTab(b.dataset.adm); return; }

    if (e.target.id === "menuSave") return save(e.target, "القايمة");
    if (e.target.id === "setSave") return save(e.target, "الإعدادات");

    if (!doc) return;
    var m = doc.menu;
    var ph = e.target.closest("[data-photo]");
    if (ph) {
      photoIdx = +ph.dataset.photo;
      var inp = document.getElementById("imgFile");
      if (inp) inp.click();
      return;
    }
    var t = e.target.closest("[data-add],[data-del],[data-zadd],[data-zdel]");
    if (t) {
      if (t.dataset.add != null) { m.items.unshift({ id: "n" + Date.now().toString(36), cat: m.categories[+t.dataset.add].id, name: "صنف جديد", price: 0 }); renderMenu(); return; }
      if (t.dataset.del != null) { if (!confirm("تمسح الصنف؟")) return; m.items.splice(+t.dataset.del, 1); renderMenu(); return; }
      if (t.dataset.zadd != null) { m.zones.push({ id: "z" + Date.now().toString(36), name: "منطقة جديدة", fee: 15, minutes: 30 }); renderSettings(); return; }
      if (t.dataset.zdel != null) { m.zones.splice(+t.dataset.zdel, 1); renderSettings(); return; }
    }

    if (usersClick(e)) return;
    if (stagesClick(e)) return;
  });

  function save(btn, label) {
    if (!doc) return;
    if (!can("settings")) { toast("مش مسموح لك"); return; }
    btn.disabled = true;
    var old = btn.textContent;
    btn.textContent = "بيحفظ…";
    SB.rpc("shop_save_menu", { p_token: tok(), p_menu: doc.menu })
      .then(function (r) {
        doc.version = r.version;
        btn.textContent = "اتحفظ ✓";
        toast(label + " — بقى ظاهر عند العميل");
        setTimeout(function () { btn.textContent = old; btn.disabled = false; }, 1600);
      })
      .catch(function (er) { btn.disabled = false; btn.textContent = old; toast(er.message); });
  }

  window.SHOP_ADMIN = { load: function () { load(); }, refreshTabs: function () { return refreshAdmTabs(); } };
})();
