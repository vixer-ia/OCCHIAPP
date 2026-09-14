// --- INVENTARIO.JS (IDs estables) ---
// Carga y muestra productos desde localStorage["productos"].

let productos = JSON.parse(localStorage.getItem("productos")) || [];

const formNuevo = document.querySelector("#ocNuevo form");
const formEditar = document.querySelector("#ocEditar form");
const searchInput = document.querySelector("#searchInput");
const sortSelect = document.querySelector("#sortSelect");
const exportPDFBtn = document.querySelector("#exportPDF");
const inventoryRows = document.querySelector("#inventoryRows");
const pageSizeSelect = document.querySelector("#invPageSize");
const pageRange = document.querySelector("#invPageRange");
const prevPageBtn = document.querySelector("#invPrevPage");
const nextPageBtn = document.querySelector("#invNextPage");

const ID_BASE = "737440";
const COUNTER_KEY = "productos_counter";
let currentPage = 1;
let indexEdit = null;

function saveProductos() {
  localStorage.setItem("productos", JSON.stringify(productos));
  return Promise.all([
    window.OcchiFirebase?.flushKey?.("productos") || window.OcchiFirebase?.syncKeyToCloud?.("productos") || Promise.resolve(false),
    window.OcchiFirebase?.flushKey?.(COUNTER_KEY) || window.OcchiFirebase?.syncKeyToCloud?.(COUNTER_KEY) || Promise.resolve(false)
  ]);
}

function initCounter() {
  let c = parseInt(localStorage.getItem(COUNTER_KEY) || "0", 10);
  if ((!c && c !== 0) || Number.isNaN(c)) {
    const maxSeq = productos.reduce((max, p) => {
      const m = String(p.id || "").match(/^737440(\d{3})$/);
      if (!m) return max;
      return Math.max(max, parseInt(m[1], 10));
    }, 0);
    c = maxSeq;
    localStorage.setItem(COUNTER_KEY, String(c));
  }
  return c;
}

function generarID() {
  let c = parseInt(localStorage.getItem(COUNTER_KEY) || "0", 10);
  if (Number.isNaN(c)) c = 0;
  c += 1;
  localStorage.setItem(COUNTER_KEY, String(c));
  return ID_BASE + c.toString().padStart(3, "0");
}

function pageSize() {
  const value = parseInt(pageSizeSelect?.value || "25", 10);
  return Number.isNaN(value) || value <= 0 ? 25 : value;
}

function productView() {
  const query = (searchInput?.value || "").toLowerCase().trim();
  const criterio = sortSelect?.value || "";
  let view = productos.map((product, index) => ({ product, index }));

  if (query) {
    view = view.filter(({ product }) =>
      String(product.id || "").toLowerCase().includes(query) ||
      String(product.modelo || "").toLowerCase().includes(query) ||
      String(product.linea || "").toLowerCase().includes(query)
    );
  }

  if (criterio) {
    view = view.slice().sort((a, b) => {
      if (criterio === "precio" || criterio === "cantidad") {
        return Number(a.product[criterio] || 0) - Number(b.product[criterio] || 0);
      }
      return String(a.product[criterio] || "").localeCompare(String(b.product[criterio] || ""), "es", {
        sensitivity: "base",
        numeric: true
      });
    });
  }

  return view;
}

function updatePager(total) {
  const size = pageSize();
  const totalPages = Math.max(1, Math.ceil(total / size));
  currentPage = Math.min(Math.max(1, currentPage), totalPages);
  const start = total ? ((currentPage - 1) * size) + 1 : 0;
  const end = total ? Math.min(currentPage * size, total) : 0;

  if (pageRange) pageRange.textContent = `${start}-${end} de ${total}`;
  if (prevPageBtn) prevPageBtn.disabled = currentPage <= 1 || !total;
  if (nextPageBtn) nextPageBtn.disabled = currentPage >= totalPages || !total;
}

function renderProductos() {
  const target = inventoryRows || document.querySelector(".table-card");
  if (!target) return;

  const view = productView();
  updatePager(view.length);
  const size = pageSize();
  const start = (currentPage - 1) * size;
  const pageItems = view.slice(start, start + size);

  target.innerHTML = "";

  if (!pageItems.length) {
    const row = document.createElement("div");
    row.className = "grid-row empty-row";
    row.innerHTML = `<div>No hay productos con esos filtros.</div>`;
    target.appendChild(row);
    return;
  }

  pageItems.forEach(({ product: p, index }, visibleIndex) => {
    const row = document.createElement("div");
    row.className = "grid-row";
    const barcodeId = `barcode-${visibleIndex}`;
    const precio = Number(p.precio || 0);
    row.innerHTML = `
      <div class="hide-sm text-center">
        <svg id="${barcodeId}"></svg>
        <div class="small text-muted">${p.id || ""}</div>
      </div>
      <div>${p.modelo || ""}</div>
      <div class="hide-sm"><span class="tag">${p.linea || ""}</span></div>
      <div>$${precio.toFixed(2)}</div>
      <div>${p.cantidad ?? 0}</div>
      <div class="row-actions">
        <button class="btn-occhi btn-sm" data-index="${index}" data-bs-toggle="offcanvas" data-bs-target="#ocEditar">Editar</button>
        <button class="btn-danger-occhi btn-sm" data-index="${index}">Eliminar</button>
      </div>
    `;
    target.appendChild(row);

    try {
      JsBarcode(`#${barcodeId}`, p.id, {
        format: "CODE128",
        width: 1.2,
        height: 28,
        displayValue: false,
        margin: 2
      });
    } catch (err) {
      console.warn("JsBarcode error:", err);
    }
  });
}

