// Preinventarios. Empleado: hace conteos con borrador local y los envía.
// Líder (en esta fase): administra las plantillas.
import { db, auth } from "./firebase.js";
import {
  collection, doc, addDoc, updateDoc, query, where, onSnapshot,
  writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { $, aviso, esLider, perfil, estadoVacio, fecha, horaMs } from "./util.js";

let uid = null;
let unsubPlantillas = null;
let unsubConteos = null;
let conteoActual = null;
let envioPendiente = null;
let cachePlantillas = [];

/* =========================================================
   Ciclo de vida
   ========================================================= */
export function iniciarPreinventarios() {
  detenerPreinventarios();
  uid = auth.currentUser?.uid || null;
  if (!uid) return;

  const qPlantillas = esLider()
    ? query(collection(db, "plantillas"))
    : query(collection(db, "plantillas"), where("activa", "==", true));

  unsubPlantillas = onSnapshot(qPlantillas, snap => {
    const lista = snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }));
    lista.sort((a, b) => (a.nombre || "").localeCompare(b.nombre || "", "es", { sensitivity: "base" }));
    if (esLider()) renderPlantillasLider(lista);
    else renderPlantillasEmpleado(lista);
  }, err => {
    console.error(err);
    aviso("No se pudieron cargar las plantillas.");
  });

  if (!esLider()) {
    const qConteos = query(collection(db, "conteos"), where("empleadoUid", "==", uid));
    unsubConteos = onSnapshot(qConteos, snap => {
      const lista = snap.docs.map(d => ({ id: d.id, pendiente: d.metadata.hasPendingWrites, ...d.data({ serverTimestamps: "estimate" }) }));
      lista.sort((a, b) => (b.fecha?.toMillis?.() || 0) - (a.fecha?.toMillis?.() || 0));
      renderConteos(lista);
    }, err => {
      console.error(err);
      aviso("No se pudo cargar tu historial.");
    });
  }
}

export function detenerPreinventarios() {
  unsubPlantillas?.();
  unsubConteos?.();
  unsubPlantillas = null;
  unsubConteos = null;
  uid = null;
}

/* =========================================================
   Plantillas: vista del empleado
   ========================================================= */
function renderPlantillasEmpleado(lista) {
  cachePlantillas = lista;
  const cont = $("lista-plantillas");
  cont.replaceChildren();

  if (!lista.length) {
    cont.append(estadoVacio(
      "portapapeles",
      "No hay conteos disponibles",
      "Tu líder todavía no ha activado ninguna plantilla."
    ));
    return;
  }

  lista.forEach(p => {
    const card = document.createElement("article");
    card.className = "plantilla";

    const info = document.createElement("div");
    info.className = "plantilla-info";

    const h = document.createElement("h4");
    h.textContent = p.nombre || "Sin nombre";
    info.append(h);

    if (hayBorrador(p.id)) {
      const meta = document.createElement("p");
      meta.className = "plantilla-meta";
      meta.textContent = "Tienes un borrador sin enviar.";
      info.append(meta);
    }

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "primario chico";
    btn.textContent = "Hacer conteo";
    btn.onclick = () => abrirConteo(p);

    card.append(info, btn);
    cont.append(card);
  });
}

function refrescarPlantillasEmpleado() {
  if (!esLider()) renderPlantillasEmpleado(cachePlantillas);
}

