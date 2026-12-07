// ============================================================
// Águila Inventario Pro - Módulo: inventory.js
// Copyright © 2026 José A. G. Betancourt
// ============================================================

window.INVENTORY_STATE = {
  productos: [],
  productosFiltrados: [],
  marcasExpandidas: {},
  searchTerm: '',
  filtroEstado: 'todos',
  filtroBodega: 'all',
  resumen: {
    totalProductos: 0,
    conExistencia: 0,
    agotados: 0,
    proximosCaducar: 0,
    caducados: 0,
    totalCajas: 0,
    bodegas: {}
  },
  determinante: null,
  isLoading: false,
  isRenderingInventory: false,
  ...(window.INVENTORY_STATE || {})
};

if (!window.INVENTORY_STATE.filtroEstado) window.INVENTORY_STATE.filtroEstado = 'todos';
if (!window.INVENTORY_STATE.filtroBodega) window.INVENTORY_STATE.filtroBodega = 'all';
if (!window.INVENTORY_STATE.resumen) {
  window.INVENTORY_STATE.resumen = {
    totalProductos: 0,
    conExistencia: 0,
    agotados: 0,
    proximosCaducar: 0,
    caducados: 0,
    totalCajas: 0,
    bodegas: {}
  };
}

const BRAND_EXPIRY_CONFIG = {
  'Sabritas': 30,
  'Gamesa': 60,
  'Quaker': 60,
  "Sonric's": 60,
  'Cacahuates': 30,
  'default': 60
};

function parseCalendarDateLocal(value) {
  if (typeof window !== 'undefined' && typeof window.parseLocalDate === 'function') {
    return window.parseLocalDate(value);
  }
  if (!value || value === 'sin-fecha') return null;
  if (value instanceof Date || Object.prototype.toString.call(value) === '[object Date]') {
    return !isNaN(value.getTime()) ? value : null;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const d = new Date(value);
    return !isNaN(d.getTime()) ? d : null;
  }
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (!s || s === 'sin-fecha') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    const dt = new Date(y, m - 1, d);
    return (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) ? dt : null;
  }
  const parsed = new Date(s);
  return !isNaN(parsed.getTime()) ? parsed : null;
}

// ============================================================
// OBTENER DETERMINANTE DEL USUARIO
// ============================================================
async function getUserDeterminante() {
  if (window.INVENTORY_STATE.determinante) {
    return window.INVENTORY_STATE.determinante;
  }

  const user = firebase.auth().currentUser;
  if (!user) {
    console.error('Usuario no autenticado');
    return null;
  }

  try {
    const snapshot = await firebase.database()
      .ref('usuarios/' + user.uid)
      .once('value');

    const userData = snapshot.val() || {};
    const rawDet = userData.determinante ?? userData.determinanteTienda;
    if (rawDet) {
      const det = String(rawDet).trim().toUpperCase().replace(/[\s-]+/g, '');
      window.INVENTORY_STATE.determinante = det;
      console.log('🔑 Determinante obtenido:', det);
      return det;
    }

    console.error('No se encontró determinante para el usuario');
    return null;
  } catch (error) {
    console.error('Error al obtener determinante:', error);
    return null;
  }
}

