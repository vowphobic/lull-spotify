// Lull on Spotify: if the Update button inside Spotify downloaded a newer Lull (src/update.ts), run
// that one. Otherwise do nothing, and /lull/lull.js (loaded right after this) runs as installed.
// lull.js only runs once (window.__lull_running), so whichever starts first wins. A downloaded
// version that throws while starting, or doesn't get going twice in a row, is thrown away and the
// installed one comes back.
(function () {
  var K = 'lull.sp.swap';
  var drop = function () { try { localStorage.removeItem(K); localStorage.removeItem(K + '.js'); localStorage.removeItem(K + '.css'); } catch (e) { /* ignore */ } };
  var meta, link, style;
  try {
    meta = JSON.parse(localStorage.getItem(K) || 'null');
    if (!meta) return;
    var inst = (window.__lull_local && window.__lull_local.install) || null;
    var level = (window.__lull_local && window.__lull_local.applyLevel) || 0;
    if (!inst || meta.from !== inst.sha || meta.sha === inst.sha || (meta.level || 0) > level || (meta.tries || 0) >= 2) { drop(); return; }
    var js = localStorage.getItem(K + '.js'), css = localStorage.getItem(K + '.css');
    if (!js || css == null) { drop(); return; }
    meta.tries = (meta.tries || 0) + 1;
    localStorage.setItem(K, JSON.stringify(meta));
    link = document.querySelector('link[href="/lull/lull.css"]');
    style = document.createElement('style');
    style.id = 'lull-swap-css';
    style.textContent = css;
    if (link) link.replaceWith(style); else document.head.appendChild(style);
    window.__lull_swapped = meta.sha;
    (0, eval)(js);
  } catch (e) {
    console.error('[lull] the downloaded update did not start; using the installed version', e);
    drop(); // next start uses the installed version
    if (!window.__lull_running) {
      window.__lull_swapped = undefined;
      if (style && link) style.replaceWith(link);
    }
  }
})();
