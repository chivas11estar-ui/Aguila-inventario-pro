# Reporte de Auditoría Especializada de Errores — Águila Inventario Pro

**Fecha de auditoría:** 19 de octubre de 2026  
**Directorio auditado:** `c:\Users\chiva\OneDrive\Documentos\aguila inventario\APP AGUILA`  
**Cambio funcional aplicado (R1):** Se eliminó el requisito y el campo de `"determinante"` en el flujo de inicio de sesión (`index.html`, `auth.js`, `login.js`, `qa-runtime.js`), manteniendo resolución automática desde el perfil del usuario en Firebase o un valor seguro vacío (`""`) por defecto en todos los estados globales, verificado mediante `scripts/verify-login-no-determinante.mjs`.  
**Actualización adicional:** Se actualizaron los encabezados de `Copyright © 2026 José A. G. Betancourt` en todos los módulos que conservaban `2025`.

---

## Resumen Ejecutivo por Especialidad

| Área de Especialidad | Críticos | Altos | Medios | Bajos | Total |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **1. Autenticación, Sesión y Control de Acceso** | 0 | 2 | 2 | 1 | **5** |
| **2. Lógica de Inventario y Manejo de Datos** | 1 | 3 | 4 | 2 | **10** |
| **3. Interfaz de Usuario (UI/UX) y Flujos de Navegación** | 0 | 2 | 3 | 1 | **6** |
| **4. Rendimiento, Seguridad y Manejo de Errores** | 2 | 2 | 2 | 1 | **7** |
| **Total general** | **3** | **9** | **11** | **5** | **28** |

---

## Área 1: Autenticación, Sesión y Control de Acceso

### AUTH-01 — Desincronización entre la sesión local (`localStorage`) y Firebase Auth
- **Área de especialidad:** Autenticación y Sesión
- **Severidad:** Alto
- **Ubicación exacta:** `APP AGUILA/login.js` (líneas 68–81, 294–325: `saveSession`, `isSessionValid`) y `APP AGUILA/auth.js` (líneas 490–512: `startAuthStateObserver`)
- **Explicación del problema / Pasos para reproducirlo:**
  1. `login.js` guarda una sesión con expiración de 7 días en `localStorage` bajo la clave `aguila_auth_session` y expone `window.isSessionValid()`.
  2. Sin embargo, ningún módulo de arranque (`auth.js`, `app-loader.js`) invoca `window.isSessionValid()`. El arranque depende únicamente de `firebase.auth().onAuthStateChanged()`.
  3. Si el usuario recarga la página (F5), `onAuthStateChanged` entra directamente a `loadUserData(user.uid)` sin renovar ni validar `aguila_auth_session` en `localStorage`. Pasados 7 días, `isSessionValid()` devuelve `false` y borra la sesión local aunque Firebase Auth siga activo en IndexedDB.
- **Impacto en la aplicación:** Estado de sesión dual e inconsistente: cualquier módulo o prueba que consulte `window.isSessionValid()` tras 7 días o tras un inicio por sesión persistida obtendrá `false` aunque el usuario esté dentro de la aplicación.
- **Propuesta de solución:** Integrar `isSessionValid()` dentro de `startAuthStateObserver()` en `auth.js` (forzando `logout()` si la sesión local expiró, o renovando `saveSession()` al restaurar sesión con `loadUserData()`).

---

### AUTH-02 — `getCachedDeterminante()` ignora el mapa multi-tienda `usuarios/$uid/determinantes`
- **Área de especialidad:** Autenticación y Sesión
- **Severidad:** Alto
- **Ubicación exacta:** `APP AGUILA/inventory-core.js` (líneas 39–56: `getCachedDeterminante`)
- **Explicación del problema / Pasos para reproducirlo:**
  1. Las reglas de Firebase (`database.rules.json` líneas 19–20) y `login.js` soportan usuarios con múltiples tiendas almacenadas en `usuarios/$uid/determinantes/$det = true`.
  2. Sin embargo, `getCachedDeterminante()` en `inventory-core.js` (línea 48) solo lee las propiedades escalares:
     ```javascript
     const rawDet = snapshot.val()?.determinante ?? snapshot.val()?.determinanteTienda;
     ```
  3. Si `window.INVENTORY_CORE.determinante` aún no fue poblado y el perfil del usuario en RTDB solo tiene el nodo `determinantes: { "5232": true }`, `getCachedDeterminante()` retorna `null`.
- **Impacto en la aplicación:** `cargarInventario()` aborta silenciosamente en la línea 880 sin mostrar mensaje de error, dejando la pantalla de inventario vacía.
- **Propuesta de solución:** Actualizar `getCachedDeterminante()` en `inventory-core.js` para usar también `window.PROFILE_STATE?.determinante` y extraer la primera clave activa de `snapshot.val()?.determinantes` como respaldo.

