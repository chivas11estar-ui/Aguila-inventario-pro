# 🦅 Águila Inventario Pro

> **Sistema PWA de Gestión de Inventario Multi-Tienda y Multi-Lote para Promotores de Autoservicio.**  
> Alta velocidad en piso de ventas, sincronización en tiempo real con Firebase RTDB, escáner Google ML Kit, soporte offline completo e indexación web optimizada.

[![Netlify Status](https://api.netlify.com/api/v1/badges/e8fa5609-0d32-4d1a-8bb0-7c64a4da7992/deploy-status)](https://app.netlify.com/sites/aguilainventario/deploys)
![Firebase](https://img.shields.io/badge/Firebase-Realtime__DB-orange?logo=firebase)
![Auth](https://img.shields.io/badge/Firebase-Authentication-yellow?logo=firebase)
![Google ML Kit](https://img.shields.io/badge/Google-ML__Kit__Barcode-red?logo=google)
![PWA](https://img.shields.io/badge/PWA-Offline__First-blueviolet?logo=pwa)
![Netlify](https://img.shields.io/badge/Netlify-Edge__Functions-00C7B7?logo=netlify)
![Copyright](https://img.shields.io/badge/Copyright-©_2026_José_A._G._Betancourt-blue)

---

## 📋 Tabla de Contenidos
1. [Descripción General](#-descripción-general)
2. [Características Principales](#-características-principales)
3. [Arquitectura e Indexación Web (SEO / PWA)](#-arquitectura-e-indexación-web-seo--pwa)
4. [Estructura del Proyecto](#-estructura-del-proyecto)
5. [Tecnologías Utilizadas](#-tecnologías-utilizadas)
6. [Instalación y Configuración](#-instalación-y-configuración)
7. [Suites de Pruebas y Control de Calidad](#-suites-de-pruebas-y-control-de-calidad)
8. [Autor y Propiedad Intelectual](#-autor-y-propiedad-intelectual)

---

## 🦅 Descripción General

**Águila Inventario Pro** es una Progressive Web App (PWA) de nivel empresarial diseñada para resolver las presiones operativas del promotor de autoservicio: recepciones de mercancía contra reloj, conteo físico en bodegas con mala cobertura de red, reabastecimiento continuo de anaqueles y control estricto de fechas de caducidad.

La aplicación opera bajo un modelo **multi-tienda por determinante** con sincronización en memoria de latencia cero y persistencia garantizada en la nube con Firebase.

---

## ✨ Características Principales

### 🏢 Gestión Multi-Tienda y Sesión Ágil
* **Login sin fricción**: Autenticación rápida por correo y contraseña; la tienda asignada se asocia al perfil del usuario sin necesidad de teclear la determinante en cada inicio de sesión.
* **Aislamiento por Determinante**: Las tiendas están 100% particionadas (`3-8` caracteres alfanuméricos) en Firebase RTDB mediante reglas de seguridad declarativas.
* **Sesión offline y persistente**: Soporte para trabajar desconectado en pasillos o sótanos sin perder estado.

### 📦 Inventario Inteligente y Control Multi-Lote
* **Selector Dinámico de Bodegas**: El selector `#inventory-warehouse-select` muestra **exclusivamente las bodegas que tienen mercancía física activa (`cajas > 0`)**, eliminando el desorden de bodegas vacías.
* **Desacoplamiento de Caducidades en Stock Cero**: Los productos agotados (`stock = 0`) no generan falsas alarmas de caducidad ni alertas rojas innecesarias en los KPIs.
* **Edición Granular de Lotes**: Permite seleccionar y editar específicamente cualquier sub-lote de un producto sin afectar a los lotes restantes ni sobrescribir fechas futuras.
* **KPIs Interactivos**: 4 tarjetas resumen (Total cajas, Con existencia, Agotados, Próximos a caducar/Caducados) que actúan como filtros instantáneos al toque.

### 📥 Modo Ferrari (Recepción Ultrarrápida)
* **Alta acumulativa inmediata**: Al escanear y registrar mercancía entrante en `📥 Recepción`, el stock global y las tarjetas se actualizan al instante (0ms de latencia en memoria).
* **Consistencia atómica**: La mutación local optimista se reconcilia suavemente con el snapshot remoto de Firebase sin parpadeos ni duplicidad de lotes.

### 🔄 Relleno Seguro y Salidas (`refill-safe.js`)
* **Deducción precisa**: El reabastecimiento desde bodega descuenta el stock del lote seleccionado con protección contra doble clic y re-entrancia (<1500ms).
* **Promedio Diario Inteligente**: Cálculo matemático dinámico con precisión de 1 decimal (ej. `4.5 pzs/día`), normalizando divisores de rotación desde el día 1 hasta una ventana de 30 días.

### 🚚 Traspasos Atómicos entre Bodegas (`lote-mover.js`)
* **Mover mercancía entre ubicaciones**: Traspaso seguro de lotes o fracciones de lote entre bodegas estándar o personalizadas con rollback inmediato si ocurre un fallo de red.

### 📷 Escáner Profesional (Google ML Kit Barcode API)
* **Detección instantánea**: Compatibilidad nativa con códigos EAN-13, UPC-A, Code 128, Data Matrix y QR.
* **Retroalimentación sensitiva**: Sonido y vibración háptica al confirmar lectura.

### 📊 Auditoría y Reportes Excel
* **Conteo físico por bodega**: Compara existencias físicas contra inventario en sistema y genera reportes de discrepancia.
* **Exportación Excel profesional**: Generación en cliente de hojas de cálculo `.xlsx` estructuradas con formato numérico contable.

---

## 🌐 Arquitectura e Indexación Web (SEO / PWA)

El proyecto incluye soporte integral de estándares modernos para motores de búsqueda, rastreadores de Inteligencia Artificial y compatibilidad con tiendas de aplicaciones móviles:

| Archivo / Endpoint | Función y Relevancia |
| :--- | :--- |
| [`manifest.json`](manifest.json) | Manifiesto PWA con configuración para instalación en Android, iOS y escritorio. |
| [`service-worker.js`](service-worker.js) | Estrategia de caché *cache-first* para carga instantánea y operación sin conexión. |
| [`google7a0829168ba6888e.html`](google7a0829168ba6888e.html) | Verificación de propiedad en **Google Search Console** y vinculación de dominio. |
| [`sitemap.xml`](sitemap.xml) | Mapa del sitio XML con rutas públicas canónicas para indexación en Google. |
| [`robots.txt`](robots.txt) | Directivas de rastreo para motores de búsqueda. |
| [`llms.txt`](llms.txt) | Resumen semántico estructurado para indexación por modelos de lenguaje e IAs (ChatGPT, Gemini, Perplexity). |
| [`privacy.html`](privacy.html) | Política de privacidad requerida para Google Search Console y Play Store (TWA). |
| [`landing.html`](landing.html) | Página de bienvenida pública para presentación de la plataforma. |
| [`playstore/`](playstore/) | Plantillas de `assetlinks.json` para empaquetado TWA (Trusted Web Activity) en Google Play. |

---

## 📁 Estructura del Proyecto

```
APP AGUILA/
├── index.html                           # Aplicación principal SPA / PWA
├── landing.html                         # Página de aterrizaje pública
├── privacy.html                         # Política de privacidad (Google / PWA)
├── reset.html                           # Flujo de recuperación de contraseña
├── google7a0829168ba6888e.html          # Token de verificación Google Search Console
├── manifest.json                        # Manifiesto de PWA instalable
├── service-worker.js                    # Service Worker con caché offline
│
├── sitemap.xml                          # Mapa de sitio para motores de búsqueda
├── robots.txt                           # Reglas de indexación web
├── llms.txt                             # Especificación semántica para agentes e IA
│
├── styles.css                           # Estilos base de la interfaz
├── custom-styles.css                    # Estilos complementarios y modo oscuro
├── tailwind-built.css                   # Hoja de estilos compilada con Tailwind
│
├── firebase-config.js                   # Inicialización del cliente Firebase SDK
├── database.rules.json                  # Reglas de seguridad declarativas RTDB
├── firebase.json                        # Configuración de despliegue Firebase
├── netlify.toml                         # Configuración de hosting y Edge Functions
│
├── app-loader.js                        # Secuencia de arranque sincronizada
├── app.js                               # Controlador central de la aplicación
├── auth.js                              # Flujo de autenticación y validación de determinante
├── login.js                             # Controlador de interfaz de inicio de sesión
├── inventory-core.js                    # Núcleo de datos y transformaciones de inventario
├── inventory-ui.js                      # Renderizado de tarjetas, modales y selector de bodegas
├── inventory.js                         # Sincronización en tiempo real y cálculo de KPIs
├── refill-safe.js                       # Reabastecimiento seguro, control de stock y salidas
├── lote-mover.js                        # Traspasos atómicos de lotes entre bodegas
├── audit.js                             # Módulo de auditoría física por bodega
├── analytics.js                         # Algoritmos de promedios de venta y rotación
├── analytics-ui.js                      # Visualización de analítica operativa
├── excel-report.js                      # Generador de reportes en formato Excel (.xlsx)
├── scanner-mlkit.js                     # Integración con Google ML Kit Barcode Detector
├── search-controller.js                 # Motor de búsqueda y filtrado de productos
├── listener-manager.js                  # Gestor anti-fugas de listeners de Firebase
├── security-utils.js                    # Sanitización de entradas y prevención XSS
├── ui.js                                # Notificaciones (toasts) y modales comunes
├── system.js                            # Diagnóstico del sistema y estado de conexión
├── weather.js                           # Widget de clima para promotores
├── phrases.js / ai-phrases.js           # Frases motivacionales dinámicas
├── telemetry-auto.js                    # Telemetría de rendimiento
├── qa-runtime.js                        # Compuerta de seguridad para emuladores locales
│
├── functions/                           # Cloud Functions de Firebase
│   └── index.js                         # Funciones backend del sistema
│
├── netlify/functions/                   # Netlify Functions (generación de frases con IA)
│   └── generate-phrase.mts
│
├── playstore/                           # Metadatos para Google Play / TWA
│   ├── README.md
│   └── assetlinks.template.json
│
└── tests/                               # Suites de verificación automatizada (100% PASS)
    ├── qa-add-product-instant-totals.mjs      # Sincronización en memoria y Modo Ferrari
    ├── qa-daily-refill-average.mjs            # Precisión decimal en promedios diarios
    ├── qa-expiry-and-warehouse-selector.mjs   # Desacoplamiento de caducidades y selector
    ├── qa-promoter-app-improvements.mjs       # Flujos de promotor, traspasos y KPIs
    ├── qa-register-login-determinante.mjs     # Registro con determinante y login ágil
    └── rules.test.mjs                         # Pruebas de reglas de seguridad Firebase
```

---

## 🛠️ Tecnologías Utilizadas

* **Frontend**: HTML5 Semántico, CSS3, JavaScript ES6+ Modular, Tailwind CSS.
* **Caché y PWA**: Service Worker API, Cache Storage API, Web App Manifest.
* **Backend y Base de Datos**: Firebase Realtime Database (RTDB), Firebase Authentication.
* **APIs de Hardware**: Barcode Detection API (Google ML Kit), Web Vibration API, Web Audio API, Geolocation API.
* **Infraestructura y CI/CD**: Netlify Hosting, Netlify Edge Functions, GitHub Actions.
* **Reportes**: SheetJS (`xlsx`) para generación de libros de cálculo en el cliente.

---

## 🚀 Instalación y Configuración

### 1. Clonar el Repositorio
```bash
git clone https://github.com/chivas11estar-ui/Aguila-inventario-pro.git
cd Aguila-inventario-pro
```

### 2. Configurar Firebase
Asegúrate de que [`firebase-config.js`](firebase-config.js) contenga las credenciales de tu proyecto Firebase:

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

### 3. Ejecución Local
Puedes servir la aplicación con cualquier servidor web estático:

```bash
# Con Python 3
python -m http.server 8080

# O con Node.js
npx serve -l 8080 .
```

Abre en tu navegador: `http://localhost:8080`.

---

## 🧪 Suites de Pruebas y Control de Calidad

El proyecto cuenta con suites de pruebas unitarias y de integración end-to-end con cobertura completa (100% de aprobación):

```bash
# 1. Verificación de Lógica de Caducidades y Selector de Bodegas
node tests/qa-expiry-and-warehouse-selector.mjs

# 2. Sincronización en Memoria de Totales Instantáneos y Modo Ferrari
node tests/qa-add-product-instant-totals.mjs

# 3. Precisión de Promedios Diarios de Relleno (con 1 decimal)
node tests/qa-daily-refill-average.mjs

# 4. Flujo de Registro con Determinante e Inicio de Sesión
node tests/qa-register-login-determinante.mjs

# 5. Mejoras de Promotor y Traspasos entre Bodegas
node tests/qa-promoter-app-improvements.mjs
```

---

## 👤 Autor y Propiedad Intelectual

**José A. G. Betancourt**  
* 🐙 **GitHub**: [@chivas11estar-ui](https://github.com/chivas11estar-ui)  
* 📧 **Contacto**: chivas11estar@gmail.com  
* 🌐 **Sitio Web Oficial**: [aguilainventario.netlify.app](https://aguilainventario.netlify.app)

*Copyright © 2026 José A. G. Betancourt. Todos los derechos reservados.*
