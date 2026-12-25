/* ============================================================
   ZIO · طبقة الاتصال بسوبابيز  (ملف مشترك بين صفحة العميل وصفحة المحل)
   المفتاح اللي تحت هو المفتاح العام (publishable) — آمن يبقى في الصفحة.
   كل قراءة وكتابة بتمر على دوال محمية في الداتابيز، مفيش جدول مفتوح.
   ============================================================ */
/* لينك موقع الشركة — مصدره assets/config.js (brand.siteUrl).
   السطر اللي تحت احتياطي لو الملف ده اتحمّل لوحده. */
window.KW_SITE = (window.KW_CONFIG && window.KW_CONFIG.brand && window.KW_CONFIG.brand.siteUrl)
  || "https://zioeg.github.io/";

window.SB = (function () {
  var CFG = {
    url: "https://agskgtkzbvqehyptymuf.supabase.co",
    anon: "sb_publishable_G_nl6GrNTz5pybTIr2U7tQ_3IRjvjhC",
    // ?r= هو المحل. لو اللينك من غير ?r= (زي لينك shop.html اللي بيتبعت للمحل)
    // بنرجع للمحل الافتراضي — محل واحد بس دلوقتي، ولما يبقى فيه أكتر من محل
    // بيتحدد من اللينك.
    restaurant: (function () {
      var DEFAULT_SHOP = "crepe-new";
      try {
        var q = new URLSearchParams(location.search);
        return q.get("r") || q.get("shop") || DEFAULT_SHOP;
      } catch (e) { return DEFAULT_SHOP; }
    })()
  };

  var MSG = {
    SESSION: "الجلسة انتهت — ادخل تاني",
    BADLOGIN: "البيانات غلط",
    LOCKED: "محاولات كتير — استنى ١٠ دقايق",
    EXISTS: "الرقم ده مسجل قبل كده — سجل دخول",
    BADPHONE: "رقم التليفون لازم ١١ رقم ويبدأ بـ 01",
    BADNAME: "اكتب الاسم",
    BADPASS: "الباسورد ٨ حروف على الأقل",
    BADNOTE: "الملاحظات طويلة أوي — اختصرها",
    BADSTATUS: "الحالة دي مش موجودة",
    EMPTY: "السلة فاضية",
    TOOMANY: "الطلب كبير أوي",
    BADZONE: "اختار منطقة التوصيل",
    BADADDRESS: "اكتب الشارع ورقم العمارة",
    BADTABLE: "اكتب رقم الترابيزة",
    BADMODE: "طريقة الطلب غلط",
    NOSHOP: "المحل مش متسجل",
    NOTFOUND: "مش موجود",
    NOMEMBER: "الأكونت ده مش مربوط بمحل — اكتب كود المحل",
    TAKEN: "المحل ده مربوط بأكونت تاني",
    CLOSED: "المحل مقفول دلوقتي — جرّب بعد ما يفتح",
    SHOPOFF: "المحل مش شغال دلوقتي",
    MINORDER: "الحد الأدنى للطلب لسه ماوصلش",
    BADSIZE: "الحجم اللي اخترته مش موجود — حدّث الصفحة واختار تاني",
    BADADDON: "إضافة من اللي اخترتها مش موجودة — حدّث الصفحة واختار تاني",
    FORBIDDEN: "مش مسموح بالعملية دي",
    FORBIDDEN_EXPORT: "التصدير محتاج صلاحية — كلم صاحب المحل",
    NOCODE: "كود الربط مش متاح — اطلب كود جديد من صاحب المحل",
    EXPIRED: "الكود انتهت صلاحيته — اطلب كود جديد",
    NET: "الشبكة مش متاحة — اتأكد من النت وجرّب تاني"
  };

  function rpc(fn, body, jwt) {
    return fetch(CFG.url + "/rest/v1/rpc/" + fn, {
      method: "POST",
      headers: {
        apikey: CFG.anon,
        Authorization: "Bearer " + (jwt || CFG.anon),
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body || {})
    }).catch(function () {
      var e = new Error("الشبكة مش متاحة — اتأكد من النت وجرّب تاني");
      e.code = "NET";
      throw e;
    }).then(function (r) {
      return r.text().then(function (t) {
        var d = null;
        try { d = t ? JSON.parse(t) : null; } catch (e) { d = t; }
        if (!r.ok) {
          var code = (d && d.message) || "ERROR";
          var extra = "";
          if (code.indexOf("ITEMGONE:") === 0) {
            extra = code.slice(9);
            code = "ITEMGONE";
          } else if (code.indexOf("MINORDER:") === 0) {
            extra = code.slice(9);
            code = "MINORDER";
          } else if (code.indexOf("BADSIZE:") === 0) {
            extra = code.slice(8);
            code = "BADSIZE";
          } else if (code.indexOf("BADADDON:") === 0) {
            extra = code.slice(9);
            code = "BADADDON";
          }
          var msg = MSG[code];
          if (!msg && extra) {
            if (code === "MINORDER") msg = "الحد الأدنى للطلب " + extra + " ج.م";
            else if (code === "BADSIZE" || code === "BADADDON") msg = MSG[code];
            else msg = "الصنف «" + extra + "» مش موجود في القايمة";
          }
          var err = new Error(msg || "حصلت مشكلة — جرب تاني");
          err.code = code;
          throw err;
        }
        // محاولة الدخول الغلط بترجع {error:"CODE"} بحالة 200
        // (السيرفر بيسجل المحاولة قبل ما يرفض، عشان القفل يشتغل)
        if (d && d.error) {
          var ec = String(d.error);
          var e3 = new Error(MSG[ec] || "حصلت مشكلة — جرب تاني");
          e3.code = ec;
          throw e3;
        }
        return d;
      });
    });
  }

  return {
    cfg: CFG,
    rpc: rpc,
    money: function (n) {
      var v = Math.round((+n || 0) * 100) / 100;
      var s = v % 1 === 0 ? v.toLocaleString("en-US")
                          : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return s + " ج.م";
    },
    // رقم + الوحدة، للاستخدام جوه كروت الأرقام
    moneyHtml: function (n) {
      var v = Math.round((+n || 0) * 100) / 100;
      var s = v % 1 === 0 ? v.toLocaleString("en-US")
                          : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return '<span class="mv">' + s + '</span><span class="mu">ج.م</span>';
    },
    // "3:12" elapsed since a timestamp
    elapsed: function (iso) {
      var s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
      var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
      return (h ? h + ":" : "") + (m < 10 ? (h ? "0" : "") + m : m) + ":" + (ss < 10 ? "0" + ss : ss);
    },
    clock: function (iso) {
      var d = new Date(iso);
      var h = d.getHours(), m = d.getMinutes();
      var ap = h >= 12 ? "م" : "ص";
      h = h % 12 || 12;
      return h + ":" + (m < 10 ? "0" + m : m) + " " + ap;
    },
    dayLabel: function (iso) {
      var d = new Date(iso);
      return d.getDate() + "/" + (d.getMonth() + 1);
    },
    esc: function (s) {
      return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
      });
    },
    store: {
      get: function (k, d) {
        try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; }
      },
      set: function (k, v) {
        try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
      },
      del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
    }
  };
})();

/* سطر الاعتماد في الفوتر — مكان واحد للصفحتين */
(function () {
  function paint() {
    var el = document.getElementById("kwCredit");
    if (!el || el.dataset.done) return;
    el.dataset.done = "1";
    el.innerHTML = '<a href="' + (window.KW_SITE || "#") + '" target="_blank" rel="noopener">' +
      '<img src="assets/brand/svg/kawalis-icon-mono.svg" alt="" width="13" height="13">' +
      '<span>صُنع بواسطة كواليس</span></a>';
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paint);
  else paint();
})();
