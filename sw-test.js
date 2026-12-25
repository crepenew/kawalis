/* ملف اختبار مؤقت: بيمنع أي طلب لسوبابيز عشان نتأكد إن شاشة المحل بتشتغل والنت واقف.
   بيتشال بعد الاختبار. */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function (e) {
  var u = new URL(e.request.url);
  if (u.hostname.indexOf("supabase.co") > -1) {
    e.respondWith(Promise.reject(new TypeError("offline test")));
  }
});