// ============================================================
// CARGAR INVENTARIO DESDE FIREBASE (V2 - DELEGA A inventory-core.js)
// ============================================================
async function loadInventory() {
  console.log('📦 [V2] loadInventory → delegando a cargarInventario()...');

  // REVISIÓN: Check para evitar doble render
  if (window.INVENTORY_STATE.isRenderingInventory) {
      console.warn('⚠️ Ya se está renderizando, abortando...');
      return null;
  }
  if (typeof window.cargarInventario === 'function') {
      window.INVENTORY_STATE.isRenderingInventory = true;
      try {
        return await window.cargarInventario();
      } catch (err) {
        window.INVENTORY_STATE.isRenderingInventory = false;
        throw err;
      }
  }

  // Fallback: si inventory-core.js aún no cargó, intentar la ruta antigua
  console.warn('⚠️ cargarInventario() no disponible, usando ruta legacy optimizada...');
  window.INVENTORY_STATE.isLoading = true;

  const determinante = await getUserDeterminante();
  if (!determinante) {
    console.error('❌ No se pudo cargar el inventario sin determinante');
    if (typeof showToast === 'function') {
      showToast('Error: No se encontró ID de la tienda', 'error');
    }
    window.INVENTORY_STATE.isLoading = false;
    return;
  }

  const inventoryRef = firebase.database().ref('inventario/' + determinante);

  // CORRECCIÓN A4: Cambiado de .on('value') a .once('value') para cerrar la conexión 
  // y evitar fugas de memoria RAM en los celulares de los promotores.
  try {
    const snapshot = await inventoryRef.once('value');
    const productsObject = snapshot.val();

    if (productsObject) {
      window.INVENTORY_STATE.productos = Object.keys(productsObject).map(key => {
        const product = productsObject[key];
        try {
          if (typeof window.decryptData === 'function') {
            product.nombre = window.decryptData(product.nombre) || product.nombre;
            product.marca = window.decryptData(product.marca) || product.marca;
            product.ubicacion = window.decryptData(product.ubicacion) || product.ubicacion;
          }
        } catch (e) {
          console.warn('⚠️ Producto con formato antiguo o error de llave:', key);
        }
        return { id: key, ...product };
      });

      console.log(`✅ Inventario cargado y desencriptado: ${window.INVENTORY_STATE.productos.length} productos`);
      loadBrandStates();
      applyFiltersAndRender();
    } else {
      window.INVENTORY_STATE.productos = [];
      console.log('⚠️ Inventario vacío');
      if (typeof window.renderInventoryUI === 'function') {
        window.renderInventoryUI([]);
      }
    }
  } catch (error) {
    console.error('❌ Error procesando inventario:', error);
  } finally {
    window.INVENTORY_STATE.isLoading = false;
  }
}

// ============================================================
// AGRUPAR PRODUCTOS POR CÓDIGO DE BARRAS
// ============================================================
function groupProductsByBarcode(productos) {
  const agrupados = {};

  (productos || []).forEach(prod => {
    const codigo = prod.codigoBarras || prod.id;
    const cajasProducto = parseFloat(prod.stockTotal !== undefined ? prod.stockTotal : (prod.totalCajas !== undefined ? prod.totalCajas : prod.cajas)) || 0;
    const rawUbicacion = prod.ubicacion || prod.bodega || 'General';
    const ubicacionNormalizada = (typeof window.normalizarNombreBodega === 'function')
      ? window.normalizarNombreBodega(rawUbicacion)
      : rawUbicacion.trim();

    if (!agrupados[codigo]) {
      agrupados[codigo] = {
        nombre: prod.nombre,
        marca: prod.marca || 'Otra',
        codigoBarras: prod.codigoBarras,
        piezasPorCaja: prod.piezasPorCaja,
        bodegas: [],
        _bodegasMap: {},
        totalCajas: 0,
        totalPiezas: 0
      };
    }

    const prodEntry = agrupados[codigo];
    const bKey = ubicacionNormalizada.toLowerCase();

    const hasValidCad = prod.fechaCaducidad && prod.fechaCaducidad !== 'sin-fecha';

    if (!prodEntry._bodegasMap[bKey]) {
      const nuevaBodega = {
        ubicacion: ubicacionNormalizada,
        cajas: 0,
        fechaCaducidad: (cajasProducto > 0 && hasValidCad) ? prod.fechaCaducidad : '',
        id: prod.id,
        loteId: prod.loteId || prod.id,
        lotes: []
      };
      prodEntry._bodegasMap[bKey] = nuevaBodega;
      prodEntry.bodegas.push(nuevaBodega);
    }

    const bodegaTarget = prodEntry._bodegasMap[bKey];
    bodegaTarget.cajas = parseFloat((bodegaTarget.cajas + cajasProducto).toFixed(2));
    bodegaTarget.lotes.push({
      id: prod.id,
      loteId: prod.loteId || prod.id,
      cajas: cajasProducto,
      fechaCaducidad: prod.fechaCaducidad || ''
    });

    if (cajasProducto > 0) {
      bodegaTarget.id = prod.id;
      bodegaTarget.loteId = prod.loteId || prod.id;
      if (hasValidCad) {
        const prodDate = parseCalendarDateLocal(prod.fechaCaducidad);
        const currentDate = parseCalendarDateLocal(bodegaTarget.fechaCaducidad);
        if (!bodegaTarget.fechaCaducidad || bodegaTarget.fechaCaducidad === 'sin-fecha' || (prodDate && (!currentDate || prodDate < currentDate))) {
          bodegaTarget.fechaCaducidad = prod.fechaCaducidad;
        }
      }
    }

    prodEntry.totalCajas = parseFloat((prodEntry.totalCajas + cajasProducto).toFixed(2));
    prodEntry.totalPiezas = Math.round(
      prodEntry.totalCajas * (prod.piezasPorCaja || 0)
    );
  });

  return Object.values(agrupados).map(p => {
    delete p._bodegasMap;
    return p;
  });
}