---

### AUTH-03 — Evento de cierre de sesión con nombre distinto entre emisor y receptor
- **Área de especialidad:** Autenticación y Sesión
- **Severidad:** Medio
- **Ubicación exacta:** `APP AGUILA/login.js` (línea 285: `window.dispatchEvent(new CustomEvent('aguila:logout'))`) y `APP AGUILA/auth.js` (líneas 96–113: `fallbackLogout`)
- **Explicación del problema / Pasos para reproducirlo:**
  1. Al cerrar sesión mediante `login.js`, se emite el evento personalizado `'aguila:logout'`.
  2. Sin embargo, `fallbackLogout()` en `auth.js` no emite `'aguila:logout'`, y al hacer `logout()` desde `auth.js` no se reinician los intervalos en segundo plano de módulos ya cargados (como `weather.js` o `analytics.js`).
- **Impacto en la aplicación:** Si un usuario cierra sesión e inicia con otra cuenta sin refrescar el navegador, quedan cachés en memoria (`_catalogCache`, frases motivacionales y timers) de la sesión previa.
- **Propuesta de solución:** Estandarizar el evento `'aguila:logout'` en ambos flujos y suscribir los módulos con estado en memoria (`phrases.js`, `weather.js`, `inventory-core.js`) para limpiar cachés al recibirlo.

---

### AUTH-04 — Registro de usuario no limpia ni cierra sesión si falla la escritura en RTDB por causa distinta a `PERMISSION_DENIED`
- **Área de especialidad:** Autenticación y Sesión
- **Severidad:** Medio
- **Ubicación exacta:** `APP AGUILA/auth.js` (líneas 232–259: `handleRegister`)
- **Explicación del problema / Pasos para reproducirlo:**
  1. `handleRegister()` crea primero el usuario en Firebase Auth (`createUserWithEmailAndPassword`), lo cual autentica automáticamente la cuenta recién creada.
  2. Inmediatamente intenta escribir en `usuarios/${userCreated.uid}`.
  3. En el bloque `catch` (línea 252), solo elimina el usuario de Auth si `error.message.includes('PERMISSION_DENIED')`. Si ocurre un corte de red o timeout al guardar el nodo en RTDB, la cuenta queda creada en Firebase Auth pero **sin nodo en `usuarios/$uid`**.
  4. Cuando el usuario intenta iniciar sesión posteriormente, `login.js` rechaza el acceso con: `"Perfil de base de datos no encontrado. Regístrate de nuevo"`, pero tampoco puede volver a registrarse porque el correo ya existe (`auth/email-already-in-use`).
- **Impacto en la aplicación:** Cuentas "huérfanas" bloqueadas permanentemente tras un fallo de red durante el registro.
- **Propuesta de solución:** En `handleRegister`, hacer rollback (`userCreated.delete()`) ante cualquier fallo al crear el perfil inicial en `usuarios/$uid`, o recrear automáticamente el nodo básico del perfil en el primer login si no existe.

---

### AUTH-05 — Fragmentación de la propiedad `determinante` en 5 objetos globales distintos
- **Área de especialidad:** Autenticación y Sesión
- **Severidad:** Bajo
- **Ubicación exacta:**
  - `APP AGUILA/auth.js` (líneas 375–385)
  - `APP AGUILA/inventory-core.js` (línea 11: `window.INVENTORY_CORE.determinante`)
  - `APP AGUILA/inventory.js` (línea 12: `window.INVENTORY_STATE.determinante`)
  - `APP AGUILA/analytics.js` (línea 7: `window.ANALYTICS_STATE.determinante`)
  - `APP AGUILA/lote-mover.js` (línea 37: `getUserDeterminante()`)
- **Explicación del problema / Pasos para reproducirlo:** Cada módulo consulta una variable global distinta para obtener la tienda activa (`PROFILE_STATE`, `INVENTORY_STATE`, `INVENTORY_CORE`, `ANALYTICS_STATE`, `inventoryStore`).
- **Impacto en la aplicación:** Dificulta el mantenimiento y provoca que, si un módulo se reinicia parcialmente (por ejemplo en `logout` donde `fallbackLogout` no limpiaba `INVENTORY_CORE.determinante`), los módulos queden desincronizados.
- **Propuesta de solución:** Centralizar la lectura en un único getter global `window.getActiveDeterminante()` que devuelva siempre el valor normalizado desde una sola fuente de verdad.

---

## Área 2: Lógica de Inventario y Manejo de Datos

