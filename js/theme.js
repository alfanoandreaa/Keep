(function () {
  var key = "keep-theme";
  var root = document.documentElement;
  var mq = window.matchMedia("(prefers-color-scheme: dark)");
  var colors = { light: "#f2f2f7", dark: "#000000" };

  function stored() {
    try {
      var v = localStorage.getItem(key);
      return v === "light" || v === "dark" ? v : "auto";
    } catch (e) {
      return "auto";
    }
  }

  function apply(mode) {
    var dark = mode === "dark" || (mode === "auto" && mq.matches);
    var name = dark ? "dark" : "light";
    root.setAttribute("data-theme", name);
    root.setAttribute("data-theme-mode", mode);
    root.style.colorScheme = name;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", colors[name]);
  }

  try {
    var refract = window.CSS && CSS.supports && CSS.supports("backdrop-filter", "url(#glass) blur(1px)") && !!navigator.userAgentData;
    if (refract) root.classList.add("refract");
  } catch (e) {}

  apply(stored());
  if (mq.addEventListener) mq.addEventListener("change", function () { apply(stored()); });

  window.keep_theme = {
    get: stored,
    set: function (mode) {
      try {
        if (mode === "auto") localStorage.removeItem(key);
        else localStorage.setItem(key, mode);
      } catch (e) {}
      apply(mode);
    }
  };
})();
