(function (global) {
  "use strict";

  var CausalLab = global.CausalLab || (global.CausalLab = {});

  /**
   * Registro declarativo de módulos del laboratorio.
   * Para agregar un módulo nuevo en el futuro:
   * 1. Añadir su entrada aquí con status: "ready" y route: "/nuevo-modulo".
   * 2. Registrar su función de render en CausalLab.routes["/nuevo-modulo"].
   */
  CausalLab.MODULES = [
    {
      id: "did",
      number: "Módulo 01",
      title: "Diferencias en diferencias",
      route: "/did",
      status: "ready",
      statusLabel: "Disponible",
      summary:
        "Compara la evolución antes y después entre un grupo tratado y uno de control para aislar el efecto causal bajo tendencias paralelas.",
      topics: ["Contrafactual", "Tabla 2×2", "Errores agrupados", "Event study"],
    },
    {
      id: "selection-bias",
      number: "Módulo 02",
      title: "Sesgo de selección",
      route: "/sesgo-seleccion",
      status: "upcoming",
      statusLabel: "Próximamente",
      summary:
        "Explora por qué comparar directamente tratados y no tratados falla cuando las unidades se autoseleccionan según sus resultados potenciales.",
      topics: ["Resultados potenciales", "ATE vs. ATT", "Aleatorización"],
    },
    {
      id: "collider",
      number: "Módulo 03",
      title: "Colisionador",
      route: "/colisionador",
      status: "upcoming",
      statusLabel: "Próximamente",
      summary:
        "Visualiza cómo condicionar o filtrar por una variable afectada por dos causas independientes crea correlaciones espurias.",
      topics: ["DAGs", "Puertas traseras", "Sesgo al controlar"],
    },
    {
      id: "rdd",
      number: "Módulo 04",
      title: "Regresión discontinua",
      route: "/regresion-discontinua",
      status: "upcoming",
      statusLabel: "Próximamente",
      summary:
        "Aprovecha un umbral de elegibilidad para estimar efectos locales comparando observaciones justo por encima y por debajo del corte.",
      topics: ["Umbral de corte", "Ancho de banda", "Continuidad"],
    },
  ];

  CausalLab.routes = CausalLab.routes || {};
})(window);