formNuevo?.addEventListener("submit", async e => {
  e.preventDefault();

  const modelo = formNuevo.querySelector("#inv_modelo").value.trim();
  const linea = formNuevo.querySelector("#inv_linea").value;
  const precioVal = formNuevo.querySelector("#inv_precio").value;
  const cantidadVal = formNuevo.querySelector("#inv_cantidad").value;
  const precio = parseFloat(precioVal);
  const cantidad = parseInt(cantidadVal, 10);

  if (!modelo || !linea || precioVal === "" || cantidadVal === "") {
    alert("Por favor completa todos los campos correctamente.");
    return;
  }
  if (Number.isNaN(precio) || Number.isNaN(cantidad)) {
    alert("Precio o cantidad inválidos.");
    return;
  }

  productos.push({ id: generarID(), modelo, linea, precio, cantidad });
  await saveProductos();
  currentPage = Math.max(1, Math.ceil(productView().length / pageSize()));
  renderProductos();
  formNuevo.reset();

  const offcanvas = bootstrap.Offcanvas.getInstance(document.getElementById("ocNuevo"));
  if (offcanvas) offcanvas.hide();
});

document.addEventListener("click", e => {
  if (e.target.matches(".btn-occhi.btn-sm")) {
    indexEdit = Number(e.target.dataset.index);
    const p = productos[indexEdit];
    if (!p) return;
    formEditar.querySelector("#ed_id").value = p.id;
    formEditar.querySelector("#ed_modelo").value = p.modelo;
    formEditar.querySelector("#ed_linea").value = p.linea;
    formEditar.querySelector("#ed_precio").value = p.precio;
    formEditar.querySelector("#ed_cantidad").value = p.cantidad;
  }

  if (e.target.matches(".btn-danger-occhi.btn-sm")) {
    const i = Number(e.target.dataset.index);
    if (!productos[i]) return;
    if (confirm(`Eliminar ${productos[i].modelo}?`)) {
      productos.splice(i, 1);
      saveProductos();
      renderProductos();
    }
  }
});

formEditar?.addEventListener("submit", async e => {
  e.preventDefault();
  if (indexEdit === null) return;

  const id = formEditar.querySelector("#ed_id").value;
  const modelo = formEditar.querySelector("#ed_modelo").value.trim();
  const linea = formEditar.querySelector("#ed_linea").value;
  const precio = parseFloat(formEditar.querySelector("#ed_precio").value);
  const cantidad = parseInt(formEditar.querySelector("#ed_cantidad").value, 10);

  if (!modelo || !linea || Number.isNaN(precio) || Number.isNaN(cantidad)) {
    alert("Por favor completa todos los campos correctamente.");
    return;
  }

  productos[indexEdit] = { id, modelo, linea, precio, cantidad };
  await saveProductos();
  renderProductos();

  const offcanvas = bootstrap.Offcanvas.getInstance(document.getElementById("ocEditar"));
  if (offcanvas) offcanvas.hide();
});

searchInput?.addEventListener("input", () => {
  currentPage = 1;
  renderProductos();
});

sortSelect?.addEventListener("change", () => {
  currentPage = 1;
  renderProductos();
});

pageSizeSelect?.addEventListener("change", () => {
  currentPage = 1;
  renderProductos();
});

prevPageBtn?.addEventListener("click", () => {
  currentPage = Math.max(1, currentPage - 1);
  renderProductos();
});

nextPageBtn?.addEventListener("click", () => {
  currentPage += 1;
  renderProductos();
});

exportPDFBtn?.addEventListener("click", () => {
  try {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF();
    doc.text("Inventario de Productos", 14, 20);
    const data = productos.map(p => [
      p.id,
      p.modelo,
      p.linea,
      Number(p.precio || 0).toFixed(2),
      p.cantidad
    ]);
    doc.autoTable({
      head: [["ID", "Modelo", "Linea", "Precio", "Cantidad"]],
      body: data,
      startY: 30
    });
    doc.save("inventario.pdf");
  } catch (err) {
    console.error("Error exportando a PDF:", err);
    alert("No fue posible exportar a PDF. Revisa la consola para mas detalles.");
  }
});

window.addEventListener("occhiapp:data-sync", event => {
  if (event.detail?.key !== "productos") return;
  productos = JSON.parse(localStorage.getItem("productos")) || [];
  currentPage = 1;
  renderProductos();
});

initCounter();
renderProductos();
