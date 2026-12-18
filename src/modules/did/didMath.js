(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.CausalLab = root.CausalLab || {};
    root.CausalLab.didMath = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var PERIODS = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4];
  var EVENT_STUDY_KEYS = [-5, -4, -3, -2, 0, 1, 2, 3, 4];
  var TREATMENT_PERIOD = 0;
  var REFERENCE_PERIOD = -1;
  var BASE_LEVEL = 10;
  var BASE_TREND = 0.8;

  /**
   * Hash entero determinístico (Murmur/SplitMix32-style) para generar
   * choques independientes reproducibles por (semilla, grupo, unidad, periodo).
   */
  function hashInts(a, b, c, d) {
    var h = (a | 0) ^ 0x9e3779b9;
    h = Math.imul(h ^ (b | 0), 0x85ebca6b);
    h = Math.imul(h ^ (c | 0), 0xc2b2ae35);
    h = Math.imul(h ^ (d | 0), 0x27d4eb2f);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
    return h >>> 0;
  }

  function mulberry32(seed) {
    var t = seed >>> 0;
    return function () {
      t = (t + 0x6d2b79f5) | 0;
      var r = Math.imul(t ^ (t >>> 15), 1 | t);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function standardNormalFromSeed(seed, group, unitIndex, periodIndex) {
    var cellSeed = hashInts(seed, group + 1, unitIndex + 1, periodIndex + 17);
    var rng = mulberry32(cellSeed);
    var u1 = rng();
    var u2 = rng();
    if (u1 < 1e-12) u1 = 1e-12;
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  }

  /**
   * Genera el panel balanceado con una sola fecha de tratamiento (t >= 0).
   */
  function generatePanel(params) {
    var effect = Number(params.effect);
    var levelDiff = Number(params.levelDiff);
    var trendDiff = Number(params.trendDiff);
    var noise = Number(params.noise);
    var unitsPerGroup = Math.max(2, Math.round(Number(params.unitsPerGroup)));
    var seed = Math.round(Number(params.seed)) || 1;

    var rows = [];
    var unitId = 0;

    for (var g = 0; g <= 1; g++) {
      var treated = g;
      var groupLevel = BASE_LEVEL + (treated ? levelDiff : 0);
      var groupTrend = BASE_TREND + (treated ? trendDiff : 0);

      for (var u = 0; u < unitsPerGroup; u++) {
        for (var pIdx = 0; pIdx < PERIODS.length; pIdx++) {
          var t = PERIODS[pIdx];
          var post = t >= TREATMENT_PERIOD ? 1 : 0;
          var shock = noise === 0 ? 0 : noise * standardNormalFromSeed(seed, g, u, pIdx);
          var y =
            groupLevel +
            groupTrend * t +
            effect * (treated * post) +
            shock;

          rows.push({
            unitId: unitId,
            treated: treated,
            period: t,
            periodIndex: pIdx,
            post: post,
            treatPost: treated * post,
            y: y,
          });
        }
        unitId++;
      }
    }

    return {
      rows: rows,
      nUnitsPerGroup: unitsPerGroup,
      nClusters: unitId,
      nPeriods: PERIODS.length,
      periods: PERIODS.slice(),
    };
  }

  /**
   * Inversión de matriz cuadrada pequeña (k x k) mediante eliminación Gauss-Jordan
   * con pivoteo parcial.
   */
  function invertMatrix(matrix) {
    var n = matrix.length;
    var aug = new Array(n);
    var i, j, k;

    for (i = 0; i < n; i++) {
      aug[i] = new Array(2 * n);
      for (j = 0; j < n; j++) {
        aug[i][j] = matrix[i][j];
        aug[i][j + n] = i === j ? 1 : 0;
      }
    }

    for (i = 0; i < n; i++) {
      var maxRow = i;
      var maxVal = Math.abs(aug[i][i]);
      for (k = i + 1; k < n; k++) {
        if (Math.abs(aug[k][i]) > maxVal) {
          maxVal = Math.abs(aug[k][i]);
          maxRow = k;
        }
      }
      if (maxVal < 1e-14) {
        throw new Error("Matriz singular o casi singular en OLS.");
      }
      if (maxRow !== i) {
        var tmp = aug[i];
        aug[i] = aug[maxRow];
        aug[maxRow] = tmp;
      }

      var pivot = aug[i][i];
      for (j = 0; j < 2 * n; j++) {
        aug[i][j] /= pivot;
      }

      for (k = 0; k < n; k++) {
        if (k === i) continue;
        var factor = aug[k][i];
        if (factor === 0) continue;
        for (j = 0; j < 2 * n; j++) {
          aug[k][j] -= factor * aug[i][j];
        }
      }
    }

    var inv = new Array(n);
    for (i = 0; i < n; i++) {
      inv[i] = aug[i].slice(n);
    }
    return inv;
  }

  /* --- Funciones especiales para p-valores y cuantiles de Student-t --- */

  function logGamma(z) {
    var coef = [
      76.18009172947146, -86.50532032941677, 24.01409824083091,
      -1.231739572450155, 0.001208650973866179, -0.000005395239384953,
    ];
    var x = z;
    var y = z;
    var tmp = x + 5.5;
    tmp -= (x + 0.5) * Math.log(tmp);
    var ser = 1.000000000190015;
    for (var j = 0; j < coef.length; j++) {
      y += 1;
      ser += coef[j] / y;
    }
    return -tmp + Math.log((2.5066282746310005 * ser) / x);
  }

  function betacf(a, b, x) {
    var MAXIT = 200;
    var EPS = 3e-14;
    var FPMIN = 1e-30;
    var qab = a + b;
    var qap = a + 1;
    var qam = a - 1;
    var c = 1;
    var d = 1 - (qab * x) / qap;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    d = 1 / d;
    var h = d;
    for (var m = 1; m <= MAXIT; m++) {
      var m2 = 2 * m;
      var aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
      d = 1 + aa * d;
      if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c;
      if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      h *= d * c;
      aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
      d = 1 + aa * d;
      if (Math.abs(d) < FPMIN) d = FPMIN;
      c = 1 + aa / c;
      if (Math.abs(c) < FPMIN) c = FPMIN;
      d = 1 / d;
      var del = d * c;
      h *= del;
      if (Math.abs(del - 1) < EPS) break;
    }
    return h;
  }

  function regIncompleteBeta(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var bt = Math.exp(
      logGamma(a + b) -
        logGamma(a) -
        logGamma(b) +
        a * Math.log(x) +
        b * Math.log(1 - x)
    );
    if (x < (a + 1) / (a + b + 2)) {
      return (bt * betacf(a, b, x)) / a;
    }
    return 1 - (bt * betacf(b, a, 1 - x)) / b;
  }

  function tTwoSidedPValue(tAbs, df) {
    if (!isFinite(tAbs) || df <= 0) return 0;
    if (tAbs === 0) return 1;
    var x = df / (df + tAbs * tAbs);
    return regIncompleteBeta(x, df / 2, 0.5);
  }

  function tCritical95(df) {
    // Encuentra t > 0 tal que P(|T_df| > t) = 0.05 mediante bisección.
    var lo = 1.9;
    var hi = 15.0;
    for (var i = 0; i < 60; i++) {
      var mid = 0.5 * (lo + hi);
      var p = tTwoSidedPValue(mid, df);
      if (p > 0.05) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return 0.5 * (lo + hi);
  }

  /**
   * Resuelve OLS y calcula errores estándar agrupados CR1 por clusterId.
   * kEffective se usa en la corrección de grados de libertad finitos (M - 1) / (M - kEffective).
   */
  function solveOLSClustered(X, y, clusterIds, kEffective) {
    var nObs = X.length;
    var k = X[0].length;
    var i, j, r;

    var XtX = new Array(k);
    var Xty = new Array(k);
    for (i = 0; i < k; i++) {
      XtX[i] = new Array(k).fill(0);
      Xty[i] = 0;
    }

    for (r = 0; r < nObs; r++) {
      var row = X[r];
      var yr = y[r];
      for (i = 0; i < k; i++) {
        var xri = row[i];
        Xty[i] += xri * yr;
        for (j = i; j < k; j++) {
          XtX[i][j] += xri * row[j];
        }
      }
    }
    for (i = 0; i < k; i++) {
      for (j = 0; j < i; j++) {
        XtX[i][j] = XtX[j][i];
      }
    }

    var bread = invertMatrix(XtX);
    var beta = new Array(k).fill(0);
    for (i = 0; i < k; i++) {
      var sum = 0;
      for (j = 0; j < k; j++) {
        sum += bread[i][j] * Xty[j];
      }
      beta[i] = sum;
    }

    // Residuos y scores por cluster: s_g = sum_{r in g} x_r * e_r
    var scoresByCluster = {};
    var clusterOrder = [];
    for (r = 0; r < nObs; r++) {
      var cid = clusterIds[r];
      if (!scoresByCluster[cid]) {
        scoresByCluster[cid] = new Array(k).fill(0);
        clusterOrder.push(cid);
      }
      var rowX = X[r];
      var yHat = 0;
      for (i = 0; i < k; i++) {
        yHat += rowX[i] * beta[i];
      }
      var resid = y[r] - yHat;
      var sc = scoresByCluster[cid];
      for (i = 0; i < k; i++) {
        sc[i] += rowX[i] * resid;
      }
    }

    var G = clusterOrder.length;
    var meat = new Array(k);
    for (i = 0; i < k; i++) {
      meat[i] = new Array(k).fill(0);
    }

    for (var gIdx = 0; gIdx < G; gIdx++) {
      var sg = scoresByCluster[clusterOrder[gIdx]];
      for (i = 0; i < k; i++) {
        for (j = i; j < k; j++) {
          meat[i][j] += sg[i] * sg[j];
        }
      }
    }
    for (i = 0; i < k; i++) {
      for (j = 0; j < i; j++) {
        meat[i][j] = meat[j][i];
      }
    }

    var kEff = typeof kEffective === "number" ? kEffective : k;
    var denom = Math.max(1, nObs - kEff);
    var ssc = (G / Math.max(1, G - 1)) * ((nObs - 1) / denom);

    // V = ssc * bread * meat * bread
    var temp = new Array(k);
    for (i = 0; i < k; i++) {
      temp[i] = new Array(k).fill(0);
      for (j = 0; j < k; j++) {
        var s = 0;
        for (var m = 0; m < k; m++) {
          s += bread[i][m] * meat[m][j];
        }
        temp[i][j] = s;
      }
    }

    var vcov = new Array(k);
    for (i = 0; i < k; i++) {
      vcov[i] = new Array(k).fill(0);
      for (j = 0; j < k; j++) {
        var s2 = 0;
        for (var m2 = 0; m2 < k; m2++) {
          s2 += temp[i][m2] * bread[m2][j];
        }
        vcov[i][j] = ssc * s2;
      }
    }

    var df = Math.max(1, G - 1);
    var tCrit = tCritical95(df);

    var se = new Array(k);
    var tStats = new Array(k);
    var pValues = new Array(k);
    var ciLow = new Array(k);
    var ciHigh = new Array(k);

    for (i = 0; i < k; i++) {
      var variance = vcov[i][i] < 0 ? 0 : vcov[i][i];
      var stdErr = Math.sqrt(variance);
      if (stdErr < 1e-12) {
        stdErr = 0;
        se[i] = 0;
        tStats[i] = null;
        pValues[i] = null;
        ciLow[i] = beta[i];
        ciHigh[i] = beta[i];
      } else {
        se[i] = stdErr;
        var tVal = beta[i] / stdErr;
        tStats[i] = tVal;
        pValues[i] = tTwoSidedPValue(Math.abs(tVal), df);
        ciLow[i] = beta[i] - tCrit * stdErr;
        ciHigh[i] = beta[i] + tCrit * stdErr;
      }
    }

    return {
      beta: beta,
      se: se,
      tStats: tStats,
      pValues: pValues,
      ciLow: ciLow,
      ciHigh: ciHigh,
      nObs: nObs,
      nClusters: G,
      df: df,
      tCrit: tCrit,
    };
  }

  /**
   * Calcula todas las salidas del módulo DiD a partir de los parámetros.
   */
  function analyzeDiD(params) {
    var panel = generatePanel(params);
    var rows = panel.rows;
    var nPeriods = panel.nPeriods;
    var nClusters = panel.nClusters;

    // 1. Medias por grupo y periodo + celdas 2x2
    var treatedByPeriodSum = new Array(nPeriods).fill(0);
    var treatedByPeriodCount = new Array(nPeriods).fill(0);
    var controlByPeriodSum = new Array(nPeriods).fill(0);
    var controlByPeriodCount = new Array(nPeriods).fill(0);

    var cellSums = { tPre: 0, tPost: 0, cPre: 0, cPost: 0 };
    var cellCounts = { tPre: 0, tPost: 0, cPre: 0, cPost: 0 };

    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      if (row.treated) {
        treatedByPeriodSum[row.periodIndex] += row.y;
        treatedByPeriodCount[row.periodIndex]++;
        if (row.post) {
          cellSums.tPost += row.y;
          cellCounts.tPost++;
        } else {
          cellSums.tPre += row.y;
          cellCounts.tPre++;
        }
      } else {
        controlByPeriodSum[row.periodIndex] += row.y;
        controlByPeriodCount[row.periodIndex]++;
        if (row.post) {
          cellSums.cPost += row.y;
          cellCounts.cPost++;
        } else {
          cellSums.cPre += row.y;
          cellCounts.cPre++;
        }
      }
    }

    var treatedPre = cellSums.tPre / cellCounts.tPre;
    var treatedPost = cellSums.tPost / cellCounts.tPost;
    var controlPre = cellSums.cPre / cellCounts.cPre;
    var controlPost = cellSums.cPost / cellCounts.cPost;

    var treatedDiff = treatedPost - treatedPre;
    var controlDiff = controlPost - controlPre;
    var didEstimate = treatedDiff - controlDiff;
    var naiveBeforeAfter = treatedDiff;
    var naiveTreatedControlPost = treatedPost - controlPost;

    var preGroupGap = treatedPre - controlPre;

    var effectVal = Number(params.effect);

    var series = PERIODS.map(function (t, idx) {
      var tMean = treatedByPeriodSum[idx] / treatedByPeriodCount[idx];
      var cMean = controlByPeriodSum[idx] / controlByPeriodCount[idx];
      // Contrafactual paralelo que supone el DiD desde t = -1 en adelante
      var didCounterfactual = t >= REFERENCE_PERIOD ? cMean + preGroupGap : null;
      // Contrafactual verdadero: en t = -1 coincide con el tratado; en t >= 0 resta el efecto verdadero
      var trueCounterfactual =
        t === REFERENCE_PERIOD
          ? tMean
          : t >= TREATMENT_PERIOD
          ? tMean - effectVal
          : null;
      return {
        period: t,
        treatedMean: tMean,
        controlMean: cMean,
        counterfactualMean: didCounterfactual,
        didCounterfactualMean: didCounterfactual,
        trueCounterfactualMean: trueCounterfactual,
      };
    });

    // 2. Regresión 2x2: Y = b0 + b1*Tratado + b2*Despues + b3*(Tratado*Despues)
    var regX = new Array(rows.length);
    var regY = new Array(rows.length);
    var regClusters = new Array(rows.length);

    for (r = 0; r < rows.length; r++) {
      var item = rows[r];
      regX[r] = [1, item.treated, item.post, item.treatPost];
      regY[r] = item.y;
      regClusters[r] = item.unitId;
    }

    var reg2x2 = solveOLSClustered(regX, regY, regClusters, 4);

    // 3. Event Study con efectos fijos de unidad y periodo (referencia t = -1)
    // Transformación within bidireccional (Frisch-Waugh-Lovell) en panel balanceado:
    // z_ddot_{it} = z_{it} - mean_i(z) - mean_t(z) + grandMean(z)
    var unitYMean = new Array(nClusters).fill(0);
    var periodYMean = new Array(nPeriods).fill(0);
    var grandYMean = 0;

    for (r = 0; r < rows.length; r++) {
      var rw = rows[r];
      unitYMean[rw.unitId] += rw.y;
      periodYMean[rw.periodIndex] += rw.y;
      grandYMean += rw.y;
    }
    for (var u = 0; u < nClusters; u++) unitYMean[u] /= nPeriods;
    for (var p = 0; p < nPeriods; p++) periodYMean[p] /= nClusters;
    grandYMean /= rows.length;

    // Medias para los 9 regresores D^{(k)}_{it} = Tratado_i * 1{t = k}
    // En un panel balanceado con la mitad de unidades tratadas:
    // - media_i(D^{(k)}) = Tratado_i / T
    // - media_t(D^{(k)}) = (1/2) * 1{t = k}
    // - media_global(D^{(k)}) = 1 / (2T)
    var K_ES = EVENT_STUDY_KEYS.length;
    var esX = new Array(rows.length);
    var esY = new Array(rows.length);
    var fracTreated = 0.5;
    var invT = 1 / nPeriods;
    var grandD = fracTreated * invT;

    for (r = 0; r < rows.length; r++) {
      var obs = rows[r];
      esY[r] =
        obs.y -
        unitYMean[obs.unitId] -
        periodYMean[obs.periodIndex] +
        grandYMean;

      var xRow = new Array(K_ES);
      for (var kIdx = 0; kIdx < K_ES; kIdx++) {
        var targetPeriod = EVENT_STUDY_KEYS[kIdx];
        var dVal = obs.treated && obs.period === targetPeriod ? 1 : 0;
        var unitMeanD = obs.treated ? invT : 0;
        var periodMeanD = obs.period === targetPeriod ? fracTreated : 0;
        xRow[kIdx] = dVal - unitMeanD - periodMeanD + grandD;
      }
      esX[r] = xRow;
    }

    // Corrección estándar CR1 con EF de unidad anidados en cluster:
    // kEffective = (T - 1) efectos fijos de periodo + K_ES pendientes
    var esReg = solveOLSClustered(
      esX,
      esY,
      regClusters,
      nPeriods - 1 + K_ES
    );

    var eventStudy = [];
    var esPointer = 0;
    for (var pIdx = 0; pIdx < PERIODS.length; pIdx++) {
      var per = PERIODS[pIdx];
      if (per === REFERENCE_PERIOD) {
        eventStudy.push({
          period: per,
          estimate: 0,
          se: 0,
          ciLow: 0,
          ciHigh: 0,
          pValue: null,
          isReference: true,
        });
      } else {
        eventStudy.push({
          period: per,
          estimate: esReg.beta[esPointer],
          se: esReg.se[esPointer],
          ciLow: esReg.ciLow[esPointer],
          ciHigh: esReg.ciHigh[esPointer],
          pValue: esReg.pValues[esPointer],
          isReference: false,
        });
        esPointer++;
      }
    }

    return {
      params: {
        effect: Number(params.effect),
        levelDiff: Number(params.levelDiff),
        trendDiff: Number(params.trendDiff),
        noise: Number(params.noise),
        unitsPerGroup: panel.nUnitsPerGroup,
        seed: Math.round(Number(params.seed)) || 1,
      },
      panelMeta: {
        nObs: rows.length,
        nClusters: nClusters,
        nPeriods: nPeriods,
        treatmentPeriod: TREATMENT_PERIOD,
        referencePeriod: REFERENCE_PERIOD,
      },
      series: series,
      table2x2: {
        treatedPre: treatedPre,
        treatedPost: treatedPost,
        treatedDiff: treatedDiff,
        controlPre: controlPre,
        controlPost: controlPost,
        controlDiff: controlDiff,
        did: didEstimate,
      },
      estimators: {
        trueEffect: effectVal,
        did: didEstimate,
        bias: didEstimate - effectVal,
        naiveBeforeAfter: naiveBeforeAfter,
        naiveTreatedControlPost: naiveTreatedControlPost,
      },
      regression2x2: {
        terms: [
          {
            key: "b0",
            label: "Intercepto (b₀)",
            estimate: reg2x2.beta[0],
            se: reg2x2.se[0],
            tStat: reg2x2.tStats[0],
            pValue: reg2x2.pValues[0],
            ciLow: reg2x2.ciLow[0],
            ciHigh: reg2x2.ciHigh[0],
          },
          {
            key: "b1",
            label: "Tratado (b₁)",
            estimate: reg2x2.beta[1],
            se: reg2x2.se[1],
            tStat: reg2x2.tStats[1],
            pValue: reg2x2.pValues[1],
            ciLow: reg2x2.ciLow[1],
            ciHigh: reg2x2.ciHigh[1],
          },
          {
            key: "b2",
            label: "Después (b₂)",
            estimate: reg2x2.beta[2],
            se: reg2x2.se[2],
            tStat: reg2x2.tStats[2],
            pValue: reg2x2.pValues[2],
            ciLow: reg2x2.ciLow[2],
            ciHigh: reg2x2.ciHigh[2],
          },
          {
            key: "b3",
            label: "Tratado × Después (b₃ = DiD)",
            estimate: reg2x2.beta[3],
            se: reg2x2.se[3],
            tStat: reg2x2.tStats[3],
            pValue: reg2x2.pValues[3],
            ciLow: reg2x2.ciLow[3],
            ciHigh: reg2x2.ciHigh[3],
          },
        ],
        nObs: reg2x2.nObs,
        nClusters: reg2x2.nClusters,
        df: reg2x2.df,
      },
      eventStudy: eventStudy,
      eventStudyMeta: {
        nObs: esReg.nObs,
        nClusters: esReg.nClusters,
        df: esReg.df,
      },
    };
  }

  return {
    PERIODS: PERIODS,
    TREATMENT_PERIOD: TREATMENT_PERIOD,
    REFERENCE_PERIOD: REFERENCE_PERIOD,
    BASE_LEVEL: BASE_LEVEL,
    BASE_TREND: BASE_TREND,
    generatePanel: generatePanel,
    analyzeDiD: analyzeDiD,
  };
});