// ============================================================
// AGRUPAR PRODUCTOS POR MARCA
// ============================================================
function groupProductsByBrand(productos) {
  const porMarca = {};

  productos.forEach(product => {
    const marca = product.marca || 'Otra';
    if (!porMarca[marca]) {
      porMarca[marca] = [];
    }
    porMarca[marca].push(product);
  });

  Object.keys(porMarca).forEach(marca => {
    porMarca[marca].sort((a, b) => a.nombre.localeCompare(b.nombre));
  });

  return porMarca;
}

// ============================================================
// CALCULAR TOTALES POR MARCA
// ============================================================
function calculateBrandTotals(productos) {
  const totalCajas = productos.reduce((sum, p) => sum + p.totalCajas, 0);
  const totalProductos = productos.length;

  return { totalCajas, totalProductos };
}

// ============================================================
// HELPERS DE STOCK POR PRODUCTO
// ============================================================
function getProductStockKey(product) {
  return String(product.codigoBarras || product.id || product.nombre || '').trim().toLowerCase();
}

function getProductStockQuantity(product) {
  if (product.stockTotal !== undefined) return parseFloat(product.stockTotal) || 0;
  if (product.totalCajas !== undefined) return parseFloat(product.totalCajas) || 0;
  return parseFloat(product.cajas ?? 0) || 0;
}

function buildStockTotalsByProduct(productos) {
  return productos.reduce((totals, product) => {
    const key = getProductStockKey(product);
    if (!key) return totals;

    totals[key] = (totals[key] || 0) + getProductStockQuantity(product);
    return totals;
  }, {});
}

// ============================================================
// CALCULAR DÍAS HASTA CADUCIDAD
// ============================================================
function calculateExpiryInfo(product, brandConfig) {
  if (!product) return { text: '', color: '', days: Infinity };

  const totalCajas = parseFloat(product.totalCajas !== undefined ? product.totalCajas : (product.stockTotal !== undefined ? product.stockTotal : product.cajas)) || 0;
  if (totalCajas <= 0) {
    return { text: '', color: '', days: Infinity };
  }

  const cfg = brandConfig || (typeof BRAND_EXPIRY_CONFIG !== 'undefined' ? BRAND_EXPIRY_CONFIG : (window.BRAND_EXPIRY_CONFIG || {}));
  const alertThreshold = (cfg && (cfg[product.marca] || cfg['default'])) || 60;
  let minDaysToExpiry = Infinity;
  const now = Date.now();
  const ONE_DAY_MS = 1000 * 60 * 60 * 24;

  const bodegas = Array.isArray(product.bodegas) ? product.bodegas : [];
  bodegas.forEach(bodega => {
    const bCajas = parseFloat(bodega.cajas !== undefined ? bodega.cajas : bodega.stock) || 0;
    if (bCajas <= 0) return;

    const lotesList = Array.isArray(bodega.lotes) && bodega.lotes.length > 0
      ? bodega.lotes
      : [{ fechaCaducidad: bodega.fechaCaducidad, cajas: bCajas }];

    lotesList.forEach(lote => {
      const lCajas = parseFloat(lote.cajas !== undefined ? lote.cajas : (lote.stock !== undefined ? lote.stock : bCajas)) || 0;
      if (lCajas <= 0 || !lote.fechaCaducidad || lote.fechaCaducidad === 'sin-fecha') return;

      const expiryDate = parseCalendarDateLocal(lote.fechaCaducidad);
      if (expiryDate && !isNaN(expiryDate.getTime())) {
        const daysToExpiry = Math.ceil((expiryDate.getTime() - now) / ONE_DAY_MS);
        if (daysToExpiry < minDaysToExpiry) {
          minDaysToExpiry = daysToExpiry;
        }
      }
    });
  });

  if (bodegas.length === 0 && product.fechaCaducidad && product.fechaCaducidad !== 'sin-fecha') {
    const expiryDate = parseCalendarDateLocal(product.fechaCaducidad);
    if (expiryDate && !isNaN(expiryDate.getTime())) {
      minDaysToExpiry = Math.ceil((expiryDate.getTime() - now) / ONE_DAY_MS);
    }
  }

  if (minDaysToExpiry === Infinity) {
    return { text: '', color: '', days: Infinity };
  }

  if (minDaysToExpiry <= 0) {
    return {
      text: '🔴 VENCIDO',
      color: '#ef4444',
      days: minDaysToExpiry
    };
  } else if (minDaysToExpiry <= alertThreshold) {
    return {
      text: `🟡 VENCE EN ${minDaysToExpiry} DÍAS`,
      color: '#f59e0b',
      days: minDaysToExpiry
    };
  } else {
    return {
      text: `✅ ${minDaysToExpiry} días`,
      color: '#10b981',
      days: minDaysToExpiry
    };
  }
}

