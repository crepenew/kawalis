/* ============================================================
   أكونت المحل — Supabase Auth (جوجل + إيميل/باسورد)
   كل محل = أكونت واحد. الأكونت بيربط بالمحل مرة واحدة بكود المحل،
   وبعد كده الدخول بيبقى بالجوجل أو الإيميل وبس.
   ============================================================ */
window.AUTH = (function () {
  "use strict";
  var CDN = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js";
  var client = null;
  var boot = null;

  function load() {
    if (boot) return boot;
    boot = new Promise(function (res, rej) {
      if (window.supabase && window.supabase.createClient) return res(mk());
      var s = document.createElement("script");
      s.src = CDN;
      s.async = true;
      s.onload = function () { res(mk()); };
      s.onerror = function () { rej(new Error("مش قادر يحمّل مكتبة الدخول — اتأكد من النت")); };
      document.head.appendChild(s);
    });
    return boot;
  }

  function mk() {
    if (!client) {
      client = window.supabase.createClient(SB.cfg.url, SB.cfg.anon, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" }
      });
    }
    return client;
  }

  function backUrl() {
    return location.origin + location.pathname + location.search;
  }

  /* ---------- الدخول ---------- */
  function google() {
    return load().then(function (c) {
      return c.auth.signInWithOAuth({ provider: "google", options: { redirectTo: backUrl() } });
    }).then(function (r) {
      if (r && r.error) throw new Error(arErr(r.error.message));
      return r;
    });
  }

  function email(mail, pass) {
    return load().then(function (c) {
      return c.auth.signInWithPassword({ email: mail, password: pass });
    }).then(function (r) {
      if (r.error) throw new Error(arErr(r.error.message));
      return r.data.session;
    });
  }

  function signup(mail, pass) {
    return load().then(function (c) {
      return c.auth.signUp({ email: mail, password: pass });
    }).then(function (r) {
      if (r.error) throw new Error(arErr(r.error.message));
      return r.data.session;
    });
  }

  function session() {
    return load().then(function (c) { return c.auth.getSession(); })
      .then(function (r) { return (r.data && r.data.session) || null; });
  }

  function token() {
    return session().then(function (s) { return s ? s.access_token : null; });
  }

  function signOut() {
    if (!client) return Promise.resolve();
    return client.auth.signOut().catch(function () {});
  }

  function arErr(m) {
    var t = String(m || "");
    if (/provider is not enabled|Unsupported provider/i.test(t))
      return "الدخول بجوجل لسه مش مفعّل — ادخل بالإيميل دلوقتي";
    if (/Invalid login credentials/i.test(t)) return "الإيميل أو الباسورد غلط";
    if (/Email not confirmed/i.test(t)) return "لازم تأكد الإيميل الأول";
    if (/rate limit|too many/i.test(t)) return "محاولات كتير — استنى دقيقة وجرّب";
    return "الدخول مش مظبوط — جرّب تاني";
  }

  return {
    load: load,
    google: google,
    email: email,
    signup: signup,
    session: session,
    token: token,
    signOut: signOut
  };
})();
