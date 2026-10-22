// ============================================================
// Águila Inventario Pro - excel-report.js
// Genera el reporte de inventario en Excel con diseño:
//   Resumen · Prioridades · Inventario · Guía
// Usa ExcelJS (se carga bajo demanda desde app-loader.js).
// Si ExcelJS no carga (sin conexión estable) descarga un CSV simple.
// ============================================================
(function (root) {
  'use strict';

  const FONT = 'Arial';

  // Paleta
  const C = {
    navy: 'FF0B1B3A', blue: 'FF1E40AF', cyan: 'FF0EA5E9',
    ink: 'FF0F172A', gray: 'FF64748B', line: 'FFE2E8F0',
    zebra: 'FFF8FAFC', white: 'FFFFFFFF', note: 'FFFFFBEB',
    teal: 'FF0F766E', indigo: 'FF4338CA', violet: 'FF6D28D9', slate: 'FF475569'
  };

  const ESTADOS = {
    'Agotado': { bg: 'FFFEE2E2', fg: 'FFB91C1C', accent: 'FFDC2626' },
    'Crítico': { bg: 'FFFFEDD5', fg: 'FFC2410C', accent: 'FFEA580C' },
    'Bajo':    { bg: 'FFFEF9C3', fg: 'FFA16207', accent: 'FFCA8A04' },
    'OK':      { bg: 'FFDCFCE7', fg: 'FF15803D', accent: 'FF16A34A' }
  };
  const PRIORIDADES = {
    'Alta':  ESTADOS['Agotado'],
    'Media': ESTADOS['Bajo'],
    'Baja':  ESTADOS['OK']
  };

  // ---------- utilidades ----------
  const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const side = (argb, style) => ({ style: style || 'thin', color: { argb } });
  const boxBorder = (argb) => ({ top: side(argb), left: side(argb), bottom: side(argb), right: side(argb) });
  const font = (o) => Object.assign({ name: FONT, size: 10, color: { argb: C.ink } }, o);

  function colLetter(n) {
    let s = '';
    while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }

  function normalizarEstado(e) {
    const t = String(e || '').trim().toLowerCase();
    if (t === 'agotado') return 'Agotado';
    if (t === 'critico' || t === 'crítico') return 'Crítico';
    if (t === 'bajo') return 'Bajo';
    return 'OK';
  }

  function celda(ws, r, c, valor, estilo) {
    const cell = ws.getCell(r, c);
    cell.value = valor;
    if (estilo) {
      if (estilo.font) cell.font = estilo.font;
      if (estilo.fill) cell.fill = estilo.fill;
      if (estilo.alignment) cell.alignment = estilo.alignment;
      if (estilo.border) cell.border = estilo.border;
      if (estilo.numFmt) cell.numFmt = estilo.numFmt;
    }
    return cell;
  }

  function unir(ws, r1, c1, r2, c2) {
    if (r1 === r2 && c1 === c2) return;
    ws.mergeCells(r1, c1, r2, c2);
  }

  // pinta un rango (para que fondo y bordes cubran toda la celda combinada)
  function pintar(ws, r1, c1, r2, c2, estilo) {
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        const cell = ws.getCell(r, c);
        if (estilo.fill) cell.fill = estilo.fill;
        if (estilo.border) cell.border = estilo.border;
      }
    }
  }

  function banner(ws, ultimaCol, titulo, subtitulo, primeraCol) {
    const p = primeraCol || 1;
    ws.getRow(1).height = 8;
    unir(ws, 2, p, 2, ultimaCol);
    celda(ws, 2, p, titulo, {
      font: font({ size: 18, bold: true, color: { argb: C.white } }),
      fill: fill(C.navy),
      alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }
    });
    pintar(ws, 2, p, 2, ultimaCol, { fill: fill(C.navy) });
    ws.getRow(2).height = 36;
    unir(ws, 3, p, 3, ultimaCol);
    celda(ws, 3, p, subtitulo, {
      font: font({ size: 10, color: { argb: 'FFBFDBFE' } }),
      fill: fill(C.blue),
      alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }
    });
    pintar(ws, 3, p, 3, ultimaCol, { fill: fill(C.blue) });
    ws.getRow(3).height = 20;
  }

  function barra(valor, max, largo) {
    if (!max || valor <= 0) return '';
    return '█'.repeat(Math.max(1, Math.round((valor / max) * largo)));
  }

  function ordenPrioridad(a, b) {
    const peso = { 'Agotado': 0, 'Crítico': 1, 'Bajo': 2, 'OK': 3 };
    const d = peso[a.estadoN] - peso[b.estadoN];
    if (d !== 0) return d;
    const da = typeof a.diasInventario === 'number' ? a.diasInventario : 9999;
    const db = typeof b.diasInventario === 'number' ? b.diasInventario : 9999;
    if (da !== db) return da - db;
    return (b.ventaDiaria || 0) - (a.ventaDiaria || 0);
  }

  // ============================================================
  // CONSTRUCCIÓN DEL LIBRO
  // ============================================================
  function construirLibro(opts, ExcelJS) {
    const rows = (opts.rows || []).map((r) => Object.assign({}, r, { estadoN: normalizarEstado(r.estado) }));
    const determinante = opts.determinante || '';
    const promotor = opts.promotor || '';
    const fechaCorte = opts.fechaCorte || '';
    const generado = opts.generado || new Date().toLocaleString('es-MX');

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Águila Pro';
    wb.title = 'Reporte de inventario';
    wb.created = new Date();

    const subtitulo = `Tienda ${determinante || '—'}   ·   Promotor: ${promotor || '—'}   ·   Corte: ${fechaCorte}`;

    // Se crean en el orden en que se verán
    const wsRes = wb.addWorksheet('Resumen', {
      properties: { tabColor: { argb: C.blue } },
      views: [{ showGridLines: false }]
    });
    const wsPri = wb.addWorksheet('Prioridades', {
      properties: { tabColor: { argb: 'FFEA580C' } },
      views: [{ showGridLines: false }]
    });
    const wsInv = wb.addWorksheet('Inventario', {
      properties: { tabColor: { argb: C.teal } },
      views: [{ showGridLines: false }]
    });
    const wsGuia = wb.addWorksheet('Guía', {
      properties: { tabColor: { argb: C.gray } },
      views: [{ showGridLines: false }]
    });

    // ----------------------------------------------------------
    // HOJA INVENTARIO (primero, porque Resumen usa sus rangos)
    // ----------------------------------------------------------
    const COLS = [
      { h: 'Producto', w: 34, k: 'producto', al: 'left' },
      { h: 'Marca', w: 14, k: 'marca', al: 'left' },
      { h: 'Código', w: 16, k: 'codigo', al: 'left' },
      { h: 'Ubicación principal', w: 18, k: 'ubicPrincipal', al: 'left' },
      { h: 'Todas las ubicaciones', w: 26, k: 'ubicaciones', al: 'left' },
      { h: 'Stock\ncajas', w: 10, k: 'stockCajas', al: 'center', num: true },
      { h: 'Stock\npiezas', w: 11, k: 'stockPiezas', al: 'center', num: true },
      { h: 'Venta\ndiaria', w: 10, k: 'ventaDiaria', al: 'center', num: true },
      { h: 'Venta\nsemanal', w: 10, k: 'ventaSemanal', al: 'center', num: true },
      { h: 'Venta\nmensual', w: 10, k: 'ventaMensual', al: 'center', num: true },
      { h: 'Relleno hoy\ncajas', w: 11, k: 'rellenoHoyCajas', al: 'center', num: true },
      { h: 'Relleno hoy\npiezas', w: 11, k: 'rellenoHoyPiezas', al: 'center', num: true },
      { h: 'Días de\ninventario', w: 11, k: 'diasInventario', al: 'center' },
      { h: 'Estado', w: 12, k: 'estadoN', al: 'center' },
      { h: 'Prioridad', w: 11, k: 'prioridad', al: 'center' },
      { h: 'Acción sugerida', w: 20, k: 'accion', al: 'left' },
      { h: 'Observaciones', w: 28, k: 'observaciones', al: 'left' },
      { h: 'Fecha', w: 12, k: 'fecha', al: 'center' },
      { h: 'Determinante', w: 13, k: 'determinante', al: 'center' },
      { h: 'Promotor', w: 20, k: 'promotor', al: 'left' }
    ];
    const IDX = {};
    COLS.forEach((c, i) => { IDX[c.k] = i + 1; });
    const NC = COLS.length;
    COLS.forEach((c, i) => { wsInv.getColumn(i + 1).width = c.w; });

    banner(wsInv, NC, 'INVENTARIO DETALLADO', subtitulo);

    // fila 4: grupos
    const GRUPOS = [
      ['PRODUCTO', 1, 5, C.blue],
      ['EXISTENCIA', 6, 7, C.teal],
      ['VENTAS ESTIMADAS (piezas)', 8, 10, C.indigo],
      ['RELLENO HOY', 11, 12, C.violet],
      ['DIAGNÓSTICO', 13, 17, 'FFEA580C'],
      ['CONTROL', 18, 20, C.slate]
    ];
    wsInv.getRow(4).height = 20;
    GRUPOS.forEach(([t, a, b, color]) => {
      unir(wsInv, 4, a, 4, b);
      celda(wsInv, 4, a, t, {
        font: font({ size: 9, bold: true, color: { argb: C.white } }),
        fill: fill(color),
        alignment: { horizontal: 'center', vertical: 'middle' }
      });
      pintar(wsInv, 4, a, 4, b, { fill: fill(color), border: boxBorder(C.white) });
    });

    // fila 5: encabezados
    const HDR = 5;
    wsInv.getRow(HDR).height = 34;
    COLS.forEach((c, i) => {
      celda(wsInv, HDR, i + 1, c.h, {
        font: font({ size: 10, bold: true, color: { argb: C.white } }),
        fill: fill(C.ink),
        alignment: { horizontal: 'center', vertical: 'middle', wrapText: true },
        border: boxBorder('FF334155')
      });
    });

    const first = HDR + 1;
    rows.forEach((r, idx) => {
      const rowNum = first + idx;
      const zebra = idx % 2 === 0 ? C.white : C.zebra;
      wsInv.getRow(rowNum).height = 20;
      COLS.forEach((c, i) => {
        let v = r[c.k];
        if (v === undefined || v === null) v = '';
        const base = {
          font: font({}),
          fill: fill(zebra),
          alignment: { horizontal: c.al, vertical: 'middle', indent: c.al === 'left' ? 1 : 0, wrapText: false },
          border: { bottom: side(C.line) }
        };
        if (c.num) base.numFmt = c.k === 'ventaDiaria' ? '#,##0.0' : '#,##0';
        if (c.k === 'producto') base.font = font({ bold: true });
        if (c.k === 'observaciones') base.fill = fill(C.note);
        if (['fecha', 'determinante', 'promotor', 'ubicaciones'].includes(c.k)) base.font = font({ color: { argb: C.gray } });

        if (c.k === 'estadoN') {
          const e = ESTADOS[v] || ESTADOS['OK'];
          base.fill = fill(e.bg);
          base.font = font({ bold: true, color: { argb: e.fg } });
        } else if (c.k === 'prioridad') {
          const e = PRIORIDADES[v] || PRIORIDADES['Baja'];
          base.fill = fill(e.bg);
          base.font = font({ bold: true, color: { argb: e.fg } });
        } else if (c.k === 'diasInventario') {
          if (v === 'AGOTADO') base.font = font({ bold: true, color: { argb: ESTADOS['Agotado'].fg } });
          else if (v === 'N/D') base.font = font({ color: { argb: C.gray } });
          else {
            const e = r.estadoN === 'Crítico' ? ESTADOS['Crítico'] : (r.estadoN === 'Bajo' ? ESTADOS['Bajo'] : null);
            base.font = font({ bold: true, color: { argb: e ? e.fg : C.ink } });
            base.numFmt = '0';
          }
        } else if (c.k === 'stockPiezas' && Number(v) === 0) {
          base.font = font({ bold: true, color: { argb: ESTADOS['Agotado'].fg } });
        }
        celda(wsInv, rowNum, i + 1, v, base);
      });
    });

    const last = first + Math.max(rows.length, 1) - 1;
    const rango = (k) => `${colLetter(IDX[k])}${first}:${colLetter(IDX[k])}${last}`;
    const rangoAbs = (k) => `$${colLetter(IDX[k])}$${first}:$${colLetter(IDX[k])}$${last}`;

    // fila de totales (SUBTOTAL: respeta los filtros)
    const tot = last + 1;
    wsInv.getRow(tot).height = 24;
    const sum = (k) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    COLS.forEach((c, i) => {
      const e = {
        font: font({ bold: true, color: { argb: C.white } }),
        fill: fill(C.navy),
        alignment: { horizontal: c.al === 'left' ? 'left' : 'center', vertical: 'middle', indent: c.al === 'left' ? 1 : 0 },
        border: { top: side(C.cyan, 'medium') }
      };
      let v = '';
      if (i === 0) v = 'TOTAL (según filtros activos)';
      if (['stockCajas', 'stockPiezas', 'ventaDiaria', 'ventaSemanal', 'ventaMensual', 'rellenoHoyCajas', 'rellenoHoyPiezas'].includes(c.k)) {
        v = { formula: `SUBTOTAL(109,${rango(c.k)})`, result: sum(c.k) };
        e.numFmt = c.k === 'ventaDiaria' ? '#,##0.0' : '#,##0';
      }
      celda(wsInv, tot, i + 1, v, e);
    });

    if (rows.length > 0) {
      wsInv.autoFilter = { from: { row: HDR, column: 1 }, to: { row: last, column: NC } };
      wsInv.addConditionalFormatting({
        ref: rango('stockPiezas'),
        rules: [{
          type: 'dataBar', priority: 1, gradient: false,
          cfvo: [{ type: 'num', value: 0 }, { type: 'max' }],
          color: { argb: 'FF93C5FD' }
        }]
      });
    }
    wsInv.views = [{ state: 'frozen', xSplit: 1, ySplit: HDR, showGridLines: false }];
    wsInv.pageSetup = {
      paperSize: 1, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      printTitlesRow: `${HDR - 1}:${HDR}`,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 }
    };

    // ----------------------------------------------------------
    // HOJA RESUMEN
    // ----------------------------------------------------------
    const GRID = [2, ...Array(5).fill(4.6), 1.5, ...Array(5).fill(4.6), 1.5, ...Array(5).fill(4.6), 2];
    GRID.forEach((w, i) => { wsRes.getColumn(i + 1).width = w; });
    banner(wsRes, 18, 'ÁGUILA PRO  ·  REPORTE DE INVENTARIO', subtitulo, 2);

    const nombreHoja = 'Inventario';
    const refEstado = `${nombreHoja}!${rangoAbs('estadoN')}`;
    const refPiezas = `${nombreHoja}!${rangoAbs('stockPiezas')}`;
    const refRelleno = `${nombreHoja}!${rangoAbs('rellenoHoyPiezas')}`;
    const refProd = `${nombreHoja}!${rangoAbs('producto')}`;

    const cuenta = (e) => rows.filter((r) => r.estadoN === e).length;
    const total = rows.length;
    const nAgot = cuenta('Agotado');
    const nCrit = cuenta('Crítico');
    const nBajo = cuenta('Bajo');
    const nOk = cuenta('OK');
    const piezasTot = sum('stockPiezas');
    const rellenoTot = sum('rellenoHoyPiezas');
    const pct = (n) => (total ? n / total : 0);

    const cards = [
      { t: 'PRODUCTOS', f: `COUNTA(${refProd})`, v: total, s: 'registrados en tu inventario', accent: C.blue },
      { t: 'CON EXISTENCIA', f: `COUNTA(${refProd})-COUNTIF(${refEstado},"Agotado")`, v: total - nAgot, s: `${Math.round(pct(total - nAgot) * 100)}% del total`, accent: ESTADOS['OK'].accent },
      { t: 'AGOTADOS', f: `COUNTIF(${refEstado},"Agotado")`, v: nAgot, s: 'sin piezas disponibles', accent: ESTADOS['Agotado'].accent },
      { t: 'CRÍTICOS Y BAJOS', f: `COUNTIF(${refEstado},"Crítico")+COUNTIF(${refEstado},"Bajo")`, v: nCrit + nBajo, s: '5 días de inventario o menos', accent: ESTADOS['Crítico'].accent },
      { t: 'PIEZAS EN INVENTARIO', f: `SUM(${refPiezas})`, v: piezasTot, s: 'unidades en total', accent: C.teal },
      { t: 'RELLENO DE HOY', f: `SUM(${refRelleno})`, v: rellenoTot, s: 'piezas movidas hoy', accent: C.violet }
    ];
    const cardCols = [[2, 6], [8, 12], [14, 18]];
    const cardRows = [5, 9];
    wsRes.getRow(4).height = 10;
    wsRes.getRow(8).height = 8;
    wsRes.getRow(12).height = 12;
    cards.forEach((card, i) => {
      const [c1, c2] = cardCols[i % 3];
      const r0 = cardRows[Math.floor(i / 3)];
      const caja = { fill: fill('FFF8FAFC') };
      [r0, r0 + 1, r0 + 2].forEach((r) => unir(wsRes, r, c1, r, c2));
      celda(wsRes, r0, c1, card.t, {
        font: font({ size: 9, bold: true, color: { argb: C.gray } }),
        fill: caja.fill, alignment: { horizontal: 'left', vertical: 'bottom', indent: 1 }
      });
      celda(wsRes, r0 + 1, c1, { formula: card.f, result: card.v }, {
        font: font({ size: 26, bold: true, color: { argb: card.accent } }),
        fill: caja.fill, alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }, numFmt: '#,##0'
      });
      celda(wsRes, r0 + 2, c1, card.s, {
        font: font({ size: 9, color: { argb: C.gray } }),
        fill: caja.fill, alignment: { horizontal: 'left', vertical: 'top', indent: 1 }
      });
      for (let r = r0; r <= r0 + 2; r++) {
        for (let c = c1; c <= c2; c++) {
          const cell = wsRes.getCell(r, c);
          cell.fill = caja.fill;
          cell.border = {
            top: r === r0 ? side(C.line) : undefined,
            bottom: r === r0 + 2 ? side(C.line) : undefined,
            right: c === c2 ? side(C.line) : undefined,
            left: c === c1 ? side(card.accent, 'thick') : undefined
          };
        }
      }
      wsRes.getRow(r0).height = 20;
      wsRes.getRow(r0 + 1).height = 40;
      wsRes.getRow(r0 + 2).height = 18;
    });

    // ----- Sección: estado del inventario -----
    function titulo(ws, fila, texto, color) {
      unir(ws, fila, 2, fila, 18);
      celda(ws, fila, 2, texto, {
        font: font({ size: 11, bold: true, color: { argb: C.white } }),
        fill: fill(color || C.slate),
        alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }
      });
      pintar(ws, fila, 2, fila, 18, { fill: fill(color || C.slate) });
      ws.getRow(fila).height = 22;
    }

    let fila = 13;
    titulo(wsRes, fila, 'ESTADO DEL INVENTARIO', C.slate);
    fila++;
    ['Producto(s)', '% del total', 'Gráfica'].forEach((t, i) => {
      const spans = [[6, 8], [9, 11], [12, 18]][i];
      unir(wsRes, fila, spans[0], fila, spans[1]);
      celda(wsRes, fila, spans[0], t, {
        font: font({ size: 9, bold: true, color: { argb: C.gray } }),
        alignment: { horizontal: i === 2 ? 'left' : 'center', vertical: 'middle', indent: i === 2 ? 1 : 0 }
      });
    });
    wsRes.getRow(fila).height = 16;
    fila++;
    const estFila0 = fila;
    const maxEst = Math.max(nAgot, nCrit, nBajo, nOk, 1);
    [['Agotado', nAgot], ['Crítico', nCrit], ['Bajo', nBajo], ['OK', nOk]].forEach(([nombre, n]) => {
      const e = ESTADOS[nombre];
      const desc = { 'Agotado': 'Agotado', 'Crítico': 'Crítico (≤ 2 días)', 'Bajo': 'Bajo (≤ 5 días)', 'OK': 'OK' }[nombre];
      unir(wsRes, fila, 2, fila, 5);
      celda(wsRes, fila, 2, desc, {
        font: font({ bold: true, color: { argb: e.fg } }), fill: fill(e.bg),
        alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }
      });
      pintar(wsRes, fila, 2, fila, 5, { fill: fill(e.bg) });
      unir(wsRes, fila, 6, fila, 8);
      celda(wsRes, fila, 6, { formula: `COUNTIF(${refEstado},"${nombre}")`, result: n }, {
        font: font({ size: 12, bold: true }), alignment: { horizontal: 'center', vertical: 'middle' }, numFmt: '#,##0'
      });
      unir(wsRes, fila, 9, fila, 11);
      celda(wsRes, fila, 9, { formula: `IF(COUNTA(${refProd})=0,0,F${fila}/COUNTA(${refProd}))`, result: pct(n) }, {
        font: font({ size: 11 }), alignment: { horizontal: 'center', vertical: 'middle' }, numFmt: '0%'
      });
      unir(wsRes, fila, 12, fila, 18);
      celda(wsRes, fila, 12, { formula: `IF(MAX($F$${estFila0}:$F$${estFila0 + 3})=0,"",REPT("█",MAX(IF(F${fila}=0,0,1),ROUND(F${fila}/MAX($F$${estFila0}:$F$${estFila0 + 3})*22,0))))`, result: barra(n, maxEst, 22) }, {
        font: font({ size: 10, color: { argb: e.accent } }), alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }
      });
      for (let c = 2; c <= 18; c++) {
        const cell = wsRes.getCell(fila, c);
        cell.border = { bottom: side(C.line) };
      }
      wsRes.getRow(fila).height = 24;
      fila++;
    });

    // ----- Sección: top 5 relleno hoy -----
    fila++;
    wsRes.getRow(fila - 1).height = 12;
    titulo(wsRes, fila, 'TOP 5 · MÁS RELLENADOS HOY', C.violet);
    fila++;
    const top5 = rows.filter((r) => Number(r.rellenoHoyPiezas) > 0)
      .sort((a, b) => b.rellenoHoyPiezas - a.rellenoHoyPiezas).slice(0, 5);
    if (top5.length === 0) {
      unir(wsRes, fila, 2, fila, 18);
      celda(wsRes, fila, 2, 'Sin movimientos de relleno registrados hoy.', {
        font: font({ italic: true, color: { argb: C.gray } }),
        alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }
      });
      wsRes.getRow(fila).height = 24;
      fila++;
    } else {
      const maxTop = top5[0].rellenoHoyPiezas;
      top5.forEach((r, i) => {
        unir(wsRes, fila, 2, fila, 3);
        celda(wsRes, fila, 2, `${i + 1}°`, {
          font: font({ size: 12, bold: true, color: { argb: C.violet } }),
          alignment: { horizontal: 'center', vertical: 'middle' }
        });
        unir(wsRes, fila, 4, fila, 12);
        celda(wsRes, fila, 4, r.producto, {
          font: font({ bold: true }), alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }
        });
        unir(wsRes, fila, 13, fila, 15);
        celda(wsRes, fila, 13, `${Number(r.rellenoHoyPiezas).toLocaleString('es-MX')} pzas`, {
          font: font({ bold: true }), alignment: { horizontal: 'center', vertical: 'middle' }
        });
        unir(wsRes, fila, 16, fila, 18);
        celda(wsRes, fila, 16, barra(r.rellenoHoyPiezas, maxTop, 10), {
          font: font({ color: { argb: C.violet } }), alignment: { horizontal: 'left', vertical: 'middle' }
        });
        for (let c = 2; c <= 18; c++) wsRes.getCell(fila, c).border = { bottom: side(C.line) };
        wsRes.getRow(fila).height = 22;
        fila++;
      });
    }

    // ----- Sección: atención prioritaria -----
    fila++;
    wsRes.getRow(fila - 1).height = 12;
    titulo(wsRes, fila, 'ATENCIÓN PRIORITARIA', 'FFEA580C');
    fila++;
    const urgentes = rows.filter((r) => r.estadoN !== 'OK').sort(ordenPrioridad);
    if (urgentes.length === 0) {
      unir(wsRes, fila, 2, fila, 18);
      celda(wsRes, fila, 2, 'Todo en orden: ningún producto necesita atención hoy.', {
        font: font({ bold: true, color: { argb: ESTADOS['OK'].fg } }),
        alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }
      });
      wsRes.getRow(fila).height = 24;
      fila++;
    } else {
      ['Producto', 'Estado', 'Días', 'Acción'].forEach((t, i) => {
        const spans = [[2, 8], [9, 11], [12, 14], [15, 18]][i];
        unir(wsRes, fila, spans[0], fila, spans[1]);
        celda(wsRes, fila, spans[0], t, {
          font: font({ size: 9, bold: true, color: { argb: C.gray } }),
          alignment: { horizontal: i === 0 ? 'left' : 'center', vertical: 'middle', indent: i === 0 ? 1 : 0 }
        });
      });
      wsRes.getRow(fila).height = 16;
      fila++;
      urgentes.slice(0, 6).forEach((r) => {
        const e = ESTADOS[r.estadoN];
        unir(wsRes, fila, 2, fila, 8);
        celda(wsRes, fila, 2, r.producto, { font: font({ bold: true }), alignment: { horizontal: 'left', vertical: 'middle', indent: 1 } });
        unir(wsRes, fila, 9, fila, 11);
        celda(wsRes, fila, 9, r.estadoN, { font: font({ bold: true, color: { argb: e.fg } }), fill: fill(e.bg), alignment: { horizontal: 'center', vertical: 'middle' } });
        pintar(wsRes, fila, 9, fila, 11, { fill: fill(e.bg) });
        unir(wsRes, fila, 12, fila, 14);
        celda(wsRes, fila, 12, r.diasInventario, { font: font({ bold: true, color: { argb: e.fg } }), alignment: { horizontal: 'center', vertical: 'middle' } });
        unir(wsRes, fila, 15, fila, 18);
        celda(wsRes, fila, 15, r.accion, { font: font({ size: 9 }), alignment: { horizontal: 'center', vertical: 'middle' } });
        for (let c = 2; c <= 18; c++) wsRes.getCell(fila, c).border = { bottom: side(C.line) };
        wsRes.getRow(fila).height = 22;
        fila++;
      });
      if (urgentes.length > 6) {
        unir(wsRes, fila, 2, fila, 18);
        celda(wsRes, fila, 2, `… y ${urgentes.length - 6} producto(s) más en la hoja "Prioridades".`, {
          font: font({ italic: true, size: 9, color: { argb: C.gray } }),
          alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }
        });
        fila++;
      }
    }

    // ----- Pie -----
    fila++;
    unir(wsRes, fila, 2, fila, 18);
    celda(wsRes, fila, 2, `Generado el ${generado} con Águila Pro · herramienta independiente, sin afiliación oficial.`, {
      font: font({ size: 8, color: { argb: C.gray } }),
      alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }
    });
    wsRes.pageSetup = {
      paperSize: 1, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 }
    };

    // ----------------------------------------------------------
    // HOJA PRIORIDADES (lista de trabajo)
    // ----------------------------------------------------------
    const PCOLS = [
      { h: '#', w: 5 }, { h: 'Producto', w: 34 }, { h: 'Marca', w: 14 }, { h: 'Estado', w: 12 },
      { h: 'Días de\ninventario', w: 11 }, { h: 'Stock\npiezas', w: 10 }, { h: 'Venta\ndiaria', w: 10 },
      { h: 'Acción sugerida', w: 20 }, { h: 'Seguimiento', w: 14 }, { h: 'Notas', w: 30 }
    ];
    PCOLS.forEach((c, i) => { wsPri.getColumn(i + 1).width = c.w; });
    banner(wsPri, PCOLS.length, 'PRIORIDADES DE HOY', subtitulo);
    wsPri.getRow(4).height = 8;
    const PH = 5;
    wsPri.getRow(PH).height = 34;
    PCOLS.forEach((c, i) => {
      celda(wsPri, PH, i + 1, c.h, {
        font: font({ bold: true, color: { argb: C.white } }), fill: fill(C.ink),
        alignment: { horizontal: 'center', vertical: 'middle', wrapText: true }, border: boxBorder('FF334155')
      });
    });
    const lista = rows.filter((r) => r.estadoN !== 'OK').sort(ordenPrioridad);
    if (lista.length === 0) {
      unir(wsPri, PH + 1, 1, PH + 1, PCOLS.length);
      celda(wsPri, PH + 1, 1, '¡Todo en orden! Ningún producto requiere atención.', {
        font: font({ size: 12, bold: true, color: { argb: ESTADOS['OK'].fg } }), fill: fill(ESTADOS['OK'].bg),
        alignment: { horizontal: 'center', vertical: 'middle' }
      });
      pintar(wsPri, PH + 1, 1, PH + 1, PCOLS.length, { fill: fill(ESTADOS['OK'].bg) });
      wsPri.getRow(PH + 1).height = 36;
    } else {
      lista.forEach((r, i) => {
        const rn = PH + 1 + i;
        const e = ESTADOS[r.estadoN];
        const z = i % 2 === 0 ? C.white : C.zebra;
        const bb = { bottom: side(C.line) };
        wsPri.getRow(rn).height = 22;
        celda(wsPri, rn, 1, i + 1, { font: font({ bold: true, color: { argb: C.gray } }), fill: fill(z), alignment: { horizontal: 'center', vertical: 'middle' }, border: bb });
        celda(wsPri, rn, 2, r.producto, { font: font({ bold: true }), fill: fill(z), alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }, border: bb });
        celda(wsPri, rn, 3, r.marca, { font: font({}), fill: fill(z), alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }, border: bb });
        celda(wsPri, rn, 4, r.estadoN, { font: font({ bold: true, color: { argb: e.fg } }), fill: fill(e.bg), alignment: { horizontal: 'center', vertical: 'middle' }, border: bb });
        celda(wsPri, rn, 5, r.diasInventario, { font: font({ bold: true, color: { argb: e.fg } }), fill: fill(z), alignment: { horizontal: 'center', vertical: 'middle' }, border: bb, numFmt: '0' });
        celda(wsPri, rn, 6, Number(r.stockPiezas) || 0, { font: font({}), fill: fill(z), alignment: { horizontal: 'center', vertical: 'middle' }, border: bb, numFmt: '#,##0' });
        celda(wsPri, rn, 7, Number(r.ventaDiaria) || 0, { font: font({}), fill: fill(z), alignment: { horizontal: 'center', vertical: 'middle' }, border: bb, numFmt: '#,##0.0' });
        celda(wsPri, rn, 8, r.accion, { font: font({ bold: true }), fill: fill(z), alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }, border: bb });
        const seg = celda(wsPri, rn, 9, 'Pendiente', { font: font({ color: { argb: C.gray } }), fill: fill(z), alignment: { horizontal: 'center', vertical: 'middle' }, border: bb });
        seg.dataValidation = { type: 'list', allowBlank: true, formulae: ['"Pendiente,Hecho"'] };
        celda(wsPri, rn, 10, '', { font: font({}), fill: fill(C.note), alignment: { horizontal: 'left', vertical: 'middle', indent: 1 }, border: bb });
      });
      const lastP = PH + lista.length;
      wsPri.addConditionalFormatting({
        ref: `I${PH + 1}:I${lastP}`,
        rules: [{
          type: 'cellIs', operator: 'equal', formulae: ['"Hecho"'], priority: 1,
          style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: ESTADOS['OK'].bg } }, font: { bold: true, color: { argb: ESTADOS['OK'].fg } } }
        }]
      });
      wsPri.autoFilter = { from: { row: PH, column: 1 }, to: { row: lastP, column: PCOLS.length } };
    }
    wsPri.views = [{ state: 'frozen', xSplit: 2, ySplit: PH, showGridLines: false }];
    wsPri.pageSetup = {
      paperSize: 1, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      printTitlesRow: `${PH}:${PH}`,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 }
    };

    // ----------------------------------------------------------
    // HOJA GUÍA
    // ----------------------------------------------------------
    wsGuia.getColumn(1).width = 26;
    wsGuia.getColumn(2).width = 78;
    banner(wsGuia, 2, 'GUÍA DE LECTURA', 'Cómo interpretar este reporte');
    let g = 5;
    const seccion = (t, color) => {
      unir(wsGuia, g, 1, g, 2);
      celda(wsGuia, g, 1, t, { font: font({ size: 11, bold: true, color: { argb: C.white } }), fill: fill(color), alignment: { horizontal: 'left', vertical: 'middle', indent: 1 } });
      pintar(wsGuia, g, 1, g, 2, { fill: fill(color) });
      wsGuia.getRow(g).height = 22;
      g++;
    };
    const linea = (a, b, estiloA) => {
      celda(wsGuia, g, 1, a, Object.assign({ font: font({ bold: true }), alignment: { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 }, border: { bottom: side(C.line) } }, estiloA || {}));
      celda(wsGuia, g, 2, b, { font: font({}), alignment: { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 }, border: { bottom: side(C.line) } });
      wsGuia.getRow(g).height = Math.max(22, Math.ceil(String(b).length / 80) * 15 + 8);
      g++;
    };
    seccion('COLORES DE ESTADO', C.slate);
    [['Agotado', 'No hay piezas en inventario. Hay que rellenar de inmediato.'],
     ['Crítico', 'Quedan 2 días de inventario o menos, según el ritmo de venta. Rellenar hoy.'],
     ['Bajo', 'Quedan entre 3 y 5 días de inventario. Conviene vigilar el producto.'],
     ['OK', 'Más de 5 días de inventario, o todavía no hay ventas registradas para calcularlo (N/D).']
    ].forEach(([n, d]) => {
      const e = ESTADOS[n];
      linea(n, d, { font: font({ bold: true, color: { argb: e.fg } }), fill: fill(e.bg) });
    });
    g++;
    seccion('COLUMNAS DE LA HOJA INVENTARIO', C.blue);
    [['Stock cajas / piezas', 'Existencia actual del producto en la tienda (todas las ubicaciones sumadas).'],
     ['Venta diaria, semanal, mensual', 'Piezas vendidas, estimadas a partir de las salidas que se registraron en la app.'],
     ['Relleno hoy', 'Cajas y piezas que se movieron hoy hacia anaquel.'],
     ['Días de inventario', 'Piezas en stock ÷ venta diaria. "AGOTADO" si no hay piezas; "N/D" si aún no hay ventas para calcularlo.'],
     ['Prioridad / Acción sugerida', 'Se deducen del estado: Alta → rellenar inmediato u hoy; Media → monitorear; Baja → mantener.'],
     ['Observaciones', 'Celda libre (fondo amarillo claro) para tus notas.'],
     ['Fecha, Determinante, Promotor', 'Datos de control al final de la tabla, útiles para juntar varios reportes.']
    ].forEach(([a, b]) => linea(a, b));
    g++;
    seccion('CONSEJOS', C.teal);
    [['Filtrar', 'Usa las flechas del encabezado para filtrar. La fila TOTAL se recalcula con los filtros activos.'],
     ['Hoja Prioridades', 'Es tu lista de trabajo del día. Cambia la columna Seguimiento a "Hecho" conforme avances.'],
     ['Aviso', 'Las ventas son estimaciones basadas en los movimientos registrados; con pocos datos pueden ser poco precisas.']
    ].forEach(([a, b]) => linea(a, b));
    wsGuia.pageSetup = { paperSize: 1, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

    wb.views = [{ activeTab: 0 }];
    return wb;
  }

  // ============================================================
  // DESCARGA
  // ============================================================
  function descargarBlob(blob, nombre) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 15000);
  }

  function aCsv(rows) {
    const cab = ['Fecha', 'Determinante', 'Promotor', 'Producto', 'Marca', 'Código', 'Ubicación principal',
      'Ubicaciones', 'Stock cajas', 'Stock piezas', 'Venta diaria', 'Venta semanal', 'Venta mensual',
      'Días de inventario', 'Relleno hoy cajas', 'Relleno hoy piezas', 'Estado', 'Prioridad', 'Acción sugerida', 'Observaciones'];
    const claves = ['fecha', 'determinante', 'promotor', 'producto', 'marca', 'codigo', 'ubicPrincipal',
      'ubicaciones', 'stockCajas', 'stockPiezas', 'ventaDiaria', 'ventaSemanal', 'ventaMensual',
      'diasInventario', 'rellenoHoyCajas', 'rellenoHoyPiezas', 'estado', 'prioridad', 'accion', 'observaciones'];
    const q = (v) => `"${String(v === undefined || v === null ? '' : v).replace(/"/g, '""')}"`;
    return '\uFEFF' + [cab.map(q).join(',')].concat(rows.map((r) => claves.map((k) => q(r[k])).join(','))).join('\r\n');
  }

  async function exportar(opts) {
    const fechaArchivo = (opts.fechaCorte || new Date().toISOString().slice(0, 10));
    const tienda = opts.determinante ? `_T${String(opts.determinante).replace(/[^\w-]/g, '')}` : '';
    const base = `Inventario_Aguila${tienda}_${fechaArchivo}`;

    if (!root.ExcelJS) {
      descargarBlob(new Blob([aCsv(opts.rows || [])], { type: 'text/csv;charset=utf-8' }), `${base}.csv`);
      return { formato: 'csv' };
    }
    const wb = construirLibro(opts, root.ExcelJS);
    const buffer = await wb.xlsx.writeBuffer();
    descargarBlob(
      new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
      `${base}.xlsx`
    );
    return { formato: 'xlsx' };
  }

  root.AguilaExcel = { construirLibro, exportar, aCsv };
})(typeof window !== 'undefined' ? window : globalThis);