### INV-01 — Colisión de `loteId` por truncado de Base64 a 30 caracteres en nombres de bodega largos
- **Área de especialidad:** Lógica de Inventario y Manejo de Datos
- **Severidad:** Crítico
- **Ubicación exacta:** `APP AGUILA/inventory-core.js` (líneas 174–183: `generarLoteId`)
- **Explicación del problema / Pasos para reproducirlo:**
  1. `generarLoteId(bodega, fechaCaducidad)` concatena `` `${b}_${f}` ``, lo codifica en Base64 y lo corta con `.substring(0, 30)`:
     ```javascript
     return btoa(unescape(encodeURIComponent(raw)))
       .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
       .substring(0, 30);
     ```
  2. Como Base64 utiliza 4 caracteres por cada 3 bytes de entrada, 30 caracteres Base64 representan únicamente los **primeros 22 caracteres ASCII** de `${bodega}_${fechaCaducidad}`.
  3. Si el nombre de la bodega tiene 21 o más caracteres (por ejemplo `"Almacen General Norte"`), la fecha de caducidad completa queda fuera de los primeros 30 caracteres:
     - `generarLoteId("Almacen General Norte", "2026-05-01")` → `"QWxtYWNlbiBHZW5lcmFsIE5vcnRlXz"`
     - `generarLoteId("Almacen General Norte", "2026-12-31")` → `"QWxtYWNlbiBHZW5lcmFsIE5vcnRlXz"`
- **Impacto en la aplicación:** Pérdida y corrupción silenciosa de inventario: lotes con distintas fechas de caducidad en la misma bodega sobrescriben o fusionan el mismo nodo en Firebase (`productos/$det/$codigo/lotes/$loteId`).
- **Propuesta de solución:** Eliminar `.substring(0, 30)` (Firebase Realtime Database permite claves de hasta 768 bytes) o concatenar un hash determinista corto (CRC32/FNV-1a) de la cadena completa al final del identificador.

---

### INV-02 — Error de límite flotante (`-0.01`) en `modificarStock` provoca rechazo `PERMISSION_DENIED` en Firebase
- **Área de especialidad:** Lógica de Inventario y Manejo de Datos
- **Severidad:** Alto
- **Ubicación exacta:** `APP AGUILA/inventory-core.js` (líneas 527–536: `modificarStock`) y `APP AGUILA/database.rules.json` (líneas 40 y 58)
- **Explicación del problema / Pasos para reproducirlo:**
  1. Al restar stock en `modificarStock`, la validación de stock insuficiente es:
     ```javascript
     if (operacion === 'restar') {
       resultado = stock - qty;
       if (resultado < -0.01) return undefined;
     }
     resultado = parseFloat(resultado.toFixed(2));
     ```
  2. Si `stock` es `0` y `qty` es `0.01` (o si `stock - qty === -0.01`), la condición `-0.01 < -0.01` es **`false`**.
  3. La transacción asigna `-0.01` tanto a `lote.stock` como a `current.stockTotal` (si era el único lote).
  4. Al enviarse a Firebase, la regla de seguridad `.validate: "newData.isNumber() && newData.val() >= 0"` rechaza la escritura con `PERMISSION_DENIED`.
- **Impacto en la aplicación:** En lugar de mostrar el aviso controlado de `"Stock insuficiente"`, la operación falla con un error crudo de permisos de base de datos.
- **Propuesta de solución:** Cambiar la validación a `if (resultado < -0.0001) return undefined;` y aplicar `resultado = Math.max(0, parseFloat(resultado.toFixed(2)));` antes de escribir en el nodo de la transacción.

---

### INV-03 — Deducción parcial silenciosa en `modificarStockMultiLote`
- **Área de especialidad:** Lógica de Inventario y Manejo de Datos
- **Severidad:** Medio
- **Ubicación exacta:** `APP AGUILA/inventory-core.js` (líneas 608–639: `modificarStockMultiLote`)
- **Explicación del problema / Pasos para reproducirlo:**
  1. En la línea 609 se valida `if (stockDisponible + 0.01 < cantidadSolicitada) return undefined;` y al final del ciclo (línea 638) `if (pendiente > 0.01) return undefined;`.
  2. Si un usuario solicita descontar `1.00` cajas y solo existen `0.99` cajas disponibles, la transacción descuenta `0.99`, deja `pendiente = 0.01` (que no es `> 0.01`) y confirma la transacción como exitosa.
- **Impacto en la aplicación:** Se registra en movimientos la salida de la cantidad solicitada completa aunque del inventario real se descontó ligeramente menos.
- **Propuesta de solución:** Usar una tolerancia de punto flotante estricta (`1e-6`) en vez de `0.01` para no permitir faltantes de centésimas de caja.

---