// ============================================================
// CALCULAR RESUMEN DE INVENTARIO (R2.a, R2.b)
// ============================================================
function calculateInventorySummary(groupedProducts, brandConfig) {
  const cfg = brandConfig || (typeof BRAND_EXPIRY_CONFIG !== 'undefined' ? BRAND_EXPIRY_CONFIG : (window.BRAND_EXPIRY_CONFIG || {}));
  let conExistencia = 0;
  let agotados = 0;
  let proximosCaducar = 0;
  let caducados = 0;
  let totalCajas = 0;
  const bodegasMap = {};

  const now = Date.now();
  const ONE_DAY_MS = 1000 * 60 * 60 * 24;

  const prods = Array.isArray(groupedProducts) ? groupedProducts : [];

  prods.forEach(prod => {
    const stock = parseFloat(prod.totalCajas !== undefined ? prod.totalCajas : (prod.stockTotal !== undefined ? prod.stockTotal : prod.cajas)) || 0;
    if (stock > 0) {
      conExistencia++;
      totalCajas += stock;
    } else {
      agotados++;
    }

    const alertThreshold = (cfg && (cfg[prod.marca] || cfg['default'])) || 60;
    let minDays = Infinity;
    let hasNearExpiry = false;
    let hasExpired = false;

    if (stock > 0) {
      const bodegasList = Array.isArray(prod.bodegas) && prod.bodegas.length > 0
        ? prod.bodegas
        : (prod.ubicacion || prod.bodega ? [{ ubicacion: prod.ubicacion || prod.bodega, cajas: stock, fechaCaducidad: prod.fechaCaducidad }] : []);

      bodegasList.forEach(b => {
        const bCajas = parseFloat(b.cajas !== undefined ? b.cajas : b.stock) || 0;
        if (bCajas <= 0) return;

        const lotesList = Array.isArray(b.lotes) && b.lotes.length > 0
          ? b.lotes
          : [{ fechaCaducidad: b.fechaCaducidad || prod.fechaCaducidad, cajas: bCajas }];

        lotesList.forEach(l => {
          const lCajas = parseFloat(l.cajas !== undefined ? l.cajas : (l.stock !== undefined ? l.stock : bCajas)) || 0;
          if (bCajas > 0 && lCajas > 0 && l.fechaCaducidad && l.fechaCaducidad !== 'sin-fecha') {
            const d = parseCalendarDateLocal(l.fechaCaducidad);
            if (d && !isNaN(d.getTime())) {
              const days = Math.ceil((d.getTime() - now) / ONE_DAY_MS);
              if (days < minDays) minDays = days;
              if (days <= 0) hasExpired = true;
              else if (days <= alertThreshold) hasNearExpiry = true;
            }
          }
        });
      });
    }

    const bodegasListMap = Array.isArray(prod.bodegas) && prod.bodegas.length > 0
      ? prod.bodegas
      : (prod.ubicacion || prod.bodega ? [{ ubicacion: prod.ubicacion || prod.bodega, cajas: stock, fechaCaducidad: prod.fechaCaducidad }] : []);
    bodegasListMap.forEach(b => {
      const rawUbi = b.ubicacion || b.bodega || 'General';
      const bName = (typeof window.normalizarNombreBodega === 'function')
        ? window.normalizarNombreBodega(rawUbi)
        : rawUbi.trim();

      const bCajas = parseFloat(b.cajas !== undefined ? b.cajas : b.stock) || 0;
      if (bCajas > 0) {
        if (!bodegasMap[bName]) {
          bodegasMap[bName] = { nombre: bName, cajas: 0, productosCount: 0 };
        }
        bodegasMap[bName].cajas = parseFloat((bodegasMap[bName].cajas + bCajas).toFixed(2));
        bodegasMap[bName].productosCount++;
      }
    });

    prod._minDaysToExpiry = minDays;
    prod._hasExpired = hasExpired;
    prod._hasNearExpiry = hasNearExpiry;

    if (stock > 0) {
      if (hasExpired) caducados++;
      else if (hasNearExpiry && !hasExpired) proximosCaducar++;
    }
  });

  return {
    totalProductos: prods.length,
    conExistencia,
    agotados,
    proximosCaducar,
    caducados,
    totalCajas: parseFloat(totalCajas.toFixed(2)),
    bodegas: bodegasMap
  };
}