/* =========================================================
   Plantillas: administración (líder)
   ========================================================= */function renderPlantillasLider(lista) {
  const cont = $("lista-plantillas-lider");
  cont.replaceChildren();

  if (!lista.length) {
    cont.append(estadoVacio(
      "portapapeles",
      "Aún no hay plantillas",
      "Crea la primera con el botón Nueva plantilla."
    ));
    return;
  }

  const ordenadas = [...lista].sort((a, b) => {
    if (!!b.activa !== !!a.activa) return b.activa ? 1 : -1;
    return 0;
  });

  ordenadas.forEach(p => {
    const card = document.createElement("article");
    card.className = "plantilla" + (p.activa ? "" : " inactiva");

    const info = document.createElement("div");
    info.className = "plantilla-info";

    const h = document.createElement("h4");
    h.textContent = p.nombre || "Sin nombre";

    const meta = document.createElement("p");
    meta.className = "plantilla-meta";
    meta.textContent = `Amarillo a los ${p.diasAmarillo ?? 7} días · Rojo a los ${p.diasRojo ?? 14} días`;

    info.append(h, meta);

    const estado = document.createElement("span");
    estado.className = "badge " + (p.activa ? "verde" : "gris");
    estado.textContent = p.activa ? "Activa" : "Inactiva";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "secundario chico";
    btn.textContent = "Editar";
    btn.onclick = () => abrirPlantilla(p);

    card.append(info, estado, btn);
    cont.append(card);
  });
}

function abrirPlantilla(p) {
  $("plantilla-id").value = p?.id || "";
  $("dlg-plantilla-titulo").textContent = p ? "Editar plantilla" : "Nueva plantilla";
  $("plantilla-nombre").value = p?.nombre || "";
  $("plantilla-amarillo").value = p?.diasAmarillo ?? 7;
  $("plantilla-rojo").value = p?.diasRojo ?? 14;
  $("plantilla-activa").checked = p ? !!p.activa : true;
  $("plantilla-error").hidden = true;
  $("dlg-plantilla").showModal();
}

$("btn-nueva-plantilla").onclick = () => abrirPlantilla(null);
$("cancelar-plantilla").onclick = () => $("dlg-plantilla").close();

$("form-plantilla").addEventListener("submit", e => {
  e.preventDefault();
  const id = $("plantilla-id").value;
  const nombre = $("plantilla-nombre").value.trim();
  const diasAmarillo = Number($("plantilla-amarillo").value);
  const diasRojo = Number($("plantilla-rojo").value);
  const activa = $("plantilla-activa").checked;
  const err = $("plantilla-error");

  if (!nombre) {
    err.textContent = "Escribe un nombre para la plantilla.";
    err.hidden = false;
    return;
  }
  if (!Number.isInteger(diasAmarillo) || diasAmarillo < 0 || !Number.isInteger(diasRojo) || diasRojo < 0) {
    err.textContent = "Los días de aviso deben ser números enteros de 0 o más.";
    err.hidden = false;
    return;
  }
  if (diasRojo < diasAmarillo) {
    err.textContent = "El aviso rojo no puede ser antes que el amarillo.";
    err.hidden = false;
    return;
  }

  $("dlg-plantilla").close();

  if (id) {
    updateDoc(doc(db, "plantillas", id), { nombre, diasAmarillo, diasRojo, activa })
      .catch(x => { console.error(x); aviso("No se pudo guardar la plantilla."); });
  } else {
    addDoc(collection(db, "plantillas"), {
      nombre,
      referencia: serverTimestamp(),
      diasAmarillo,
      diasRojo,
      activa
    }).catch(x => { console.error(x); aviso("No se pudo guardar la plantilla."); });
  }
  aviso(navigator.onLine ? "Plantilla guardada." : "Guardado en el teléfono, se enviará cuando haya internet.");
});

/* =========================================================
   Historial del empleado
   ========================================================= */
function renderConteos(lista) {
  const cont = $("lista-conteos");
  cont.replaceChildren();

  if (!lista.length) {
    cont.append(estadoVacio(
      "historia",
      "Todavía no has enviado conteos",
      "Cuando envíes uno, aparecerá aquí."
    ));
    return;
  }

  lista.forEach(c => {
    const card = document.createElement("article");
    card.className = "conteo-item";

    const info = document.createElement("div");
    const h = document.createElement("strong");
    h.textContent = c.plantillaNombre || "Conteo";
    const meta = document.createElement("p");
    meta.className = "meta";
    meta.textContent = fecha(c.fecha);
    info.append(h, meta);

    const estado = document.createElement("span");
    estado.className = "badge " + (c.pendiente ? "amarillo" : "verde");
    estado.textContent = c.pendiente ? "Sin enviar" : "Enviado";

    card.append(info, estado);
    cont.append(card);
  });
}

