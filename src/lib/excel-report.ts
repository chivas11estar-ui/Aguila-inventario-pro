import { diasParaCaducar, totalCajas, type Product } from "@/lib/inventory";

export type MovementRow = {
  id?: string;
  tipo: string;
  producto_codigo: string | null;
  producto_nombre: string | null;
  marca?: string | null;
  bodega: string | null;
  bodega_destino?: string | null;
  cajas: number;
  piezas: number;
  usuario?: string | null;
  created_at: string;
};

export type ExcelReportRow = {
  fecha: string;
  determinante: string;
  promotor: string;
  producto: string;
  marca: string;
  codigo: string;
  ubicPrincipal: string;
  ubicaciones: string;
  stockCajas: number;
  stockPiezas: number;
  ventaDiaria: number;
  ventaSemanal: number;
  ventaMensual: number;
  rellenoHoyCajas: number;
  rellenoHoyPiezas: number;
  diasInventario: number | "AGOTADO" | "N/D";
  estado: "Agotado" | "Crítico" | "Bajo" | "OK";
  prioridad: "Alta" | "Media" | "Baja";
  accion: string;
  observaciones: string;
};

const EXCELJS_CDN = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";

function localDateKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function buildExcelRows(
  products: Product[],
  movements: MovementRow[],
  det: string,
  promotor: string,
  hoy = new Date()
): ExcelReportRow[] {
  const todayKey = localDateKey(hoy);
  const cutoff30 = new Date(hoy.getTime() - 30 * 86400000).toISOString();

  return products.map((p) => {
    const stockCajas = totalCajas(p);
    const ppc = Math.max(1, p.piezas_por_caja || 1);
    const stockPiezas = Math.round(stockCajas * ppc);

    const activeLots = p.lots.filter((l) => l.cajas > 0);
    const ubicPrincipal = activeLots[0]?.bodega ?? p.lots[0]?.bodega ?? "General";
    const ubicaciones =
      activeLots.length > 0
        ? activeLots.map((l) => `${l.bodega} (${l.cajas})`).join(", ")
        : "Sin existencias";

    const salidasProd = movements.filter(
      (m) => m.tipo === "salida" && m.producto_codigo === p.codigo_barras && m.created_at >= cutoff30
    );
    const totalPiezas30 = salidasProd.reduce((acc, m) => acc + (Number(m.piezas) || 0), 0);
    const ventaDiaria = Math.round((totalPiezas30 / 30) * 10) / 10;
    const ventaSemanal = Math.round(ventaDiaria * 7);
    const ventaMensual = Math.round(totalPiezas30);

    const salidasHoy = salidasProd.filter((m) => m.created_at.slice(0, 10) === todayKey);
    const rellenoHoyPiezas = salidasHoy.reduce((acc, m) => acc + (Number(m.piezas) || 0), 0);
    const rellenoHoyCajas = Math.round(salidasHoy.reduce((acc, m) => acc + (Number(m.cajas) || 0), 0) * 100) / 100;

    let diasInventario: number | "AGOTADO" | "N/D" = "N/D";
    let estado: ExcelReportRow["estado"] = "OK";
    let prioridad: ExcelReportRow["prioridad"] = "Baja";
    let accion = "Mantener exhibición";

    if (stockPiezas <= 0) {
      diasInventario = "AGOTADO";
      estado = "Agotado";
      prioridad = "Alta";
      accion = "Resurtir urgente / pedir";
    } else if (ventaDiaria > 0) {
      const dias = Math.round(stockPiezas / ventaDiaria);
      diasInventario = dias;
      if (dias <= 2) {
        estado = "Crítico";
        prioridad = "Alta";
        accion = "Rellenar hoy mismo";
      } else if (dias <= 5) {
        estado = "Bajo";
        prioridad = "Media";
        accion = "Monitorear stock";
      }
    }

    const diasCad = diasParaCaducar(p, hoy);
    const obs =
      diasCad !== null && diasCad <= 30
        ? diasCad < 0
          ? `Caducado hace ${-diasCad} días`
          : diasCad === 0
            ? "Caduca hoy"
            : `Caduca en ${diasCad} días`
        : "";

    return {
      fecha: todayKey,
      determinante: det,
      promotor,
      producto: p.nombre,
      marca: p.marca,
      codigo: p.codigo_barras,
      ubicPrincipal,
      ubicaciones,
      stockCajas,
      stockPiezas,
      ventaDiaria,
      ventaSemanal,
      ventaMensual,
      rellenoHoyCajas,
      rellenoHoyPiezas,
      diasInventario,
      estado,
      prioridad,
      accion,
      observaciones: obs,
    };
  });
}

