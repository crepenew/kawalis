/* ============================================================
   براندنج المشروع — الاسم في مكان واحد بس.
   غيّر BRAND.name هنا وهو بيتغيّر في كل الصفحات.
   ============================================================ */
/* الاسم والتاجلاين بقوا في assets/config.js — وده احتياطي لو الملف مش محمّل */
var KC = window.KW_CONFIG && window.KW_CONFIG.brand ? window.KW_CONFIG.brand : null;
window.BRAND = {
  name: (KC && KC.name) || "كواليس",      // بيظهر في الترويسة والفوتر وتحت الفاتورة
  latin: (KC && KC.latin) || "KAWALIS",
  by: (KC && KC.by) || "ZIO",
  email: (KC && KC.email) || "ziad.zio.dev@gmail.com",
  tagline: (KC && KC.tagline) || "مواقع طلبات للمطاعم",
  phone: (KC && KC.phone) || "01016605274"
};

(function () {
  "use strict";
  var B = window.BRAND;
  var isShop = /shop\.html/.test(location.pathname);

  // عنوان الصفحة بيبدأ باسم المشروع (شاشة الطلبات)
  if (isShop && B.name && document.title.indexOf(B.name) === -1) {
    document.title = B.name + " — " + document.title;
  }

  // ---------- سبلاش ----------
  function splash() {
    var d = document.createElement("div");
    d.id = "brandSplash";
    d.innerHTML = B.name
      ? '<div class="bs-in"><div class="bs-mark">' + B.name + '</div>' +
        '<div class="bs-by">powered by ' + B.by + '</div></div>'
      : '<div class="bs-in"><div class="bs-mark">' + B.by + '</div></div>';
    document.documentElement.appendChild(d);
    var t0 = Date.now();
    function done() {
      var wait = Math.max(0, 650 - (Date.now() - t0));
      setTimeout(function () {
        d.classList.add("out");
        setTimeout(function () { d.remove(); }, 320);
      }, wait);
    }
    if (document.readyState === "complete") done();
    else window.addEventListener("load", done);
    setTimeout(function () { if (d.parentNode) done(); }, 2500);
  }

  // ---------- فوتر ----------
  function footer() {
    // اسم المشروع بس — مفيش إيميل ولا رقم شخصي في أي حاجة بيشوفها العميل
    var line =
      '<div class="brandline">' +
      (B.name ? '<b>' + B.name + '</b>' : B.by) + '</div>';
    // صفحة العميل عندها سطر الكريديت (by ZIO · KAWALIS) — مفيش داعي نكرر الاسم
    if (!isShop && document.querySelector(".foot-credit")) return;
    var host = document.querySelector(isShop ? ".app" : ".foot");
    if (!host) { setTimeout(footer, 400); return; }
    if (document.querySelector(".brandline")) return;
    var d = document.createElement("div");
    d.innerHTML = line;
    host.appendChild(d.firstChild);
  }

  var css =
    "#brandSplash{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:#171310;" +
    "transition:opacity .3s ease}" +
    "#brandSplash.out{opacity:0;pointer-events:none}" +
    "#brandSplash .bs-in{text-align:center;color:#fff}" +
    "#brandSplash .bs-mark{font-size:34px;font-weight:800;letter-spacing:-.5px;color:#fff}" +
    "#brandSplash .bs-by{margin-top:8px;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:rgba(255,255,255,.5)}" +
    ".brandline{margin:18px auto 6px;text-align:center;font-size:11.5px;color:#8A7C6E;line-height:1.7}" +
    ".brandline b{color:#463C34;font-weight:800}" +
    ".brandline a{color:#8A7C6E;text-decoration:none;border-bottom:1px dotted rgba(23,19,16,.2)}" +
    ".brandline .bl-sep{opacity:.5;margin:0 4px}" +
    "body.dark .brandline,.app .brandline{color:rgba(255,255,255,.45)}" +
    ".app .brandline b{color:rgba(255,255,255,.7)}" +
    ".app .brandline a{color:rgba(255,255,255,.45);border-color:rgba(255,255,255,.2)}";

  var st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);

  // بانر «نسخة تجريبية» بياخد اسم المشروع من هنا
  function demoBanner() {
    var b = document.querySelector(".demobar b");
    if (b && B.name) b.textContent = B.name;
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", demoBanner);
  else demoBanner();

  /* السبلاش اتشال: الصفحة بتفتح على المحل مباشرة */
  /* سطر البراند في الفوتر اتشال — الاسم في سطر الكريديت بس */
})();
