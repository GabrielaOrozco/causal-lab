# Laboratorio de Inferencia Causal

Aplicación web **100% estática** (HTML, CSS y JavaScript puro, sin compilación ni backend) para explorar conceptos de inferencia causal mediante simulaciones interactivas en el navegador.

- **Versión publicada en GitHub Pages:** <https://gabrielaorozco.github.io/causal-lab/>
- **Referencia conceptual:** Basada en los temas del libro *Causal Inference: The Mixtape* de Scott Cunningham (todas las explicaciones, el código y las simulaciones fueron escritos desde cero).

---

## ¿Qué incluye esta versión?

### Página de inicio modular
Presenta tarjetas para los módulos del laboratorio y una arquitectura de registro declarativo (`src/core/modules.js`) y enrutamiento por hash (`#/` y `#/did`) diseñada para agregar futuros módulos sin fricción:

1. **Diferencias en diferencias** *(Disponible)*
2. **Sesgo de selección** *(Próximamente)*
3. **Colisionador** *(Próximamente)*
4. **Regresión discontinua** *(Próximamente)*

### Módulo 1: Diferencias en diferencias (DiD)
Simula un panel balanceado de 10 periodos (`t = −5` a `4`) con una única fecha de tratamiento en `t = 0`, según el proceso generador:

$$Y_{it} = \text{nivel}_g + \text{tendencia}_g \cdot t + \tau \cdot (\text{Tratado}_i \times \text{Después}_t) + \varepsilon_{it}$$

**Controles interactivos:**
- **Escenarios rápidos** preconfigurados (*Tendencias paralelas*, *Sin ruido*, *Tendencias distintas*, *Efecto nulo*).
- **Sliders** para efecto verdadero ($\tau$), diferencia de nivel entre grupos, diferencia de tendencias, ruido aleatorio ($\sigma$) y unidades por grupo ($N$).
- **Semilla aleatoria** editable, botón **Nueva muestra** y botón **Copiar enlace** para reproducir y compartir cualquier configuración por URL.

**Salidas en tiempo real:**
1. **Gráfica de promedios** por grupo y periodo, con línea vertical al inicio del tratamiento (`t = 0`) y línea punteada del **contrafactual del grupo tratado**.
2. **Tabla 2×2** con el desglose paso a paso de $\text{DiD} = (\bar{T}_{\text{después}} - \bar{T}_{\text{antes}}) - (\bar{C}_{\text{después}} - \bar{C}_{\text{antes}})$.
3. **Comparación de estimadores**: efecto verdadero frente a DiD y dos estimadores ingenuos (*antes–después* en tratados y *tratado − control* solo después).
4. **Regresión MCO** $Y_{it} = b_0 + b_1\text{Tratado}_i + b_2\text{Después}_t + b_3(\text{Tratado}_i \times \text{Después}_t) + u_{it}$ con errores estándar agrupados por unidad (corrección finita CR1 e intervalos con distribución $t$), verificando que $b_3 \equiv \text{DiD}$.
5. **Event study** con efectos fijos de unidad y periodo, referencia fija en `t = −1` e intervalos de confianza al 95% con errores agrupados por unidad.

---

## Cómo usar localmente o publicar en GitHub Pages

1. Clona el repositorio y abre `index.html` directamente en tu navegador (o sirve la carpeta con cualquier servidor estático local, por ejemplo `python3 -m http.server`).
2. Todas las rutas del proyecto son relativas, por lo que funciona sin configuración adicional en GitHub Pages desde la rama `main`.
3. Para ejecutar las pruebas matemáticas automatizadas (requiere Node.js):

```bash
node tests/did.test.js
```

---

## Estructura del proyecto

```text
causal-lab/
├── index.html                  # Entrada principal (raíz, rutas relativas)
├── styles/
│   └── main.css                # Estilos responsivos (escritorio y celular)
├── src/
│   ├── app.js                  # Enrutador por hash (#/ y #/did)
│   ├── core/
│   │   ├── modules.js          # Registro extensible de módulos
│   │   └── homeView.js         # Página de inicio con tarjetas
│   └── modules/
│       └── did/
│           ├── didMath.js      # DGP con semilla, 2×2, MCO CR1 y Event Study
│           └── didView.js      # Controles, tablas y gráficas (Chart.js CDN)
├── tests/
│   └── did.test.js             # Verificación de las propiedades matemáticas
└── README.md
```

---

## Cita del libro

Cunningham, Scott (2021). *Causal Inference: The Mixtape*. Yale University Press. Disponible en: <https://mixtape.scunning.com/>
