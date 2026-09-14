/* OcchiApp v2.4 - Corte de caja
   Reporte de solo lectura desde pacientes.finanzas. No guarda ni modifica datos.
*/
(function(){
  const PAC_KEY = "occhiapp_pacientes";
  const CHART_COLORS = ["#111111", "#168a47", "#0f6db5", "#8a4b00"];

  const $ = (sel, root=document) => root.querySelector(sel);
  const $$ = (sel, root=document) => Array.from(root.querySelectorAll(sel));
  const esc = (value) => String(value == null ? "" : value)
    .replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
  const norm = (value) => String(value == null ? "" : value)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const fmtMoney = (value) => `$ ${Number(value || 0).toFixed(2)}`;

  const refs = {
    fechaInicio: $("#fechaInicio"),
    fechaFin: $("#fechaFin"),
    actualizar: $("#actualizarCorte"),
    pagosBody: $("#pagosBody"),
    pagosCount: $("#pagosCount"),
    totalCobrado: $("#totalCobrado"),
    efectivoSistema: $("#efectivoSistema"),
    transferenciaTotal: $("#transferenciaTotal"),
    tarjetaDebito: $("#tarjetaDebito"),
    tarjetaCredito: $("#tarjetaCredito"),
    chart: $("#metodosChart"),
    chartLegend: $("#chartLegend"),
    chartTotal: $("#chartTotal")
  };

  function readPacientes(){
    try {
      const raw = localStorage.getItem(PAC_KEY);
      const data = raw ? JSON.parse(raw) : [];
      return Array.isArray(data) ? data : [];
    } catch(e) {
      console.warn("No se pudo leer pacientes para corte de caja", e);
      return [];
    }
  }

  function parseMonto(value){
    if (typeof value === "number") return value;
    const num = parseFloat(String(value || "").replace(/\s/g, "").replace(/[^0-9.]/g, ""));
    return Number.isNaN(num) ? 0 : num;
  }

  function pad2(value){
    return String(value).padStart(2, "0");
  }

  function todayISO(){
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function dateKey(value){
    const raw = String(value || "").trim();
    if (!raw) return "";
    let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    return "";
  }

  function fmtDate(value){
    const key = dateKey(value);
    return key ? `${key.slice(8,10)}/${key.slice(5,7)}/${key.slice(0,4)}` : "";
  }

  function inRange(value, start, end){
    const key = dateKey(value);
    if (!key) return false;
    return key >= start && key <= end;
  }

  function tipoMov(mov){
    return norm(mov?.tipo);
  }

  function estatusMov(mov){
    return norm(mov?.estatus || mov?.estadoPago);
  }

  function isCotizacion(mov){
    return tipoMov(mov) === "cotizacion" || estatusMov(mov) === "cotizacion";
  }

  function isVenta(mov){
    return (tipoMov(mov) === "venta" || tipoMov(mov) === "cotizacion") && !isCotizacion(mov);
  }

  function metodoLabel(metodo){
    const m = norm(metodo);
    if (m === "transferencia") return "Transferencia";
    if (m === "tarjeta") return "Tarjeta";
    return "Efectivo";
  }

  function tarjetaTipo(pago){
    const t = norm(pago?.tipoTarjeta || pago?.tarjetaTipo || pago?.tipo || "");
    if (t.includes("cred")) return "credito";
    return "debito";
  }

  function cardTypeLabel(type){
    return norm(type).includes("cred") ? "crédito" : "débito";
  }

  function collectData(){
    const start = refs.fechaInicio?.value || todayISO();
    const end = refs.fechaFin?.value || start;
    const pacientes = readPacientes();
    const pagos = [];

    pacientes.forEach(paciente => {
      const finanzas = Array.isArray(paciente.finanzas) ? paciente.finanzas : [];
      finanzas.forEach((mov, movIndex) => {
        if (isVenta(mov)) {
          const pagosVenta = Array.isArray(mov.pagos) ? mov.pagos : [];
          pagosVenta.forEach(pago => {
            const fechaPago = pago.fecha || mov.fecha;
            if (!inRange(fechaPago, start, end)) return;
            pagos.push({
              fecha: fechaPago,
              paciente: mov.pacienteNombre || mov.paciente?.nombre || paciente.nombre || "",
              pacienteId: paciente.id || mov.pacienteId || mov.paciente?.id || "",
              ventaIndex: movIndex,
              folio: mov.folio || "",
              metodo: norm(pago.metodo || "efectivo"),
              tipoTarjeta: tarjetaTipo(pago),
              referencia: pago.referencia || "",
              monto: parseMonto(pago.monto)
            });
          });
        } else if (tipoMov(mov) === "pago" && inRange(mov.fecha, start, end)) {
          pagos.push({
            fecha: mov.fecha,
            paciente: paciente.nombre || "",
            folio: mov.folio || "",
            metodo: norm(mov.metodo || "efectivo"),
            tipoTarjeta: tarjetaTipo(mov),
            referencia: mov.referencia || mov.concepto || "",
            monto: parseMonto(mov.monto)
          });
        }
      });
    });

    pagos.sort((a,b) => dateKey(a.fecha).localeCompare(dateKey(b.fecha)) || String(a.folio).localeCompare(String(b.folio)));
    return { pagos };
  }

  function totalsFrom(pagos){
    return pagos.reduce((acc, pago) => {
      const monto = parseMonto(pago.monto);
      acc.total += monto;
      if (pago.metodo === "transferencia") acc.transferencia += monto;
      else if (pago.metodo === "tarjeta") {
        if (pago.tipoTarjeta === "credito") acc.tarjetaCredito += monto;
        else acc.tarjetaDebito += monto;
      } else acc.efectivo += monto;
      return acc;
    }, {
      total: 0,
      efectivo: 0,
      transferencia: 0,
      tarjetaDebito: 0,
      tarjetaCredito: 0
    });
  }

  function renderTables(pagos){
    if (refs.pagosBody) {
      refs.pagosBody.innerHTML = pagos.length ? pagos.map(pago => {
        const folio = pago.folio || "-";
        const folioHtml = pago.pacienteId
          ? `<a class="folio-link" href="VIS_FINANZAS.html?id=${encodeURIComponent(pago.pacienteId)}&idx=${encodeURIComponent(pago.ventaIndex)}">${esc(folio)}</a>`
          : esc(folio);
        return `
          <div class="trow">
            <div>${fmtDate(pago.fecha)}</div>
            <div>${esc(pago.paciente)}</div>
            <div>${folioHtml}</div>
            <div>${esc(metodoLabel(pago.metodo))}${pago.metodo === "tarjeta" ? ` ${cardTypeLabel(pago.tipoTarjeta)}` : ""}</div>
            <div>${esc(pago.referencia || "-")}</div>
            <div class="right">${fmtMoney(pago.monto)}</div>
          </div>`;
      }).join("") : `<div class="trow"><div class="full">Sin pagos en el periodo.</div></div>`;
    }

    if (refs.pagosCount) refs.pagosCount.textContent = `${pagos.length} pago${pagos.length === 1 ? "" : "s"}`;
  }

  function drawChart(totals){
    const data = [
      { label: "Efectivo", value: totals.efectivo },
      { label: "Transferencia", value: totals.transferencia },
      { label: "Tarjeta débito", value: totals.tarjetaDebito },
      { label: "Tarjeta crédito", value: totals.tarjetaCredito }
    ];
    const total = data.reduce((sum, item) => sum + item.value, 0);
    if (refs.chartTotal) refs.chartTotal.textContent = fmtMoney(total);

    if (refs.chartLegend) {
      refs.chartLegend.innerHTML = data.map((item, index) => {
        const percent = total ? Math.round(item.value * 100 / total) : 0;
        return `
          <div class="legend-row">
            <span class="legend-color" style="background:${CHART_COLORS[index]}"></span>
            <span>${esc(item.label)}</span>
            <strong>${fmtMoney(item.value)} · ${percent}%</strong>
          </div>`;
      }).join("");
    }

    const canvas = refs.chart;
    const ctx = canvas?.getContext?.("2d");
    if (!ctx) return;
    const width = canvas.width;
    const height = canvas.height;
    const cx = width / 2;
    const cy = height / 2 - 4;
    const radius = Math.min(width, height) * 0.34;
    ctx.clearRect(0, 0, width, height);

    if (!total) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = "#f1f1f3";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#111";
      ctx.stroke();
      ctx.fillStyle = "#60646c";
      ctx.font = "bold 16px Arial";
      ctx.textAlign = "center";
      ctx.fillText("Sin ingresos", cx, cy + 5);
      return;
    }

    let startAngle = -Math.PI / 2;
    data.forEach((item, index) => {
      if (!item.value) return;
      const angle = item.value / total * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, startAngle, startAngle + angle);
      ctx.closePath();
      ctx.fillStyle = CHART_COLORS[index];
      ctx.fill();
      startAngle += angle;
    });

    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#111";
    ctx.stroke();
  }

  function render(){
    if (refs.fechaInicio && refs.fechaFin && refs.fechaInicio.value > refs.fechaFin.value) {
      refs.fechaFin.value = refs.fechaInicio.value;
    }

    const { pagos } = collectData();
    const totals = totalsFrom(pagos);

    if (refs.totalCobrado) refs.totalCobrado.textContent = fmtMoney(totals.total);
    if (refs.efectivoSistema) refs.efectivoSistema.textContent = fmtMoney(totals.efectivo);
    if (refs.transferenciaTotal) refs.transferenciaTotal.textContent = fmtMoney(totals.transferencia);
    if (refs.tarjetaDebito) refs.tarjetaDebito.textContent = fmtMoney(totals.tarjetaDebito);
    if (refs.tarjetaCredito) refs.tarjetaCredito.textContent = fmtMoney(totals.tarjetaCredito);

    renderTables(pagos);
    drawChart(totals);
  }

  function init(){
    const today = todayISO();
    if (refs.fechaInicio && !refs.fechaInicio.value) refs.fechaInicio.value = today;
    if (refs.fechaFin && !refs.fechaFin.value) refs.fechaFin.value = today;
    refs.actualizar?.addEventListener("click", render);
    [refs.fechaInicio, refs.fechaFin].forEach(input => input?.addEventListener("change", render));
    render();
  }

  init();
})();
