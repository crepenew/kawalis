/* صفحة الزبون بتقرأ المنيو من السحابة — مفيش أي تعديل من هنا، قراءة بس */
(function () {
  "use strict";
  var C = (typeof CONFIG !== "undefined") ? CONFIG : null;
  if (!C || !window.SB) return;
  var keys = ["shop", "items", "zones", "addons", "offers", "categories", "texts", "photos"];
  // no-store: المنيو لازم ييجي من السحابة كل مرة — الكاش بيعرض أسعار ومواعيد قديمة
  fetch(SB.cfg.url + "/rest/v1/restaurant_menus?restaurant_id=eq." + encodeURIComponent(SB.cfg.restaurant) + "&select=menu,version,updated_at&_=" + Date.now(), {
    cache: "no-store",
    headers: { apikey: SB.cfg.anon, Authorization: "Bearer " + SB.cfg.anon, "Cache-Control": "no-cache" }
  }).then(function (r) { return r.json(); }).then(function (rows) {
    if (!rows || !rows.length || !rows[0].menu) { document.body.classList.remove("kw-boot"); return; }
    var m = rows[0].menu;
    keys.forEach(function (k) {
      if (m[k] === undefined || m[k] === null) return;
      if (k === "shop" && typeof m.shop === "object") {
        Object.keys(m.shop).forEach(function (p) { C.shop[p] = m.shop[p]; });
      } else {
        C[k] = m[k];
      }
    });
    if (typeof window.__refreshMenu === "function") window.__refreshMenu();
    document.body.classList.remove("kw-boot");
    if (typeof window.__demoBar === "function") window.__demoBar();
    document.documentElement.setAttribute("data-menu-version", String(rows[0].version || 0));
  }).catch(function () { document.body.classList.remove("kw-boot"); });
})();