function toCsv(rows: ExcelReportRow[]): string {
  const headers = [
    "Fecha", "Determinante", "Promotor", "Producto", "Marca", "Código",
    "Ubicación principal", "Ubicaciones", "Stock cajas", "Stock piezas",
    "Venta diaria", "Venta semanal", "Venta mensual", "Días de inventario",
    "Relleno hoy cajas", "Relleno hoy piezas", "Estado", "Prioridad",
    "Acción sugerida", "Observaciones",
  ];
  const keys: (keyof ExcelReportRow)[] = [
    "fecha", "determinante", "promotor", "producto", "marca", "codigo",
    "ubicPrincipal", "ubicaciones", "stockCajas", "stockPiezas",
    "ventaDiaria", "ventaSemanal", "ventaMensual", "diasInventario",
    "rellenoHoyCajas", "rellenoHoyPiezas", "estado", "prioridad",
    "accion", "observaciones",
  ];
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return "\uFEFF" + [headers.map(q).join(","), ...rows.map((r) => keys.map((k) => q(r[k])).join(","))].join("\r\n");
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 15000);
}

async function ensureExcelJS(): Promise<any | null> {
  const w = window as unknown as { ExcelJS?: any };
  if (w.ExcelJS) return w.ExcelJS;
  try {
    await new Promise<void>((resolve, reject) => {
      const existing = document.querySelector(`script[src="${EXCELJS_CDN}"]`);
      if (existing) return resolve();
      const s = document.createElement("script");
      s.src = EXCELJS_CDN;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error("No se pudo cargar ExcelJS"));
      document.head.appendChild(s);
    });
    return w.ExcelJS ?? null;
  } catch {
    return null;
  }
}