### INV-04 — Ruta de respaldo inválida `inventario/$determinante` en `inventory.js`
- **Área de especialidad:** Lógica de Inventario y Manejo de Datos
- **Severidad:** Alto
- **Ubicación exacta:** `APP AGUILA/inventory.js` (línea 93: `loadInventory`)
- **Explicación del problema / Pasos para reproducirlo:**
  1. Si `window.cargarInventario` no está disponible al llamarse `loadInventory()`, el código ejecuta un fallback que apunta a:
     ```javascript
     const inventoryRef = firebase.database().ref('inventario/' + determinante);
     ```
  2. En `database.rules.json`, el nodo raíz tiene `".read": false` y la colección real se llama `productos/$determinante` (no existe ninguna regla para `inventario/$determinante`).
- **Impacto en la aplicación:** Si se ejecuta la ruta fallback de `inventory.js`, Firebase bloquea inmediatamente la lectura con `PERMISSION_DENIED`.
- **Propuesta de solución:** Cambiar `'inventario/' + determinante` por `'productos/' + determinante` en `APP AGUILA/inventory.js` línea 93.

---

### INV-05 — Discrepancia de esquema en `lote-mover.js` (`codigoBarras` vs `productoCodigo`)
- **Área de especialidad:** Lógica de Inventario y Manejo de Datos
- **Severidad:** Medio
- **Ubicación exacta:** `APP AGUILA/lote-mover.js` (líneas 272–281), `APP AGUILA/database.rules.json` (líneas 102, 109–111) y `APP AGUILA/functions/index.js` (línea 61)
- **Explicación del problema / Pasos para reproducirlo:**
  1. Al transferir cajas entre bodegas, `lote-mover.js` registra el movimiento en `movimientos/$det` usando la propiedad `codigoBarras: safeCode` y `cajasMovidas: cantidad`.
  2. Sin embargo, `database.rules.json` indexa y valida `productoCodigo` y `piezasMovidas`, `refill-safe.js` escribe `productoCodigo`, y las Cloud Functions (`functions/index.js` línea 61) leen `dataAfter.productoCodigo`.
- **Impacto en la aplicación:** Los movimientos de traspaso entre bodegas no quedan indexados por código de producto en consultas de historial ni en funciones de backend.
- **Propuesta de solución:** Incluir `productoCodigo: safeCode` (además de `codigoBarras` por retrocompatibilidad) en el objeto enviado a `movimientos/$det` dentro de `lote-mover.js`.

---

### INV-06 — Desfase de zona horaria (UTC vs hora local) en cálculo de días de caducidad
- **Área de especialidad:** Lógica de Inventario y Manejo de Datos
- **Severidad:** Medio
- **Ubicación exacta:** `APP AGUILA/inventory.js` (líneas 266–268) y `APP AGUILA/inventory-ui.js` (líneas 340–343)
- **Explicación del problema / Pasos para reproducirlo:**
  1. Las fechas de caducidad se guardan en formato ISO `YYYY-MM-DD` (ej. `"2026-10-20"`).
  2. En ambos archivos se instancia `new Date(bodega.fechaCaducidad)`. En el estándar ECMAScript, `new Date("YYYY-MM-DD")` sin hora se interpreta como **medianoche UTC (`00:00:00Z`)**, que en México (UTC-6) equivale a las **18:00 horas del día anterior**.
  3. Al restar `new Date().getTime()`, a partir de las 6:00 PM todos los lotes pierden 1 día adicional de vigencia.
- **Impacto en la aplicación:** Lotes vigentes se etiquetan prematuramente como `"VENCIDO"` o `"CRÍTICO"` un día antes de su fecha real.
- **Propuesta de solución:** Parsear la fecha en hora local usando `new Date(bodega.fechaCaducidad + 'T00:00:00')` o utilizar las utilidades locales de `date-utils.js`.

---

### INV-07 — Código muerto en `limpiarLotesAgotados()` y exportaciones duplicadas
- **Área de especialidad:** Lógica de Inventario y Manejo de Datos
- **Severidad:** Bajo
- **Ubicación exacta:** `APP AGUILA/inventory-core.js` (líneas 1097–1105 y 1133–1136)
- **Explicación del problema / Pasos para reproducirlo:**
  1. La función `limpiarLotesAgotados()` filtra los lotes con `stock <= 0` en una constante local `lotesAgotados` pero no realiza ninguna operación en Firebase ni retorna nada.
  2. En las líneas 1133–1136 se asignan dos veces seguidas `window.limpiarLotesAgotados` y `window.consolidarLotes`.
- **Impacto en la aplicación:** Si se invoca `window.limpiarLotesAgotados()`, no limpia ningún lote agotado en la base de datos ni en memoria.
- **Propuesta de solución:** Implementar la eliminación de nodos `lotes/$loteId` con `stock <= 0` (conservando al menos el lote `General` si el producto sigue en catálogo) y eliminar las dos líneas de exportación duplicadas.

---