// ============================================================
// FILTROS RÁPIDOS POR ESTADO Y POR BODEGA (R2.c)
// ============================================================
function setInventoryStatusFilter(status) {
  const validos = ['todos', 'con-existencia', 'agotados', 'caducar'];
  if (!validos.includes(status)) return;
  window.INVENTORY_STATE = window.INVENTORY_STATE || {};
  window.INVENTORY_STATE.filtroEstado = status;
  if (typeof applyFiltersAndRender === 'function') {
    applyFiltersAndRender();
  }
}

function setInventoryBodegaFilter(bodega) {
  window.INVENTORY_STATE = window.INVENTORY_STATE || {};
  window.INVENTORY_STATE.filtroBodega = bodega || 'all';
  if (typeof applyFiltersAndRender === 'function') {
    applyFiltersAndRender();
  }
}

// ============================================================
// APLICAR FILTROS Y RENDERIZAR
// ============================================================
function applyFiltersAndRender() {
  try {
    window.INVENTORY_STATE = window.INVENTORY_STATE || {};
    const rawProducts = Array.isArray(window.INVENTORY_STATE.productos)
      ? window.INVENTORY_STATE.productos : [];
    window.INVENTORY_STATE.marcasExpandidas = window.INVENTORY_STATE.marcasExpandidas || {};

    // Paso 1: Agrupar el catálogo de la tienda por código de barras
    const allGrouped = (rawProducts.length > 0 && Array.isArray(rawProducts[0].bodegas) && rawProducts[0].totalCajas !== undefined)
      ? rawProducts
      : (typeof groupProductsByBarcode === 'function' ? groupProductsByBarcode(rawProducts) : rawProducts);

    // Paso 2: Calcular el resumen global para los indicadores
    const resumen = calculateInventorySummary(allGrouped, BRAND_EXPIRY_CONFIG);
    window.INVENTORY_STATE.resumen = resumen;

    // Paso 3: Aplicar filtros combinados (Bodega, Estado y Búsqueda)
    const filtroBodega = window.INVENTORY_STATE.filtroBodega || 'all';
    const filtroEstado = window.INVENTORY_STATE.filtroEstado || 'todos';
    const searchTerm = String(window.INVENTORY_STATE.searchTerm || '').trim().toLowerCase();
    window.INVENTORY_STATE.searchTerm = searchTerm;

    const filtrados = allGrouped.filter(prod => {
      // (a) Filtro por Bodega
      if (filtroBodega !== 'all') {
        const pertenece = (prod.bodegas || []).some(b => {
          const ubi = (typeof window.normalizarNombreBodega === 'function')
            ? window.normalizarNombreBodega(b.ubicacion || b.bodega)
            : (b.ubicacion || b.bodega || '').trim();
          const matchUbi = ubi.toLowerCase() === filtroBodega.toLowerCase();
          const bCajas = parseFloat(b.cajas !== undefined ? b.cajas : b.stock) || 0;
          return matchUbi && (filtroEstado === 'agotados' ? true : bCajas > 0);
        });
        if (!pertenece) return false;
      }

      // (b) Filtro por Estado
      const stock = parseFloat(prod.totalCajas !== undefined ? prod.totalCajas : (prod.stockTotal !== undefined ? prod.stockTotal : prod.cajas)) || 0;
      if (filtroEstado === 'con-existencia' && stock <= 0) return false;
      if (filtroEstado === 'agotados' && stock > 0) return false;
      if (filtroEstado === 'caducar' && (stock <= 0 || (!prod._hasNearExpiry && !prod._hasExpired))) return false;

      // (c) Filtro por Búsqueda (nombre, marca o sufijo numérico de código de barras)
      if (searchTerm.length > 0) {
        const nameMatch = prod.nombre && prod.nombre.toLowerCase().includes(searchTerm);
        const brandMatch = prod.marca && prod.marca.toLowerCase().includes(searchTerm);
        const codeMatch = prod.codigoBarras && prod.codigoBarras.toLowerCase().includes(searchTerm);
        let suffixMatch = false;
        if (searchTerm.length >= 4 && /^\d+$/.test(searchTerm)) {
          suffixMatch = prod.codigoBarras && prod.codigoBarras.endsWith(searchTerm);
        }
        if (!nameMatch && !brandMatch && !codeMatch && !suffixMatch) return false;
      }

      return true;
    });

    window.INVENTORY_STATE.productosFiltrados = filtrados;

    // Expandir marcas automáticamente al filtrar o buscar
    if (searchTerm || filtroEstado !== 'todos' || filtroBodega !== 'all') {
      filtrados.forEach(p => {
        window.INVENTORY_STATE.marcasExpandidas[p.marca || 'Otra'] = true;
      });
    }

    // Paso 4: Renderizar UI de KPIs y Controles de Filtro
    if (typeof window.renderInventorySummaryUI === 'function') {
      window.renderInventorySummaryUI(resumen, filtroEstado, filtroBodega);
    }

    // Paso 5: Renderizar Listado de Productos
    const productsOutOfStock = allGrouped.filter(p => {
      const s = parseFloat(p.totalCajas !== undefined ? p.totalCajas : (p.stockTotal !== undefined ? p.stockTotal : p.cajas)) || 0;
      return s <= 0;
    });

    console.log(`📊 Stock: ${filtrados.length} | Agotados: ${productsOutOfStock.length}`);

    if (typeof window.renderInventoryUI === 'function') {
      window.renderInventoryUI(filtrados, 'inventory-list', { isPreGrouped: true });
      window.renderInventoryUI(productsOutOfStock, 'out-of-stock-list', { isPreGrouped: true });
    } else {
      console.warn('⚠️ renderInventoryUI no está disponible');
    }
  } catch (error) {
    console.error('❌ [FILTER ERROR]:', error);
    if (typeof showToast === 'function') {
      showToast('⚠️ Error al procesar inventario. Reintenta.', 'error');
    }
  }
}

