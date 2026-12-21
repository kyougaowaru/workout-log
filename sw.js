// 筋トレログ: オフライン対応 + 通知用のサービスワーカー
// ※ アプリを更新したときは、CACHE の数字（v4 → v5 ...）を変えると、確実に新しい版に入れ替わります
var CACHE = "workout-v4";
var CORE = ["./", "index.html", "manifest.json", "icon-192.png", "icon-512.png"];

self.addEventListener("install", function (e) {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(CORE.map(function (u) {
        return c.add(new Request(u, { cache: "reload" })).catch(function () {});
      }));
    })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys()
      .then(function (ks) {
        return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (e) {
  var r = e.request;
  if (r.method !== "GET") return;
  var u = new URL(r.url);
  if (u.hostname === "api.github.com" || u.hostname.indexOf("githubusercontent.com") >= 0) return; // バックアップ通信は対象外

  // ページ本体: ネットがあれば最新、なければ保存済み
  if (r.mode === "navigate") {
    e.respondWith(
      fetch(r).then(function (res) {
        var a = res.clone(), b = res.clone();
        caches.open(CACHE).then(function (c) { c.put(r, a); c.put("index.html", b); });
        return res;
      }).catch(function () {
        return caches.match(r).then(function (m) { return m || caches.match("index.html") || caches.match("./"); });
      })
    );
    return;
  }

  // 画像・フォントなど: 保存済みを先に出して、裏で更新
  e.respondWith(
    caches.match(r).then(function (m) {
      var net = fetch(r).then(function (res) {
        if (res && (res.ok || res.type === "opaque")) {
          var cp = res.clone();
          caches.open(CACHE).then(function (c) { c.put(r, cp); });
        }
        return res;
      }).catch(function () { return m; });
      return m || net;
    })
  );
});

// サーバー（GitHub Actions）から届いたプッシュ通知を表示する
self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(
    self.registration.showNotification(d.title || "筋トレしよう！", {
      body: d.body || "",
      tag: d.tag || "remind",
      icon: "icon-192.png",
      badge: "icon-192.png",
      data: { url: d.url || "./" },
    })
  );
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (cs) {
      for (var i = 0; i < cs.length; i++) { if ("focus" in cs[i]) return cs[i].focus(); }
      if (self.clients.openWindow) return self.clients.openWindow("./");
    })
  );
});