/* =========================================================
   Borrador local
   ========================================================= */
const claveBorrador = plantillaId => `borrador:${uid}:${plantillaId}`;
const hayBorrador = plantillaId => {
  try { return !!localStorage.getItem(claveBorrador(plantillaId)); } catch { return false; }
};

function leerBorrador(plantillaId) {
  try {
    const crudo = localStorage.getItem(claveBorrador(plantillaId));
    return crudo ? JSON.parse(crudo) : null;
  } catch { return null; }
}

function guardarBorrador() {
  if (!conteoActual || !uid) return;
  const datos = {
    items: leerFilas(),
    montoNeto: $("monto-neto").value,
    actualizado: Date.now()
  };
  try {
    localStorage.setItem(claveBorrador(conteoActual.id), JSON.stringify(datos));
  } catch { /* sin almacenamiento: se pierde el borrador, pero no bloquea */ }

  const estado = $("borrador-estado");
  estado.hidden = false;
  estado.textContent = `Borrador guardado a las ${horaMs(datos.actualizado)}`;
}

function borrarBorrador(plantillaId) {
  try { localStorage.removeItem(claveBorrador(plantillaId)); } catch { /* nada */ }
}

/* =========================================================
   Formulario de conteo
   ========================================================= */
function abrirConteo(p) {
  conteoActual = p;
  envioPendiente = null;

  $("conteo-titulo").textContent = p.nombre || "Conteo";
  $("filas-conteo").replaceChildren();
  $("monto-neto").value = "";
  $("conteo-error").hidden = true;
  $("borrador-estado").hidden = true;

  const borrador = leerBorrador(p.id);
  if (borrador) {
    (borrador.items || []).forEach(item => agregarFila(item));
    $("monto-neto").value = borrador.montoNeto ?? "";
    if (borrador.actualizado) {
      const estado = $("borrador-estado");
      estado.hidden = false;
      estado.textContent = `Borrador guardado a las ${horaMs(borrador.actualizado)}`;
    }
  }

  if (!$("filas-conteo").children.length) agregarFila();

  $("dlg-conteo").showModal();
}

function agregarFila(item = {}) {
  const fila = document.createElement("div");
  fila.className = "fila";
  fila.dataset.fila = "";

  const cab = document.createElement("div");
  cab.className = "fila-cab";

  const num = document.createElement("span");
  num.className = "fila-num";

  const dif = document.createElement("span");
  dif.className = "fila-dif";

  const quitar = document.createElement("button");
  quitar.type = "button";
  quitar.className = "icono-btn quitar";
  quitar.setAttribute("aria-label", "Quitar producto");
  quitar.textContent = "×";

  cab.append(num, dif, quitar);

  const lNombre = document.createElement("label");
  lNombre.textContent = "Producto";
  const nombre = document.createElement("input");
  nombre.className = "f-nombre";
  nombre.maxLength = 80;
  nombre.placeholder = "Nombre del producto";
  nombre.value = item.nombre || "";
  lNombre.append(nombre);

  const campos = document.createElement("div");
  campos.className = "fila-campos";

  const lUlt4 = document.createElement("label");
  lUlt4.textContent = "Últimos 4";
  const ult4 = document.createElement("input");
  ult4.className = "f-ult4";
  ult4.inputMode = "numeric";
  ult4.maxLength = 4;
  ult4.placeholder = "1234";
  ult4.value = item.ult4 || "";
  lUlt4.append(ult4);

  const lTeo = document.createElement("label");
  lTeo.textContent = "Teórico";
  const teorico = document.createElement("input");
  teorico.className = "f-teorico";
  teorico.type = "number";
  teorico.min = "0";
  teorico.step = "1";
  teorico.inputMode = "numeric";
  teorico.value = item.teorico ?? "";
  lTeo.append(teorico);

  const lFis = document.createElement("label");
  lFis.textContent = "Físico";
  const fisico = document.createElement("input");
  fisico.className = "f-fisico";
  fisico.type = "number";
  fisico.min = "0";
  fisico.step = "1";
  fisico.inputMode = "numeric";
  fisico.value = item.fisico ?? "";
  lFis.append(fisico);

  campos.append(lUlt4, lTeo, lFis);
  fila.append(cab, lNombre, campos);

  $("filas-conteo").append(fila);
  renumerar();
  actualizarDiferencia(fila);
}