### INV-08 — Bandera `requiereReconciliacion: true` huérfana sin proceso de reconciliación
- **Área de especialidad:** Lógica de Inventario y Manejo de Datos
- **Severidad:** Bajo
- **Ubicación exacta:** `APP AGUILA/refill-safe.js` (línea 85)
- **Explicación del problema / Pasos para reproducirlo:** Cuando falla la confirmación del paso 2 del relleno seguro (después de haber modificado el stock en Firebase), `refill-safe.js` intenta marcar el movimiento pendiente con `requiereReconciliacion: true`. No existe en ningún archivo del proyecto código que consulte, liste o repare los registros con `requiereReconciliacion: true`.
- **Impacto en la aplicación:** Movimientos interrumpidos por pérdida de conexión quedan en estado inconsistente sin alerta ni herramienta de recuperación para el usuario o supervisor.
- **Propuesta de solución:** Al iniciar `cargarInventario()`, verificar si existen movimientos recientes en `movimientos/$det` con `tipo === 'operacion_pendiente'` o `requiereReconciliacion === true` y mostrar un aviso para confirmarlos o revertirlos.

---

### INV-09 — Listener `.on('value')` sobre la colección completa `productos/$determinante`
- **Área de especialidad:** Lógica de Inventario y Manejo de Datos
- **Severidad:** Medio
- **Ubicación exacta:** `APP AGUILA/inventory-core.js` (líneas 889–935: `cargarInventario`)
- **Explicación del problema / Pasos para reproducirlo:** Aunque el encabezado del archivo indica `"OPTIMIZADO: Lecturas bajo demanda (Sin Listeners Masivos)"`, `cargarInventario()` mantiene un listener `inventoryRef.on('value', ...)` sobre toda la rama `productos/$det`. Cada ajuste de 1 pieza en cualquier lote descarga nuevamente el árbol completo de productos de la tienda y reconstruye todo el DOM del inventario.
- **Impacto en la aplicación:** Alto consumo de datos móviles y parpadeo/re-renderizado completo de la lista de inventario tras cada movimiento.
- **Propuesta de solución:** Aplicar debounce (p. ej. 250 ms) al callback de `on('value')` o escuchar eventos granulares (`child_changed`, `child_added`, `child_removed`) actualizando únicamente el producto modificado en `window.INVENTORY_STATE.productos`.

---

### INV-10 — Categoría de catálogo forzada si no está en la lista cerrada de `database.rules.json`
- **Área de especialidad:** Lógica de Inventario y Manejo de Datos
- **Severidad:** Alto
- **Ubicación exacta:** `APP AGUILA/database.rules.json` (líneas 83–85) vs `APP AGUILA/inventory-core.js` (líneas 286–305: `sincronizarProductoEnCatalogo`)
- **Explicación del problema / Pasos para reproducirlo:**
  1. `database.rules.json` exige en `catalogoProductos/$codigoBarras/categoria`:
     ```json
     ".validate": "newData.isString() && (newData.val() == 'General' || newData.val() == 'Botanas' || newData.val() == 'Galletas' || newData.val() == 'Cereales' || newData.val() == 'Cacahuates' || newData.val() == 'Dulces')"
     ```
  2. Si un producto recibe cualquier otra categoría (o cadena vacía), la escritura en `catalogoProductos` es rechazada por Firebase con `PERMISSION_DENIED`.
- **Impacto en la aplicación:** Fallo al sincronizar productos nuevos con el catálogo global si la categoría no coincide exactamente con una de las 6 cadenas permitidas.
- **Propuesta de solución:** Normalizar `categoria` en `sincronizarProductoEnCatalogo()` contra el conjunto permitido (`['General', 'Botanas', 'Galletas', 'Cereales', 'Cacahuates', 'Dulces']`), usando `'General'` como fallback.

---

## Área 3: Interfaz de Usuario (UI/UX) y Flujos de Navegación

### UI-01 — Llamada a función inexistente `cerrarModalCrearProducto()` en `index.html`
- **Área de especialidad:** Interfaz de Usuario (UI/UX) y Flujos de Navegación
- **Severidad:** Alto
- **Ubicación exacta:** `APP AGUILA/index.html` (líneas 310–356, específicamente línea 315)
- **Explicación del problema / Pasos para reproducirlo:**
  1. En `index.html` existe el modal `#create-product-modal`, cuyo botón de cierre (`✕`) tiene el atributo:
     ```html
     <button type="button" onclick="cerrarModalCrearProducto()">✕</button>
     ```
  2. La función `cerrarModalCrearProducto` no está declarada en ningún archivo JavaScript del proyecto. Además, los botones `#save-product-modal-btn` (línea 351) y `#close-product-modal-btn` (línea 352) tampoco tienen listeners asociados.
