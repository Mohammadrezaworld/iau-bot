// عکس کانالی که تلگرام از لینکش نمی‌تونه بگیره («failed to get HTTP URL content»): ورکر خودش دانلود و آپلود می‌کنه
const W = new URL("..", import.meta.url).href;
const { sendPhotos } = await import(W + "src/channels.js");
let fails = 0; const ok = (n, c) => { console.log((c ? "PASS " : "FAIL ") + n); if (!c) fails++; };
const env = { TELEGRAM_BOT_TOKEN: "1:T" };
let calls = [];
let urlFails = true;
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (!u.includes("api.telegram.org")) { calls.push({ img: u }); return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } }); }
  const m = u.split("/").pop();
  const multipart = o.body instanceof FormData;
  calls.push({ m, multipart, body: o.body });
  if (!multipart && urlFails) return Response.json({ ok: false, error_code: 400, description: "Bad Request: failed to get HTTP URL content" }, { status: 400 });
  return Response.json({ ok: true, result: m === "sendMediaGroup" ? [{ message_id: 77 }] : { message_id: 55 } });
};
const one = [{ image_url: "https://cdn4.telesco.pe/file/a.jpg" }];
let id = await sendPhotos(env, 5, "بولتن", one, "کپشن");
ok("single photo falls back to upload", id === 55 && calls.some((c) => c.m === "sendPhoto" && c.multipart));
const f = calls.find((c) => c.multipart).body;
ok("upload keeps caption and chat", f.get("caption") === "کپشن" && f.get("chat_id") === "5" && f.get("photo") instanceof Blob);
calls = [];
id = await sendPhotos(env, 5, "بولتن", [one[0], { image_url: "https://cdn4.telesco.pe/file/b.jpg" }]);
const g = calls.find((c) => c.multipart);
ok("album falls back with attach://", id === 77 && g && JSON.parse(g.body.get("media"))[1].media === "attach://p1" && g.body.get("p1") instanceof Blob);
// URL works: no download
calls = []; urlFails = false;
id = await sendPhotos(env, 5, "بولتن", one);
ok("url ok = no download", id === 55 && !calls.some((c) => c.img));
// other refusal (chat not found) is not retried
urlFails = true; calls = [];
globalThis.fetch = async () => Response.json({ ok: false, error_code: 400, description: "Bad Request: chat not found" }, { status: 400 });
let threw = null; try { await sendPhotos(env, 5, "x", one); } catch (e) { threw = e; }
ok("other refusal still thrown as refused", threw && threw.refused && /chat not found/.test(threw.message));
if (fails) { console.log("FAILED", fails); process.exit(1); } else console.log("ALL PASSED");
