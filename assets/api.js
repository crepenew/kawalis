/* ============================================================
   ZIO · طبقة الاتصال بسوبابيز  (ملف مشترك بين صفحة العميل وصفحة المحل)
   المفتاح اللي تحت هو المفتاح العام (publishable) — آمن يبقى في الصفحة.
   كل قراءة وكتابة بتمر على دوال محمية في الداتابيز، مفيش جدول مفتوح.
   ============================================================ */
window.SB = (function () {
  var CFG = {
    url: "https://agskgtkzbvqehyptymuf.supabase.co",
    anon: "sb_publishable_G_nl6GrNTz5pybTIr2U7tQ_3IRjvjhC",
    restaurant: "crepe-new"
  };

  var MSG = {
    SESSION: "الجلسة انتهت — ادخل تاني",
    BADLOGIN: "البيانات غلط",
    LOCKED: "محاولات كتير — استنى ١٠ دقايق",
    EXISTS: "الرقم ده مسجل قبل كده — سجل دخول",
    BADPHONE: "رقم التليفون لازم ١١ رقم ويبدأ بـ 01",
    BADNAME: "اكتب الاسم",
    BADPASS: "الباسورد ٤ حروف على الأقل",
    EMPTY: "السلة فاضية",
    TOOMANY: "الطلب كبير أوي",
    BADZONE: "اختار منطقة التوصيل",
    BADADDRESS: "اكتب الشارع ورقم العمارة",
    BADTABLE: "اكتب رقم الترابيزة",
    BADMODE: "طريقة الطلب غلط",
    NOSHOP: "المحل مش متسجل",
    NOTFOUND: "مش موجود"
  };

  function rpc(fn, body) {
    return fetch(CFG.url + "/rest/v1/rpc/" + fn, {
      method: "POST",
      headers: {
        apikey: CFG.anon,
        Authorization: "Bearer " + CFG.anon,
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
          }
          var err = new Error(MSG[code] || (extra ? "الصنف «" + extra + "» مش موجود في المنيو" : "حصلت مشكلة — جرب تاني"));
          err.code = code;
          throw err;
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