export async function exportInventoryExcel({
  products,
  movements,
  det,
  promotor,
}: {
  products: Product[];
  movements: MovementRow[];
  det: string;
  promotor: string;
}): Promise<{ formato: "xlsx" | "csv"; total: number }> {
  const rows = buildExcelRows(products, movements, det, promotor);
  const fecha = localDateKey();
  const safeDet = det ? `_T${det.replace(/[^\w-]/g, "")}` : "";
  const baseName = `Inventario_Aguila${safeDet}_${fecha}`;

  const ExcelJS = await ensureExcelJS();
  if (!ExcelJS) {
    downloadBlob(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }), `${baseName}.csv`);
    return { formato: "csv", total: rows.length };
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = "Águila Inventario Pro";
  wb.title = `Reporte de Inventario — Tienda ${det}`;
  wb.created = new Date();

  const C = {
    navy: "FF0B1B3A", blue: "FF1E40AF", teal: "FF0F766E",
    slate: "FF475569", ink: "FF0F172A", gray: "FF64748B",
    line: "FFE2E8F0", zebra: "FFF8FAFC", white: "FFFFFFFF", note: "FFFFFBEB",
  };
  const EST_OK = { bg: "FFDCFCE7", fg: "FF15803D" };
  const EST: Record<ExcelReportRow["estado"], { bg: string; fg: string }> = {
    Agotado: { bg: "FFFEE2E2", fg: "FFB91C1C" },
    Crítico: { bg: "FFFFEDD5", fg: "FFC2410C" },
    Bajo: { bg: "FFFEF9C3", fg: "FFA16207" },
    OK: EST_OK,
  };
  const subtitulo = `Tienda ${det || "—"}   ·   Promotor: ${promotor || "—"}   ·   Corte: ${fecha}`;

  const wsRes = wb.addWorksheet("Resumen", { properties: { tabColor: { argb: C.blue } }, views: [{ showGridLines: false }] });
  const wsPri = wb.addWorksheet("Prioridades", { properties: { tabColor: { argb: "FFEA580C" } }, views: [{ showGridLines: false }] });
  const wsInv = wb.addWorksheet("Inventario", { properties: { tabColor: { argb: C.teal } }, views: [{ showGridLines: false }] });
  const wsGuia = wb.addWorksheet("Guía", { properties: { tabColor: { argb: C.gray } }, views: [{ showGridLines: false }] });

  const paintBanner = (ws: any, cols: number, title: string) => {
    ws.mergeCells(1, 1, 1, cols);
    const c1 = ws.getCell(1, 1);
    c1.value = title;
    c1.font = { name: "Arial", size: 16, bold: true, color: { argb: C.white } };
    c1.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.navy } };
    c1.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
    ws.getRow(1).height = 32;

    ws.mergeCells(2, 1, 2, cols);
    const c2 = ws.getCell(2, 1);
    c2.value = subtitulo;
    c2.font = { name: "Arial", size: 10, color: { argb: "FFBFDBFE" } };
    c2.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.blue } };
    c2.alignment = { horizontal: "left", vertical: "middle", indent: 1 };
    ws.getRow(2).height = 20;
  };

  // 1. Hoja Resumen
  paintBanner(wsRes, 4, "ÁGUILA INVENTARIO PRO · RESUMEN EJECUTIVO");
  wsRes.columns = [{ width: 28 }, { width: 16 }, { width: 16 }, { width: 32 }];
  const nAgot = rows.filter((r) => r.estado === "Agotado").length;
  const nCrit = rows.filter((r) => r.estado === "Crítico").length;
  const nBajo = rows.filter((r) => r.estado === "Bajo").length;
  const nOk = rows.filter((r) => r.estado === "OK").length;
  const totPiezas = rows.reduce((s, r) => s + r.stockPiezas, 0);
  const totRellenoHoy = rows.reduce((s, r) => s + r.rellenoHoyPiezas, 0);

  const resumenItems = [
    ["Total de productos", rows.length, "100%", "SKUs registrados en la determinante"],
    ["Con existencia", rows.length - nAgot, rows.length ? `${Math.round(((rows.length - nAgot) / rows.length) * 100)}%` : "0%", "Productos con cajas > 0"],
    ["Agotados", nAgot, rows.length ? `${Math.round((nAgot / rows.length) * 100)}%` : "0%", "Requieren pedido o reposición"],
    ["Críticos (≤ 2 días)", nCrit, rows.length ? `${Math.round((nCrit / rows.length) * 100)}%` : "0%", "Rellenar hoy mismo"],
    ["Bajos (3–5 días)", nBajo, rows.length ? `${Math.round((nBajo / rows.length) * 100)}%` : "0%", "Monitorear rotación"],
    ["OK (> 5 días / N/D)", nOk, rows.length ? `${Math.round((nOk / rows.length) * 100)}%` : "0%", "Stock saludable"],
    ["Piezas totales en tienda", totPiezas, "—", "Suma total de piezas en todas las bodegas"],
    ["Piezas rellenadas hoy", totRellenoHoy, "—", "Salidas a piso registradas hoy"],
  ];
  resumenItems.forEach((item, idx) => {
    const r = idx + 4;
    item.forEach((val, colIdx) => {
      const cell = wsRes.getCell(r, colIdx + 1);
      cell.value = val;
      cell.font = { name: "Arial", size: 10, bold: colIdx === 0 || colIdx === 1 };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: idx % 2 === 0 ? C.white : C.zebra } };
      cell.border = { bottom: { style: "thin", color: { argb: C.line } } };
    });
    wsRes.getRow(r).height = 22;
  });

  // 2. Hoja Prioridades
  const priHeaders = ["#", "Producto", "Marca", "Estado", "Días Inv.", "Stock Pzs", "Venta Diaria", "Acción Sugerida", "Observaciones"];
  paintBanner(wsPri, priHeaders.length, "PRIORIDADES DE RELLENO Y CADUCIDADES");
  wsPri.columns = [
    { width: 6 }, { width: 32 }, { width: 14 }, { width: 12 }, { width: 12 },
    { width: 12 }, { width: 12 }, { width: 24 }, { width: 28 },
  ];
  priHeaders.forEach((h, i) => {
    const cell = wsPri.getCell(4, i + 1);
    cell.value = h;
    cell.font = { name: "Arial", size: 10, bold: true, color: { argb: C.white } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.ink } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
  });
  wsPri.getRow(4).height = 26;

  const peso: Record<ExcelReportRow["estado"], number> = { Agotado: 0, Crítico: 1, Bajo: 2, OK: 3 };
  const urgentes = rows.filter((r) => r.estado !== "OK" || r.observaciones).sort((a, b) => peso[a.estado] - peso[b.estado]);
  urgentes.forEach((r, idx) => {
    const rn = idx + 5;
    const e = EST[r.estado] ?? EST_OK;
    const vals = [idx + 1, r.producto, r.marca, r.estado, r.diasInventario, r.stockPiezas, r.ventaDiaria, r.accion, r.observaciones];
    vals.forEach((v, c) => {
      const cell = wsPri.getCell(rn, c + 1);
      cell.value = v;
      cell.font = { name: "Arial", size: 10, bold: c === 1 || c === 3, color: { argb: c === 3 ? e.fg : C.ink } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c === 3 ? e.bg : idx % 2 === 0 ? C.white : C.zebra } };
      cell.border = { bottom: { style: "thin", color: { argb: C.line } } };
    });
    wsPri.getRow(rn).height = 21;
  });

  // 3. Hoja Inventario
  const invCols: { h: string; w: number; k: keyof ExcelReportRow; num?: boolean }[] = [
    { h: "Producto", w: 32, k: "producto" },
    { h: "Marca", w: 14, k: "marca" },
    { h: "Código", w: 16, k: "codigo" },
    { h: "Ubicación principal", w: 18, k: "ubicPrincipal" },
    { h: "Todas las ubicaciones", w: 28, k: "ubicaciones" },
    { h: "Stock cajas", w: 12, k: "stockCajas", num: true },
    { h: "Stock piezas", w: 12, k: "stockPiezas", num: true },
    { h: "Venta diaria", w: 12, k: "ventaDiaria", num: true },
    { h: "Venta semanal", w: 13, k: "ventaSemanal", num: true },
    { h: "Venta mensual", w: 13, k: "ventaMensual", num: true },
    { h: "Relleno hoy cajas", w: 15, k: "rellenoHoyCajas", num: true },
    { h: "Relleno hoy pzs", w: 14, k: "rellenoHoyPiezas", num: true },
    { h: "Días inv.", w: 12, k: "diasInventario" },
    { h: "Estado", w: 12, k: "estado" },
    { h: "Prioridad", w: 11, k: "prioridad" },
    { h: "Acción sugerida", w: 22, k: "accion" },
    { h: "Observaciones", w: 26, k: "observaciones" },
    { h: "Determinante", w: 13, k: "determinante" },
    { h: "Promotor", w: 18, k: "promotor" },
  ];
  paintBanner(wsInv, invCols.length, "INVENTARIO DETALLADO POR PRODUCTO");
  wsInv.columns = invCols.map((c) => ({ width: c.w }));
  invCols.forEach((c, i) => {
    const cell = wsInv.getCell(4, i + 1);
    cell.value = c.h;
    cell.font = { name: "Arial", size: 10, bold: true, color: { argb: C.white } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: C.ink } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  });
  wsInv.getRow(4).height = 28;
  rows.forEach((r, idx) => {
    const rn = idx + 5;
    const e = EST[r.estado] ?? EST_OK;
    invCols.forEach((c, ci) => {
      const cell = wsInv.getCell(rn, ci + 1);
      cell.value = r[c.k];
      cell.font = { name: "Arial", size: 10, bold: c.k === "producto" || c.k === "estado", color: { argb: c.k === "estado" ? e.fg : C.ink } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.k === "estado" ? e.bg : c.k === "observaciones" ? C.note : idx % 2 === 0 ? C.white : C.zebra } };
      if (c.num) cell.numFmt = c.k === "ventaDiaria" ? "#,##0.0" : "#,##0";
      cell.border = { bottom: { style: "thin", color: { argb: C.line } } };
    });
    wsInv.getRow(rn).height = 20;
  });
  if (rows.length > 0) {
    wsInv.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + rows.length, column: invCols.length } };
  }
  wsInv.views = [{ state: "frozen", xSplit: 1, ySplit: 4, showGridLines: false }];

  // 4. Hoja Guía
  paintBanner(wsGuia, 2, "GUÍA DE LECTURA DEL REPORTE");
  wsGuia.columns = [{ width: 26 }, { width: 72 }];
  const guiaLines = [
    ["Agotado", "Sin piezas en tienda. Requiere pedido o resurtido inmediato."],
    ["Crítico", "Quedan 2 días de inventario o menos según rotación de los últimos 30 días."],
    ["Bajo", "Quedan entre 3 y 5 días de inventario."],
    ["OK", "Stock mayor a 5 días o sin salidas recientes registradas."],
    ["Observaciones", "Muestra alertas de caducidad para lotes con stock próximo a vencer (≤ 30 días)."],
  ];
  guiaLines.forEach(([k, v], idx) => {
    const rn = idx + 4;
    wsGuia.getCell(rn, 1).value = k;
    wsGuia.getCell(rn, 1).font = { name: "Arial", size: 10, bold: true };
    wsGuia.getCell(rn, 2).value = v;
    wsGuia.getCell(rn, 2).font = { name: "Arial", size: 10 };
    wsGuia.getRow(rn).height = 22;
  });

  const buffer = await wb.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `${baseName}.xlsx`
  );
  return { formato: "xlsx", total: rows.length };
}
