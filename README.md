<div align="center">
  <img src="avatar-aguila.png" alt="Águila Inventario Pro Logo" width="120" height="120" style="border-radius: 50%; box-shadow: 0 4px 12px rgba(0,0,0,0.15);" />
  <h1>🦅 Águila Inventario Pro</h1>
  <p><strong>PWA Empresarial de Control de Inventario Multi-Tienda y Multi-Lote para Promotores de Autoservicio</strong></p>

  [![Demo en Vivo](https://img.shields.io/badge/🚀_Demo_en_Vivo-aguilainventario.netlify.app-00C7B7?style=for-the-badge)](https://aguilainventario.netlify.app)

  <br />

  [![Netlify Deploy](https://img.shields.io/badge/Netlify-00C7B7?style=flat-square&logo=netlify&logoColor=white)](https://app.netlify.com/sites/aguilainventario/deploys)
  [![Firebase RTDB](https://img.shields.io/badge/Firebase-RTDB-FFCA28?style=flat-square&logo=firebase&logoColor=black)](https://firebase.google.com/)
  [![Firebase Auth](https://img.shields.io/badge/Firebase-Auth-orange?style=flat-square&logo=firebase&logoColor=white)](https://firebase.google.com/products/auth)
  [![Google ML Kit](https://img.shields.io/badge/Google-ML__Kit__Barcode-EA4335?style=flat-square&logo=google&logoColor=white)](https://developers.google.com/ml-kit)
  [![PWA Offline](https://img.shields.io/badge/PWA-Offline__First-5A0FC8?style=flat-square&logo=pwa&logoColor=white)](https://developer.mozilla.org/es/docs/Web/Progressive_web_apps)
  [![Tailwind CSS](https://img.shields.io/badge/Tailwind-CSS-38B2AC?style=flat-square&logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
  [![Licencia](https://img.shields.io/badge/Copyright-©_2026_José_A._G._Betancourt-0052CC?style=flat-square)](#-autor-y-derechos-de-autor)
</div>

---

## 📋 Tabla de Contenidos
* [🦅 Descripción del Sistema](#-descripción-del-sistema)
* [✨ Características y Módulos Clave](#-características-y-módulos-clave)
* [🌐 Indexación Web, SEO y PWA](#-indexación-web-seo-y-pwa)
* [🏗️ Arquitectura y Tecnologías](#️-arquitectura-y-tecnologías)
* [📁 Estructura del Repositorio](#-estructura-del-repositorio)
* [🚀 Guía de Instalación y Despliegue](#-guía-de-instalación-y-despliegue)
* [🧪 Suites de Pruebas Automatizadas](#-suites-de-pruebas-automatizadas)
* [👤 Autor y Derechos de Autor](#-autor-y-derechos-de-autor)

---

## 🦅 Descripción del Sistema

**Águila Inventario Pro** es una Progressive Web App (PWA) de nivel profesional desarrollada para optimizar la jornada laboral de promotores de autoservicio en México. Diseñada bajo un estándar ergonómico que maximiza la velocidad en piso de ventas y bodegas, garantiza una captura ágil de mercancía incluso en condiciones de baja o nula cobertura celular.

### 🎯 Problemas que resuelve en piso de ventas:
1. **Pérdida de tiempo al recibir mercancía**: Entrada acumulativa ultrarrápida (*Modo Ferrari*) que actualiza totales y existencias en memoria a 0 milisegundos de latencia perceptible.
2. **Desorden de bodegas vacías**: Filtro dinámico que presenta **únicamente las bodegas con mercancía activa (`cajas > 0`)**, eliminando la necesidad de desplazarse por listas de bodegas en cero.
3. **Falsas alertas de caducidad**: Lógica inteligente de inventario que desacopla fechas en productos agotados (`stock = 0`), evitando alarmas falsas en los indicadores KPI.
4. **Cálculo de rotación inexacto**: Promedios diarios de relleno calculados con precisión matemática de 1 decimal (ej. `4.5 pzs/día`), adaptando dinámicamente el divisor según los días reales de actividad.
5. **Aislamiento multi-tienda estricto**: Cada tienda opera bajo una **determinante única** (3 a 8 caracteres alfanuméricos), impidiendo fugas o sobreescritura accidental entre sucursales.

---

## ✨ Características y Módulos Clave

### 📦 1. Control de Inventario y Multi-Lote
* **Selector Dinámico de Ubicaciones**: `#inventory-warehouse-select` lista exclusivamente bodegas con producto físico disponible, agrupando primero las bodegas estándar y luego las personalizadas.
* **Tarjetas de Producto Ergonómicas**: Muestra de forma limpia el total de cajas, piezas sueltas, código de barras y desglose de lotes por fecha de vencimiento.
* **Edición Granular de Sub-Lotes**: Posibilidad de modificar la fecha o el número de cajas de un lote específico sin alterar otros lotes del mismo producto.
* **Cuadros KPI Interactivos**: 4 tarjetas superiores con filtro rápido por toque: *Total cajas*, *Con existencia*, *Agotados* y *Próximos a caducar/Caducados*.

### 📥 2. Modo Ferrari (Recepción Inmediata)
* **Alta sincrónica en memoria**: Al ingresar mercancía a `📥 Recepción`, los contadores de marca, total global y dropdowns se actualizan en tiempo real antes de esperar la respuesta de red.
* **Reconciliación inteligente**: Manejo anti-duplicidad con listeners `.on("value")` que descarta snapshots viejos sin generar duplicados.

### 🔄 3. Relleno Seguro y Salidas (`refill-safe.js`)
* **Deducción atómica de lote**: Descuenta piezas o cajas directamente de la bodega seleccionada con protección de re-entrancia (<1500ms) para evitar cobros dobles por clics repetidos.
* **Consumo Diario de Alta Precisión**: División inteligente del histórico de movimientos de los últimos 30 días, mostrando siempre la cifra exacta con 1 decimal.

### 🚚 4. Traspasos Atómicos entre Bodegas (`lote-mover.js`)
* Permite reubicar cajas entre bodegas con validación estricta de existencias y reversión (*rollback*) automática si la transacción sufre un corte de conexión.

### 📷 5. Escáner Óptico de Alta Velocidad (Google ML Kit)
* Detección instantánea de códigos de barras (EAN-13, UPC-A, Code 128, Data Matrix, QR).
* Notificación háptica (vibración) y tono auditivo de confirmación al escanear correctamente.

### 📊 6. Auditoría de Tienda y Exportación a Excel
* Comparativa en vivo de stock teórico vs. físico por bodega.
* Generación de archivos Excel (`.xlsx`) estructurados directamente en el navegador del dispositivo móvil.

---

## 🌐 Indexación Web, SEO y PWA

El repositorio implementa los estándares web más exigentes para posicionamiento en motores de búsqueda, indexación por modelos de IA y empaquetado para Google Play:

| Archivo / Ruta | Descripción | Relevancia Técnica |
| :--- | :--- | :--- |
| [`manifest.json`](manifest.json) | Manifiesto PWA Web App | Instalabilidad nativa en Android, iOS, Windows y macOS. |
| [`service-worker.js`](service-worker.js) | Service Worker con Caché | Modo offline y carga instantánea (*cache-first*). |
| [`google7a0829168ba6888e.html`](google7a0829168ba6888e.html) | Verificación Google | Validación de dominio en **Google Search Console** y OAuth. |
| [`sitemap.xml`](sitemap.xml) | Mapa del Sitio XML | Indexación de páginas canónicas públicas por motores de búsqueda. |
| [`robots.txt`](robots.txt) | Directivas de Rastreo | Control de acceso para robots de búsqueda y bots web. |
| [`llms.txt`](llms.txt) | Resumen Semántico para IA | Indexación optimizada para modelos LLM (ChatGPT, Gemini, Perplexity). |
| [`privacy.html`](privacy.html) | Política de Privacidad | Cumplimiento regulatorio para PWA y Google Play Store. |
| [`landing.html`](landing.html) | Landing Page Pública | Página informativa y presentación del producto. |
| [`playstore/`](playstore/) | Metadatos Google Play | Configuración de Trusted Web Activity (TWA) para Play Store. |

---

## 🏗️ Arquitectura y Tecnologías

```
[ Cliente Móvil / PWA ] 
       │
       ├── Service Worker (Caché Offline / Assets locales)
       ├── Scanner Engine (Google ML Kit Barcode Detector)
       ├── UI Controllers (inventory-ui.js, analytics-ui.js, profile-ui.js)
       └── Sincronización en Memoria (0ms latencia optimista)
       │
       ▼ (HTTPS / WebSockets)
[ Firebase Cloud & Backend ]
       ├── Firebase Authentication (Sesión persistente y multi-tienda)
       ├── Realtime Database (Nodos particionados por determinante)
       └── Netlify CDN & Edge Functions (Generación de frases y assets)
```

* **Frontend**: HTML5 Semántico, CSS3, JavaScript ES6+ Modular Vanilla (sin dependencias pesadas de framework), Tailwind CSS.
* **Backend y Persistencia**: Firebase Authentication, Firebase Realtime Database.
* **Seguridad**: Reglas declarativas en [`database.rules.json`](database.rules.json) con validación estricta de pertenencia a la determinante.
* **Despliegue y CDN**: Netlify con cabeceras de seguridad CSP blindadas y reescritura SPA.

---

## 📁 Estructura del Repositorio

```
APP AGUILA/
├── index.html                           # Aplicación principal PWA (SPA)
├── landing.html                         # Página de bienvenida pública
├── privacy.html                         # Declaración de privacidad
├── reset.html                           # Recuperación de contraseña
├── google7a0829168ba6888e.html          # Token Google Search Console
├── manifest.json                        # Manifiesto PWA instalable
├── service-worker.js                    # Service Worker con caché offline
├── sitemap.xml                          # Mapa del sitio para buscadores
├── robots.txt                           # Reglas de indexación web
├── llms.txt                             # Especificación semántica para IAs
│
├── styles.css                           # Hoja de estilos principal
├── custom-styles.css                    # Estilos complementarios y modo oscuro
├── tailwind-built.css                   # Estilos compilados Tailwind
│
├── firebase-config.js                   # Configuración del SDK de Firebase
├── database.rules.json                  # Reglas de seguridad de Realtime Database
├── firebase.json                        # Configuración de despliegue Firebase
├── netlify.toml                         # Configuración de Netlify y cabeceras CSP
│
├── app-loader.js                        # Inicializador de arranque sincronizado
├── app.js                               # Orquestador general de la aplicación
├── auth.js                              # Flujo de autenticación y determinante
├── login.js                             # Controlador de interfaz de inicio de sesión
├── inventory-core.js                    # Núcleo y modelos de datos de inventario
├── inventory-ui.js                      # Renderizado de inventario, tarjetas y modales
├── inventory.js                         # Sincronización remota y métricas de inventario
├── refill-safe.js                       # Reabastecimiento seguro y salidas de anaquel
├── lote-mover.js                        # Traspasos atómicos entre bodegas
├── audit.js                             # Módulo de auditoría física por bodega
├── analytics.js                         # Algoritmos de consumo y promedios diarios
├── analytics-ui.js                      # Interfaz de analítica y métricas
├── excel-report.js                      # Generación de reportes Excel (.xlsx)
├── scanner-mlkit.js                     # Integración con Google ML Kit Barcode Detector
├── search-controller.js                 # Motor de búsqueda y filtrado de productos
├── listener-manager.js                  # Gestor anti-fugas de listeners RTDB
├── security-utils.js                    # Sanitización de datos y prevención de XSS
├── ui.js                                # Notificaciones (toasts) y modales comunes
├── system.js                            # Diagnóstico del sistema y estado de red
├── weather.js                           # Widget meteorológico para promotores
├── telemetry-auto.js                    # Monitor de rendimiento y telemetría
├── qa-runtime.js                        # Compuerta de emuladores locales de prueba
│
├── functions/                           # Cloud Functions de Firebase
│   └── index.js                         # Backend de funciones cloud
│
├── netlify/functions/                   # Serverless Functions de Netlify
│   └── generate-phrase.mts
│
├── playstore/                           # Metadatos para Google Play / TWA
│   ├── README.md
│   └── assetlinks.template.json
│
└── tests/                               # Suites de verificación automatizada (100% PASS)
    ├── qa-add-product-instant-totals.mjs      # Sincronización instantánea y Modo Ferrari
    ├── qa-daily-refill-average.mjs            # Precisión de promedios diarios (1 decimal)
    ├── qa-expiry-and-warehouse-selector.mjs   # Desacoplamiento de caducidades y bodegas
    ├── qa-promoter-app-improvements.mjs       # Traspasos, KPIs y filtros de promotor
    ├── qa-register-login-determinante.mjs     # Flujo de registro y autenticación
    └── rules.test.mjs                         # Pruebas de reglas de seguridad RTDB
```

---

## 🚀 Guía de Instalación y Despliegue

### 1. Clonar el Repositorio
```bash
git clone https://github.com/chivas11estar-ui/Aguila-inventario-pro.git
cd Aguila-inventario-pro
```

### 2. Configurar Firebase
Verifica que las credenciales de tu proyecto en [`firebase-config.js`](firebase-config.js) correspondan a tu instancia activa:

```javascript
const firebaseConfig = {
  apiKey: "TU_API_KEY",
  authDomain: "tu-proyecto.firebaseapp.com",
  databaseURL: "https://tu-proyecto-default-rtdb.firebaseio.com",
  projectId: "tu-proyecto",
  storageBucket: "tu-proyecto.firebasestorage.app",
  messagingSenderId: "TU_SENDER_ID",
  appId: "TU_APP_ID"
};

firebase.initializeApp(firebaseConfig);
```

### 3. Servidor Local
Para probar la app en tu equipo de desarrollo:

```bash
# Con Python 3:
python -m http.server 8080

# Con Node.js:
npx serve -l 8080 .
```

Abre en tu navegador: `http://localhost:8080`.

---

## 🧪 Suites de Pruebas Automatizadas

El proyecto incluye un conjunto de pruebas end-to-end con 100% de tasa de éxito:

```bash
# 1. Selector de bodegas con mercancía y caducidades en stock cero
node tests/qa-expiry-and-warehouse-selector.mjs

# 2. Sincronización en memoria de totales instantáneos y Modo Ferrari
node tests/qa-add-product-instant-totals.mjs

# 3. Precisión de promedios diarios de consumo (1 decimal)
node tests/qa-daily-refill-average.mjs

# 4. Flujo de inicio de sesión ágil y registro con determinante
node tests/qa-register-login-determinante.mjs

# 5. Flujos de promotor, traspasos entre bodegas y KPIs
node tests/qa-promoter-app-improvements.mjs
```

---

## 👤 Autor y Derechos de Autor

**José A. G. Betancourt**  
* 🐙 **GitHub**: [@chivas11estar-ui](https://github.com/chivas11estar-ui)  
* 📧 **Correo Electrónico**: chivas11estar@gmail.com  
* 🌐 **Sitio Web Oficial**: [aguilainventario.netlify.app](https://aguilainventario.netlify.app)

---

```
Copyright © 2026 José A. G. Betancourt. Todos los derechos reservados.
Queda prohibida la reproducción, distribución o modificación no autorizada de este software sin el consentimiento previo por escrito del autor.
```
