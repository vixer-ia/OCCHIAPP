/* OcchiApp v2.4 - Operacion diaria
   Dashboard general de solo lectura. Lee cache local; no guarda ni modifica datos.
*/
(function(){
  const KEYS = {
    pacientes: "occhiapp_pacientes",
    agenda: "occhiapp_agenda",
    inventario: "productos"
  };
  const COLORS = {
    black: "#111111",
    green: "#168a47",
    blue: "#0f6db5",
    amber: "#9b6500",
    red: "#9b111e",
    soft: "#eef1f6"
  };

  const $ = (sel, root=document) => root.querySelector(sel);
  const esc = (value) => String(value == null ? "" : value)
    .replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
  const norm = (value) => String(value == null ? "" : value)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const money = (value) => Number(value || 0);
  const fmtMoney = (value) => `$ ${money(value).toFixed(2)}`;

  const refs = {
    fechaInicio: $("#fechaInicio"),
    fechaFin: $("#fechaFin"),
    actualizar: $("#actualizarOD"),
    kpiIngresos: $("#kpiIngresos"),
    kpiVentas: $("#kpiVentas"),
    kpiVendido: $("#kpiVendido"),
    kpiAdeudo: $("#kpiAdeudo"),
    kpiCitas: $("#kpiCitas"),
    kpiEntregas: $("#kpiEntregas"),
    chartMetodos: $("#chartMetodos"),
    chartMetodosTotal: $("#chartMetodosTotal"),
    legendMetodos: $("#legendMetodos"),
    chartCobro: $("#chartCobro"),
    chartCobroTotal: $("#chartCobroTotal"),
    legendCobro: $("#legendCobro"),
    topItemsBody: $("#topItemsBody"),
    itemsCount: $("#itemsCount"),
    ventasRecientesBody: $("#ventasRecientesBody"),
    ventasRecientesCount: $("#ventasRecientesCount"),
    agendaBody: $("#agendaBody"),
    agendaCount: $("#agendaCount"),
    inventarioBody: $("#inventarioBody"),
    inventarioCount: $("#inventarioCount")
  };

  function readJson(key, fallback){
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : fallback;
      return Array.isArray(fallback) && !Array.isArray(parsed) ? fallback : parsed;
    } catch(e) {
      console.warn("No se pudo leer", key, e);
      return fallback;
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
    return key ? `${key.slice(8,10)}/${key.slice(5,7)}/${key.slice(0,4)}` : "-";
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

  function totalVenta(mov){
    return parseMonto(mov?.total ?? mov?.detalle?.total ?? mov?.monto);
  }

  function pagosVenta(mov){
    if (Array.isArray(mov?.pagos)) return mov.pagos;
    if (tipoMov(mov) === "pago") return [mov];
    return [];
  }

  function pagadoVenta(mov){
    const pagos = pagosVenta(mov);
    if (pagos.length) return pagos.reduce((sum, pago) => sum + parseMonto(pago.monto), 0);
    if (mov?.pagado != null) return parseMonto(mov.pagado);
    if (mov?.montoPagado != null) return parseMonto(mov.montoPagado);
    if (estatusMov(mov) === "pagado") return totalVenta(mov);
    return 0;
  }

  function adeudoVenta(mov){
    if (mov?.resta != null) return parseMonto(mov.resta);
    if (mov?.adeudo != null) return parseMonto(mov.adeudo);
    return Math.max(0, totalVenta(mov) - pagadoVenta(mov));
  }

  function itemName(item){
    return item?.nombre || item?.descripcion || item?.modelo || item?.id || "Item";
  }

  function itemPrice(item){
    return parseMonto(item?.precioUnitario ?? item?.precio ?? item?.monto);
  }

  function itemTotal(item){
    const cantidad = Number(item?.cantidad || 1);
    return parseMonto(item?.total != null ? item.total : itemPrice(item) * cantidad);
  }

  function productName(product){
    return product?.modelo || product?.nombre || product?.name || product?.descripcion || product?.id || "Producto";
  }

  function productQty(product){
    return Number(product?.cantidad ?? product?.stock ?? product?.existencia ?? 0);
  }

  function paymentMethod(pago){
    const method = norm(pago?.metodo || "efectivo");
    return method || "efectivo";
  }

  function cardType(pago){
    const type = norm(pago?.tipoTarjeta || pago?.tarjetaTipo || pago?.tipo || "");
    return type.includes("cred") ? "credito" : "debito";
  }

  function collectData(){
    const start = refs.fechaInicio?.value || todayISO();
    const end = refs.fechaFin?.value || start;
    const pacientes = readJson(KEYS.pacientes, []);
    const agenda = readJson(KEYS.agenda, []);
    const inventario = readJson(KEYS.inventario, []);
    const ventas = [];
    const pagos = [];
    const itemMap = new Map();

    pacientes.forEach(paciente => {
      const finanzas = Array.isArray(paciente.finanzas) ? paciente.finanzas : [];
      finanzas.forEach((mov, index) => {
        if (isVenta(mov)) {
          const venta = {
            index,
            pacienteId: paciente.id || mov.pacienteId || mov.paciente?.id || "",
            paciente: mov.pacienteNombre || mov.paciente?.nombre || paciente.nombre || "",
            folio: mov.folio || "",
            fecha: mov.fecha || "",
            total: totalVenta(mov),
            pagado: pagadoVenta(mov),
            adeudo: adeudoVenta(mov),
            entrega: mov.estadoEntrega || "",
            fechaEntrega: mov.fechaEntrega || ""
          };

          if (inRange(venta.fecha, start, end)) {
            ventas.push(venta);
            const items = Array.isArray(mov.items) ? mov.items : (Array.isArray(mov.productos) ? mov.productos : []);
            items.forEach(item => {
              const key = norm(itemName(item));
              if (!key) return;
              const prev = itemMap.get(key) || { nombre: itemName(item), cantidad: 0, importe: 0 };
              prev.cantidad += Number(item.cantidad || 1);
              prev.importe += itemTotal(item);
              itemMap.set(key, prev);
            });
          }

          pagosVenta(mov).forEach(pago => {
            const fechaPago = pago.fecha || mov.fecha;
            if (!inRange(fechaPago, start, end)) return;
            pagos.push({
              fecha: fechaPago,
              paciente: venta.paciente,
              folio: venta.folio,
              metodo: paymentMethod(pago),
              tipoTarjeta: cardType(pago),
              monto: parseMonto(pago.monto)
            });
          });
        } else if (tipoMov(mov) === "pago" && inRange(mov.fecha, start, end)) {
          pagos.push({
            fecha: mov.fecha,
            paciente: paciente.nombre || "",
            folio: mov.folio || "",
            metodo: paymentMethod(mov),
            tipoTarjeta: cardType(mov),
            monto: parseMonto(mov.monto)
          });
        }
      });
    });

    const eventos = agenda
      .filter(evento => inRange(evento.fechaISO || evento.fecha || "", start, end))
      .map(evento => ({
        fecha: evento.fechaISO || evento.fecha || "",
        paciente: evento.pacienteNombre || evento.paciente || "",
        motivo: evento.motivo || evento.tipo || "Evento",
        tipo: norm(evento.tipo || evento.motivo || ""),
        estado: evento.estado || ""
      }))
      .sort((a,b) => String(a.fecha).localeCompare(String(b.fecha)));

    const inventarioVigilar = inventario
      .map(product => ({
        id: product.id || product.codigo || "",
        nombre: productName(product),
        cantidad: productQty(product),
        precio: parseMonto(product.precio)
      }))
      .filter(product => product.cantidad <= 2)
      .sort((a,b) => a.cantidad - b.cantidad || a.nombre.localeCompare(b.nombre))
      .slice(0, 8);

    ventas.sort((a,b) => dateKey(b.fecha).localeCompare(dateKey(a.fecha)) || String(b.folio).localeCompare(String(a.folio)));
    pagos.sort((a,b) => dateKey(a.fecha).localeCompare(dateKey(b.fecha)) || String(a.folio).localeCompare(String(b.folio)));

    return {
      ventas,
      pagos,
      eventos,
      inventarioVigilar,
      topItems: Array.from(itemMap.values()).sort((a,b) => b.importe - a.importe).slice(0, 8)
    };
  }

  function totals(data){
    const ingresos = data.pagos.reduce((sum, pago) => sum + parseMonto(pago.monto), 0);
    const vendido = data.ventas.reduce((sum, venta) => sum + parseMonto(venta.total), 0);
    const adeudo = data.ventas.reduce((sum, venta) => sum + parseMonto(venta.adeudo), 0);
    const metodos = data.pagos.reduce((acc, pago) => {
      const monto = parseMonto(pago.monto);
      if (pago.metodo === "transferencia") acc.transferencia += monto;
      else if (pago.metodo === "tarjeta") {
        if (pago.tipoTarjeta === "credito") acc.tarjetaCredito += monto;
        else acc.tarjetaDebito += monto;
      } else acc.efectivo += monto;
      return acc;
    }, { efectivo: 0, transferencia: 0, tarjetaDebito: 0, tarjetaCredito: 0 });
    const entregasPendientes = data.ventas.filter(venta =>
      venta.fechaEntrega && norm(venta.entrega) !== "entregado"
    ).length;

    return { ingresos, vendido, adeudo, metodos, entregasPendientes };
  }

  function setText(el, value){
    if (el) el.textContent = value;
  }

  function renderKpis(data, totalsData){
    setText(refs.kpiIngresos, fmtMoney(totalsData.ingresos));
    setText(refs.kpiVentas, String(data.ventas.length));
    setText(refs.kpiVendido, fmtMoney(totalsData.vendido));
    setText(refs.kpiAdeudo, fmtMoney(totalsData.adeudo));
    setText(refs.kpiCitas, String(data.eventos.filter(e => e.tipo !== "entrega").length));
    setText(refs.kpiEntregas, String(totalsData.entregasPendientes));
  }

  function drawPie(canvas, legend, totalEl, data){
    const total = data.reduce((sum, item) => sum + item.value, 0);
    setText(totalEl, fmtMoney(total));

    if (legend) {
      legend.innerHTML = data.map(item => {
        const percent = total ? Math.round(item.value * 100 / total) : 0;
        return `
          <div class="legend-row">
            <span class="legend-color" style="background:${item.color}"></span>
            <span>${esc(item.label)}</span>
            <strong>${fmtMoney(item.value)} - ${percent}%</strong>
          </div>`;
      }).join("");
    }

    const ctx = canvas?.getContext?.("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2 - 4;
    const r = Math.min(w, h) * 0.34;
    ctx.clearRect(0, 0, w, h);

    if (!total) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.soft;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = COLORS.black;
      ctx.stroke();
      ctx.fillStyle = "#60646c";
      ctx.font = "bold 16px Arial";
      ctx.textAlign = "center";
      ctx.fillText("Sin ingresos", cx, cy + 5);
      return;
    }

    let start = -Math.PI / 2;
    data.forEach(item => {
      if (!item.value) return;
      const angle = item.value / total * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, start, start + angle);
      ctx.closePath();
      ctx.fillStyle = item.color;
      ctx.fill();
      start += angle;
    });
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = COLORS.black;
    ctx.stroke();
  }

  function drawBars(canvas, legend, totalEl, data){
    const max = Math.max(...data.map(item => item.value), 1);
    const ctx = canvas?.getContext?.("2d");
    const total = data.reduce((sum, item) => sum + item.value, 0);
    setText(totalEl, fmtMoney(total));
    if (legend) {
      legend.innerHTML = data.map(item => `
        <div class="legend-row">
          <span class="legend-color" style="background:${item.color}"></span>
          <span>${esc(item.label)}</span>
          <strong>${fmtMoney(item.value)}</strong>
        </div>`).join("");
    }
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const padding = 42;
    const baseY = h - 46;
    const chartH = h - 86;
    const barW = 74;
    const gap = 54;
    const startX = (w - (data.length * barW + (data.length - 1) * gap)) / 2;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = COLORS.black;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(padding, baseY);
    ctx.lineTo(w - padding, baseY);
    ctx.stroke();

    data.forEach((item, index) => {
      const height = item.value ? Math.max(8, item.value / max * chartH) : 4;
      const x = startX + index * (barW + gap);
      const y = baseY - height;
      ctx.fillStyle = item.color;
      ctx.fillRect(x, y, barW, height);
      ctx.strokeStyle = COLORS.black;
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, barW, height);
      ctx.fillStyle = COLORS.black;
      ctx.font = "bold 13px Arial";
      ctx.textAlign = "center";
      ctx.fillText(item.short, x + barW / 2, baseY + 22);
    });
  }

  function renderTables(data){
    if (refs.topItemsBody) {
      refs.topItemsBody.innerHTML = data.topItems.length ? data.topItems.map(item => `
        <div class="trow">
          <div>${esc(item.nombre)}</div>
          <div class="center">${item.cantidad}</div>
          <div class="right">${fmtMoney(item.importe)}</div>
        </div>
      `).join("") : `<div class="trow"><div class="full">Sin productos vendidos en el periodo.</div></div>`;
    }
    setText(refs.itemsCount, `${data.topItems.length} item${data.topItems.length === 1 ? "" : "s"}`);

    if (refs.ventasRecientesBody) {
      refs.ventasRecientesBody.innerHTML = data.ventas.slice(0, 8).map(venta => {
        const folio = venta.pacienteId
          ? `<a class="folio-link" href="VIS_FINANZAS.html?id=${encodeURIComponent(venta.pacienteId)}&idx=${encodeURIComponent(venta.index)}">${esc(venta.folio || "-")}</a>`
          : esc(venta.folio || "-");
        return `
          <div class="trow">
            <div>${fmtDate(venta.fecha)}</div>
            <div>${esc(venta.paciente)}</div>
            <div>${folio}</div>
            <div class="right">${fmtMoney(venta.total)}</div>
            <div class="right">${fmtMoney(venta.adeudo)}</div>
          </div>`;
      }).join("") || `<div class="trow"><div class="full">Sin ventas registradas en el periodo.</div></div>`;
    }
    setText(refs.ventasRecientesCount, `${data.ventas.length} venta${data.ventas.length === 1 ? "" : "s"}`);
  }

  function renderLists(data){
    if (refs.agendaBody) {
      refs.agendaBody.innerHTML = data.eventos.slice(0, 10).map(evento => `
        <div class="event-item ${evento.tipo === "entrega" ? "delivery" : ""}">
          <div>
            <strong>${esc(evento.motivo)}</strong>
            <span>${esc(evento.paciente || "Sin paciente")}</span>
          </div>
          <time>${fmtDate(evento.fecha)}</time>
        </div>
      `).join("") || `<div class="empty">Sin eventos en el periodo.</div>`;
    }
    setText(refs.agendaCount, `${data.eventos.length} evento${data.eventos.length === 1 ? "" : "s"}`);

    if (refs.inventarioBody) {
      refs.inventarioBody.innerHTML = data.inventarioVigilar.map(product => `
        <div class="watch-item ${product.cantidad <= 0 ? "danger" : ""}">
          <div>
            <strong>${esc(product.nombre)}</strong>
            <span>${esc(product.id || "Sin codigo")}</span>
          </div>
          <b>${product.cantidad}</b>
        </div>
      `).join("") || `<div class="empty">Inventario sin alertas.</div>`;
    }
    setText(refs.inventarioCount, `${data.inventarioVigilar.length} pieza${data.inventarioVigilar.length === 1 ? "" : "s"}`);
  }

  function render(){
    if (refs.fechaInicio && refs.fechaFin && refs.fechaInicio.value > refs.fechaFin.value) {
      refs.fechaFin.value = refs.fechaInicio.value;
    }

    const data = collectData();
    const totalsData = totals(data);
    renderKpis(data, totalsData);
    drawPie(refs.chartMetodos, refs.legendMetodos, refs.chartMetodosTotal, [
      { label: "Efectivo", value: totalsData.metodos.efectivo, color: COLORS.black },
      { label: "Transferencia", value: totalsData.metodos.transferencia, color: COLORS.green },
      { label: "Tarjeta débito", value: totalsData.metodos.tarjetaDebito, color: COLORS.blue },
      { label: "Tarjeta crédito", value: totalsData.metodos.tarjetaCredito, color: COLORS.amber }
    ]);
    drawBars(refs.chartCobro, refs.legendCobro, refs.chartCobroTotal, [
      { label: "Vendido", short: "Venta", value: totalsData.vendido, color: COLORS.black },
      { label: "Cobrado", short: "Cobro", value: totalsData.ingresos, color: COLORS.green },
      { label: "Adeudo", short: "Adeudo", value: totalsData.adeudo, color: COLORS.red }
    ]);
    renderTables(data);
    renderLists(data);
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