// ============================================================
// ESTABLECER TÉRMINO DE BÚSQUEDA (CON DEBOUNCE)
// ============================================================
let searchDebounceTimeout = null;

function setSearchTerm(term) {
  window.INVENTORY_STATE = window.INVENTORY_STATE || {};
  window.INVENTORY_STATE.searchTerm = term;
  if (searchDebounceTimeout) clearTimeout(searchDebounceTimeout);
  console.log('🔍 Filtrando por:', term);
  applyFiltersAndRender();
}

// ============================================================
// TOGGLE ESTADO DE MARCA
// ============================================================
function toggleBrandState(brandName) {
  if (window.INVENTORY_STATE.marcasExpandidas[brandName] === undefined) {
    window.INVENTORY_STATE.marcasExpandidas[brandName] = true;
  }
  
  const currentState = window.INVENTORY_STATE.marcasExpandidas[brandName];
  window.INVENTORY_STATE.marcasExpandidas[brandName] = !currentState;

  console.log(`📁 Marca "${brandName}" ${!currentState ? 'expandida' : 'contraída'}`);

  saveBrandStates();

  return window.INVENTORY_STATE.marcasExpandidas[brandName];
}

// ============================================================
// GUARDAR ESTADO DE MARCAS
// ============================================================
function saveBrandStates() {
  try {
    localStorage.setItem(
      'aguila_marcas_expandidas',
      JSON.stringify(window.INVENTORY_STATE.marcasExpandidas)
    );
    console.log('💾 Estado de marcas guardado');
  } catch (error) {
    console.warn('⚠️ No se pudo guardar estado de marcas:', error);
  }
}

