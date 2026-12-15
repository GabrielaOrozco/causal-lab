(function (global) {
  "use strict";

  var CausalLab = global.CausalLab || (global.CausalLab = {});
  var currentCleanup = null;

  function parseHashRoute() {
    var raw = global.location.hash || "#/";
    var cleaned = raw.replace(/^#/, "");
    if (!cleaned || cleaned === "") {
      cleaned = "/";
    }
    var qIndex = cleaned.indexOf("?");
    var path = qIndex >= 0 ? cleaned.slice(0, qIndex) : cleaned;
    var query = qIndex >= 0 ? cleaned.slice(qIndex + 1) : "";
    if (path.charAt(0) !== "/") {
      path = "/" + path;
    }
    return { path: path, query: query };
  }

  function updateActiveNav(path) {
    var links = document.querySelectorAll(".nav-link[data-route]");
    for (var i = 0; i < links.length; i++) {
      var link = links[i];
      if (link.getAttribute("data-route") === path) {
        link.classList.add("is-active");
        link.setAttribute("aria-current", "page");
      } else {
        link.classList.remove("is-active");
        link.removeAttribute("aria-current");
      }
    }
  }

  function renderCurrentRoute() {
    var root = document.getElementById("app-root");
    if (!root) return;

    if (typeof currentCleanup === "function") {
      currentCleanup();
      currentCleanup = null;
    }

    var parsed = parseHashRoute();
    var renderer = CausalLab.routes[parsed.path] || CausalLab.routes["/"];
    var activePath = CausalLab.routes[parsed.path] ? parsed.path : "/";

    updateActiveNav(activePath);
    currentCleanup = renderer(root, parsed.query) || null;
  }

  document.addEventListener("DOMContentLoaded", function () {
    global.addEventListener("hashchange", renderCurrentRoute);
    renderCurrentRoute();
  });
})(window);