- **Impacto en la aplicación:** Si se muestra el modal `#create-product-modal`, hacer clic en cerrar lanza `Uncaught ReferenceError: cerrarModalCrearProducto is not defined` y el usuario no puede cerrarlo.
- **Propuesta de solución:** Eliminar el modal huérfano `#create-product-modal` de `index.html` (ya que el alta de productos se realiza en la pestaña `#tab-add`) o definir `window.cerrarModalCrearProducto` y los listeners de sus botones en `ui.js`.

---

### UI-02 — `switchTab('add')` al editar producto pierde la sincronización visual de la barra de navegación inferior
- **Área de especialidad:** Interfaz de Usuario (UI/UX) y Flujos de Navegación
- **Severidad:** Medio
- **Ubicación exacta:** `APP AGUILA/inventory-ui.js` (líneas 448–465: `editarProducto`), `APP AGUILA/inventory.js` (línea 446) y `APP AGUILA/ui.js` (función `switchTab`)
- **Explicación del problema / Pasos para reproducirlo:**
  1. Al pulsar el botón de editar sobre un producto del inventario, `editarProducto()` llama a `window.switchTab('add')` y cambia el título `#tab-add h2` a `'✏️ Editar Producto'`.
  2. Si el usuario cambia luego a otra pestaña y regresa a `"Agregar"` desde la barra inferior, el formulario conserva los datos del producto que se estaba editando y el título `'✏️ Editar Producto'` en lugar de limpiarse para un nuevo registro.
- **Impacto en la aplicación:** Confusión del usuario al intentar registrar un producto nuevo después de haber pulsado "Editar", pudiendo sobrescribir un lote existente por accidente.
- **Propuesta de solución:** Al cambiar manualmente a la pestaña `add` desde la barra de navegación, restablecer el formulario `#add-product-form` y restaurar el encabezado original si no viene de la acción `editarProducto`.

---

### UI-03 — Triple disparo potencial de eventos en el autocompletado de `refill-safe.js`
- **Área de especialidad:** Interfaz de Usuario (UI/UX) y Flujos de Navegación
- **Severidad:** Medio
- **Ubicación exacta:** `APP AGUILA/refill-safe.js` (líneas 198–210)
- **Explicación del problema / Pasos para reproducirlo:**
  1. En las sugerencias de búsqueda del módulo de relleno, cada `.suggestion-item` registra tres listeners simultáneos (`pointerdown`, `mousedown`, `click`).
  2. Aunque usa una bandera local `let handled = false` por ítem, en dispositivos táctiles con scroll vertical sobre la lista de sugerencias, `pointerdown` se dispara inmediatamente al tocar la pantalla para hacer scroll, seleccionando el producto accidentalmente antes de que el usuario pueda desplazar la lista.
- **Impacto en la aplicación:** En teléfonos móviles no es posible hacer scroll dentro del menú desplegable de sugerencias sin que se seleccione el primer producto que toque el dedo.
- **Propuesta de solución:** Escuchar únicamente el evento `click` (o verificar en `pointerup` que el desplazamiento entre `pointerdown` y `pointerup` sea menor a 8 px).

---

### UI-04 — El modal dinámico `#lote-mover-modal` no permite cerrar con tecla `Escape` ni clic en el fondo
- **Área de especialidad:** Interfaz de Usuario (UI/UX) y Flujos de Navegación
- **Severidad:** Bajo
- **Ubicación exacta:** `APP AGUILA/lote-mover.js` (líneas 120–215)
- **Explicación del problema / Pasos para reproducirlo:** El modal creado dinámicamente para transferir stock entre bodegas solo se cierra mediante el botón `"Cancelar"`, ignorando la tecla `Escape` o el clic en el overlay exterior.
- **Impacto en la aplicación:** Menor accesibilidad y consistencia de navegación en escritorio y dispositivos con teclado.
- **Propuesta de solución:** Añadir listener al overlay (`if (e.target === modalOverlay) cerrar()`) y a `keydown` para `e.key === 'Escape'`.

---

### UI-05 — Duplicación de funciones de renderizado de frases motivacionales (`phrases.js`)
- **Área de especialidad:** Interfaz de Usuario (UI/UX) y Flujos de Navegación
- **Severidad:** Medio
- **Ubicación exacta:** `APP AGUILA/phrases.js` (líneas 120–150: `renderPhrasesList` y líneas 270–305: `window.renderMotivationalPhrasesList`)
- **Explicación del problema / Pasos para reproducirlo:**
  1. `phrases.js` define `renderPhrasesList()` apuntando a `#phrases-list` con estilos inline claros (`color: #1f2937; border-bottom: 1px solid #f3f4f6`).
  2. Más abajo (línea 270) define otra función casi idéntica `window.renderMotivationalPhrasesList` que apunta a `#custom-phrases-list || #phrases-list`, también con colores fijos de modo claro (`color: #1f2937`).
