"use strict";

var assert = require("assert");
var didMath = require("../src/modules/did/didMath.js");

function approxEqual(actual, expected, tol, msg) {
  var diff = Math.abs(actual - expected);
  assert(
    diff <= tol,
    (msg || "Valores distintos") +
      " (esperado: " +
      expected +
      ", obtenido: " +
      actual +
      ", diff: " +
      diff +
      ")"
  );
}

function runTests() {
  var tests = [];
  function test(name, fn) {
    tests.push({ name: name, fn: fn });
  }

  test("1. Sin ruido y con tendencias paralelas, DiD es exactamente igual al efecto verdadero", function () {
    var res = didMath.analyzeDiD({
      effect: 5.5,
      levelDiff: 4,
      trendDiff: 0,
      noise: 0,
      unitsPerGroup: 25,
      seed: 123,
    });
    approxEqual(res.table2x2.did, 5.5, 1e-12, "DiD debe igualar efecto verdadero");
    approxEqual(res.regression2x2.terms[3].estimate, 5.5, 1e-12, "b3 debe igualar efecto verdadero");

    res.eventStudy.forEach(function (pt) {
      if (pt.period < 0) {
        approxEqual(pt.estimate, 0, 1e-12, "Pre-tendencia debe ser 0 en t=" + pt.period);
      } else {
        approxEqual(pt.estimate, 5.5, 1e-12, "Efecto post debe ser 5.5 en t=" + pt.period);
      }
      approxEqual(pt.se, 0, 1e-12, "EE sin ruido debe ser 0");
      assert.strictEqual(pt.ciLow, pt.estimate, "IC inferior sin NaN cuando ruido = 0");
      assert.strictEqual(pt.ciHigh, pt.estimate, "IC superior sin NaN cuando ruido = 0");
    });
  });

  test("2. Cambiar la diferencia de nivel no mueve el DiD, pero sí tratado − control", function () {
    var base = didMath.analyzeDiD({
      effect: 3,
      levelDiff: 0,
      trendDiff: 0,
      noise: 1.5,
      unitsPerGroup: 30,
      seed: 2025,
    });
    var shifted = didMath.analyzeDiD({
      effect: 3,
      levelDiff: 8.5,
      trendDiff: 0,
      noise: 1.5,
      unitsPerGroup: 30,
      seed: 2025,
    });

    approxEqual(
      shifted.table2x2.did,
      base.table2x2.did,
      1e-12,
      "El DiD no debe cambiar al variar diferencia de nivel"
    );
    approxEqual(
      shifted.estimators.naiveTreatedControlPost - base.estimators.naiveTreatedControlPost,
      8.5,
      1e-12,
      "El estimador tratado − control debe desplazarse exactamente en levelDiff"
    );
  });

  test("3. Con tendencias distintas, el DiD se sesga y los coeficientes previos del event study dejan de ser cero", function () {
    var res = didMath.analyzeDiD({
      effect: 5,
      levelDiff: 2,
      trendDiff: 1.2,
      noise: 0,
      unitsPerGroup: 20,
      seed: 99,
    });

    assert(
      Math.abs(res.table2x2.did - 5) > 1.0,
      "DiD debe estar claramente sesgado con tendencias distintas"
    );

    var preNonZero = res.eventStudy.filter(function (pt) {
      return pt.period <= -2 && Math.abs(pt.estimate) > 1e-6;
    });
    assert.strictEqual(
      preNonZero.length,
      4,
      "Los 4 coeficientes previos (t=-5..-2) deben ser distintos de cero"
    );

    var ref = res.eventStudy.find(function (pt) {
      return pt.period === -1;
    });
    assert.strictEqual(ref.estimate, 0, "Periodo t=-1 debe estar fijo en 0");
    assert.strictEqual(ref.isReference, true, "Periodo t=-1 marcado como referencia");
  });

  test("4. b3 de la regresión es idéntico al DiD de la tabla 2x2 (con ruido y tendencias distintas)", function () {
    var scenarios = [
      { effect: 5, levelDiff: 4, trendDiff: 0, noise: 1.5, unitsPerGroup: 30, seed: 2025 },
      { effect: -3.5, levelDiff: -7, trendDiff: 0.9, noise: 3.2, unitsPerGroup: 12, seed: 777 },
      { effect: 0, levelDiff: 2, trendDiff: -1.5, noise: 4.5, unitsPerGroup: 5, seed: 42 },
    ];

    scenarios.forEach(function (cfg, idx) {
      var res = didMath.analyzeDiD(cfg);
      var b3 = res.regression2x2.terms[3].estimate;
      approxEqual(b3, res.table2x2.did, 1e-11, "Escenario " + idx + ": b3 !== DiD");
      assert(res.regression2x2.terms[3].se > 0, "EE agrupado positivo cuando ruido > 0");
      assert(
        res.regression2x2.terms[3].ciLow < b3 && b3 < res.regression2x2.terms[3].ciHigh,
        "IC 95% debe contener a b3"
      );
    });
  });

  test("5. Reproducibilidad con semilla y congruencia de contrafactual", function () {
    var params = {
      effect: 4,
      levelDiff: 3,
      trendDiff: 0.4,
      noise: 2.0,
      unitsPerGroup: 20,
      seed: 5555,
    };
    var runA = didMath.analyzeDiD(params);
    var runB = didMath.analyzeDiD(params);
    approxEqual(runA.table2x2.did, runB.table2x2.did, 0, "Misma semilla debe dar resultado idéntico");

    // Promedio (tratado - contrafactual) en post-periodos debe igualar DiD
    var postSeries = runA.series.filter(function (s) {
      return s.period >= 0;
    });
    var avgGap =
      postSeries.reduce(function (acc, s) {
        return acc + (s.treatedMean - s.counterfactualMean);
      }, 0) / postSeries.length;
    approxEqual(avgGap, runA.table2x2.did, 1e-12, "Brecha promedio vs contrafactual debe igualar DiD");
  });

  test("6. Distancia promedio en t >= 0 (contrafactual verdadero − DiD) es igual a DiD − efecto verdadero", function () {
    var scenarios = [
      { effect: 5, levelDiff: 4, trendDiff: 0, noise: 0, unitsPerGroup: 30, seed: 2025 },
      { effect: 5, levelDiff: 4, trendDiff: 0, noise: 2.4, unitsPerGroup: 25, seed: 101 },
      { effect: -4, levelDiff: 7, trendDiff: 1.3, noise: 0, unitsPerGroup: 20, seed: 42 },
      { effect: 3.5, levelDiff: -5, trendDiff: -0.9, noise: 3.1, unitsPerGroup: 15, seed: 888 },
    ];

    scenarios.forEach(function (cfg, idx) {
      var res = didMath.analyzeDiD(cfg);
      var postSeries = res.series.filter(function (s) {
        return s.period >= 0;
      });
      var avgDiffLines =
        postSeries.reduce(function (acc, s) {
          return acc + (s.trueCounterfactualMean - s.didCounterfactualMean);
        }, 0) / postSeries.length;

      var expectedBias = res.table2x2.did - res.estimators.trueEffect;
      approxEqual(
        avgDiffLines,
        expectedBias,
        1e-12,
        "Escenario " + idx + ": distancia promedio entre contrafactuales debe igualar al sesgo"
      );
      approxEqual(
        res.estimators.bias,
        expectedBias,
        1e-12,
        "Escenario " + idx + ": estimators.bias debe coincidir"
      );
    });
  });

  test("7. Con tendencias paralelas y sin ruido, ambos contrafactuales coinciden en todos los periodos", function () {
    var res = didMath.analyzeDiD({
      effect: 6,
      levelDiff: 5.5,
      trendDiff: 0,
      noise: 0,
      unitsPerGroup: 30,
      seed: 2025,
    });

    res.series.forEach(function (s) {
      if (s.period < -1) {
        assert.strictEqual(s.didCounterfactualMean, null, "Sin contrafactual DiD antes de t=-1");
        assert.strictEqual(s.trueCounterfactualMean, null, "Sin contrafactual verdadero antes de t=-1");
      } else {
        approxEqual(
          s.trueCounterfactualMean,
          s.didCounterfactualMean,
          1e-12,
          "Ambos contrafactuales deben coincidir en t=" + s.period
        );
      }
      if (s.period === -1) {
        approxEqual(
          s.trueCounterfactualMean,
          s.treatedMean,
          1e-12,
          "En t=-1 el contrafactual verdadero coincide con el tratado"
        );
      }
    });
  });

  var passed = 0;
  for (var i = 0; i < tests.length; i++) {
    try {
      tests[i].fn();
      console.log("OK:", tests[i].name);
      passed++;
    } catch (err) {
      console.error("FAIL:", tests[i].name);
      console.error(err);
      process.exitCode = 1;
    }
  }
  console.log("\nResumen:", passed + "/" + tests.length + " pruebas superadas.");
}

runTests();
