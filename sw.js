// 筋トレログ: 通知用のサービスワーカー（通知を出す・通知をタップしたらアプリを開く）
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function () {});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (cs) {
      for (var i = 0; i < cs.length; i++) { if ("focus" in cs[i]) return cs[i].focus(); }
      if (self.clients.openWindow) return self.clients.openWindow("./");
    })
  );
});
