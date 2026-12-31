// المفتاح يُقرأ من متغير البيئة GEMINI_API_KEY. لا تكتبه هنا.
const SYSTEM = "أنت معلّم صبور للطلاب. تساعد في الدروس الدراسية فقط وبمحتوى مناسب لكل الأعمار. اكتب بالعربي المبسّط بدون رموز تنسيق مثل # أو *.";
const hits = new Map(); // حد مبدئي: 10 طلبات بالدقيقة لكل زائر

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).end();
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0];
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (recent.length >= 10) return res.status(429).json({ error: "rate" });
  hits.set(ip, [...recent, now]);

  const { action, lesson, level, question, explanation } = req.body || {};
  const cut = (v, n) => String(v || "").slice(0, n);
  const about = `الدرس: «${cut(lesson, 300)}». المرحلة: ${cut(level, 20)}.`;
  let prompt;
  if (action === "explain") prompt = `${about}\nاشرح الدرس مع مثال ثم أهم النقاط.`;
  else if (action === "ask") prompt = `${about}\nالشرح السابق:\n${cut(explanation, 6000)}\n\nأجب باختصار عن سؤال الطالب: ${cut(question, 500)}`;
  else if (action === "quiz") prompt = `${about}\nالشرح:\n${cut(explanation, 6000)}\n\nأعطني 5 أسئلة اختيار من متعدد. أجب بـ JSON فقط: [{"q":"السؤال","options":["..","..","..",".."],"answer":0,"why":"سبب قصير"}] حيث answer رقم الخيار الصحيح من 0.`;
  else return res.status(400).json({ error: "bad" });

  try {
    const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
      }),
    });
    if (!r.ok) { console.error(r.status, await r.text()); return res.status(r.status === 429 ? 429 : 502).json({ error: "upstream" }); }
    const data = await r.json();
    const text = (data.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || "").join("");
    if (!text) throw new Error("empty");
    if (action !== "quiz") return res.status(200).json({ text });
    const quiz = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
    res.status(200).json({ quiz });
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: "upstream" });
  }
};