// ============================================================
// CARGAR ESTADO DE MARCAS
// ============================================================
function loadBrandStates() {
  try {
    const saved = localStorage.getItem('aguila_marcas_expandidas');
    if (saved) {
      window.INVENTORY_STATE.marcasExpandidas = JSON.parse(saved);
      console.log('📂 Estado de marcas cargado:', window.INVENTORY_STATE.marcasExpandidas);
    } else {
      const marcas = ['Sabritas', 'Gamesa', 'Quaker', "Sonric's", 'Cacahuates', 'Otra'];
      marcas.forEach(marca => {
        window.INVENTORY_STATE.marcasExpandidas[marca] = true;
      });
      console.log('✅ Estado de marcas inicializado (todas expandidas)');
    }
  } catch (error) {
    console.warn('⚠️ Error al cargar estado de marcas:', error);
  }
}

// ============================================================
// EDITAR PRODUCTO
// ============================================================
async function editarProductoLegacy(productId) {
  console.log('✏️ Editando producto:', productId);

  const product = window.INVENTORY_STATE.productos.find(p => p.id === productId);

  if (!product) {
    if (typeof showToast === 'function') {
      showToast('❌ Producto no encontrado', 'error');
    }
    return;
  }

  if (typeof window.switchTab === 'function') {
    window.switchTab('add');
  }

  setTimeout(() => {
    document.getElementById('add-barcode').value = product.codigoBarras || '';
    document.getElementById('add-product-name').value = product.nombre || '';
    document.getElementById('add-brand').value = product.marca || '';
    document.getElementById('add-pieces-per-box').value = product.piezasPorCaja || '';
    document.getElementById('add-warehouse').value = product.ubicacion || '';
    document.getElementById('add-expiry-date').value = product.fechaCaducidad || '';
    document.getElementById('add-boxes').value = product.stockTotal || product.cajas || '';

    const formTitle = document.querySelector('#tab-add h2');
    if (formTitle) {
      formTitle.textContent = '✏️ Editar Producto';
    }

    const submitBtn = document.querySelector('#add-product-form button[type="submit"]');
    if (submitBtn) {
      submitBtn.textContent = '💾 Actualizar Producto';
      submitBtn.style.background = '#f59e0b';
    }

    window.EDITING_PRODUCT_ID = productId;

    if (typeof showToast === 'function') {
      showToast('✏️ Editando: ' + product.nombre, 'info');
    }
  }, 100);
}

// ============================================================
// AGREGAR O ACTUALIZAR PRODUCTO (LEGACY - DESACTIVADO EN V2)
// ============================================================
async function handleAddProduct(event) {
  if (event) event.preventDefault();
  console.warn('⚠️ [LEGACY] handleAddProduct llamado. Redirigiendo a inventory-core V2...');
  if (typeof window.handleAddProductV2 === 'function') {
    return window.handleAddProductV2(event);
  }
  console.error('❌ handleAddProductV2 no disponible. ¿Se cargó inventory-core.js?');
}

// ============================================================
// INICIALIZACIÓN (CRÍTICO - CORREGIDO)
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
  console.log('📦 Inicializando módulo de inventario (lógica)...');
  console.log('📋 Formulario será configurado por inventory-core.js');
});

// ============================================================
// EXPONER FUNCIONES PÚBLICAS
// ============================================================
window.loadInventory = loadInventory;
window.setSearchTerm = setSearchTerm;
window.toggleBrandState = toggleBrandState;
if (typeof window.editarProducto !== 'function') { window.editarProducto = editarProductoLegacy; }
window.handleAddProduct = handleAddProduct;
window.applyFiltersAndRender = applyFiltersAndRender;
window.calculateInventorySummary = calculateInventorySummary;
window.setInventoryStatusFilter = setInventoryStatusFilter;
window.setInventoryBodegaFilter = setInventoryBodegaFilter;
window.groupProductsByBarcode = groupProductsByBarcode;
window.groupProductsByBrand = groupProductsByBrand;
window.calculateBrandTotals = calculateBrandTotals;
window.calculateExpiryInfo = calculateExpiryInfo;
window.getProductStockKey = getProductStockKey;
window.getProductStockQuantity = getProductStockQuantity;
window.buildStockTotalsByProduct = buildStockTotalsByProduct;
window.BRAND_EXPIRY_CONFIG = BRAND_EXPIRY_CONFIG;

console.log('✅ inventory.js (Inicialización corregida y Optimizada) cargado correctamente');
