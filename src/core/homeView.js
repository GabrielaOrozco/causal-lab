(function (global) {
  "use strict";

  var CausalLab = global.CausalLab || (global.CausalLab = {});

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  CausalLab.renderHome = function (container) {
    var modulesHtml = CausalLab.MODULES.map(function (mod) {
      var isReady = mod.status === "ready";
      var badgeClass = isReady ? "badge-ready" : "badge-soon";
      var cardClass = isReady ? "module-card is-active" : "module-card is-upcoming";
      var topicsHtml = mod.topics
        .map(function (topic) {
          return '<span class="topic-pill">' + escapeHtml(topic) + "</span>";
        })
        .join("");

      var actionHtml = isReady
        ? '<a href="#' +
          escapeHtml(mod.route) +
          '" class="btn btn-primary">Abrir simulador →</a>'
        : '<button type="button" class="btn btn-ghost" disabled>Próximamente</button>';

      return (
        '<article class="' +
        cardClass +
        '">' +
        "<div>" +
        '<div class="module-card-top">' +
        '<span class="module-tag">' +
        escapeHtml(mod.number) +
        "</span>" +
        '<span class="badge ' +
        badgeClass +
        '">' +
        escapeHtml(mod.statusLabel) +
        "</span>" +
        "</div>" +
        "<h3>" +
        escapeHtml(mod.title) +
        "</h3>" +
        "<p>" +
        escapeHtml(mod.summary) +
        "</p>" +
        '<div class="module-topics">' +
        topicsHtml +
        "</div>" +
        "</div>" +
        '<div class="module-card-actions">' +
        actionHtml +
        "</div>" +
        "</article>"
      );
    }).join("");

    container.innerHTML =
      '<section class="hero">' +
      '<span class="hero-eyebrow">Simulaciones interactivas</span>' +
      "<h1>Aprende inferencia causal manipulando los supuestos</h1>" +
      "<p>" +
      "Este laboratorio te permite generar datos artificiales en tu navegador, romper deliberadamente " +
      "los supuestos de identificación y observar en tiempo real qué pasa con los estimadores. " +
      "Está inspirado en los temas de <em>Causal Inference: The Mixtape</em> de Scott Cunningham, " +
      "con explicaciones escritas desde cero." +
      "</p>" +
      "</section>" +
      '<section aria-labelledby="modules-title">' +
      '<div class="section-heading">' +
      '<h2 id="modules-title">Módulos del laboratorio</h2>' +
      "<p>Selecciona un módulo disponible para comenzar</p>" +
      "</div>" +
      '<div class="modules-grid">' +
      modulesHtml +
      "</div>" +
      "</section>";

    return null;
  };

  CausalLab.routes["/"] = CausalLab.renderHome;
})(window);
