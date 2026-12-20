// Runs before first paint: applies stored theme and language to <html>.
// Keys must match web/src/prefs.ts.
(function () {
  try {
    var t = localStorage.getItem("mt.theme");
    if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
    var l = localStorage.getItem("mt.lang");
    if (l === "de" || l === "en" || l === "fr") document.documentElement.lang = l;
  } catch (e) {}
})();