- **Impacto en la aplicación:** En modo oscuro (`dark`), el texto de las frases personalizadas en el perfil se pinta en gris oscuro `#1f2937` sobre fondo oscuro (`slate-800`), volviéndose ilegible.
- **Propuesta de solución:** Unificar ambas funciones en una sola y reemplazar los colores fijos `#1f2937` / `#f3f4f6` por variables CSS del tema (`var(--text)`, `var(--border)`).

---

### UI-06 — Flash of Unstyled Content (FOUC) por carga diferida de hojas de estilo
- **Área de especialidad:** Interfaz de Usuario (UI/UX) y Flujos de Navegación
- **Severidad:** Alto
- **Ubicación exacta:** `APP AGUILA/index.html` (cabecera `<head>`) y `APP AGUILA/service-worker.js`
- **Explicación del problema / Pasos para reproducirlo:** Hojas de estilo secundarias y fuentes de iconos (`Material Icons Round`) tardan en aplicarse durante el arranque inicial o en conexiones lentas, mostrando temporalmente los nombres textuales de los iconos (ej. `hourglass_empty`, `qr_code_2`, `local_offer`) antes de cargar la fuente.
- **Impacto en la aplicación:** Saltos visuales (CLS) y texto crudo de iconos visible durante los primeros segundos en conexiones móviles 3G/4G.
- **Propuesta de solución:** Añadir `font-display: block` para `Material Icons Round` y precachear la hoja de estilos en el `service-worker.js`.

---

## Área 4: Rendimiento, Seguridad y Manejo de Errores

### SEC-01 — Credenciales de telemetría (IP privada/externa y Bearer Token) expuestas en texto plano en el cliente
- **Área de especialidad:** Rendimiento, Seguridad y Manejo de Errores
- **Severidad:** Crítico
- **Ubicación exacta:** `APP AGUILA/telemetry.js` (configuración del endpoint y encabezados `Authorization: Bearer ...`)
- **Explicación del problema / Pasos para reproducirlo:** El archivo cliente `telemetry.js` incluye directamente en el navegador la URL del servidor receptor y un token de autorización fijo. Cualquier usuario que abra las DevTools del navegador puede extraer el token y enviar eventos falsos al endpoint de telemetría.
- **Impacto en la aplicación:** Exposición de credenciales e infraestructura interna en el bundle público del cliente.
- **Propuesta de solución:** Canalizar el envío de telemetría a través de una Netlify Function (proxy serverless) que inyecte el token desde variables de entorno del servidor (`process.env`), o desactivar `telemetry.js` en el cliente público.

---

### SEC-02 — Content Security Policy (CSP) permisiva con `'unsafe-inline'`, `'unsafe-eval'` y `connect-src *`
- **Área de especialidad:** Rendimiento, Seguridad y Manejo de Errores
- **Severidad:** Crítico
- **Ubicación exacta:** `APP AGUILA/index.html` (meta etiqueta `Content-Security-Policy`) y `APP AGUILA/netlify.toml`
- **Explicación del problema / Pasos para reproducirlo:**
  1. La política CSP configurada permite `script-src ... 'unsafe-inline' 'unsafe-eval'` y `connect-src *`.
  2. Además, en varios módulos de interfaz (`inventory-ui.js`, `index.html`) se construyen atributos inline `onclick="..."` mediante concatenación de plantillas HTML.
- **Impacto en la aplicación:** Si un dato almacenado en Firebase contiene caracteres no escapados en un contexto de atributo JS, `'unsafe-inline'` permite la ejecución de scripts arbitrarios (XSS) y `connect-src *` permite exfiltrar datos a cualquier dominio externo.
- **Propuesta de solución:** Reemplazar progresivamente los atributos `onclick="..."` por delegación de eventos (`addEventListener` con atributos `data-*`, como ya se hace en `phrases.js`) y restringir `connect-src` únicamente a los dominios de Firebase (`*.firebaseio.com`, `*.googleapis.com`, `api.open-meteo.com`).

---

### SEC-03 — Encriptación en `security-utils.js` desactivada en modo passthrough mientras comentarios y flujos asumen cifrado activo
- **Área de especialidad:** Rendimiento, Seguridad y Manejo de Errores
- **Severidad:** Medio
- **Ubicación exacta:** `APP AGUILA/security-utils.js` (líneas 38–58: `encryptData`, `decryptData`)
- **Explicación del problema / Pasos para reproducirlo:** `window.encryptData` y `window.decryptData` devuelven el texto plano sin modificar. Sin embargo, si en la base de datos existen registros antiguos con el prefijo `"aes:"` (mencionado en el comentario de la línea 54), `decryptData()` devuelve la cadena `"aes:..."` cruda sin limpiarla ni desencriptarla.
- **Impacto en la aplicación:** Cualquier dato histórico cifrado con `"aes:"` se mostrará como un hash ilegible en la interfaz.
- **Propuesta de solución:** Si se detecta el prefijo `"aes:"` en `decryptData()`, intentar desencriptarlo o mostrar un valor limpio/fallback informativo.

