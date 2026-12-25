// Static demo: answers the app's own requests in the browser, so app.js runs unchanged without the Python server.
(() => {
  const real = window.fetch.bind(window), wait = ms => new Promise(r => setTimeout(r, ms));
  const example = real("example.json").then(r => { if (!r.ok) throw new Error("Could not load the example"); return r.json(); });
  example.catch(() => {});
  const json = data => new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
  const pad = (n, w = 2) => String(n).padStart(w, "0");
  const ts = s => { const ms = Math.round(s * 1000); return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`; };
  const toSrt = b => b.shots.filter(s => s.voiceover.trim()).map((s, i) =>
    `${i + 1}\n${ts(s.start_seconds)} --> ${ts(s.start_seconds + s.duration_seconds)}\n${s.voiceover.trim()}\n`).join("\n");
  const toPrompts = b => [`# ${b.script.title}`, "", `${b.total_seconds.toFixed(0)}s · ${b.brief.platform} · ${b.shots.length} shots`, "",
    ...b.shots.flatMap(s => [`## Shot ${s.number} · ${s.start_seconds.toFixed(1)}s · ${s.duration_seconds.toFixed(1)}s`,
      `*${s.shot_type.replace(/_/g, " ")}, ${s.camera_move.replace(/_/g, " ")}*`, "", s.ai_video_prompt, ""])].join("\n");

  function replay(b, signal) {
    const enc = new TextEncoder();
    return new Response(new ReadableStream({
      async start(c) {
        const send = ev => c.enqueue(enc.encode(`data: ${JSON.stringify(ev)}\n\n`));
        for (const stage of ["concept", "script", "storyboard", "review"]) {
          send({ type: "stage", stage, status: "started" });
          await wait(500);
          if (signal?.aborted) return c.error(new DOMException("Cancelled", "AbortError"));
          send({ type: "stage", stage, status: "done", data: stage === "concept" ? b.concept : null });
        }
        send({ type: "result", storyboard: b });
        c.close();
      }
    }));
  }

  window.fetch = async (url, options = {}) => {
    if (url === "/api/status") return json({ live: false });
    if (url === "/api/demo") return replay(structuredClone(await example), options.signal);
    if (url === "/api/export/srt") return new Response(toSrt(JSON.parse(options.body)));
    if (url === "/api/export/prompts") return new Response(toPrompts(JSON.parse(options.body)));
    return real(url, options);
  };

  example.then(b => {
    const form = document.querySelector("#brief-form");
    for (const [k, v] of Object.entries(b.brief)) if (form.elements[k]) form.elements[k].type === "checkbox" ? form.elements[k].checked = v : form.elements[k].value = v;
    if (!localStorage.getItem("storyboard-studio:last")) document.querySelector("#demo").click();
  }).catch(() => {});
})();
