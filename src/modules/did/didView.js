(function (global) {
  "use strict";

  var CausalLab = global.CausalLab || (global.CausalLab = {});

  var DEFAULT_PARAMS = {
    effect: 5,
    levelDiff: 4,
    trendDiff: 0,
    noise: 1.5,
    unitsPerGroup: 30,
    seed: 2025,
  };

  var PRESETS = [
    {
      id: "parallel",
      label: "Tend. paralelas",
      params: { effect: 5, levelDiff: 4, trendDiff: 0, noise: 1.5, unitsPerGroup: 30 },
    },
    {
      id: "noiseless",
      label: "Sin ruido",
      params: { effect: 5, levelDiff: 4, trendDiff: 0, noise: 0, unitsPerGroup: 30 },
    },
    {
      id: "non-parallel",
      label: "Tend. distintas",
      params: { effect: 5, levelDiff: 4, trendDiff: 1.2, noise: 1.0, unitsPerGroup: 30 },
    },
    {
      id: "placebo",
      label: "Efecto nulo",
      params: { effect: 0, levelDiff: 6, trendDiff: 0, noise: 1.5, unitsPerGroup: 40 },
    },
  ];

  function clamp(val, min, max, fallback) {
    var n = Number(val);
    if (!isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function parseQueryToParams(queryStr) {
    var params = Object.assign({}, DEFAULT_PARAMS);
    if (!queryStr) return params;
    var pairs = queryStr.split("&");
    var map = {};
    for (var i = 0; i < pairs.length; i++) {
      var kv = pairs[i].split("=");
      if (kv.length === 2) {
        map[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1]);
      }
    }
    if (map.effect !== undefined) params.effect = clamp(map.effect, -10, 10, DEFAULT_PARAMS.effect);
    if (map.level !== undefined) params.levelDiff = clamp(map.level, -10, 10, DEFAULT_PARAMS.levelDiff);
    if (map.trend !== undefined) params.trendDiff = clamp(map.trend, -2, 2, DEFAULT_PARAMS.trendDiff);
    if (map.noise !== undefined) params.noise = clamp(map.noise, 0, 6, DEFAULT_PARAMS.noise);
    if (map.n !== undefined) params.unitsPerGroup = Math.round(clamp(map.n, 5, 100, DEFAULT_PARAMS.unitsPerGroup));
    if (map.seed !== undefined) params.seed = Math.max(1, Math.round(clamp(map.seed, 1, 999999, DEFAULT_PARAMS.seed)));
    return params;
  }

  function buildShareHash(params) {
    return (
      "#/did?effect=" +
      encodeURIComponent(params.effect) +
      "&level=" +
      encodeURIComponent(params.levelDiff) +
      "&trend=" +
      encodeURIComponent(params.trendDiff) +
      "&noise=" +
      encodeURIComponent(params.noise) +
      "&n=" +
      encodeURIComponent(params.unitsPerGroup) +
      "&seed=" +
      encodeURIComponent(params.seed)
    );
  }

  function fmt(num, digits) {
    if (num === null || num === undefined || !isFinite(num)) return "—";
    var d = typeof digits === "number" ? digits : 3;
    return Number(num).toFixed(d);
  }

  function fmtSigned(num, digits) {
    if (num === null || num === undefined || !isFinite(num)) return "—";
    var d = typeof digits === "number" ? digits : 3;
    var val = Number(num);
    var prefix = val > 0 ? "+" : "";
    return prefix + val.toFixed(d);
  }

  function fmtPValue(p) {
    if (p === null || p === undefined || !isFinite(p)) return "—";
    if (p < 0.001) return "< 0.001";
    return p.toFixed(3);
  }

  /**
   * Plugin de Chart.js para:
   * - Sombrear la etapa post-tratamiento y trazar la línea vertical en t = 0
   * - Sombrear el área de sesgo entre ambos contrafactuales (t >= -1) con etiqueta "Sesgo"
   * - Dibujar un corchete/flecha vertical en t = 4 mostrando el efecto verdadero
   */
  var treatmentLinePlugin = {
    id: "treatmentLine",
    beforeDatasetsDraw: function (chart, _args, pluginOptions) {
      if (!pluginOptions || !pluginOptions.enabled) return;
      var xScale = chart.scales.x;
      var yScale = chart.scales.y;
      if (!xScale || !yScale) return;

      var preIdx = pluginOptions.preIndex;
      var postIdx = pluginOptions.postIndex;
      var xPre = xScale.getPixelForValue(preIdx);
      var xPost = xScale.getPixelForValue(postIdx);
      var xMid = (xPre + xPost) / 2;

      var ctx = chart.ctx;
      ctx.save();

      // Sombreado suave para la etapa post-tratamiento
      ctx.fillStyle = "rgba(29, 78, 216, 0.035)";
      ctx.fillRect(xMid, yScale.top, xScale.right - xMid, yScale.bottom - yScale.top);

      // Área sombreada del sesgo entre contrafactual verdadero y DiD (índices 4..9)
      var series = pluginOptions.series || [];
      if (series.length >= 10) {
        var maxGapPx = 0;
        for (var idx = postIdx; idx < series.length; idx++) {
          var yT = yScale.getPixelForValue(series[idx].trueCounterfactualMean);
          var yD = yScale.getPixelForValue(series[idx].didCounterfactualMean);
          maxGapPx = Math.max(maxGapPx, Math.abs(yT - yD));
        }

        if (maxGapPx > 1.5) {
          ctx.beginPath();
          for (var i = preIdx; i < series.length; i++) {
            var px = xScale.getPixelForValue(i);
            var pyTrue = yScale.getPixelForValue(series[i].trueCounterfactualMean);
            if (i === preIdx) ctx.moveTo(px, pyTrue);
            else ctx.lineTo(px, pyTrue);
          }
          for (var j = series.length - 1; j >= preIdx; j--) {
            var pxBack = xScale.getPixelForValue(j);
            var pyDid = yScale.getPixelForValue(series[j].didCounterfactualMean);
            ctx.lineTo(pxBack, pyDid);
          }
          ctx.closePath();
          ctx.fillStyle = "rgba(217, 119, 6, 0.22)";
          ctx.fill();

          if (maxGapPx >= 10) {
            var labelIdx = 7; // t = 2
            var xLbl = (xScale.getPixelForValue(labelIdx) + xScale.getPixelForValue(labelIdx + 1)) / 2;
            var yLblTrue =
              (yScale.getPixelForValue(series[labelIdx].trueCounterfactualMean) +
                yScale.getPixelForValue(series[labelIdx + 1].trueCounterfactualMean)) /
              2;
            var yLblDid =
              (yScale.getPixelForValue(series[labelIdx].didCounterfactualMean) +
                yScale.getPixelForValue(series[labelIdx + 1].didCounterfactualMean)) /
              2;
            var yLblMid = (yLblTrue + yLblDid) / 2;

            ctx.fillStyle = "#92400e";
            ctx.font = '700 11px "Inter", sans-serif';
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("Sesgo", xLbl, yLblMid);
          }
        }
      }

      // Línea vertical de corte
      ctx.beginPath();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = "#6b7280";
      ctx.lineWidth = 1.5;
      ctx.moveTo(xMid, yScale.top);
      ctx.lineTo(xMid, yScale.bottom);
      ctx.stroke();

      // Etiqueta inicio del tratamiento
      ctx.setLineDash([]);
      ctx.fillStyle = "#374151";
      ctx.font = '600 11px "Inter", sans-serif';
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillText("Inicio (t = 0)", xMid + 6, yScale.top + 14);
      ctx.restore();
    },
    afterDatasetsDraw: function (chart, _args, pluginOptions) {
      if (!pluginOptions || !pluginOptions.enabled) return;
      var series = pluginOptions.series || [];
      if (series.length < 10) return;

      var xScale = chart.scales.x;
      var yScale = chart.scales.y;
      var lastIdx = series.length - 1;
      var lastPt = series[lastIdx];
      var yTreated = yScale.getPixelForValue(lastPt.treatedMean);
      var yTrueCf = yScale.getPixelForValue(lastPt.trueCounterfactualMean);
      var diffPx = Math.abs(yTrueCf - yTreated);
      if (diffPx < 6) return;

      var xLast = xScale.getPixelForValue(lastIdx);
      var xBr = xLast + 11;
      var topY = Math.min(yTreated, yTrueCf);
      var botY = Math.max(yTreated, yTrueCf);
      var midY = (topY + botY) / 2;

      var ctx = chart.ctx;
      ctx.save();
      ctx.strokeStyle = "#0284c7";
      ctx.fillStyle = "#0369a1";
      ctx.lineWidth = 1.8;

      // Corchete / flecha vertical del efecto verdadero en t = 4
      ctx.beginPath();
      ctx.moveTo(xLast + 4, topY);
      ctx.lineTo(xBr, topY);
      ctx.lineTo(xBr, botY);
      ctx.lineTo(xLast + 4, botY);
      ctx.stroke();

      // Puntas de flecha sutiles
      if (diffPx >= 14) {
        ctx.beginPath();
        ctx.moveTo(xBr - 3, topY + 4);
        ctx.lineTo(xBr, topY);
        ctx.lineTo(xBr + 3, topY + 4);
        ctx.moveTo(xBr - 3, botY - 4);
        ctx.lineTo(xBr, botY);
        ctx.lineTo(xBr + 3, botY - 4);
        ctx.stroke();
      }

      ctx.font = '700 11px "Inter", sans-serif';
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText("Efecto real", xBr + 5, midY);
      ctx.restore();
    },
  };

  /**
   * Plugin de Chart.js para dibujar barras de error (IC 95%) y línea base y = 0
   * en el gráfico del Event Study.
   */
  var eventStudyOverlayPlugin = {
    id: "eventStudyOverlay",
    beforeDatasetsDraw: function (chart, _args, pluginOptions) {
      if (!pluginOptions || !pluginOptions.enabled) return;
      var xScale = chart.scales.x;
      var yScale = chart.scales.y;
      if (!xScale || !yScale) return;

      var ctx = chart.ctx;
      ctx.save();

      // Línea horizontal y = 0
      var yZero = yScale.getPixelForValue(0);
      if (yZero >= yScale.top && yZero <= yScale.bottom) {
        ctx.beginPath();
        ctx.strokeStyle = "#9ca3af";
        ctx.lineWidth = 1.25;
        ctx.moveTo(xScale.left, yZero);
        ctx.lineTo(xScale.right, yZero);
        ctx.stroke();
      }

      // Línea vertical entre t = -1 y t = 0
      var xPre = xScale.getPixelForValue(4);
      var xPost = xScale.getPixelForValue(5);
      var xMid = (xPre + xPost) / 2;
      ctx.beginPath();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = "#6b7280";
      ctx.lineWidth = 1.3;
      ctx.moveTo(xMid, yScale.top);
      ctx.lineTo(xMid, yScale.bottom);
      ctx.stroke();

      // Línea de referencia del efecto verdadero en post-periodos
      if (typeof pluginOptions.trueEffect === "number") {
        var yTrue = yScale.getPixelForValue(pluginOptions.trueEffect);
        if (yTrue >= yScale.top && yTrue <= yScale.bottom) {
          ctx.beginPath();
          ctx.setLineDash([4, 4]);
          ctx.strokeStyle = "#0f766e";
          ctx.lineWidth = 1.4;
          ctx.moveTo(xMid, yTrue);
          ctx.lineTo(xScale.right, yTrue);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = "#0f766e";
          ctx.font = '600 11px "Inter", sans-serif';
          ctx.textAlign = "right";
          ctx.fillText(
            "Efecto real = " + pluginOptions.trueEffect.toFixed(1),
            xScale.right - 6,
            yTrue - 6
          );
        }
      }

      ctx.restore();
    },
    afterDatasetsDraw: function (chart, _args, pluginOptions) {
      if (!pluginOptions || !pluginOptions.enabled) return;
      var points = pluginOptions.points || [];
      var xScale = chart.scales.x;
      var yScale = chart.scales.y;
      var ctx = chart.ctx;

      ctx.save();
      ctx.strokeStyle = "#1d4ed8";
      ctx.lineWidth = 2;

      for (var i = 0; i < points.length; i++) {
        var pt = points[i];
        if (pt.isReference) continue;
        var x = xScale.getPixelForValue(i);
        var yLow = yScale.getPixelForValue(pt.ciLow);
        var yHigh = yScale.getPixelForValue(pt.ciHigh);

        ctx.beginPath();
        ctx.moveTo(x, yLow);
        ctx.lineTo(x, yHigh);
        // Remates horizontales del intervalo de confianza
        ctx.moveTo(x - 5, yLow);
        ctx.lineTo(x + 5, yLow);
        ctx.moveTo(x - 5, yHigh);
        ctx.lineTo(x + 5, yHigh);
        ctx.stroke();
      }
      ctx.restore();
    },
  };

  CausalLab.renderDiD = function (container, queryStr) {
    var didMath = CausalLab.didMath;
    var state = parseQueryToParams(queryStr);
    var meansChart = null;
    var esChart = null;
    var toastTimer = null;

    document.body.classList.add("has-mobile-bar");

    container.innerHTML =
      '<div class="module-header">' +
      '<a href="#/" class="breadcrumb">← Volver a módulos</a>' +
      "<h1>Diferencias en diferencias (DiD)</h1>" +
      '<p class="module-lead">' +
      "Panel simulado (t = −5 a 4) con tratamiento en t = 0. Ajusta los controles para ver cuándo el DiD acierta o se sesga." +
      "</p>" +
      "</div>" +
      '<div class="did-workspace">' +
      /* Panel izquierdo de controles */
      '<aside class="controls-panel" aria-label="Controles de simulación">' +
      '<h2 class="panel-title">Escenarios rápidos</h2>' +
      '<div class="presets-grid" id="did-presets"></div>' +
      '<h2 class="panel-title">Parámetros</h2>' +
      '<div class="control-group">' +
      '<div class="control-label-row">' +
      '<label for="ctrl-effect">Efecto verdadero (τ)</label>' +
      '<span class="control-value" id="val-effect"></span>' +
      "</div>" +
      '<input id="ctrl-effect" type="range" min="-10" max="10" step="0.5">' +
      '<p class="control-hint">Impacto real en tratados desde t = 0.</p>' +
      "</div>" +
      '<div class="control-group">' +
      '<div class="control-label-row">' +
      '<label for="ctrl-level">Diferencia de nivel</label>' +
      '<span class="control-value" id="val-level"></span>' +
      "</div>" +
      '<input id="ctrl-level" type="range" min="-10" max="10" step="0.5">' +
      '<p class="control-hint">Brecha inicial entre grupos.</p>' +
      "</div>" +
      '<div class="control-group">' +
      '<div class="control-label-row">' +
      '<label for="ctrl-trend">Diferencia de tendencias</label>' +
      '<span class="control-value" id="val-trend"></span>' +
      "</div>" +
      '<input id="ctrl-trend" type="range" min="-2" max="2" step="0.1">' +
      '<p class="control-hint">Si ≠ 0, rompe tendencias paralelas.</p>' +
      "</div>" +
      '<div class="control-group">' +
      '<div class="control-label-row">' +
      '<label for="ctrl-noise">Ruido (σ)</label>' +
      '<span class="control-value" id="val-noise"></span>' +
      "</div>" +
      '<input id="ctrl-noise" type="range" min="0" max="6" step="0.2">' +
      '<p class="control-hint">Dispersión del error individual.</p>' +
      "</div>" +
      '<div class="control-group">' +
      '<div class="control-label-row">' +
      '<label for="ctrl-units">Unidades / grupo (N)</label>' +
      '<span class="control-value" id="val-units"></span>' +
      "</div>" +
      '<input id="ctrl-units" type="range" min="5" max="100" step="1">' +
      '<p class="control-hint">Total del panel = 2N.</p>' +
      "</div>" +
      '<div class="seed-box">' +
      '<div class="control-label-row">' +
      '<label for="ctrl-seed">Semilla</label>' +
      "</div>" +
      '<div class="seed-row">' +
      '<input id="ctrl-seed" class="seed-input" type="number" min="1" max="999999" step="1">' +
      "</div>" +
      '<div class="seed-actions">' +
      '<button type="button" id="btn-new-sample" class="btn btn-primary btn-sm">Nueva muestra</button>' +
      '<button type="button" id="btn-copy-link" class="btn btn-secondary btn-sm">Copiar enlace</button>' +
      "</div>" +
      "</div>" +
      '<div class="dgp-formula" aria-label="Fórmula generadora de datos">' +
      "Y<sub>it</sub> = nivel<sub>g</sub> + tendencia<sub>g</sub>·t + τ·(Tratado<sub>i</sub>×Después<sub>t</sub>) + ε<sub>it</sub>" +
      "</div>" +
      "</aside>" +
      /* Columna derecha de resultados */
      '<div class="outputs-column">' +
      '<div id="did-insight" class="insight-banner" role="status"></div>' +
      '<div id="did-kpi-grid" class="kpi-grid" aria-label="Resultados principales"></div>' +
      '<details class="guide-details">' +
      "<summary>Cómo funciona este método</summary>" +
      '<div class="guide-content">' +
      "<div>" +
      "<h4>1. La doble diferencia</h4>" +
      "<p>Comparar solo antes y después confunde el efecto con la tendencia temporal; comparar grupos solo después confunde el efecto con brechas previas. DiD resta ambas diferencias.</p>" +
      "</div>" +
      "<div>" +
      "<h4>2. Tendencias paralelas</h4>" +
      "<p>Sin tratamiento, el grupo tratado debería seguir la misma pendiente que el control. Si sus tendencias difieren, el DiD se sesga.</p>" +
      "</div>" +
      "<div>" +
      "<h4>3. Event study</h4>" +
      "<p>Con t = −1 fijo en 0, los coeficientes previos (t ≤ −2) deberían rondar cero. Si se desvían, las tendencias no son paralelas.</p>" +
      "</div>" +
      "</div>" +
      "</details>" +
      /* Salida 1: Gráfica de promedios */
      '<section class="card">' +
      '<div class="card-header">' +
      "<div>" +
      '<h2 class="card-title">1. Evolución de promedios por grupo y periodo</h2>' +
      '<p class="card-subtitle">Tonos azules para el grupo tratado y sus dos contrafactuales; naranja para el grupo control.</p>' +
      "</div>" +
      "</div>" +
      '<div class="chart-wrap" id="means-chart-wrap">' +
      '<canvas id="did-means-chart" aria-label="Gráfica de promedios por grupo y periodo"></canvas>' +
      "</div>" +
      '<div id="did-counterfactual-note" class="chart-note"></div>' +
      "</section>" +
      /* Salidas 2 y 3 en dos columnas */
      '<div class="two-col-grid">' +
      '<section class="card">' +
      '<div class="card-header">' +
      "<div>" +
      '<h2 class="card-title">2. Tabla 2×2 paso a paso</h2>' +
      '<p class="card-subtitle">Promedios antes (t &lt; 0) y después (t ≥ 0).</p>' +
      "</div>" +
      "</div>" +
      '<div id="did-table-2x2"></div>' +
      "</section>" +
      '<section class="card">' +
      '<div class="card-header">' +
      "<div>" +
      '<h2 class="card-title">3. Comparación de estimadores</h2>' +
      '<p class="card-subtitle">Sesgo respecto al efecto verdadero (τ).</p>' +
      "</div>" +
      "</div>" +
      '<div id="did-estimators"></div>' +
      "</section>" +
      "</div>" +
      /* Salida 4: Regresión 2x2 */
      '<section class="card">' +
      '<div class="card-header">' +
      "<div>" +
      '<h2 class="card-title">4. Regresión MCO con errores agrupados</h2>' +
      '<p class="card-subtitle">Y<sub>it</sub> = b₀ + b₁·Tratado<sub>i</sub> + b₂·Después<sub>t</sub> + b₃·(Tratado<sub>i</sub> × Después<sub>t</sub>) + u<sub>it</sub></p>' +
      "</div>" +
      '<span class="match-badge" id="did-b3-match"></span>' +
      "</div>" +
      '<div id="did-regression-table"></div>' +
      "</section>" +
      /* Salida 5: Event Study */
      '<section class="card">' +
      '<div class="card-header">' +
      "<div>" +
      '<h2 class="card-title">5. Event study con efectos fijos</h2>' +
      '<p class="card-subtitle">Referencia t = −1 fija en 0 · IC 95% con errores agrupados por unidad (CR1).</p>' +
      "</div>" +
      "</div>" +
      '<div class="chart-wrap" id="es-chart-wrap">' +
      '<canvas id="did-es-chart" aria-label="Gráfica de Event Study con intervalos de confianza"></canvas>' +
      "</div>" +
      '<details class="guide-details" style="margin-top:1rem;">' +
      "<summary>Ver tabla numérica del Event study</summary>" +
      '<div id="did-es-table" style="margin-top:0.85rem;"></div>' +
      "</details>" +
      "</section>" +
      /* Recuadro de referencia al libro */
      '<aside class="book-ref-card" aria-label="Referencia bibliográfica del módulo">' +
      '<div class="book-ref-text">' +
      "<h2>Basado en el libro</h2>" +
      "<p>" +
      'Basado en el <strong>capítulo 9, "Difference-in-Differences"</strong>, de ' +
      "<em>Causal Inference: The Mixtape</em> de Scott Cunningham (versión en línea actualizada)." +
      "</p>" +
      "</div>" +
      '<a href="https://mixtape.scunning.com/09-difference_in_differences" class="btn btn-secondary btn-sm" target="_blank" rel="noopener noreferrer">Leer el capítulo en línea ↗</a>' +
      "</aside>" +
      "</div>" +
      "</div>" +
      '<div id="did-mobile-bar" class="mobile-sticky-bar" aria-label="Resumen rápido en móvil"></div>' +
      '<div id="did-toast" class="toast" role="status" aria-live="polite"></div>';

    // Referencias a controles
    var ctrlEffect = document.getElementById("ctrl-effect");
    var ctrlLevel = document.getElementById("ctrl-level");
    var ctrlTrend = document.getElementById("ctrl-trend");
    var ctrlNoise = document.getElementById("ctrl-noise");
    var ctrlUnits = document.getElementById("ctrl-units");
    var ctrlSeed = document.getElementById("ctrl-seed");

    var valEffect = document.getElementById("val-effect");
    var valLevel = document.getElementById("val-level");
    var valTrend = document.getElementById("val-trend");
    var valNoise = document.getElementById("val-noise");
    var valUnits = document.getElementById("val-units");

    var presetsContainer = document.getElementById("did-presets");

    function renderPresets() {
      presetsContainer.innerHTML = PRESETS.map(function (preset) {
        var active =
          Number(state.effect) === preset.params.effect &&
          Number(state.levelDiff) === preset.params.levelDiff &&
          Number(state.trendDiff) === preset.params.trendDiff &&
          Number(state.noise) === preset.params.noise &&
          Number(state.unitsPerGroup) === preset.params.unitsPerGroup;
        return (
          '<button type="button" class="preset-btn' +
          (active ? " is-selected" : "") +
          '" data-preset="' +
          preset.id +
          '">' +
          preset.label +
          "</button>"
        );
      }).join("");
    }

    function syncInputsFromState() {
      ctrlEffect.value = state.effect;
      ctrlLevel.value = state.levelDiff;
      ctrlTrend.value = state.trendDiff;
      ctrlNoise.value = state.noise;
      ctrlUnits.value = state.unitsPerGroup;
      ctrlSeed.value = state.seed;

      valEffect.textContent = fmtSigned(state.effect, 1);
      valLevel.textContent = fmtSigned(state.levelDiff, 1);
      valTrend.textContent = fmtSigned(state.trendDiff, 1);
      valNoise.textContent = Number(state.noise).toFixed(1);
      valUnits.textContent = state.unitsPerGroup + " (2N = " + state.unitsPerGroup * 2 + ")";
      renderPresets();
    }

    function showToast(msg) {
      var toast = document.getElementById("did-toast");
      if (!toast) return;
      toast.textContent = msg;
      toast.classList.add("is-visible");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function () {
        toast.classList.remove("is-visible");
      }, 2200);
    }

    function biasLevelClass(absBias) {
      if (absBias < 0.25) return "ok";
      if (absBias < 1.0) return "warn";
      return "bad";
    }

    function renderKpis(res) {
      var grid = document.getElementById("did-kpi-grid");
      var bar = document.getElementById("did-mobile-bar");
      var bias = res.estimators.bias;
      var absBias = Math.abs(bias);
      var level = biasLevelClass(absBias);

      var biasSub =
        absBias < 1e-6
          ? "Sin sesgo"
          : bias > 0
          ? "Sobreestima el efecto"
          : "Subestima el efecto";

      if (grid) {
        grid.innerHTML =
          '<div class="kpi-card">' +
          '<span class="kpi-label">Efecto verdadero (τ)</span>' +
          '<span class="kpi-value">' + fmtSigned(res.estimators.trueEffect, 2) + "</span>" +
          '<span class="kpi-sub">Parámetro real del DGP</span>' +
          "</div>" +
          '<div class="kpi-card kpi-did">' +
          '<span class="kpi-label">Estimado DiD</span>' +
          '<span class="kpi-value">' + fmtSigned(res.estimators.did, 3) + "</span>" +
          '<span class="kpi-sub">Doble diferencia (b₃)</span>' +
          "</div>" +
          '<div class="kpi-card kpi-bias-' + level + '">' +
          '<span class="kpi-label">Sesgo (DiD − τ)</span>' +
          '<span class="kpi-value">' + fmtSigned(bias, 3) + "</span>" +
          '<span class="kpi-sub">' + biasSub + "</span>" +
          "</div>";
      }

      if (bar) {
        bar.innerHTML =
          '<div class="mobile-bar-item">' +
          '<span class="mobile-bar-label">DiD:</span>' +
          '<span class="mobile-bar-val">' + fmtSigned(res.estimators.did, 2) + "</span>" +
          "</div>" +
          '<div class="mobile-bar-item">' +
          '<span class="mobile-bar-label">Sesgo:</span>' +
          '<span class="mobile-bar-val bias-' + level + '">' + fmtSigned(bias, 2) + "</span>" +
          "</div>";
      }
    }

    function renderInsight(res) {
      var box = document.getElementById("did-insight");
      var trendDiff = res.params.trendDiff;
      var noise = res.params.noise;
      var biasDiD = res.estimators.did - res.estimators.trueEffect;

      if (Math.abs(trendDiff) < 1e-9 && noise === 0) {
        box.className = "insight-banner status-ok";
        box.innerHTML =
          '<span class="insight-icon" aria-hidden="true">✓</span>' +
          '<div class="insight-content">' +
          '<span class="insight-title">Identificación exacta (sin ruido y tendencias paralelas)</span>' +
          '<p class="insight-body">El DiD (' +
          fmt(res.estimators.did, 3) +
          ") coincide exactamente con el efecto verdadero (" +
          fmt(res.estimators.trueEffect, 3) +
          "), sin importar la diferencia de nivel (" +
          fmtSigned(res.params.levelDiff, 1) +
          ").</p>" +
          "</div>";
      } else if (Math.abs(trendDiff) >= 1e-9) {
        box.className = "insight-banner status-warn";
        box.innerHTML =
          '<span class="insight-icon" aria-hidden="true">!</span>' +
          '<div class="insight-content">' +
          '<span class="insight-title">Tendencias paralelas rotas (Δ tendencia = ' +
          fmtSigned(trendDiff, 1) +
          ")</span>" +
          '<p class="insight-body">Los grupos ya divergían antes del tratamiento: el DiD tiene un sesgo de ' +
          fmtSigned(biasDiD, 3) +
          " y los coeficientes previos en el Event study dejan de ser cero.</p>" +
          "</div>";
      } else {
        box.className = "insight-banner status-ok";
        box.innerHTML =
          '<span class="insight-icon" aria-hidden="true">✓</span>' +
          '<div class="insight-content">' +
          '<span class="insight-title">Tendencias paralelas válidas</span>' +
          '<p class="insight-body">El DiD elimina la diferencia de nivel (' +
          fmtSigned(res.params.levelDiff, 1) +
          "). La variación restante (" +
          fmtSigned(biasDiD, 3) +
          ") proviene solo del ruido (σ = " +
          fmt(noise, 1) +
          ").</p>" +
          "</div>";
      }
    }

    function renderTable2x2(res) {
      var t = res.table2x2;
      var el = document.getElementById("did-table-2x2");
      el.innerHTML =
        '<div class="table-scroll">' +
        '<table class="data-table data-table-compact">' +
        "<thead><tr>" +
        "<th>Grupo</th><th>Antes</th><th>Después</th><th>Cambio</th>" +
        "</tr></thead>" +
        "<tbody>" +
        "<tr>" +
        "<td>Tratado</td>" +
        '<td class="num">' + fmt(t.treatedPre, 2) + "</td>" +
        '<td class="num">' + fmt(t.treatedPost, 2) + "</td>" +
        '<td class="num">' + fmtSigned(t.treatedDiff, 2) + "</td>" +
        "</tr>" +
        "<tr>" +
        "<td>Control</td>" +
        '<td class="num">' + fmt(t.controlPre, 2) + "</td>" +
        '<td class="num">' + fmt(t.controlPost, 2) + "</td>" +
        '<td class="num">' + fmtSigned(t.controlDiff, 2) + "</td>" +
        "</tr>" +
        '<tr class="row-highlight">' +
        "<td>Tratado − Control</td>" +
        '<td class="num">' + fmtSigned(t.treatedPre - t.controlPre, 2) + "</td>" +
        '<td class="num">' + fmtSigned(t.treatedPost - t.controlPost, 2) + "</td>" +
        '<td class="num did-cell-highlight">DiD = ' + fmt(t.did, 3) + "</td>" +
        "</tr>" +
        "</tbody>" +
        "</table>" +
        "</div>" +
        '<div class="calc-steps">' +
        "DiD = (T<sub>desp</sub> − T<sub>ant</sub>) − (C<sub>desp</sub> − C<sub>ant</sub>)<br>" +
        "DiD = (" +
        fmt(t.treatedDiff, 3) +
        ") − (" +
        fmt(t.controlDiff, 3) +
        ") = <strong>" +
        fmt(t.did, 4) +
        "</strong>" +
        "</div>";
    }

    function renderEstimators(res) {
      var e = res.estimators;
      var items = [
        {
          name: "Efecto verdadero (τ)",
          val: e.trueEffect,
          bias: 0,
          note: "Parámetro poblacional configurado",
          cls: "is-true",
        },
        {
          name: "Estimador DiD",
          val: e.did,
          bias: e.did - e.trueEffect,
          note: "Doble diferencia (tabla 2×2 / b₃)",
          cls: "is-did",
        },
        {
          name: "Ingenuo 1: Antes − después (solo tratados)",
          val: e.naiveBeforeAfter,
          bias: e.naiveBeforeAfter - e.trueEffect,
          note: "Confunde efecto con la tendencia temporal",
          cls: "",
        },
        {
          name: "Ingenuo 2: Tratado − control (solo después)",
          val: e.naiveTreatedControlPost,
          bias: e.naiveTreatedControlPost - e.trueEffect,
          note: "Confunde efecto con nivel y tendencia previos",
          cls: "",
        },
      ];

      var el = document.getElementById("did-estimators");
      el.innerHTML =
        '<div class="estimators-list">' +
        items
          .map(function (it, idx) {
            var biasZero = Math.abs(it.bias) < 1e-9;
            var biasHtml =
              idx === 0
                ? '<span class="bias-tag bias-zero">Referencia</span>'
                : '<span class="bias-tag ' +
                  (biasZero ? "bias-zero" : "bias-nonzero") +
                  '">Sesgo: ' +
                  fmtSigned(it.bias, 3) +
                  "</span>";
            return (
              '<div class="est-item ' +
              it.cls +
              '">' +
              '<div class="est-top">' +
              '<span class="est-name">' +
              it.name +
              "</span>" +
              '<span class="est-val">' +
              fmt(it.val, 3) +
              "</span>" +
              "</div>" +
              '<div class="est-meta">' +
              "<span>" +
              it.note +
              "</span>" +
              biasHtml +
              "</div>" +
              "</div>"
            );
          })
          .join("") +
        "</div>";
    }

    function renderRegressionTable(res) {
      var reg = res.regression2x2;
      var b3 = reg.terms[3].estimate;
      var diffB3 = Math.abs(b3 - res.table2x2.did);
      var matchBadge = document.getElementById("did-b3-match");
      matchBadge.textContent = "b₃ ≡ DiD (|Δ| = " + diffB3.toExponential(1) + ")";

      var rowsHtml = reg.terms
        .map(function (term) {
          var rowCls = term.key === "b3" ? ' class="row-highlight"' : "";
          var ciText = "[" + fmt(term.ciLow, 3) + ", " + fmt(term.ciHigh, 3) + "]";
          return (
            "<tr" +
            rowCls +
            ">" +
            "<td>" +
            term.label +
            "</td>" +
            '<td class="num">' + fmt(term.estimate, 4) + "</td>" +
            '<td class="num">' + fmt(term.se, 4) + "</td>" +
            '<td class="num">' + fmt(term.tStat, 2) + "</td>" +
            '<td class="num">' + fmtPValue(term.pValue) + "</td>" +
            '<td class="num">' + ciText + "</td>" +
            "</tr>"
          );
        })
        .join("");

      var el = document.getElementById("did-regression-table");
      el.innerHTML =
        '<div class="table-scroll">' +
        '<table class="data-table">' +
        "<thead><tr>" +
        "<th>Coeficiente</th><th>Est.</th><th>EE</th><th>t</th><th>p-valor</th><th>IC 95%</th>" +
        "</tr></thead>" +
        "<tbody>" +
        rowsHtml +
        "</tbody>" +
        "</table>" +
        "</div>" +
        '<div class="reg-meta-row">' +
        "<span>Observaciones: " +
        reg.nObs +
        "</span>" +
        "<span>Clusters (unidades): " +
        reg.nClusters +
        "</span>" +
        "<span>gl (t): " +
        reg.df +
        "</span>" +
        "<span>Corrección: CR1</span>" +
        "</div>";
    }

    function renderEventStudyTable(res) {
      var el = document.getElementById("did-es-table");
      var rowsHtml = res.eventStudy
        .map(function (pt) {
          var rowCls = pt.isReference ? ' class="row-highlight"' : "";
          var ciText = pt.isReference
            ? "Ref. (0)"
            : "[" + fmt(pt.ciLow, 3) + ", " + fmt(pt.ciHigh, 3) + "]";
          return (
            "<tr" +
            rowCls +
            ">" +
            "<td>t = " +
            pt.period +
            (pt.isReference ? " (ref.)" : "") +
            "</td>" +
            '<td class="num">' + fmt(pt.estimate, 4) + "</td>" +
            '<td class="num">' + (pt.isReference ? "—" : fmt(pt.se, 4)) + "</td>" +
            '<td class="num">' + ciText + "</td>" +
            '<td class="num">' + (pt.isReference ? "—" : fmtPValue(pt.pValue)) + "</td>" +
            "</tr>"
          );
        })
        .join("");

      el.innerHTML =
        '<div class="table-scroll">' +
        '<table class="data-table">' +
        "<thead><tr>" +
        "<th>Periodo</th><th>Estimación (β<sub>k</sub>)</th><th>EE agrupado</th><th>IC 95%</th><th>p-valor</th>" +
        "</tr></thead>" +
        "<tbody>" +
        rowsHtml +
        "</tbody>" +
        "</table>" +
        "</div>";
    }

    function renderMeansChart(res) {
      var wrap = document.getElementById("means-chart-wrap");
      if (typeof global.Chart !== "function") {
        wrap.innerHTML =
          '<div class="chart-fallback">No se pudo cargar Chart.js desde el CDN. Revisa la conexión a internet; todas las tablas numéricas siguen operando con normalidad.</div>';
        return;
      }

      var labels = res.series.map(function (s) {
        return "t = " + s.period;
      });
      var treatedData = res.series.map(function (s) {
        return s.treatedMean;
      });
      var controlData = res.series.map(function (s) {
        return s.controlMean;
      });
      var didCfData = res.series.map(function (s) {
        return s.didCounterfactualMean;
      });
      var trueCfData = res.series.map(function (s) {
        return s.trueCounterfactualMean;
      });

      if (meansChart) {
        meansChart.data.labels = labels;
        meansChart.data.datasets[0].data = treatedData;
        meansChart.data.datasets[1].data = controlData;
        meansChart.data.datasets[2].data = didCfData;
        meansChart.data.datasets[3].data = trueCfData;
        meansChart.options.plugins.treatmentLine.series = res.series;
        meansChart.update("none");
        return;
      }

      var canvas = document.getElementById("did-means-chart");
      meansChart = new global.Chart(canvas.getContext("2d"), {
        type: "line",
        data: {
          labels: labels,
          datasets: [
            {
              label: "Grupo tratado",
              data: treatedData,
              borderColor: "#1d4ed8",
              backgroundColor: "#1d4ed8",
              borderWidth: 2.8,
              pointStyle: "circle",
              pointRadius: 4.5,
              pointHoverRadius: 6.5,
              tension: 0,
            },
            {
              label: "Grupo control",
              data: controlData,
              borderColor: "#c2410c",
              backgroundColor: "#c2410c",
              borderWidth: 2.6,
              pointStyle: "rect",
              pointRadius: 4.5,
              pointHoverRadius: 6.5,
              tension: 0,
            },
            {
              label: "Contrafactual que supone el DiD",
              data: didCfData,
              borderColor: "#4338ca",
              backgroundColor: "#ffffff",
              pointBorderColor: "#4338ca",
              pointBorderWidth: 2,
              borderWidth: 2.4,
              borderDash: [10, 5],
              pointStyle: "triangle",
              pointRadius: 5.5,
              pointHoverRadius: 7,
              spanGaps: false,
              tension: 0,
            },
            {
              label: "Contrafactual verdadero",
              data: trueCfData,
              borderColor: "#0284c7",
              backgroundColor: "#0284c7",
              borderWidth: 2.6,
              borderDash: [3, 4],
              pointStyle: "rectRot",
              pointRadius: 5,
              pointHoverRadius: 6.5,
              spanGaps: false,
              tension: 0,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          layout: {
            padding: { right: 78 },
          },
          interaction: {
            mode: "index",
            intersect: false,
          },
          plugins: {
            legend: {
              position: "top",
              labels: {
                usePointStyle: true,
                boxWidth: 10,
                font: { family: "Inter, sans-serif", size: 12 },
              },
            },
            tooltip: {
              callbacks: {
                label: function (ctx) {
                  if (ctx.parsed.y === null) return null;
                  return ctx.dataset.label + ": " + ctx.parsed.y.toFixed(3);
                },
              },
            },
            treatmentLine: {
              enabled: true,
              preIndex: 4,
              postIndex: 5,
              series: res.series,
            },
          },
          scales: {
            x: {
              grid: { display: false },
              title: {
                display: true,
                text: "Periodo relativo al tratamiento (t = 0)",
                font: { family: "Inter, sans-serif", size: 12 },
              },
            },
            y: {
              grid: { color: "rgba(0,0,0,0.06)" },
              title: {
                display: true,
                text: "Resultado promedio (Y)",
                font: { family: "Inter, sans-serif", size: 12 },
              },
            },
          },
        },
        plugins: [treatmentLinePlugin],
      });
    }

    function renderEventStudyChart(res) {
      var wrap = document.getElementById("es-chart-wrap");
      if (typeof global.Chart !== "function") {
        wrap.innerHTML =
          '<div class="chart-fallback">No se pudo cargar Chart.js desde el CDN. Usa la tabla numérica desplegable para inspeccionar los coeficientes del Event study.</div>';
        return;
      }

      var labels = res.eventStudy.map(function (pt) {
        return "t = " + pt.period;
      });
      var estimates = res.eventStudy.map(function (pt) {
        return pt.estimate;
      });

      var minY = 0;
      var maxY = 0;
      for (var i = 0; i < res.eventStudy.length; i++) {
        var p = res.eventStudy[i];
        minY = Math.min(minY, p.ciLow, p.estimate);
        maxY = Math.max(maxY, p.ciHigh, p.estimate);
      }
      minY = Math.min(minY, res.params.effect, -1);
      maxY = Math.max(maxY, res.params.effect, 1);
      var pad = Math.max(1, (maxY - minY) * 0.14);

      if (esChart) {
        esChart.data.labels = labels;
        esChart.data.datasets[0].data = estimates;
        esChart.options.scales.y.suggestedMin = minY - pad;
        esChart.options.scales.y.suggestedMax = maxY + pad;
        esChart.options.plugins.eventStudyOverlay.points = res.eventStudy;
        esChart.options.plugins.eventStudyOverlay.trueEffect = res.params.effect;
        esChart.update("none");
        return;
      }

      var canvas = document.getElementById("did-es-chart");
      esChart = new global.Chart(canvas.getContext("2d"), {
        type: "line",
        data: {
          labels: labels,
          datasets: [
            {
              label: "Efecto dinámico estimado (β_k)",
              data: estimates,
              borderColor: "#1d4ed8",
              backgroundColor: res.eventStudy.map(function (pt) {
                return pt.isReference ? "#ffffff" : "#1d4ed8";
              }),
              borderWidth: 2,
              showLine: false,
              pointRadius: res.eventStudy.map(function (pt) {
                return pt.isReference ? 6 : 5;
              }),
              pointBorderWidth: 2,
              pointBorderColor: "#1d4ed8",
              pointHoverRadius: 7,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: function (ctx) {
                  var pt = res.eventStudy[ctx.dataIndex];
                  if (pt.isReference) {
                    return "Periodo de referencia (fijo en 0)";
                  }
                  return [
                    "Estimación: " + pt.estimate.toFixed(3),
                    "EE agrupado: " + pt.se.toFixed(3),
                    "IC 95%: [" + pt.ciLow.toFixed(3) + ", " + pt.ciHigh.toFixed(3) + "]",
                  ];
                },
              },
            },
            eventStudyOverlay: {
              enabled: true,
              points: res.eventStudy,
              trueEffect: res.params.effect,
            },
          },
          scales: {
            x: {
              grid: { display: false },
              title: {
                display: true,
                text: "Periodo relativo al tratamiento (referencia t = −1)",
                font: { family: "Inter, sans-serif", size: 12 },
              },
            },
            y: {
              suggestedMin: minY - pad,
              suggestedMax: maxY + pad,
              grid: { color: "rgba(0,0,0,0.06)" },
              title: {
                display: true,
                text: "Coeficiente (IC 95%)",
                font: { family: "Inter, sans-serif", size: 12 },
              },
            },
          },
        },
        plugins: [eventStudyOverlayPlugin],
      });
    }

    function renderCounterfactualNote(res) {
      var noteEl = document.getElementById("did-counterfactual-note");
      if (!noteEl) return;
      var bias = res.estimators.bias;
      var absBias = Math.abs(bias);
      var overlapMsg =
        absBias < 1e-9 && Math.abs(res.params.trendDiff) < 1e-9 && res.params.noise === 0
          ? " Como hay tendencias paralelas y cero ruido, ambas líneas quedan exactamente encimadas."
          : "";

      noteEl.innerHTML =
        '<strong>Sesgo = DiD − efecto verdadero:</strong> ' +
        '<span class="chart-note-bias">' +
        fmtSigned(bias, 3) +
        "</span> (" +
        fmt(res.estimators.did, 3) +
        " − " +
        fmt(res.estimators.trueEffect, 3) +
        "). " +
        "La distancia promedio entre las dos líneas punteadas después del tratamiento " +
        "(<em>contrafactual verdadero − contrafactual que supone el DiD</em> en t ≥ 0) es justamente ese sesgo. " +
        "Si el sesgo es positivo, el DiD sobreestima el efecto; si es negativo, lo subestima." +
        overlapMsg;
    }

    function updateSimulation() {
      syncInputsFromState();
      var res = didMath.analyzeDiD(state);
      renderInsight(res);
      renderKpis(res);
      renderMeansChart(res);
      renderCounterfactualNote(res);
      renderTable2x2(res);
      renderEstimators(res);
      renderRegressionTable(res);
      renderEventStudyChart(res);
      renderEventStudyTable(res);
    }

    // Listeners de sliders
    ctrlEffect.addEventListener("input", function () {
      state.effect = Number(ctrlEffect.value);
      updateSimulation();
    });
    ctrlLevel.addEventListener("input", function () {
      state.levelDiff = Number(ctrlLevel.value);
      updateSimulation();
    });
    ctrlTrend.addEventListener("input", function () {
      state.trendDiff = Number(ctrlTrend.value);
      updateSimulation();
    });
    ctrlNoise.addEventListener("input", function () {
      state.noise = Number(ctrlNoise.value);
      updateSimulation();
    });
    ctrlUnits.addEventListener("input", function () {
      state.unitsPerGroup = Number(ctrlUnits.value);
      updateSimulation();
    });
    ctrlSeed.addEventListener("change", function () {
      var parsed = Math.round(Number(ctrlSeed.value));
      if (!isFinite(parsed) || parsed < 1) parsed = 1;
      if (parsed > 999999) parsed = 999999;
      state.seed = parsed;
      updateSimulation();
    });

    document.getElementById("btn-new-sample").addEventListener("click", function () {
      var nextSeed = Math.floor(1000 + Math.random() * 9000);
      if (nextSeed === state.seed) nextSeed += 1;
      state.seed = nextSeed;
      updateSimulation();
    });

    document.getElementById("btn-copy-link").addEventListener("click", function () {
      var targetHash = buildShareHash(state);
      if (global.history && global.history.replaceState) {
        global.history.replaceState(null, "", targetHash);
      } else {
        global.location.hash = targetHash;
      }
      var fullUrl = global.location.href;
      if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
        global.navigator.clipboard
          .writeText(fullUrl)
          .then(function () {
            showToast("Enlace con parámetros copiado al portapapeles");
          })
          .catch(function () {
            showToast("URL actualizada con los parámetros actuales");
          });
      } else {
        showToast("URL actualizada con los parámetros actuales");
      }
    });

    presetsContainer.addEventListener("click", function (ev) {
      var btn = ev.target.closest("button[data-preset]");
      if (!btn) return;
      var id = btn.getAttribute("data-preset");
      for (var i = 0; i < PRESETS.length; i++) {
        if (PRESETS[i].id === id) {
          Object.assign(state, PRESETS[i].params);
          updateSimulation();
          break;
        }
      }
    });

    updateSimulation();

    return function cleanup() {
      clearTimeout(toastTimer);
      document.body.classList.remove("has-mobile-bar");
      if (meansChart) {
        meansChart.destroy();
        meansChart = null;
      }
      if (esChart) {
        esChart.destroy();
        esChart = null;
      }
    };
  };

  CausalLab.routes["/did"] = CausalLab.renderDiD;
})(window);