---

### SEC-04 — Ofuscación reversible Base64 de configuración Firebase en `firebase-config.js`
- **Área de especialidad:** Rendimiento, Seguridad y Manejo de Errores
- **Severidad:** Bajo
- **Ubicación exacta:** `APP AGUILA/firebase-config.js` (líneas 55–120)
- **Explicación del problema / Pasos para reproducirlo:** Las claves de configuración de Firebase se reconstruyen en el cliente usando `atob()` sobre cadenas en Base64. Aunque las API keys de Firebase son públicas por diseño, es importante restringirlas por dominio HTTP Referrer en Google Cloud Console.
- **Impacto en la aplicación:** La ofuscación Base64 no impide el uso de la API key fuera del dominio oficial si no existe restricción de HTTP Referrer en GCP.
- **Propuesta de solución:** Verificar en Google Cloud Console → *APIs & Services > Credentials* que la API Key tenga restricción de **HTTP Referrers** limitada al dominio de producción en Netlify y `localhost`.

---

### PERF-01 — Interceptación global de `console.*` con bucle triple de `TextDecoder` y expresiones regulares en cada log
- **Área de especialidad:** Rendimiento, Seguridad y Manejo de Errores
- **Severidad:** Alto
- **Ubicación exacta:** `APP AGUILA/firebase-config.js` (líneas 9–52: `setupConsoleTextRepair`)
- **Explicación del problema / Pasos para reproducirlo:**
  1. `setupConsoleTextRepair()` envuelve `console.log`, `info`, `warn`, `error` y `debug`.
  2. Por cada argumento de cada llamada a `console.*` en toda la aplicación, ejecuta hasta 3 iteraciones convirtiendo cadenas a `Uint8Array` carácter por carácter y decodificándolas con `TextDecoder('utf-8')`.
- **Impacto en la aplicación:** La aplicación emite decenas de `console.log` durante el renderizado de inventario y analíticas; este wrapper añade sobrecarga de CPU y memoria en el hilo principal en dispositivos móviles de gama media/baja.
- **Propuesta de solución:** Corregir directamente en el código fuente los pocos textos con mojibake (como el que existía en `ai-phrases.js`) y eliminar el wrapper `setupConsoleTextRepair()` en producción.

---

### PERF-02 — Recálculo de analíticas por producto dentro del bucle de renderizado de tarjetas (`inventory-ui.js`)
- **Área de especialidad:** Rendimiento, Seguridad y Manejo de Errores
- **Severidad:** Alto
- **Ubicación exacta:** `APP AGUILA/inventory-ui.js` (líneas 190–260: `renderProductCard`)
- **Explicación del problema / Pasos para reproducirlo:** Durante el renderizado de cada tarjeta de producto en `renderInventoryUI`, se consultan y formatean las métricas de rotación diaria/semanal/mensual y se reconstruye todo el HTML de todas las marcas mediante concatenación de strings e inserción masiva con `listElement.innerHTML = html`.
- **Impacto en la aplicación:** Cuando la tienda supera los 150–200 productos, cualquier búsqueda o filtro reconstruye todos los nodos del DOM desde cero, causando bloqueo perceptible al escribir en el buscador.
- **Propuesta de solución:** Implementar renderizado perezoso por marca (renderizar las tarjetas internas de una marca únicamente cuando su acordeón `isExpanded` esté abierto) y precalcular el mapa de analíticas una sola vez antes del ciclo de renderizado.

---

### PERF-03 — Ausencia de manejo de archivos faltantes en `service-worker.js` durante `cache.addAll`
- **Área de especialidad:** Rendimiento, Seguridad y Manejo de Errores
- **Severidad:** Medio
- **Ubicación exacta:** `APP AGUILA/service-worker.js` (evento `install`)
- **Explicación del problema / Pasos para reproducirlo:** Si cualquiera de los recursos listados en el arreglo de precaché del Service Worker responde con `404` o falla temporalmente en red, `cache.addAll()` rechaza la promesa completa e impide que el Service Worker se instale por completo.
- **Impacto en la aplicación:** La aplicación pierde el soporte offline completo si un solo activo estático falla al descargarse durante la instalación del Service Worker.
- **Propuesta de solución:** Usar `Promise.allSettled(urls.map(url => cache.add(url)))` para los recursos no críticos en el evento `install` del Service Worker, asegurando que el shell principal siempre quede cacheado.
