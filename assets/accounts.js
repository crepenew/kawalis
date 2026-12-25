/* ============================================================
   حساب العميل + إرسال الطلب للمحل
   ملف مستقل بيشتغل فوق صفحة القايمة من غير ما يلمس كودها.
   - زر «حسابي» فوق: تسجيل / دخول / عناوين محفوظة / طلباتي
   - زر «تأكيد الطلب» جوه سلة الطلب: بيبعت الطلب لسوبابيز
   ============================================================ */
(function () {
  "use strict";
  var CFG = (typeof CONFIG !== "undefined") ? CONFIG : null;
  if (!CFG || !window.SB) return;
  var R = SB.cfg.restaurant;
  var S = SB.store;
  var KEY = "zizo_customer_v1:" + R;   // جلسة العميل لكل محل لوحده
  var me = S.get(KEY, null);          // {token, name, phone}
  var meFull = null;                  // رد cust_me
  var busy = false;

  var ST_LABEL = { new: "جديد", preparing: "بيتعمل", done: "تم", cancelled: "ملغي" };

  /* ---------- أدوات صغيرة ---------- */
  function el(tag, cls, html) {
    var d = document.createElement(tag);
    if (cls) d.className = cls;
    if (html != null) d.innerHTML = html;
    return d;
  }
  function toast(msg) {
    var t = document.getElementById("toast");
    if (!t) return alert(msg);
    t.textContent = msg;
    t.classList.add("on");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove("on"); }, 2400);
  }
  function firstLetter(n) { return (String(n || "؟").trim()[0] || "؟"); }
  function zoneById(id) {
    var z = (CFG.zones || []).filter(function (x) { return x.id === id; })[0];
    return z || null;
  }

  /* ---------- واجهة الحساب ---------- */
  var sheet = el("div");
  sheet.id = "accSheet";
  sheet.innerHTML =
    '<div class="acc-bd" data-acc-close></div>' +
    '<div class="acc-panel" role="dialog" aria-modal="true" aria-label="حسابي">' +
      '<div class="acc-grab"></div>' +
      '<button class="acc-x" data-acc-close aria-label="إغلاق">✕</button>' +
      '<div id="accBody"></div>' +
    '</div>';

  function openSheet() {
    document.body.appendChild(sheet);
    sheet.classList.add("open");
    render();
  }
  function closeSheet() { sheet.classList.remove("open"); }

  sheet.addEventListener("click", function (e) {
    if (e.target.closest("[data-acc-close]")) { closeSheet(); return; }
    var b = e.target.closest("[data-acc-act]");
    if (!b) return;
    var act = b.dataset.accAct;
    if (act === "login") doLogin();
    else if (act === "register") doRegister();
    else if (act === "logout") doLogout();
    else if (act === "tab") { accTab = b.dataset.tab; render(); }
    else if (act === "deladdr") delAddress(b.dataset.id);
    else if (act === "delacc") delAccount();
    else if (act === "addaddr") { addAddressForm(); }
  });

  var accTab = "login";

  function render() {
    var body = sheet.querySelector("#accBody");
    if (!body) return;
    if (!me || !me.token) {
      body.innerHTML =
        '<h3>حسابك في ' + SB.esc((CFG.shop && CFG.shop.name) || 'المحل') + '</h3>' +
        '<p class="acc-sub">سجل مرة واحدة، وبعد كده طلبك بيتملى لوحده — وعنوانك محفوظ.</p>' +
        '<div class="acc-tabs">' +
          '<button data-acc-act="tab" data-tab="login" class="' + (accTab === "login" ? "on" : "") + '">دخول</button>' +
          '<button data-acc-act="tab" data-tab="register" class="' + (accTab === "register" ? "on" : "") + '">حساب جديد</button>' +
        '</div>' +
        (accTab === "register"
          ? '<div class="acc-f"><label>اسمك</label><input id="accName" placeholder="الاسم" autocomplete="name"></div>'
          : "") +
        '<div class="acc-f"><label>رقم التليفون</label><input id="accPhone" inputmode="tel" placeholder="01xxxxxxxxx" autocomplete="tel"></div>' +
        '<div class="acc-f"><label>باسورد (٤ حروف على الأقل)</label><input id="accPass" type="password" placeholder="••••" autocomplete="current-password"></div>' +
        '<button class="acc-btn" data-acc-act="' + (accTab === "register" ? "register" : "login") + '">' +
          (accTab === "register" ? "اعمل الحساب" : "دخول") + '</button>' +
        (accTab === "register"
          ? '<p class="acc-priv">الصفحة دي تجريبية من كواليس (ZIO) مش الصفحة الرسمية للمطعم، وبياناتك محفوظة عند ZIO اللي عامل الصفحة — تقدر تطلب مسحها في أي وقت من «حسابي» أو بالكلام مع ZIO على ٠١٠١٦٦٠٥٢٧٤.</p>'
          : "") +
        '<p class="acc-err" id="accErr"></p>' +
        '<p class="acc-hint">مش عايز حساب؟ اقفل النافذة واطلب عادي — الطلب بيوصل المحل برضه.</p>';
      return;
    }
    var full = meFull || { name: me.name, phone: me.phone, addresses: [], orders: 0 };
    var addrs = full.addresses || [];
    body.innerHTML =
      '<div class="acc-me"><div class="acc-av">' + SB.esc(firstLetter(full.name)) + '</div>' +
        '<div><b>' + SB.esc(full.name) + '</b><small>' + SB.esc(full.phone) + ' · ' + (full.orders || 0) + ' طلب</small></div></div>' +
      '<div class="acc-sec">عناوينك</div>' +
      (addrs.length
        ? addrs.map(function (a) {
            return '<div class="acc-addr"><div class="t"><b>' + SB.esc(a.label || "عنوان") + '</b>' +
              '<span>' + SB.esc([a.zone_name, a.street, a.building].filter(Boolean).join(" · ")) + '</span></div>' +
              '<button data-acc-act="deladdr" data-id="' + a.id + '">امسح</button></div>';
          }).join("")
        : '<div class="acc-empty">مفيش عناوين محفوظة — هيتحفظ أول عنوان بتطلبه.</div>') +
      '<div class="acc-sec">آخر طلباتك</div>' +
      '<div id="accOrders"><div class="acc-empty">بيحمّل…</div></div>' +
      '<div class="acc-hr"></div>' +
      '<button class="acc-btn ghost" data-acc-act="logout">خروج من الحساب</button>' +
        '<button class="acc-btn acc-del" data-acc-act="delacc" style="background:transparent;color:var(--kw-danger,#B5342A);border:1px solid currentColor;margin-top:8px">امسح حسابي وبياناتي</button>';
    loadOrders();
  }

  function loadOrders() {
    var box = sheet.querySelector("#accOrders");
    if (!box) return;
    SB.rpc("cust_orders", { p_token: me.token, p_limit: 20 }).then(function (list) {
      if (!list || !list.length) { box.innerHTML = '<div class="acc-empty">لسه مطلبتش حاجة.</div>'; return; }
      box.innerHTML = list.map(function (o) {
        return '<div class="acc-ord"><div class="r1"><b>#' + o.order_no + '</b>' +
          '<span class="acc-st ' + o.status + '">' + (ST_LABEL[o.status] || o.status) + '</span></div>' +
          '<div class="r2">' + SB.clock(o.created_at) + ' · ' + SB.dayLabel(o.created_at) + ' · ' +
          (o.mode === "delivery" ? "توصيل" : o.mode === "pickup" ? "استلام" : "في المحل") + ' · ' +
          SB.money(o.total) + '<br>' +
          (o.items || []).map(function (i) { return i.qty + "× " + SB.esc(i.name); }).join(" · ") + '</div></div>';
      }).join("");
    }).catch(function () {
      box.innerHTML = '<div class="acc-empty">مش قادر يجيب الطلبات دلوقتي.</div>';
    });
  }

  function setErr(m) {
    var e = sheet.querySelector("#accErr");
    if (e) e.textContent = m || "";
  }

  function doLogin() {
    var phone = (sheet.querySelector("#accPhone") || {}).value || "";
    var pass = (sheet.querySelector("#accPass") || {}).value || "";
    setErr("");
    SB.rpc("cust_login", { p_restaurant_id: R, p_phone: phone, p_password: pass })
      .then(function (r) { afterAuth(r); })
      .catch(function (e) { setErr(window.KWErr ? KWErr.say(e.message) : e.message); });
  }

  function doRegister() {
    var name = (sheet.querySelector("#accName") || {}).value || "";
    var phone = (sheet.querySelector("#accPhone") || {}).value || "";
    var pass = (sheet.querySelector("#accPass") || {}).value || "";
    setErr("");
    var addr = currentAddress();
    // التسجيل بيرجع رد واحد ثابت في كل الحالات (مفيش كشف إذا الرقم مسجل)،
    // فبنعمل دخول بعده بالباسورد اللي المستخدم كتبه.
    SB.rpc("cust_register", {
      p_restaurant_id: R, p_name: name, p_phone: phone, p_password: pass,
      p_address: addr || null
    }).then(function (r) {
      // شكل واحد لكل أخطاء التحقق: {ok:false,error:CODE} بستيتس 200
      if (r && r.ok === false) {
        setErr(window.KWErr ? KWErr.say(r.error) : "مقدرناش نكمل — جرّب تاني");
        var e2 = new Error("handled"); e2.handled = true; throw e2;
      }
      return SB.rpc("cust_login", { p_restaurant_id: R, p_phone: phone, p_password: pass });
    }).then(function (r) { afterAuth(r); }).catch(function (e) { if (!e || !e.handled) setErr(e.message); });
  }

  function afterAuth(r) {
    me = { token: r.token, name: (r.customer && r.customer.name) || r.name || "", phone: (r.customer && r.customer.phone) || r.phone || "" };
    S.set(KEY, me);
    refreshMe();
    fillCheckout(true);
    toast("أهلاً " + me.name + " 👋");
    accTab = "login";
    render();
  }

  function delAccount() {
    if (!me || !me.token) return;
    if (!confirm("هنمسح حسابك وعنوانك، وأي طلب قديم هيظهر «عميل محذوف». متأكد؟")) return;
    SB.rpc("cust_delete_me", { p_token: me.token })
      .then(function () {
        me = null; meFull = null;
        S.del(KEY);
        toast("حسابك اتمسح — شكرًا");
        closeSheet();
        paintPill();
      })
      .catch(function (e) { toast(window.KWErr ? KWErr.say(e.message) : e.message); });
  }

  function doLogout() {
    me = null; meFull = null;
    S.del(KEY);
    closeSheet();
    paintPill();
    toast("خرجت من الحساب");
  }

  function refreshMe() {
    if (!me || !me.token) { paintPill(); return; }
    SB.rpc("cust_me", { p_token: me.token }).then(function (f) {
      meFull = f;
      me.name = f.name; me.phone = f.phone;
      S.set(KEY, me);
      paintPill();
      if (sheet.classList.contains("open")) render();
      savedChips();
    }).catch(function (e) {
      if (e.code === "SESSION") { me = null; meFull = null; S.del(KEY); paintPill(); }
    });
  }

  function delAddress(id) {
    SB.rpc("cust_delete_address", { p_token: me.token, p_id: id }).then(refreshMe).catch(function (e) { toast(e.message); });
  }

  function addAddressForm() {
    var a = currentAddress();
    if (!a) { toast("املأ العنوان في سلة الطلب الأول"); closeSheet(); return; }
    SB.rpc("cust_save_address", { p_token: me.token, p_address: a, p_id: null })
      .then(function () { refreshMe(); toast("اتحفظ العنوان"); })
      .catch(function (e) { toast(e.message); });
  }

  /* ---------- زر «حسابي» ---------- */
  var pill;
  function paintPill() {
    if (!pill) return;
    pill.innerHTML = me && me.token
      ? '<span class="dot"></span>' + SB.esc((me.name || "").split(" ")[0] || "حسابي")
      : '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c1.2-3.6 4-5.4 7.5-5.4S18.3 16.4 19.5 20"/></svg>';
  }

  function mountPill() {
    if (document.getElementById("accPill")) return;        // الزرار موجود خلاص
    // الزرار بيقعد جوه .hero-badges جنب شيب الحالة (مش جوه .hero-top مباشرة)
    var host = document.querySelector(".hero-badges") || document.querySelector(".hero-top");
    if (!host) {                                            // الهيرو لسه ما اتبناش
      clearTimeout(mountPill._t);
      mountPill._t = setTimeout(mountPill, 400);
      return;
    }
    pill = el("button", "acc-pill");
    pill.id = "accPill";
    pill.type = "button";
    pill.setAttribute("aria-label", "حسابي");
    pill.addEventListener("click", function (e) { e.stopPropagation(); openSheet(); });
    var st = host.querySelector(".status");
    if (st && st.parentElement === host) host.insertBefore(pill, st);
    else host.appendChild(pill);
    paintPill();
  }

  /* ---------- قراءة حالة السلة من الصفحة ---------- */
  function cartItems() {
    var c = S.get(R + "::zizo_cart_v1", []) || [];   // نفس مفتاح الصفحة (لكل محل)
    return c.map(function (l) {
      return {
        item_id: l.itemId || "",
        name: l.name,
        size: l.sizeName || "",
        addons: l.addons || [],
        note: l.note || "",
        qty: l.qty || 1,
        unit: l.unit || 0
      };
    });
  }

  function currentMode() {
    var on = document.querySelector(".seg [aria-selected='true']");
    if (on && on.dataset.mode) return on.dataset.mode;
    var modes = (CFG.shop && CFG.shop.modes) || ["delivery"];
    return modes[0];
  }

  function currentZoneId() {
    var btn = document.querySelector("#areaBtn span");
    if (!btn) return "";
    var name = (btn.textContent || "").trim();
    var z = (CFG.zones || []).filter(function (x) { return x.name === name; })[0];
    return z ? z.id : "";
  }

  function currentAddress() {
    var z = currentZoneId();
    var street = (document.querySelector("#fStreet") || {}).value || "";
    var building = (document.querySelector("#fBuilding") || {}).value || "";
    if (!z || !street.trim() || !building.trim()) return null;
    var zn = zoneById(z);
    return { label: "البيت", zone_id: z, zone_name: zn ? zn.name : "", street: street.trim(), building: building.trim(), note: "" };
  }

  function setVal(sel, v) {
    var n = document.querySelector(sel);
    if (!n) return;
    n.value = v;
    n.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function fillCheckout(force) {
    if (!me || !me.token) return;
    var n = document.querySelector("#fName");
    if (n && (force || !n.value)) setVal("#fName", me.name);
    var p = document.querySelector("#fPhone");
    if (p && (force || !p.value)) setVal("#fPhone", me.phone);
    savedChips();
  }

  function applyAddress(a) {
    setTimeout(function () { try { syncTotal(); etaLine(); } catch (e) {} }, 60);
    // اختار المنطقة من غير ما نلمس الحالة الداخلية: بنضغط على نفس الأزرار بتاعة الصفحة
    var btn = document.querySelector("#areaBtn");
    var s = document.querySelector("#areaSearch");
    if (s) { s.value = ""; s.dispatchEvent(new Event("input", { bubbles: true })); }
    if (btn) {
      var panel = document.querySelector("#areaPanel");
      if (!panel || !panel.classList.contains("on")) btn.click();
      var opt = document.querySelector('#areaList .area-opt[data-zone="' + a.zone_id + '"]');
      if (opt) opt.click();
    }
    setVal("#fStreet", a.street || "");
    setVal("#fBuilding", a.building || "");
    toast("العنوان اتحط");
  }

  function savedChips() {
    var host = document.querySelector("#csBody");
    if (!host) return;
    var want = (me && me.token && meFull && (meFull.addresses || []).length && currentMode() === "delivery")
      ? meFull.addresses : [];
    var old = host.querySelector("#accSaved");
    if (!want.length) { if (old) old.remove(); return; }
    if (old && old.dataset.n === String(want.length)) return;
    if (old) old.remove();

    var wrap = el("div", "acc-saved");
    wrap.id = "accSaved";
    wrap.dataset.n = String(want.length);
    wrap.appendChild(el("div", "acc-lbl", "عناوينك المحفوظة"));
    want.forEach(function (a) {
      var b = el("button", null, '<b>' + SB.esc(a.label || "عنوان") + '</b><span>' +
        SB.esc([a.zone_name, a.street, a.building].filter(Boolean).join(" · ")) + '</span>');
      b.type = "button";
      b.addEventListener("click", function (e) { e.stopPropagation(); applyAddress(a); });
      wrap.appendChild(b);
    });
    var anchor = host.querySelector("#fStreet");
    var row = anchor ? anchor.closest(".row2") : null;
    if (row) row.parentNode.insertBefore(wrap, row);
    else host.appendChild(wrap);
  }

  /* ---------- زرار تأكيد الطلب ----------
     ملاحظة: الصفحة نفسها فيها زرار «تأكيد الطلب» (#csConfirm) في نفس الفوتر،
     فما بنحقنش زرار تاني — كان بيطلع زرارين تحت بعض. الدالة سايبينها فاضية
     عشان أي نداء قديم ما يكسرش حاجة. */
  function injectConfirm() {
    return;

    var total = el("div", "acc-total", '<span>الإجمالي</span><b class="num" id="accTotalVal">—</b>');
    var btn = el("button", "btn btn-primary", "<span>تأكيد الطلب</span>");
    btn.id = "accConfirm";
    btn.type = "button";
    btn.addEventListener("click", function (e) { e.stopPropagation(); placeOrder(btn); });

    var call = foot.querySelector("#csCall");
    var hint = el("p", "acc-hint", "طلبك بيوصل للمحل على طول");

    foot.appendChild(total);
    foot.appendChild(btn);
    if (call) foot.appendChild(call);   // «لو في مشكلة كلم المحل» + رقم المحل
    foot.appendChild(hint);
    paintShopPhone();
    syncTotal();
  }

  function syncTotal() {
    var src = document.querySelector("#csTotal");
    var dst = document.querySelector("#accTotalVal");
    if (dst) dst.textContent = (src && src.textContent) ? src.textContent : "—";
    /* شريط السلة تحت لازم يقول نفس رقم الإجمالي — مش رقم قديم من قبل ما يختار المنطقة */
    var cb = document.querySelector("#cbTotal");
    if (cb && src && src.textContent && cb.textContent !== src.textContent) cb.textContent = src.textContent;
  }

  // الوقت التقديري = وقت التحضير + وقت المنطقة
  function etaMinutes() {
    var prep = (CFG.shop && CFG.shop.pickupMinutes) || 0;   // المحل هو اللي بيحدد؛ لو مش محدد مفيش وقت من عندنا
    var mode = currentMode();
    if (mode === "delivery") {
      var z = zoneById(currentZoneId());
      return z ? prep + (+z.minutes || 0) : 0;
    }
    if (mode === "pickup") return prep;
    return 10;
  }

  function etaLine() {
    var box = document.querySelector("#sumBox");
    if (!box) return;
    var old = box.querySelector("#accEta");
    var m = etaMinutes();
    if (!m) { if (old) old.remove(); return; }
    var mode = currentMode();
    var txt = mode === "delivery" ? "التوصيل خلال ~" + m + " دقيقة"
      : mode === "pickup" ? "جاهز للاستلام بعد ~" + m + " دقيقة" : "الطلب على الترابيزة";
    if (old) { if (old.textContent !== txt) old.textContent = txt; return; }
    var d = el("div", "acc-eta", txt);
    d.id = "accEta";
    box.appendChild(d);
  }

  // الإجمالي يظهر مرة واحدة بس (في الشريط الثابت) — نشيل سطر الإجمالي من جوه السكرول
  function trimSum() {
    var dup = document.querySelector("#sumBox .sum-total");
    if (dup && dup.style.display !== "none") dup.style.display = "none";
    // سعر التوصيل يظهر بس لو المحل فعّله من الإعدادات
    var show = !!(CFG.shop && CFG.shop.showDeliveryFee);
    var rows = document.querySelectorAll("#sumBox .sum-row");
    if (rows.length > 1) {
      var want = show ? "" : "none";
      if (rows[1].style.display !== want) rows[1].style.display = want;
    }
  }

  // خلي آخر سطر في السلة يوصل فوق الزرار
  function padCartBody() {
    var body = document.querySelector("#csBody");
    var foot = document.querySelector("#csFoot");
    if (!body || !foot) return;
    body.style.paddingBottom = (foot.offsetHeight + 26) + "px";
  }

  function withRetry(fn, tries) {
    tries = tries == null ? 2 : tries;
    return fn().catch(function (e) {
      if (tries > 0 && (e.code === "NET" || e.code === "ERROR")) {
        return new Promise(function (ok) { setTimeout(ok, 1200); }).then(function () {
          return withRetry(fn, tries - 1);
        });
      }
      throw e;
    });
  }


  /* ---------- رقم المحل + اسم المشروع (دعاية هادية) ---------- */
  function paintShopPhone() {
    var shop = CFG.shop || {};
    var ph = String(shop.phone || "").trim();
    var a = document.getElementById("csShopPhone");
    if (a) { a.textContent = ph || "—"; a.href = ph ? ("tel:" + ph) : "#"; }
    var blk = document.getElementById("csCall");
    if (blk) blk.style.display = ph ? "" : "none";
    var f = document.getElementById("footPhone");
    if (f && ph) { f.href = "tel:" + ph; }
  }

  function paintBrand() {
    var nm = (window.BRAND && window.BRAND.name) ? window.BRAND.name : "";
    // الاسم بيظهر مرة واحدة بس (سطر الكريديت باللاتيني) — مفيش تكرار
    var h = document.getElementById("heroBrand");
    if (h) { h.textContent = ""; h.style.display = "none"; }
    var f = document.getElementById("footBrand");
    if (f) f.textContent = "";
    var cr = document.getElementById("footCredit");
    if (cr) {
      var by = (window.BRAND && window.BRAND.by) || "ZIO";
      var lat = (window.BRAND && window.BRAND.latin) || "KAWALIS";
      cr.textContent = "by " + by + " \u00b7 " + lat;
    }
  }

  /* ---------- مفتاح إرسال واحد لكل محاولة (idempotency) ---------- */
  var IDEM = "zizo_idem_v1:" + R;
  function idemFor(payload) {
    var sig = JSON.stringify([payload.items, payload.mode, payload.zone_id || "",
      payload.name, payload.phone, payload.total_hint || ""]);
    var st = S.get(IDEM, null);
    if (!st || st.sig !== sig || !st.id) {
      st = { sig: sig, id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12) };
      S.set(IDEM, st);
    }
    return st.id;
  }
  function clearIdem() { S.del(IDEM); }

  function placeOrder(btn) {
    if (busy) return;
    var items = cartItems();
    if (!items.length) { toast("السلة فاضية"); return; }
    var mode = currentMode();
    var name = ((document.querySelector("#fName") || {}).value || "").trim();
    var phone = ((document.querySelector("#fPhone") || {}).value || "").replace(/\s/g, "");
    var note = ((document.querySelector("#fNote") || {}).value || "").trim();
    var table = ((document.querySelector("#fTable") || {}).value || "").trim();
    if (name.length < 2) { toast("اكتب اسمك"); return; }
    if (!/^01[0-9]{9}$/.test(phone)) { toast("رقم التليفون لازم ١١ رقم ويبدأ بـ 01"); return; }
    // الحد الأدنى: المحل بيختار مفيش / مبلغ / عدد قطع
    var moMode = (CFG.shop && CFG.shop.minOrderMode) || ((+((CFG.shop || {}).minOrder) || 0) > 0 ? "amount" : "none");
    var moAmount = +((CFG.shop && CFG.shop.minOrder) || 0) || 0;
    var moPieces = +((CFG.shop && CFG.shop.minPieces) || 0) || 0;
    var subSum = items.reduce(function (a, i) { return a + (i.unit || 0) * i.qty; }, 0);
    var pieceSum = items.reduce(function (a, i) { return a + (+i.qty || 1); }, 0);
    if (moMode === "amount" && moAmount > 0 && subSum < moAmount) {
      toast("الحد الأدنى " + SB.money(moAmount) + " — ناقصك " + SB.money(moAmount - subSum) + " (205)"); return;
    }
    if (moMode === "pieces" && moPieces > 0 && pieceSum < moPieces) {
      toast("الحد الأدنى " + moPieces + " ساندوتش — ناقصك " + (moPieces - pieceSum) + " (211)"); return;
    }
    var payload = { mode: mode, name: name, phone: phone, note: note, items: items };
    if (me && me.token) payload.customer_token = me.token;
    if (mode === "delivery") {
      var zid = currentZoneId();
      var street = ((document.querySelector("#fStreet") || {}).value || "").trim();
      var building = ((document.querySelector("#fBuilding") || {}).value || "").trim();
      if (!zid) { toast("اختار المنطقة"); return; }
      if (!street) { toast("اكتب اسم الشارع"); return; }
      if (!building) { toast("اكتب رقم العمارة أو اسم المحل"); return; }
      payload.zone_id = zid; payload.street = street; payload.building = building;
    } else if (mode === "dinein") {
      if (!table) { toast("اكتب رقم الترابيزة"); return; }
      payload.table = table;
    }

    payload.idem = idemFor(payload);   // نفس المحاولة = نفس الطلب، مش طلب جديد

    busy = true;
    btn.classList.add("busy");
    btn.querySelector("span").textContent = "بيتبعت…";
    withRetry(function () { return SB.rpc("place_order", { p_restaurant_id: R, p_payload: payload }); })
      .then(function (res) {
        // فضّي السلة من نفس زراير الصفحة عشان الحالة الداخلية تفضل مظبوطة
        var guard = 0;
        while (document.querySelector("#csBody [data-rm]") && guard++ < 60) {
          document.querySelector("#csBody [data-rm]").click();
        }
        clearIdem();
        showDone(res, payload);
        if (me && me.token) autoSaveAddress(payload);
      })
      .catch(function (e) { toast(e.message); })
      .then(function () {
        busy = false;
        btn.classList.remove("busy");
        var s = btn.querySelector("span");
        if (s) s.textContent = "تأكيد الطلب";
      });
  }

  function autoSaveAddress(p) {
    if (p.mode !== "delivery" || !p.street) return;
    var have = ((meFull && meFull.addresses) || []).some(function (a) {
      return a.street === p.street && a.building === p.building && a.zone_id === p.zone_id;
    });
    if (have) return;
    var zn = zoneById(p.zone_id);
    SB.rpc("cust_save_address", {
      p_token: me.token, p_id: null,
      p_address: { label: "البيت", zone_id: p.zone_id, zone_name: zn ? zn.name : "", street: p.street, building: p.building, note: "" }
    }).then(refreshMe).catch(function () {});
  }

  function showDone(res, p) {
    var done = document.getElementById("done");
    if (!done) return;
    // شرط صارم: مفيش رقم طلب = مفيش شاشة نجاح
    if (!res || !/^[0-9]{2,}$/.test(String(res.order_no == null ? "" : res.order_no).trim())) {
      toast("مقدرناش نسجل الطلب — جرّب تاني (201)");
      return;
    }
    var cart = document.querySelector("#cartSheet");
    if (cart) cart.classList.remove("open");
    document.getElementById("doneId").textContent = res.order_no;
    var sub = document.getElementById("doneSub").textContent;
    var eta = res.eta_minutes || null;
    if (p.mode === "delivery") sub = eta ? ("التوصيل خلال " + eta + " دقيقة") : "طلبك اتسجل — المحل هيكلمك";
    else if (p.mode === "pickup") sub = eta ? ("جاهز للاستلام بعد " + eta + " دقيقة") : "طلبك اتسجل — المحل هيكلمك";
    else sub = "الطلب في الطريق لترابيزة " + p.table;
    document.getElementById("doneSub").textContent = sub;

    var rows = '<div class="kv"><span>الاسم</span><b>' + SB.esc(p.name) + '</b></div>' +
      '<div class="kv"><span>تليفون</span><b class="num">' + SB.esc(p.phone) + '</b></div>' +
      '<div class="kv"><span>' + (p.mode === "delivery" ? "توصيل · " + SB.esc((zoneById(p.zone_id) || {}).name || "") :
        p.mode === "pickup" ? "استلام" : "على الترابيزة") + '</span><b>' +
        SB.esc(p.mode === "delivery" ? p.street + " · " + p.building : (p.table || "")) + '</b></div>';
    p.items.forEach(function (i) {
      var extra = [i.size].concat(i.addons || []).filter(Boolean).join(" · ");
      rows += '<div class="kv"><span>' + i.qty + "× " + SB.esc(i.name) +
        (extra ? ' <span style="opacity:.6">(' + SB.esc(extra) + ')</span>' : "") +
        '</span><b class="num">' + SB.money((i.unit || 0) * i.qty) + '</b></div>';
    });
    rows += '<div class="kv" style="border-top:1px solid var(--line);padding-top:10px;margin-top:10px">' +
      '<span>الإجمالي</span><b class="num">' + SB.money(res.total) + '</b></div>';
    document.getElementById("doneCard").innerHTML = rows;

    var shop = CFG.shop || {};
    document.getElementById("doneShop").innerHTML = SB.esc(shop.name || "") + " · " + SB.esc(shop.address || "");
    var dPhone = document.getElementById("donePhone");
    if (dPhone) {
      var ph = String(shop.phone || "").trim();
      dPhone.textContent = ph || "—";
      dPhone.href = ph ? ("tel:" + ph) : "#";
    }
    var dBrand = document.getElementById("doneBrand");
    if (dBrand) dBrand.textContent = (window.BRAND && window.BRAND.name) ? window.BRAND.name : "";
    document.getElementById("doneWa").onclick = function () {
      var txt = "طلب جديد من " + (shop.name || "") + "\nرقم الطلب: " + res.order_no +
        "\nالاسم: " + p.name + "\nتليفون: " + p.phone + "\n" +
        (p.mode === "delivery" ? "توصيل — " + ((zoneById(p.zone_id) || {}).name || "") + "\nالعنوان: " + p.street + " · " + p.building
          : p.mode === "pickup" ? "استلام من المحل" : "داخل المحل — ترابيزة " + p.table) +
        "\n\n" + p.items.map(function (i) {
          return i.qty + "× " + i.name + (i.addons && i.addons.length ? " (" + i.addons.join("، ") + ")" : "") +
            " — " + ((i.unit || 0) * i.qty) + " ج.م";
        }).join("\n") + "\n\nالإجمالي: " + res.total + " ج.م" + (p.note ? "\nملاحظات: " + p.note : "");
      window.open("https://wa.me/" + (shop.whatsapp || "") + "?text=" + encodeURIComponent(txt), "_blank");
    };
    done.classList.add("open");
  }

  /* ---------- بانر النسخة التجريبية: بيتشال من الإعدادات ---------- */
  function demoBar() {
    var bar = document.querySelector(".demobar");
    if (!bar) return;
    var on = !(CFG.shop && CFG.shop.showDemoBar === false);
    bar.style.display = on ? "" : "none";
    document.documentElement.style.setProperty("--demo-h", on ? "36px" : "0px");
  }
  window.__demoBar = demoBar;

  /* ---------- مراقبة إعادة رسم سلة الطلب ---------- */
  var pendingUI = false;
  function refreshCartUI() {
    try { injectConfirm(); fillCheckout(false); savedChips(); syncTotal(); trimSum(); etaLine(); padCartBody(); demoBar(); } catch (e) {}
  }
  // بعد ما القايمة يتحدّث من السحابة، اسم المحل ورقمه بيتغيروا — نعيد الرسم
  var prevRefresh = window.__refreshMenu;
  window.__refreshMenu = function () {
    if (typeof prevRefresh === "function") prevRefresh();
    try { paintBrand(); paintShopPhone(); } catch (e) {}
    setTimeout(mountPill, 60);   // لو الهيرو اتعاد بناؤه، نرجّع الزرار
  };

  var mo = new MutationObserver(function () {
    if (pendingUI) return;
    pendingUI = true;
    setTimeout(function () { pendingUI = false; refreshCartUI(); mountPill(); }, 30);
  });

  function start() {
    mountPill();
    paintBrand();
    paintShopPhone();
    demoBar();
    setTimeout(function () { paintBrand(); paintShopPhone(); }, 1200);
    setTimeout(function () { paintBrand(); paintShopPhone(); }, 3500);
    setTimeout(demoBar, 600);
    refreshMe();
    var cs = document.getElementById("cartSheet");
    if (cs) mo.observe(cs, { childList: true, subtree: true });
    document.addEventListener("click", function (e) {
      if (e.target.closest && e.target.closest("#cartbar")) setTimeout(refreshCartUI, 40);
    }, true);
  }

  /* حارس الشاشة الأخيرة: تفتح بس لو فيها رقم طلب حقيقي — أي محاولة غير كده بتتقفل */
  function guardDone() {
    var d = document.getElementById("done");
    if (!d || !window.MutationObserver) return;
    new MutationObserver(function () {
      if (!d.classList.contains("open")) return;
      var idEl = document.getElementById("doneId");
      var id = idEl ? String(idEl.textContent || "").trim() : "";
      if (/^[0-9]{2,}$/.test(id)) return;          // رقم حقيقي — سيبها
      d.classList.remove("open");
      document.body.classList.remove("locked");
      document.body.style.top = "";
      toast("مقدرناش نسجل الطلب — جرّب تاني (201)");
    }).observe(d, { attributes: true, attributeFilter: ["class"] });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
  guardDone();
})();
