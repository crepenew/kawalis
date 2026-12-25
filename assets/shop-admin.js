/* ============================================================
   الإدارة جوه شاشة المحل: المنيو · الإعدادات · المستخدمين · سجل النشاط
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
    ["export", "التصدير"], ["settings", "الإعدادات"], ["users", "المستخدمين"]
  ];
  var ACT = { new: "رجّع الطلب جديد", preparing: "استلم الطلب", done: "سلّم الطلب", cancelled: "لغى الطلب", menu_saved: "حفظ المنيو" };

  function load() {
    if (!doc) {
      $("#menuEdit").innerHTML = '<div class="list-empty">بيحمّل…</div>';
      fetch(SB.cfg.url + "/rest/v1/restaurant_menus?restaurant_id=eq." + encodeURIComponent(SB.cfg.restaurant) + "&select=menu,version", {
        headers: { apikey: SB.cfg.anon, Authorization: "Bearer " + SB.cfg.anon }
      }).then(function (r) { return r.json(); }).then(function (rows) {
        if (!rows || !rows.length) throw new Error("مفيش منيو");
        doc = { menu: rows[0].menu || {}, version: rows[0].version || 0 };
        ["items", "categories", "zones"].forEach(function (k) { if (!doc.menu[k]) doc.menu[k] = []; });
        if (!doc.menu.shop) doc.menu.shop = {};
        showTab(tab);
      }).catch(function (e) { $("#menuEdit").innerHTML = '<div class="list-empty">' + esc(e.message) + '</div>'; });
    } else showTab(tab);
  }

  function showTab(t) {
    tab = t;
    $$("#admTabs2 button").forEach(function (b) { b.classList.toggle("on", b.dataset.adm === t); });
    /* لو المنيو لسه مجاش من السيرفر: نحمّله الأول وبعدين نعرض التاب — بدل ما الشاشة توقع */
    if (!doc) { load(); return; }
    $("#admMenu").hidden = t !== "menu";
    $("#admSettings").hidden = t !== "settings";
    $("#admUsers").hidden = t !== "users";
    $("#admLog").hidden = t !== "log";
    if (t === "menu") renderMenu();
    if (t === "settings") renderSettings();
    if (t === "users") loadUsers();
    if (t === "log") loadLog();
  }

  /* ---------- المنيو ---------- */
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

  /* ---------- المستخدمين ---------- */
  function loadUsers() {
    var box = $("#usersBox");
    if (!can("users")) { box.innerHTML = '<div class="list-empty">مش مسموح لك</div>'; return; }
    box.innerHTML = '<div class="list-empty">بيحمّل…</div>';
    SB.rpc("shop_staff_list", { p_token: tok() }).then(function (list) {
      users = list || [];
      renderUsers();
    }).catch(function (e) { box.innerHTML = '<div class="list-empty">' + esc(e.message) + '</div>'; });
  }

  function renderUsers() {
    var box = $("#usersBox");
    var chips = function (u) {
      return '<div class="perm-chips">' + PERMS.map(function (p) {
        var on = u.perms && u.perms[p[0]] === true;
        return '<button class="chip ' + (on ? "on" : "") + '" data-perm="' + p[0] + '" data-uid="' + u.id + '">' + p[1] + '</button>';
      }).join("") + '</div>';
    };
    box.innerHTML =
      '<div class="panel"><div class="panel-h">أضف مستخدم</div>' +
      '<div class="ed-row"><input id="uName" class="ed-name" placeholder="الاسم"></div>' +
      '<div class="ed-row" style="margin-top:6px"><input id="uUser" class="ed-name" placeholder="اسم المستخدم (اختياري)">' +
      '<input id="uCode" class="ed-price" style="width:96px" placeholder="الكود"></div>' +
      '<div class="perm-chips" id="newPerms" style="margin-top:8px">' + PERMS.map(function (p) {
        var on = p[0] === "orders" || p[0] === "hist";
        return '<button class="chip ' + (on ? "on" : "") + '" data-newperm="' + p[0] + '">' + p[1] + '</button>';
      }).join("") + '</div>' +
      '<button class="btn primary" id="uAdd" style="width:100%;margin-top:10px">أضف المستخدم</button>' +
      '<p class="ed-note">«المستخدمين» للمدير بس. الكود ٤ حروف على الأقل.</p></div>' +
      '<div class="panel"><div class="panel-h">المستخدمين (' + users.length + ')</div>' +
      (users.length ? users.map(function (u) {
        return '<div class="u-row"><div class="u-h"><b>' + esc(u.name) + '</b>' +
          (u.username ? '<small>@' + esc(u.username) + '</small>' : '') +
          '<span class="u-st ' + (u.active ? "on" : "off") + '">' + (u.active ? "شغال" : "موقوف") + '</span></div>' +
          chips(u) +
          '<div class="u-acts"><button class="ed-mini" data-ureset="' + u.id + '">كود جديد</button>' +
          '<button class="ed-mini" data-utoggle="' + u.id + '" data-on="' + (u.active ? "1" : "0") + '">' + (u.active ? "وقف" : "شغّل") + '</button>' +
          '<button class="ed-del" data-udel="' + u.id + '">✕</button></div></div>';
      }).join("") : '<div class="list-empty">مفيش مستخدمين لسه</div>') + '</div>';
  }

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

    if (e.target.id === "menuSave") return save(e.target, "المنيو");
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

    // صلاحيات مستخدم
    var chip = e.target.closest("[data-perm]");
    if (chip) {
      var u = users.filter(function (x) { return x.id === chip.dataset.uid; })[0];
      if (!u) return;
      var p = Object.assign({}, u.perms || {});
      p[chip.dataset.perm] = !(p[chip.dataset.perm] === true);
      SB.rpc("shop_staff_update", { p_token: tok(), p_id: u.id, p_name: u.name, p_perms: p, p_username: u.username || null })
        .then(function () { u.perms = p; renderUsers(); toast("الصلاحيات اتحدثت"); })
        .catch(function (er) { toast(er.message); });
      return;
    }
    var np = e.target.closest("[data-newperm]");
    if (np) { np.classList.toggle("on"); return; }

    if (e.target.id === "uAdd") {
      var nm = $("#uName").value.trim(), un = $("#uUser").value.trim(), cd = $("#uCode").value;
      if (nm.length < 2 || cd.length < 4) { toast("اكتب الاسم وكود ٤ حروف"); return; }
      var perms = {};
      $$("#newPerms .chip.on").forEach(function (c) { perms[c.dataset.newperm] = true; });
      SB.rpc("shop_staff_add", { p_token: tok(), p_name: nm, p_code: cd, p_perms: perms, p_username: un || null })
        .then(function () { toast("اتضاف " + nm); loadUsers(); })
        .catch(function (er) { toast(er.message); });
      return;
    }
    if (e.target.dataset.ureset) {
      var c = prompt("كود جديد (٤ حروف على الأقل):");
      if (!c || c.length < 4) return;
      SB.rpc("shop_staff_reset", { p_token: tok(), p_id: e.target.dataset.ureset, p_code: c })
        .then(function () { toast("الكود اتغير"); }).catch(function (er) { toast(er.message); });
      return;
    }
    if (e.target.dataset.utoggle) {
      var on = e.target.dataset.on === "1";
      SB.rpc("shop_staff_set_active", { p_token: tok(), p_id: e.target.dataset.utoggle, p_active: !on })
        .then(function () { loadUsers(); }).catch(function (er) { toast(er.message); });
      return;
    }
    if (e.target.dataset.udel) {
      if (!confirm("تشيل المستخدم خالص؟")) return;
      SB.rpc("shop_staff_del", { p_token: tok(), p_id: e.target.dataset.udel })
        .then(function () { toast("اتشال"); loadUsers(); }).catch(function (er) { toast(er.message); });
    }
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

  window.SHOP_ADMIN = { load: function () { load(); } };
})();
