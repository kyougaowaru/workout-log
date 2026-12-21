// 筋トレログ: スマホのプッシュ通知を送るスクリプト
// GitHub Actions から 15分ごとに実行されます（.github/workflows/remind.yml）
import * as wpmod from "web-push";
const webpush = wpmod.default || wpmod; // web-push の v3 / v4 どちらでも動くように
import { pathToFileURL } from "node:url";

const API = "https://api.github.com";

// 指定のタイムゾーンでの「日付・時刻(分)・曜日」を返す
export function localParts(date, tz) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
  });
  const o = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  const dow = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[o.weekday];
  return { key: `${o.year}-${o.month}-${o.day}`, min: Number(o.hour) * 60 + Number(o.minute), dow };
}

// 今、通知を送るべきかを判断する
export function decide({ backup, sub, state, now, force }) {
  const tz = sub.tz || "Asia/Tokyo";
  const L = localParts(now, tz);
  if (force) return { send: true, reason: "テスト送信", dayKey: L.key };
  const rem = JSON.parse(backup["workout-rem"] || "{}");
  if (!rem.on) return { send: false, reason: "アプリのリマインドがOFF" };
  const [h, m] = String(rem.t || "19:00").split(":").map(Number);
  const at = h * 60 + m;
  if (L.min < at) return { send: false, reason: "まだ設定した時刻の前" };
  if (L.min > at + 180) return { send: false, reason: "設定した時刻を3時間以上過ぎた" };
  const rest = JSON.parse(backup["workout-restdays"] || "[]");
  if (rest.includes(L.dow)) return { send: false, reason: "休養日" };
  const log = JSON.parse(backup["workout-log-v1"] || "[]");
  if (log.some((q) => localParts(new Date(q.t), tz).key === L.key)) return { send: false, reason: "今日はもう記録がある" };
  if (state && state.last === L.key) return { send: false, reason: "今日はもう送った" };
  return { send: true, reason: "送信", dayKey: L.key };
}

export function makeMessage(force, now) {
  if (force) return { title: "テスト通知", body: "スマホに通知が届いています！", tag: "test", url: "./" };
  const lines = [
    "今日はまだ記録がありません。1セットだけでもやってみよう！",
    "相棒が待っています。今日の1セット、いきましょう",
    "ちょっとだけ動こう。1セットで今日が記録されます",
    "今日の筋トレ、まだですよ。軽くでもOK！",
  ];
  return { title: "筋トレの時間です 💪", body: lines[Math.floor(now.getTime() / 864e5) % lines.length], tag: "remind", url: "./" };
}

export async function run({ fetchImpl = fetch, wp = webpush, env = process.env, now = new Date() } = {}) {
  const { GIST_ID, GIST_TOKEN, VAPID_PUBLIC, VAPID_PRIVATE } = env;
  const force = env.FORCE_TEST === "true";
  if (!GIST_ID || !GIST_TOKEN || !VAPID_PUBLIC || !VAPID_PRIVATE) {
    throw new Error("Secrets が足りません（GIST_ID / GIST_TOKEN / VAPID_PRIVATE を登録してください）");
  }
  wp.setVapidDetails(env.VAPID_SUBJECT || "mailto:noreply@example.com", VAPID_PUBLIC, VAPID_PRIVATE);
  const H = { Authorization: `Bearer ${GIST_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  const r = await fetchImpl(`${API}/gists/${GIST_ID}`, { headers: H });
  if (!r.ok) throw new Error(`Gist を読めませんでした (${r.status})。GIST_ID と GIST_TOKEN を確認してください`);
  const g = await r.json();
  const read = async (name) => {
    const f = g.files && g.files[name];
    if (!f) return null;
    return f.truncated ? await (await fetchImpl(f.raw_url, { headers: H })).text() : f.content;
  };
  const subTxt = await read("push-subscription.json");
  if (!subTxt) { console.log("登録された端末がありません（アプリで「プッシュ通知を有効にする」を押してください）"); return { sent: false, reason: "no-sub" }; }
  const sub = JSON.parse(subTxt);
  if (!sub.sub || !sub.sub.endpoint) { console.log("端末の登録情報が空です"); return { sent: false, reason: "empty-sub" }; }
  const backup = JSON.parse((await read("workout-backup.json")) || "{}");
  const state = JSON.parse((await read("push-state.json")) || "{}");
  const d = decide({ backup, sub, state, now, force });
  console.log(`判断: ${d.send ? "送る" : "送らない"}（${d.reason}）`);
  if (!d.send) return { sent: false, reason: d.reason };
  try {
    await wp.sendNotification(sub.sub, JSON.stringify(makeMessage(force, now)));
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) {
      console.log("端末の登録が無効です。アプリで一度「解除」して、もう一度「有効にする」を押してください");
      return { sent: false, reason: "expired" };
    }
    throw e;
  }
  console.log("通知を送りました");
  if (!force) {
    await fetchImpl(`${API}/gists/${GIST_ID}`, {
      method: "PATCH", headers: { ...H, "Content-Type": "application/json" },
      body: JSON.stringify({ files: { "push-state.json": { content: JSON.stringify({ last: d.dayKey, sentAt: now.toISOString() }) } } }),
    });
  }
  return { sent: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((e) => { console.error(e.message); process.exit(1); });
}
