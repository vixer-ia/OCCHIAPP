/* OcchiApp v2.3 - Cotizacion / venta
   - Guarda ventas dentro de patient.finanzas.
   - Usa productos de inventario solo para Armazon y Accesorios.
   - Usa un catalogo editable para Material, Tratamiento, Diseno y Extras.
*/
(function(){
  const PAC_KEY = "occhiapp_pacientes";
  const INV_KEY = "productos";
  const CAT_KEY = "occhiapp_catalogo_cotizacion";
  const AGENDA_KEY = "occhiapp_agenda";
  const FOLIO_PREFIX = "occhiapp_folio_";

  const CATEGORIAS_SERVICIO = ["Material", "Tratamiento", "Diseno", "Extras"];
  const DEFAULT_SERVICES = [
    { id: "svc_material_crw", categoria: "Material", nombre: "CR W Single Vision", precio: 450 },
    { id: "svc_material_policarbonato", categoria: "Material", nombre: "Policarbonato", precio: 1000 },
    { id: "svc_tratamiento_antirreflex", categoria: "Tratamiento", nombre: "Antirreflex", precio: 400 },
    { id: "svc_tratamiento_blue_light", categoria: "Tratamiento", nombre: "Blue Light", precio: 900 },
    { id: "svc_diseno_bifocal", categoria: "Diseno", nombre: "Bifocal FlatTop", precio: 1000 },
    { id: "svc_diseno_progresivo", categoria: "Diseno", nombre: "Progresivo Básico", precio: 1500 },
    { id: "svc_extra_dioptrias", categoria: "Extras", nombre: "Más de 3 dioptrías", precio: 100 },
    { id: "svc_extra_tallado", categoria: "Extras", nombre: "Tallado", precio: 100 }
  ];

  const OPTICOV = {
    telefono: "5581726291",
    correo: "Opticov.mx@gmail.com",
    direccion: "Av El Bordo 31, Coapa, Ejido Viejo de Sta Úrsula Coapa, Coyoacán, 04980 Ciudad de México, CDMX",
    instagram: "@Opticov.mx",
    garantia: "90 días por defecto de fabricación, tratamientos y fórmula a partir de fecha de entrega."
  };

  const $ = (sel, root=document) => root.querySelector(sel);
  const $$ = (sel, root=document) => Array.from(root.querySelectorAll(sel));
  const esc = (value) => String(value == null ? "" : value)
    .replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
  const norm = (value) => String(value == null ? "" : value)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const money = (value) => Number(value || 0);
  const fmtMoney = (value) => `$ ${money(value).toFixed(2)}`;
  const pad2 = (value) => String(value).padStart(2, "0");

  const refs = {
    pacienteBusqueda: $("#pacienteBusqueda"),
    pacienteSelect: $("#pacienteSelect"),
    pacienteInput: $("#pacienteInput"),
    fecha: $("#fechaDoc"),
    folio: $("#folioDoc"),
    fechaEntrega: $("#fechaEntrega"),
    estadoEntrega: $("#estadoEntrega"),
    descuentoTipo: $("#descuentoTipo"),
    descuentoValor: $("#descuentoValor"),
    notas: $("#notasVenta"),
    datosVentaPanel: $("#datosVentaPanel"),
    modoInputs: $$("input[name='vpModo']"),
    pagoForm: $("#pagoForm"),
    pagoMetodo: $("#pagoMetodo"),
    pagoMonto: $("#pagoMonto"),
    pagoReferencia: $("#pagoReferencia"),
    pagoTarjetaTipo: $("#pagoTarjetaTipo"),
    pagoFecha: $("#pagoFecha"),
    pagoSubmit: $("#pagoSubmit"),
    pagosLista: $("#pagosLista"),
    selArmazon: $("#selArmazon"),
    selAccesorios: $("#selAccesorios"),
    catalogoServicios: $("#catalogoServicios"),
    resumen: $("#resumenBox"),
    guardar: $("#guardarVenta"),
    factura: $("#facturaVenta"),
    limpiar: $("#limpiarVenta"),
    cancelar: $("#cancelarVenta"),
    btnNuevoServicio: $("#btnNuevoServicio"),
    servicioForm: $("#servicioForm"),
    servicioId: $("#servicioId"),
    servicioCategoria: $("#servicioCategoria"),
    servicioNombre: $("#servicioNombre"),
    servicioPrecio: $("#servicioPrecio"),
    btnCancelarServicio: $("#btnCancelarServicio")
  };

  let pacientes = [];
  let inventario = [];
  let catalogo = [];
  let lastSavedSale = null;
  let userTouchedPayment = false;
  let currentMode = "venta";
  let pagos = [];
  let editingPaymentIndex = null;

  function readJson(key, fallback){
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch(e) {
      console.warn("No se pudo leer", key, e);
      return fallback;
    }
  }

  function saveJson(key, value){
    localStorage.setItem(key, JSON.stringify(value));
    return window.OcchiFirebase?.flushKey?.(key)
      || window.OcchiFirebase?.syncKeyToCloud?.(key)
      || Promise.resolve(false);
  }

  function getParam(name){
    return new URLSearchParams(location.search).get(name);
  }

  function todayISO(){
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function currentFolioKey(){
    const d = new Date();
    const yyyymm = `${d.getFullYear()}${pad2(d.getMonth() + 1)}`;
    return { yyyymm, key: FOLIO_PREFIX + yyyymm };
  }

  function previewNextFolio(){
    const { yyyymm, key } = currentFolioKey();
    let current = Number.parseInt(localStorage.getItem(key) || "0", 10);
    if (Number.isNaN(current)) current = 0;
    return `OC-${yyyymm}-${String(current + 1).padStart(4, "0")}`;
  }

  function reserveNextFolio(){
    const { yyyymm, key } = currentFolioKey();
    let current = Number.parseInt(localStorage.getItem(key) || "0", 10);
    if (Number.isNaN(current)) current = 0;
    current += 1;
    localStorage.setItem(key, String(current));
    return `OC-${yyyymm}-${String(current).padStart(4, "0")}`;
  }

  function loadState(){
    pacientes = readJson(PAC_KEY, []);
    inventario = readJson(INV_KEY, []);
    const storedCatalog = readJson(CAT_KEY, null);
    if (Array.isArray(storedCatalog)) {
      catalogo = storedCatalog;
    } else {
      catalogo = DEFAULT_SERVICES.slice();
      saveCatalog();
    }
  }

  function savePatients(){
    return saveJson(PAC_KEY, pacientes);
  }

  function saveCatalog(){
    return saveJson(CAT_KEY, catalogo);
  }

  function saveInventory(){
    return saveJson(INV_KEY, inventario);
  }

  function findPaciente(id){
    return pacientes.find(p => String(p.id) === String(id));
  }

  function currentPacienteId(){
    if (refs.pacienteSelect) return refs.pacienteSelect.value || "";
    return getParam("id") || "";
  }

  function currentPaciente(){
    const id = currentPacienteId();
    return id ? findPaciente(id) : null;
  }

  function upsertPaciente(paciente){
    const index = pacientes.findIndex(p => String(p.id) === String(paciente.id));
    if (index >= 0) pacientes[index] = paciente;
    else pacientes.push(paciente);
    savePatients();
  }

  function isAvailableProduct(product){
    return Number(product?.cantidad || 0) > 0;
  }

  function isArmazon(product){
    const line = norm(product?.linea);
    return line.includes("armazon") || line === "gold" || line === "premium";
  }

  function isAccesorio(product){
    return norm(product?.linea).includes("accesorio");
  }

  function productName(product){
    return product?.modelo || product?.nombre || product?.descripcion || "Producto";
  }

  function displayCategory(category){
    return norm(category) === "diseno" ? "Diseño" : String(category || "");
  }

  function renderPacienteSelect(){
    if (!refs.pacienteSelect) return;
    const query = norm(refs.pacienteBusqueda?.value || "");
    const filtered = pacientes.filter(p => {
      if (!query) return true;
      return norm(p.nombre).includes(query) || norm(p.id).includes(query);
    });

    const current = refs.pacienteSelect.value;
    refs.pacienteSelect.innerHTML = [
      `<option value="">Selecciona paciente</option>`,
      ...filtered.map(p => `<option value="${esc(p.id)}">${esc(p.nombre || "Sin nombre")} - ${esc(p.id || "")}</option>`)
    ].join("");

    if (filtered.some(p => String(p.id) === String(current))) {
      refs.pacienteSelect.value = current;
    }
  }

  function renderLockedPaciente(){
    if (!refs.pacienteInput) return;
    const paciente = currentPaciente();
    refs.pacienteInput.value = paciente
      ? `${paciente.nombre || "Sin nombre"} - ${paciente.id || ""}`
      : "Paciente no encontrado";

    const id = currentPacienteId();
    if (id) {
      const href = `VIS_EXPEDIENTES.html?id=${encodeURIComponent(id)}`;
      $(".back")?.setAttribute("href", href);
      refs.cancelar?.setAttribute("href", href);
    }
  }

  function renderProductList(container, products, type){
    if (!container) return;
    if (!products.length) {
      container.innerHTML = `<li class="empty-choice">Sin productos disponibles.</li>`;
      return;
    }

    const summary = type === "single" ? "Seleccionar armazón" : "Seleccionar accesorios";
    const options = products.map(product => {
      const inputType = type === "single" ? "radio" : "checkbox";
      const name = type === "single" ? "armazon" : `acc_${product.id}`;
      const searchText = `${product.id || ""} ${productName(product)} ${product.linea || ""}`;
      return `
        <li class="choice" data-inventory-option data-search="${esc(norm(searchText))}">
          <label class="opt">
            <input type="${inputType}" name="${esc(name)}" value="${esc(product.id)}"
              data-kind="inventario"
              data-categoria="${type === "single" ? "Armazón" : "Accesorios"}"
              data-id="${esc(product.id)}"
              data-nombre="${esc(productName(product))}"
              data-precio="${Number(product.precio || 0)}">
            <span class="item-main">
              <span class="item-code">${esc(product.id || "")}</span>
              <span class="name">${esc(productName(product))}</span>
            </span>
            <span class="price">${fmtMoney(product.precio)}</span>
          </label>
        </li>`;
    }).join("");

    container.innerHTML = `
      <li class="inventory-dropdown">
        <details>
          <summary data-empty-label="${esc(summary)}">${esc(summary)}</summary>
          <div class="dropdown-panel">
            <input class="dropdown-search" type="search" data-inventory-search
              placeholder="Buscar por folio o nombre" autocomplete="off">
            <ul class="dropdown-options">${options}</ul>
            <div class="empty-choice dropdown-empty" hidden>Sin resultados.</div>
          </div>
        </details>
      </li>`;
  }

  function filterInventoryDropdown(input){
    const panel = input.closest(".dropdown-panel");
    if (!panel) return;
    const query = norm(input.value || "");
    let visible = 0;

    $$("[data-inventory-option]", panel).forEach(option => {
      const matches = !query || String(option.dataset.search || "").includes(query);
      option.hidden = !matches;
      if (matches) visible += 1;
    });

    const empty = $(".dropdown-empty", panel);
    if (empty) empty.hidden = visible > 0;
  }

  function renderInventario(){
    const disponibles = inventario.filter(isAvailableProduct);
    renderProductList(refs.selArmazon, disponibles.filter(isArmazon), "single");
    renderProductList(refs.selAccesorios, disponibles.filter(isAccesorio), "multi");
  }

  function serviceById(id){
    return catalogo.find(item => String(item.id) === String(id));
  }

  function renderServicios(){
    if (!refs.catalogoServicios) return;
    refs.catalogoServicios.innerHTML = CATEGORIAS_SERVICIO.map(categoria => {
      const services = catalogo.filter(item => item.categoria === categoria);
      const body = services.length
        ? services.map(item => `
          <li class="choice service-choice">
            <label class="opt service-opt">
              <input type="checkbox" value="${esc(item.id)}"
                data-kind="servicio"
                data-categoria="${esc(item.categoria)}"
                data-id="${esc(item.id)}"
                data-nombre="${esc(item.nombre)}"
                data-precio="${Number(item.precio || 0)}">
              <span class="item-main">
                <span class="name">${esc(item.nombre)}</span>
              </span>
              <span class="price">${fmtMoney(item.precio)}</span>
            </label>
            <div class="mini-actions">
              <button class="icon-action" type="button" data-edit-service="${esc(item.id)}" title="Editar" aria-label="Editar ${esc(item.nombre)}">
                <img src="IMAGENES/EDITAR.png" alt="">
              </button>
              <button class="icon-action danger" type="button" data-delete-service="${esc(item.id)}" title="Eliminar" aria-label="Eliminar ${esc(item.nombre)}">
                <img src="IMAGENES/BASURA.png" alt="">
              </button>
            </div>
          </li>`).join("")
        : `<li class="empty-choice">Sin servicios en esta categoria.</li>`;

      return `
        <fieldset class="catalog-card">
          <header class="card-h">
            <legend><h2>${esc(displayCategory(categoria))}</h2></legend>
            <span class="col-head">Precio</span>
          </header>
          <ul class="opts">${body}</ul>
        </fieldset>`;
    }).join("");
  }

  function selectedInputs(){
    return $$("input[data-kind]:checked");
  }

  function selectedItems(){
    return selectedInputs().map(input => {
      const cantidad = 1;
      const precioUnitario = Number(input.dataset.precio || 0);
      return {
        categoria: input.dataset.categoria || "",
        origen: input.dataset.kind || "",
        id: input.dataset.id || "",
        nombre: input.dataset.nombre || "",
        cantidad,
        precio: precioUnitario,
        precioUnitario,
        total: cantidad * precioUnitario
      };
    });
  }

  function discountFromSubtotal(subtotal){
    const tipo = refs.descuentoTipo?.value || "none";
    const valor = Number(refs.descuentoValor?.value || 0);
    let monto = 0;

    if (tipo === "percent") monto = subtotal * Math.max(0, valor) / 100;
    if (tipo === "amount") monto = Math.max(0, valor);
    monto = Math.min(subtotal, monto);

    return { tipo, valor: tipo === "none" ? 0 : valor, monto };
  }

  function paidTotal(){
    return pagos.reduce((sum, pago) => sum + Number(pago.monto || 0), 0);
  }

  function paymentStatus(total, pagado){
    return pagado >= total && total > 0 ? "Pagado" : "Pendiente";
  }

  function deliveryStatusLabel(value){
    return value === "entregado" ? "Entregado" : "Pendiente";
  }

  function calculateTotals(render=true){
    const items = selectedItems();
    const subtotal = items.reduce((sum, item) => sum + Number(item.total || 0), 0);
    const descuento = discountFromSubtotal(subtotal);
    const total = Math.max(0, subtotal - descuento.monto);
    let pagado = Math.max(0, paidTotal());

    const resta = Math.max(0, total - pagado);
    const result = { items, subtotal, descuento, total, pagado, resta, estadoPago: paymentStatus(total, pagado) };
    if (render) renderResumen(result);
    return result;
  }

  function renderResumen(totals=calculateTotals(false)){
    if (!refs.resumen) return;
    updateInventoryDropdownLabels();
    const paciente = currentPaciente();
    refs.resumen.innerHTML = `
      ${currentMode === "venta" ? `<div class="sum-line"><span>Paciente</span><strong>${esc(paciente?.nombre || "Sin seleccionar")}</strong></div>` : ""}
      <div class="sum-line"><span>Modo</span><strong>${currentMode === "venta" ? "Venta" : "Cotizador"}</strong></div>
      ${currentMode === "venta" ? `<div class="sum-line"><span>Pago</span><strong>${esc(totals.estadoPago)}</strong></div>` : ""}
      ${currentMode === "venta" ? `<div class="sum-line"><span>Entrega</span><strong>${esc(deliveryStatusLabel(refs.estadoEntrega?.value))}</strong></div>` : ""}
      ${currentMode === "venta" && refs.fechaEntrega?.value ? `<div class="sum-line"><span>Fecha entrega</span><strong>${esc(refs.fechaEntrega.value)}</strong></div>` : ""}
      <div class="sum-line"><span>Productos / servicios</span><strong>${totals.items.length}</strong></div>
      <hr class="sep">
      <div class="sum-line"><span>Subtotal</span><strong>${fmtMoney(totals.subtotal)}</strong></div>
      <div class="sum-line"><span>Descuento</span><strong>${fmtMoney(totals.descuento.monto)}</strong></div>
      <div class="sum-line total"><span>Total</span><strong>${fmtMoney(totals.total)}</strong></div>
      ${currentMode === "venta" ? `<div class="sum-line"><span>A cuenta / pagado</span><strong>${fmtMoney(totals.pagado)}</strong></div>` : ""}
      ${currentMode === "venta" ? `<div class="sum-line due"><span>Resta</span><strong>${fmtMoney(totals.resta)}</strong></div>` : ""}
    `;
  }

  function updateInventoryDropdownLabels(){
    [refs.selArmazon, refs.selAccesorios].forEach(container => {
      const summary = container?.querySelector("summary");
      if (!summary) return;
      const selected = $$("input[data-kind='inventario']:checked", container)
        .map(input => input.dataset.nombre)
        .filter(Boolean);
      const empty = summary.dataset.emptyLabel || "Seleccionar";
      summary.textContent = selected.length ? selected.join(", ") : empty;
    });
  }

  function salePayload(){
    const paciente = currentPaciente();
    const totals = calculateTotals(false);
    return {
      tipo: "venta",
      version: "v2.3",
      origen: "cotizador",
      folio: refs.folio?.value || "",
      fecha: refs.fecha?.value || todayISO(),
      fechaEntrega: refs.fechaEntrega?.value || "",
      estadoEntrega: deliveryStatusLabel(refs.estadoEntrega?.value),
      paciente: {
        id: paciente?.id || "",
        nombre: paciente?.nombre || "",
        telefono: paciente?.telefono || ""
      },
      pacienteId: paciente?.id || "",
      pacienteNombre: paciente?.nombre || "",
      telefono: paciente?.telefono || "",
      estatus: totals.estadoPago,
      estadoPago: totals.estadoPago,
      items: totals.items,
      productos: totals.items,
      descuento: totals.descuento,
      subtotal: totals.subtotal,
      total: totals.total,
      pagado: totals.pagado,
      montoPagado: totals.pagado,
      pagos: pagos.slice(),
      resta: totals.resta,
      adeudo: totals.resta,
      notas: refs.notas?.value?.trim() || ""
    };
  }

  function validateSale(sale){
    if (!sale.pacienteId) {
      alert("Selecciona un paciente.");
      return false;
    }
    if (!sale.fecha) {
      alert("Selecciona la fecha.");
      return false;
    }
    if (!sale.items.length) {
      alert("Selecciona al menos un producto o servicio.");
      return false;
    }
    if (sale.pagado > sale.total) {
      alert("Los pagos agregados superan el total. Ajusta pagos o descuento.");
      return false;
    }
    return true;
  }

  function inventorySaleItems(sale){
    return (Array.isArray(sale?.items) ? sale.items : [])
      .filter(item => item.origen === "inventario")
      .filter(item => ["armazon", "accesorios"].includes(norm(item.categoria)));
  }

  function validateInventoryAvailability(sale){
    const needed = new Map();
    inventorySaleItems(sale).forEach(item => {
      const id = String(item.id || "");
      if (!id) return;
      needed.set(id, (needed.get(id) || 0) + Number(item.cantidad || 1));
    });

    for (const [id, qty] of needed.entries()) {
      const product = inventario.find(item => String(item.id) === id);
      const available = Number(product?.cantidad || 0);
      if (!product || available < qty) {
        alert(`El producto ${id} ya no tiene unidades suficientes en inventario.`);
        return false;
      }
    }
    return true;
  }

  function discountInventoryForSale(sale){
    const needed = new Map();
    inventorySaleItems(sale).forEach(item => {
      const id = String(item.id || "");
      if (!id) return;
      needed.set(id, (needed.get(id) || 0) + Number(item.cantidad || 1));
    });

    needed.forEach((qty, id) => {
      const product = inventario.find(item => String(item.id) === id);
      if (!product) return;
      const current = Number(product.cantidad || 0);
      product.cantidad = Math.max(0, current - qty);
    });

    if (needed.size) saveInventory();
  }

  async function saveSale(){
    if (currentMode !== "venta") {
      alert("La cotización no se guarda en el expediente. Cambia a Venta para registrar una venta.");
      return null;
    }

    let sale = salePayload();
    if (!validateSale(sale)) return null;
    if (!validateInventoryAvailability(sale)) return null;

    const paciente = currentPaciente();
    if (!paciente) {
      alert("Paciente no encontrado.");
      return null;
    }

    if (refs.folio && !refs.folio.dataset.reserved) {
      refs.folio.value = reserveNextFolio();
      refs.folio.dataset.reserved = "1";
      sale = salePayload();
    }
    if (!validateInventoryAvailability(sale)) return null;

    if (!Array.isArray(paciente.finanzas)) paciente.finanzas = [];
    paciente.finanzas.push(sale);
    discountInventoryForSale(sale);
    upsertPaciente(paciente);
    scheduleDelivery(sale);
    await Promise.all([
      window.OcchiFirebase?.flushKey?.(PAC_KEY) || Promise.resolve(false),
      window.OcchiFirebase?.flushKey?.(INV_KEY) || Promise.resolve(false),
      window.OcchiFirebase?.flushKey?.(AGENDA_KEY) || Promise.resolve(false),
      window.OcchiFirebase?.syncPendingToCloud?.() || Promise.resolve(false)
    ]);
    lastSavedSale = sale;
    clearSelections();
    renderInventario();
    if (confirm("Venta guardada en el expediente. ¿Ver expediente ahora?")) {
      location.href = `VIS_EXPEDIENTES.html?id=${encodeURIComponent(paciente.id)}`;
    }
    return sale;
  }

  function clearSelections(){
    $$("input[data-kind]").forEach(input => { input.checked = false; });
    if (refs.descuentoTipo) refs.descuentoTipo.value = "none";
    if (refs.descuentoValor) refs.descuentoValor.value = "";
    if (refs.notas) refs.notas.value = "";
    if (refs.fechaEntrega) refs.fechaEntrega.value = "";
    if (refs.estadoEntrega) refs.estadoEntrega.value = "pendiente";
    if (refs.folio) {
      refs.folio.value = previewNextFolio();
      delete refs.folio.dataset.reserved;
    }
    pagos = [];
    editingPaymentIndex = null;
    refs.pagoForm?.reset();
    resetPaymentForm();
    renderPayments();
    userTouchedPayment = false;
    calculateTotals();
  }

  function setMode(mode){
    currentMode = mode === "cotizar" ? "cotizar" : "venta";
    document.body.dataset.vpMode = currentMode;
    if (refs.datosVentaPanel) refs.datosVentaPanel.hidden = currentMode !== "venta";
    if (refs.guardar) {
      refs.guardar.hidden = currentMode !== "venta";
      refs.guardar.disabled = currentMode !== "venta";
    }
    if (refs.factura) refs.factura.hidden = currentMode !== "venta";
    if (refs.cancelar) refs.cancelar.textContent = currentMode === "venta" ? "Cancelar" : "Salir";
    closeInventoryDropdowns();
    calculateTotals();
  }

  function closeInventoryDropdowns(except=null){
    $$(".inventory-dropdown details").forEach(details => {
      if (details !== except) details.open = false;
    });
  }

  function paymentMethodLabel(method){
    if (method === "transferencia") return "Transferencia";
    if (method === "tarjeta") return "Tarjeta";
    return "Efectivo";
  }

  function cardTypeLabel(type){
    return norm(type).includes("cred") ? "Crédito" : "Débito";
  }

  function updatePaymentFields(){
    const method = refs.pagoMetodo?.value || "efectivo";
    document.body.dataset.paymentMethod = method;
  }

  function resetPaymentForm(){
    editingPaymentIndex = null;
    if (refs.pagoFecha && !refs.pagoFecha.value) refs.pagoFecha.value = todayISO();
    if (refs.pagoSubmit) refs.pagoSubmit.textContent = "Agregar pago";
    updatePaymentFields();
  }

  function renderPayments(){
    if (!refs.pagosLista) return;
    if (!pagos.length) {
      refs.pagosLista.innerHTML = `<div class="empty-choice">Sin pagos agregados.</div>`;
      return;
    }

    refs.pagosLista.innerHTML = pagos.map((pago, index) => {
      const detail = [
        pago.tipoTarjeta ? cardTypeLabel(pago.tipoTarjeta) : "",
        pago.referencia ? `Ref. ${pago.referencia}` : "",
        pago.fecha ? `Fecha ${pago.fecha}` : ""
      ].filter(Boolean).join(" | ");
      return `
        <div class="payment-row">
          <div>
            <strong>${esc(paymentMethodLabel(pago.metodo))}</strong>
            ${detail ? `<span>${esc(detail)}</span>` : ""}
          </div>
          <strong>${fmtMoney(pago.monto)}</strong>
          <div class="payment-actions-row">
            <button class="icon-action" type="button" data-edit-payment="${index}" title="Modificar pago" aria-label="Modificar pago">
              <img src="IMAGENES/EDITAR.png" alt="">
            </button>
            <button class="icon-action danger" type="button" data-delete-payment="${index}" title="Eliminar pago" aria-label="Eliminar pago">
              <img src="IMAGENES/BASURA.png" alt="">
            </button>
          </div>
        </div>`;
    }).join("");
  }

  function addPayment(event){
    event.preventDefault();
    const metodo = refs.pagoMetodo?.value || "efectivo";
    const monto = Number(refs.pagoMonto?.value || 0);
    const totals = calculateTotals(false);

    if (!monto || Number.isNaN(monto) || monto <= 0) {
      alert("Captura un monto de pago válido.");
      return;
    }
    const editingCurrent = editingPaymentIndex != null ? Number(pagos[editingPaymentIndex]?.monto || 0) : 0;
    if (paidTotal() - editingCurrent + monto > totals.total) {
      alert("El pago supera el total de la venta.");
      return;
    }

    const nextPayment = {
      id: editingPaymentIndex != null ? pagos[editingPaymentIndex].id : `pago_${Date.now()}`,
      metodo,
      monto,
      referencia: metodo === "efectivo" ? "" : (refs.pagoReferencia?.value?.trim() || ""),
      tipoTarjeta: metodo === "tarjeta" ? (refs.pagoTarjetaTipo?.value || "debito") : "",
      fecha: refs.pagoFecha?.value || todayISO()
    };

    if (editingPaymentIndex != null) pagos[editingPaymentIndex] = nextPayment;
    else pagos.push(nextPayment);

    refs.pagoForm?.reset();
    resetPaymentForm();
    renderPayments();
    calculateTotals();
  }

  function editPayment(index){
    const pago = pagos[index];
    if (!pago) return;
    editingPaymentIndex = index;
    if (refs.pagoMetodo) refs.pagoMetodo.value = pago.metodo || "efectivo";
    if (refs.pagoMonto) refs.pagoMonto.value = pago.monto || "";
    if (refs.pagoReferencia) refs.pagoReferencia.value = pago.referencia || "";
    if (refs.pagoTarjetaTipo) refs.pagoTarjetaTipo.value = pago.tipoTarjeta || "debito";
    if (refs.pagoFecha) refs.pagoFecha.value = pago.fecha || todayISO();
    if (refs.pagoSubmit) refs.pagoSubmit.textContent = "Guardar cambios";
    updatePaymentFields();
    refs.pagoMonto?.focus();
  }

  function firstName(name){
    return String(name || "").trim().split(/\s+/).filter(Boolean)[0] || name || "Paciente";
  }

  function toISOFromLocal(dateStr, timeStr="12:00"){
    const [year, month, day] = String(dateStr || "").split("-").map(value => Number.parseInt(value, 10));
    const [hour, minute] = String(timeStr || "12:00").split(":").map(value => Number.parseInt(value, 10));
    const date = new Date(year, month - 1, day, hour || 12, minute || 0, 0, 0);
    return date.toISOString();
  }

  function saveAgenda(list){
    const sorted = list.slice().sort((a, b) => String(a.fechaISO || "").localeCompare(String(b.fechaISO || "")));
    saveJson(AGENDA_KEY, sorted);
  }

  function scheduleDelivery(sale){
    if (!sale.fechaEntrega) return;
    const agenda = readJson(AGENDA_KEY, []);
    const idCita = `entrega_${sale.folio}`;
    const existingIndex = agenda.findIndex(item => item.idCita === idCita);
    const entrega = {
      idCita,
      idPaciente: sale.pacienteId || null,
      pacienteNombre: firstName(sale.pacienteNombre),
      motivo: "Entrega de artículos",
      tipo: "entrega",
      estado: sale.estadoEntrega || "Pendiente",
      notas: `Entrega de artículos - Orden ${sale.folio}`,
      fechaISO: toISOFromLocal(sale.fechaEntrega, "12:00"),
      ventaFolio: sale.folio,
      createdAtISO: new Date().toISOString()
    };

    if (existingIndex >= 0) agenda[existingIndex] = { ...agenda[existingIndex], ...entrega };
    else agenda.push(entrega);
    saveAgenda(agenda);
  }

  function openServiceForm(service=null){
    if (!refs.servicioForm) return;
    refs.servicioForm.hidden = false;
    refs.servicioId.value = service?.id || "";
    refs.servicioCategoria.value = service?.categoria || "Material";
    refs.servicioNombre.value = service?.nombre || "";
    refs.servicioPrecio.value = service?.precio ?? "";
    refs.servicioNombre.focus();
  }

  function closeServiceForm(){
    if (!refs.servicioForm) return;
    refs.servicioForm.reset();
    refs.servicioId.value = "";
    refs.servicioForm.hidden = true;
  }

  function saveService(event){
    event.preventDefault();
    const id = refs.servicioId.value || `svc_${Date.now()}`;
    const categoria = refs.servicioCategoria.value;
    const nombre = refs.servicioNombre.value.trim();
    const precio = Number(refs.servicioPrecio.value || 0);

    if (!nombre) {
      alert("Escribe el nombre del servicio.");
      return;
    }
    if (Number.isNaN(precio) || precio < 0) {
      alert("Captura un precio válido.");
      return;
    }

    const next = { id, categoria, nombre, precio };
    const index = catalogo.findIndex(item => item.id === id);
    if (index >= 0) catalogo[index] = next;
    else catalogo.push(next);

    saveCatalog();
    renderServicios();
    closeServiceForm();
    calculateTotals();
  }

  function deleteService(id){
    const service = serviceById(id);
    if (!service) return;
    if (!confirm(`Eliminar servicio "${service.nombre}"?`)) return;
    catalogo = catalogo.filter(item => item.id !== id);
    saveCatalog();
    renderServicios();
    calculateTotals();
  }

  function getImageDataUrl(src){
    return new Promise(resolve => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0);
          const mime = /\.png($|\?)/i.test(src) ? "image/png" : "image/jpeg";
          resolve(canvas.toDataURL(mime));
        } catch(e) {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function wrapText(doc, text, width){
    return doc.splitTextToSize(String(text || ""), width);
  }

  async function generateInvoice(saleArg=null){
    const sale = saleArg || lastSavedSale || salePayload();
    if (!validateSale(sale)) return;
    if (!window.jspdf?.jsPDF) {
      alert("No se pudo cargar jsPDF para generar la factura.");
      return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ unit: "pt", format: "letter" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 44;
    const logo = await getImageDataUrl("IMAGENES/LOGO_OPTICOV.jpeg");
    const waIcon = await getImageDataUrl("IMAGENES/WA.png");
    const mailIcon = await getImageDataUrl("IMAGENES/CORREO.png");
    const igIcon = await getImageDataUrl("IMAGENES/IG.png");

    const label = (text, x, y, size=9) => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(size);
      doc.setCharSpace(1.8);
      doc.text(String(text || "").toUpperCase(), x, y);
      doc.setCharSpace(0);
    };
    const line = (x1, y, x2) => {
      doc.setLineWidth(1);
      doc.line(x1, y, x2, y);
    };
    const value = (text, x, y, options={}) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(options.size || 10);
      doc.text(String(text || ""), x, y, options);
    };

    doc.setTextColor(15, 15, 15);
    doc.setDrawColor(15, 15, 15);
    doc.setLineWidth(1.4);
    doc.rect(margin, 34, pageWidth - margin * 2, pageHeight - 68);

    if (logo) doc.addImage(logo, "JPEG", margin + 16, 48, 116, 78);

    label("ORDEN", pageWidth - margin - 166, 66);
    value(sale.folio, pageWidth - margin - 166, 84, { size: 12 });
    line(pageWidth - margin - 166, 90, pageWidth - margin - 22);

    const headerY = 144;
    const patientX = margin + 18;
    const dateX = pageWidth - margin - 156;
    label("PACIENTE", patientX, headerY);
    value(sale.pacienteNombre || sale.paciente?.nombre || "", patientX, headerY + 18, { size: 11 });
    line(patientX, headerY + 25, pageWidth - margin - 185);

    label("FECHA", dateX, headerY);
    value(sale.fecha, dateX, headerY + 18, { size: 11 });
    line(dateX, headerY + 25, pageWidth - margin - 18);

    label("TELÉFONO", patientX, headerY + 52);
    value(sale.telefono || sale.paciente?.telefono || "", patientX, headerY + 70, { size: 11 });
    line(patientX, headerY + 77, pageWidth / 2 - 14);

    label("ID", pageWidth / 2 + 18, headerY + 52);
    value(sale.pacienteId || sale.paciente?.id || "", pageWidth / 2 + 18, headerY + 70, { size: 11 });
    line(pageWidth / 2 + 18, headerY + 77, pageWidth - margin - 18);

    const tableBody = sale.items.map(item => [
      String(item.cantidad || 1),
      `${displayCategory(item.categoria)} - ${item.nombre}`,
      fmtMoney(item.precioUnitario)
    ]);

    if (doc.autoTable) {
      doc.autoTable({
        startY: 254,
        margin: { left: margin + 18, right: margin + 18 },
        head: [["Cantidad", "Descripción", "Precio"]],
        body: tableBody,
        theme: "plain",
        styles: { font: "helvetica", fontSize: 10, cellPadding: { top: 9, right: 4, bottom: 9, left: 4 }, lineColor: [0, 0, 0], lineWidth: 0 },
        headStyles: { fontStyle: "bold", textColor: [0, 0, 0], fillColor: [255, 255, 255], fontSize: 9 },
        didParseCell(data) {
          if (data.section === "head") {
            data.cell.styles.charSpace = 1.8;
          }
        },
        didDrawCell(data) {
          if (data.section === "head") {
            const y = data.cell.y + data.cell.height + 2;
            doc.setLineWidth(1);
            doc.line(data.cell.x, y, data.cell.x + data.cell.width, y);
          }
        },
        columnStyles: {
          0: { cellWidth: 76 },
          1: { cellWidth: 330 },
          2: { halign: "right" }
        }
      });
    } else {
      let y = 254;
      label("Cantidad", margin + 18, y);
      label("Descripción", margin + 110, y);
      label("Precio", pageWidth - margin - 112, y);
      y += 22;
      tableBody.forEach(row => {
        value(row[0], margin + 18, y);
        value(row[1], margin + 110, y);
        value(row[2], pageWidth - margin - 18, y, { align: "right" });
        y += 18;
      });
    }

    const totalsY = Math.max((doc.lastAutoTable?.finalY || 390) + 34, 520);
    const totalLabelX = pageWidth - margin - 200;
    const totalValueX = pageWidth - margin - 20;
    [
      ["TOTAL", sale.total],
      ["A CUENTA", sale.pagado],
      ["RESTA", sale.resta]
    ].forEach((row, index) => {
      const y = totalsY + index * 32;
      label(row[0], totalLabelX, y);
      value(fmtMoney(row[1]), totalValueX, y, { align: "right", size: index === 0 ? 13 : 12 });
      line(totalLabelX, y + 8, totalValueX);
    });

    const footY = pageHeight - 120;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    wrapText(doc, `Usted cuenta con una garantia de ${OPTICOV.garantia} Conserve su nota para cualquier aclaracion.`, pageWidth - margin * 2 - 30)
      .forEach((textLine, index) => value(textLine, margin + 16, footY + index * 12, { size: 8.5 }));

    const contactY = pageHeight - 58;
    const iconSize = 13;
    if (waIcon) doc.addImage(waIcon, "PNG", margin + 18, contactY - 10, iconSize, iconSize);
    value(OPTICOV.telefono, margin + 36, contactY, { size: 8.5 });
    if (mailIcon) doc.addImage(mailIcon, "PNG", margin + 128, contactY - 10, iconSize, iconSize);
    value(OPTICOV.correo, margin + 146, contactY, { size: 8.5 });
    if (igIcon) doc.addImage(igIcon, "PNG", margin + 288, contactY - 10, iconSize, iconSize);
    value(OPTICOV.instagram, margin + 306, contactY, { size: 8.5 });
    wrapText(doc, OPTICOV.direccion, pageWidth - margin * 2 - 36)
      .forEach((textLine, index) => value(textLine, margin + 18, contactY + 17 + index * 10, { size: 7.5 }));

    doc.save(`Factura_${sale.folio || "OPTICOV"}.pdf`);
  }

  function bindEvents(){
    refs.modoInputs.forEach(input => {
      input.addEventListener("change", () => {
        if (input.checked) setMode(input.value);
      });
    });

    refs.pacienteBusqueda?.addEventListener("input", () => {
      renderPacienteSelect();
      calculateTotals();
    });
    refs.pacienteSelect?.addEventListener("change", calculateTotals);

    [refs.descuentoTipo, refs.descuentoValor, refs.fechaEntrega, refs.estadoEntrega].forEach(input => {
      input?.addEventListener("input", () => {
        calculateTotals();
      });
      input?.addEventListener("change", () => {
        calculateTotals();
      });
    });

    refs.pagoMetodo?.addEventListener("change", updatePaymentFields);
    refs.pagoForm?.addEventListener("submit", addPayment);
    refs.pagosLista?.addEventListener("click", event => {
      const edit = event.target.closest("[data-edit-payment]");
      if (edit) {
        editPayment(Number(edit.dataset.editPayment));
        return;
      }
      const del = event.target.closest("[data-delete-payment]");
      if (!del) return;
      pagos.splice(Number(del.dataset.deletePayment), 1);
      resetPaymentForm();
      renderPayments();
      calculateTotals();
    });

    document.addEventListener("change", event => {
      if (event.target.matches("input[data-kind]")) {
        calculateTotals();
        if (event.target.type === "radio") {
          event.target.closest("details")?.removeAttribute("open");
        }
      }
    });

    document.addEventListener("input", event => {
      if (event.target.matches("[data-inventory-search]")) {
        filterInventoryDropdown(event.target);
      }
    });

    document.addEventListener("toggle", event => {
      if (event.target.matches(".inventory-dropdown details") && event.target.open) {
        closeInventoryDropdowns(event.target);
        const search = event.target.querySelector("[data-inventory-search]");
        if (search) {
          search.value = "";
          filterInventoryDropdown(search);
          setTimeout(() => search.focus(), 0);
        }
      }
    }, true);

    document.addEventListener("click", event => {
      if (!event.target.closest(".inventory-dropdown")) {
        closeInventoryDropdowns();
      }
    });

    refs.catalogoServicios?.addEventListener("click", event => {
      const edit = event.target.closest("[data-edit-service]");
      const del = event.target.closest("[data-delete-service]");
      if (edit) openServiceForm(serviceById(edit.dataset.editService));
      if (del) deleteService(del.dataset.deleteService);
    });

    refs.btnNuevoServicio?.addEventListener("click", () => openServiceForm());
    refs.btnCancelarServicio?.addEventListener("click", closeServiceForm);
    refs.servicioForm?.addEventListener("submit", saveService);
    refs.guardar?.addEventListener("click", saveSale);
    refs.factura?.addEventListener("click", () => generateInvoice());
    refs.limpiar?.addEventListener("click", clearSelections);

    window.addEventListener("occhiapp:data-sync", event => {
      const key = event.detail?.key;
      if (key === PAC_KEY || key === INV_KEY || key === CAT_KEY) {
        loadState();
        renderPacienteSelect();
        renderLockedPaciente();
        renderInventario();
        renderServicios();
        calculateTotals();
      }
    });
  }

  function init(){
    loadState();
    if (refs.fecha && !refs.fecha.value) refs.fecha.value = todayISO();
    if (refs.folio && !refs.folio.value) refs.folio.value = previewNextFolio();
    if (refs.pagoFecha && !refs.pagoFecha.value) refs.pagoFecha.value = todayISO();
    renderPacienteSelect();
    renderLockedPaciente();
    renderInventario();
    renderServicios();
    bindEvents();
    setMode(refs.modoInputs.find(input => input.checked)?.value || "venta");
    updatePaymentFields();
    renderPayments();
    calculateTotals();
  }

  init();
})();