function renumerar() {
  [...$("filas-conteo").querySelectorAll("[data-fila]")].forEach((f, i) => {
    f.querySelector(".fila-num").textContent = String(i + 1);
  });
}

function actualizarDiferencia(fila) {
  const teo = fila.querySelector(".f-teorico").value;
  const fis = fila.querySelector(".f-fisico").value;
  const dif = fila.querySelector(".fila-dif");
  if (teo === "" || fis === "") {
    dif.textContent = "Diferencia: —";
    dif.className = "fila-dif";
    return;
  }
  const n = Number(fis) - Number(teo);
  dif.textContent = `Diferencia: ${n > 0 ? "+" : ""}${n}`;
  dif.className = "fila-dif " + (n > 0 ? "positivo" : n < 0 ? "negativo" : "cero");
}

function leerFilas() {
  return [...$("filas-conteo").querySelectorAll("[data-fila]")].map(f => ({
    nombre: f.querySelector(".f-nombre").value.trim(),
    ult4: f.querySelector(".f-ult4").value.trim(),
    teorico: f.querySelector(".f-teorico").value,
    fisico: f.querySelector(".f-fisico").value
  }));
}

$("btn-fila").onclick = () => {
  agregarFila();
  guardarBorrador();
  $("filas-conteo").lastElementChild?.querySelector(".f-nombre")?.focus();
};

$("filas-conteo").addEventListener("input", e => {
  const fila = e.target.closest("[data-fila]");
  if (fila) actualizarDiferencia(fila);
  guardarBorrador();
});

$("filas-conteo").addEventListener("click", e => {
  const quitar = e.target.closest(".quitar");
  if (!quitar) return;
  quitar.closest("[data-fila]").remove();
  renumerar();
  guardarBorrador();
});

$("monto-neto").addEventListener("input", guardarBorrador);

$("cerrar-conteo").onclick = () => $("dlg-conteo").close();
$("cancelar-conteo").onclick = () => $("dlg-conteo").close();
$("dlg-conteo").addEventListener("close", refrescarPlantillasEmpleado);

/* ---------- Validación y paso a confirmación ---------- */
$("form-conteo").addEventListener("submit", e => {
  e.preventDefault();
  const err = $("conteo-error");

  const items = [];
  for (const f of leerFilas()) {
    const vacia = !f.nombre && !f.ult4 && f.teorico === "" && f.fisico === "";
    if (vacia) continue;

    if (!f.nombre) return fallo("Cada producto necesita un nombre.");
    if (!/^\d{4}$/.test(f.ult4)) return fallo("Los últimos 4 dígitos deben ser exactamente 4 números.");
    if (!/^\d+$/.test(f.teorico) || !/^\d+$/.test(f.fisico)) {
      return fallo("Teórico y físico deben ser números enteros de 0 o más.");
    }
    items.push({
      nombre: f.nombre,
      ult4: f.ult4,
      teorico: Number(f.teorico),
      fisico: Number(f.fisico)
    });
  }

  if (!items.length) return fallo("Agrega al menos un producto.");

  const montoCrudo = $("monto-neto").value.trim().replace(",", ".");
  if (montoCrudo === "") return fallo("Escribe el monto neto. Si cuadró, escribe 0.");
  const montoNeto = Number(montoCrudo);
  if (!Number.isFinite(montoNeto)) return fallo("El monto neto debe ser un número.");

  envioPendiente = {
    plantillaId: conteoActual.id,
    plantillaNombre: conteoActual.nombre,
    items,
    montoNeto,
    id: doc(collection(db, "conteos")).id
  };

  $("dlg-conteo").close();
  mostrarResumen(envioPendiente);

  function fallo(texto) {
    err.textContent = texto;
    err.hidden = false;
    err.scrollIntoView({ block: "center", behavior: "smooth" });
  }
});

/* ---------- Resumen antes de enviar ---------- */
function mostrarResumen(envio) {
  $("envio-plantilla").textContent = envio.plantillaNombre;

  const lista = $("envio-items");
  lista.replaceChildren();
  envio.items.forEach(it => {
    const li = document.createElement("li");

    const nom = document.createElement("span");
    nom.className = "envio-nombre";
    nom.textContent = `${it.nombre} · ${it.ult4}`;

    const cifras = document.createElement("span");
    const dif = it.fisico - it.teorico;
    cifras.className = "envio-cifras " + (dif > 0 ? "positivo" : dif < 0 ? "negativo" : "cero");
    cifras.textContent = `Teórico ${it.teorico} · Físico ${it.fisico} · ${dif > 0 ? "+" : ""}${dif}`;

    li.append(nom, cifras);
    lista.append(li);
  });

  $("envio-monto").textContent = textoMonto(envio.montoNeto);
  $("envio-monto").className = "envio-monto " + claseMonto(envio.montoNeto);

  $("confirmar-envio").disabled = false;
  $("dlg-enviar").showModal();
}

const claseMonto = n => (n > 0 ? "positivo" : n < 0 ? "negativo" : "cero");

function textoMonto(n) {
  const abs = Math.abs(n).toLocaleString("es-MX", { style: "currency", currency: "MXN" });
  if (n > 0) return `Sobraron ${abs}`;
  if (n < 0) return `Faltaron ${abs}`;
  return "Cuadró";
}

$("regresar-conteo").onclick = () => {
  $("dlg-enviar").close();
  $("dlg-conteo").showModal();
};

/* ---------- Envío definitivo ---------- */
$("confirmar-envio").onclick = () => {
  if (!envioPendiente) return;
  const envio = envioPendiente;
  envioPendiente = null;
  $("confirmar-envio").disabled = true;

  const id = envio.id;
  const lote = writeBatch(db);

  lote.set(doc(db, "conteos", id), {
    plantillaId: envio.plantillaId,
    plantillaNombre: envio.plantillaNombre,
    empleadoUid: uid,
    empleadoNombre: perfil?.nombre || "",
    fecha: serverTimestamp(),
    estado: "pendiente"
  });

  lote.set(doc(db, "conteos_privados", id), {
    plantillaId: envio.plantillaId,
    empleadoUid: uid,
    fecha: serverTimestamp(),
    items: envio.items,
    montoNeto: envio.montoNeto
  });

  // Sin await: si no hay internet queda en cola y se envía al reconectar.
  lote.commit().catch(x => {
    console.error(x);
    aviso("No se pudo enviar el conteo. Avisa a tu líder.");
    envioPendiente = envio;
    $("confirmar-envio").disabled = false;
    $("dlg-enviar").showModal();
    return;
  });

  $("dlg-enviar").close();
  borrarBorrador(envio.plantillaId);
  refrescarPlantillasEmpleado();

  $("filas-conteo").replaceChildren();
  $("monto-neto").value = "";
  $("borrador-estado").hidden = true;
  conteoActual = null;

  aviso(navigator.onLine ? "Conteo enviado." : "Guardado en el teléfono, se enviará cuando haya internet.");
};
