// Panel de la líder: plantillas, conteos, estados y comparativas.
// Todo lo que se ve aquí está protegido además por firestore.rules.
import { db, auth } from "./firebase.js";
import {
  collection, doc, addDoc, updateDoc, query, onSnapshot,
  writeBatch, serverTimestamp, orderBy
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import {
  $, aviso, esLider, perfil, estadoVacio, fecha, fechaCorta,
  inicioDelDiaCDMX
} from "./util.js";
import { registrarAccion } from "./bitacora.js";

let uid = null;
let unsubPlantillas = null;
let unsubConteos = null;
let unsubPrivados = null;
let unsubEstados = null;
let timerDias = null;

let plantillas = [];
let conteos = [];
let privados = new Map();

let plantillaAbierta = null;
let tabPlantilla = "conteos";
let conteoIdAbierto = null;
let estadoPendiente = null;
let corrigiendoId = null;

const NOMBRE_ESTADO = {
  pendiente: "Pendiente",
  validado: "Validado",
  ajuste_pendiente: "Ajuste pendiente",
  ajustado: "Ajustado",
  anulado: "Anulado"
};

const CLASE_ESTADO = {
  pendiente: "amarillo",
  validado: "verde",
  ajuste_pendiente: "rojo",
  ajustado: "verde",
  anulado: "gris"
};

const SIGUIENTE_ESTADO = {
  pendiente: { estado: "validado", texto: "Validar conteo" },
  validado: { estado: "ajuste_pendiente", texto: "Marcar ajuste pendiente" },
  ajuste_pendiente: { estado: "ajustado", texto: "Marcar como ajustado" }
};

const CONFIRMAR_ESTADO = {
  validado: {
    titulo: "¿Validar este conteo?",
    texto: "Quedará marcado como validado. Si quieres, reinicia el contador de días de la plantilla.",
    boton: "Validar"
  },
  ajuste_pendiente: {
    titulo: "¿Marcar ajuste pendiente?",
    texto: "El conteo quedará pendiente de ajuste para que no se pierda el seguimiento.",
    boton: "Marcar"
  },
  ajustado: {
    titulo: "¿Marcar como ajustado?",
    texto: "Confirma que el ajuste ya se realizó. El conteo se conserva completo.",
    boton: "Marcar"
  },
  anulado: {
    titulo: "¿Anular este conteo?",
    texto: "El conteo no se borra: queda visible como anulado y deja de contar en las comparativas.",
    boton: "Anular"
  }
};

const porFecha = (a, b) => (b.fecha?.toMillis?.() || 0) - (a.fecha?.toMillis?.() || 0);
const porFechaAsc = (a, b) => (a.fecha?.toMillis?.() || 0) - (b.fecha?.toMillis?.() || 0);

const dinero = n => Math.abs(Number(n) || 0).toLocaleString("es-MX", {
  style: "currency", currency: "MXN"
});

const dineroConSigno = n => (Number(n) || 0).toLocaleString("es-MX", {
  style: "currency", currency: "MXN"
});

function textoResultado(n) {
  const monto = Number(n) || 0;
  if (monto > 0) return `Sobraron ${dinero(monto)}`;
  if (monto < 0) return `Faltaron ${dinero(monto)}`;
  return "Cuadró ($0)";
}

const claseResultado = n => (n > 0 ? "positivo" : n < 0 ? "negativo" : "cero");

function textoPiezas(n) {
  if (n === null || n === undefined) return "Sin cifras";
  if (n === 0) return "0 piezas";
  return `${n > 0 ? "+" : ""}${n} pieza${Math.abs(n) === 1 ? "" : "s"}`;
}

function diasDesde(ts) {
  if (!ts?.toDate) return null;
  const hoy = inicioDelDiaCDMX();
  const referencia = inicioDelDiaCDMX(ts.toDate());
  return Math.max(0, Math.round((hoy - referencia) / 86400000));
}

function colorDias(dias, p) {
  if (dias === null) return "gris";
  const amarillo = Number.isFinite(p.diasAmarillo) ? p.diasAmarillo : 7;
  const rojo = Number.isFinite(p.diasRojo) ? p.diasRojo : 14;
  if (dias >= rojo) return "rojo";
  if (dias >= amarillo) return "amarillo";
  return "verde";
}

const conteosDe = id => conteos.filter(c => c.plantillaId === id);

function ultimoConteo(id) {
  return conteosDe(id)
    .filter(c => c.estado !== "anulado")
    .sort(porFecha)[0] || null;
}

function conteoActual() {
  return conteos.find(c => c.id === conteoIdAbierto) || null;
}

function diferenciaPiezas(id) {
  const priv = privados.get(id);
  if (!priv?.items?.length) return null;
  return priv.items.reduce((suma, it) =>
    suma + (Number(it.fisico) || 0) - (Number(it.teorico) || 0), 0);
}

/* =========================================================
   Ciclo de vida
   ========================================================= */
export function iniciarLider() {
  detenerLider();
  if (!esLider()) return;
  uid = auth.currentUser?.uid || null;
  if (!uid) return;

  unsubPlantillas = onSnapshot(query(collection(db, "plantillas")), snap => {
    plantillas = snap.docs
      .map(d => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) }))
      .sort((a, b) => (a.nombre || "").localeCompare(b.nombre || "", "es", { sensitivity: "base" }));
    renderPlantillas();
    renderRecordatorio();
    sincronizarDetalle();
  }, err => {
    console.error(err);
    aviso("No se pudieron cargar las plantillas.");
  });

  unsubConteos = onSnapshot(query(collection(db, "conteos")), snap => {
    conteos = snap.docs.map(d => ({
      id: d.id,
      pendiente: d.metadata.hasPendingWrites,
      ...d.data({ serverTimestamps: "estimate" })
    }));
    renderPlantillas();
    renderRecordatorio();
    sincronizarDetalle();
  }, err => {
    console.error(err);
    aviso("No se pudieron cargar los conteos.");
  });

  unsubPrivados = onSnapshot(query(collection(db, "conteos_privados")), snap => {
    privados = new Map(snap.docs.map(d => [d.id, d.data({ serverTimestamps: "estimate" })]));
    sincronizarDetalle();
  }, err => {
    console.error(err);
    aviso("No se pudieron cargar las cifras de los conteos.");
  });

  iniciarTimerDias();
}

export function detenerLider() {
  unsubPlantillas?.();
  unsubConteos?.();
  unsubPrivados?.();
  unsubEstados?.();
  unsubPlantillas = null;
  unsubConteos = null;
  unsubPrivados = null;
  unsubEstados = null;
  clearInterval(timerDias);
  timerDias = null;

  uid = null;
  plantillas = [];
  conteos = [];
  privados = new Map();
  plantillaAbierta = null;
  conteoIdAbierto = null;
  estadoPendiente = null;
  corrigiendoId = null;

  const recordatorio = $("recordatorio-lider");
  if (recordatorio) recordatorio.hidden = true;
}

function iniciarTimerDias() {
  clearInterval(timerDias);
  timerDias = setInterval(() => {
    if (document.visibilityState !== "visible" || !esLider() || !uid) return;
    renderPlantillas();
    renderRecordatorio();
    sincronizarDetalle();
  }, 60000);
}

function refrescarDias() {
  if (!esLider() || !uid) return;
  renderPlantillas();
  renderRecordatorio();
  sincronizarDetalle();
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refrescarDias();
});

/* =========================================================
   Vista general de plantillas
   ========================================================= */
function renderPlantillas() {
  const cont = $("lista-plantillas-lider");
  if (!cont) return;
  cont.replaceChildren();

  if (plantillaAbierta) {
    plantillaAbierta = plantillas.find(p => p.id === plantillaAbierta.id) || plantillaAbierta;
  }

  if (!plantillas.length) {
    cont.append(estadoVacio(
      "portapapeles",
      "Aún no hay plantillas",
      "Crea la primera con el botón Nueva plantilla."
    ));
    return;
  }

  const ordenadas = [...plantillas].sort((a, b) => {
    if (!!b.activa !== !!a.activa) return b.activa ? 1 : -1;
    return (a.nombre || "").localeCompare(b.nombre || "", "es", { sensitivity: "base" });
  });

  ordenadas.forEach(p => cont.append(tarjetaPlantilla(p)));
}

function tarjetaPlantilla(p) {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "plantilla-card" + (p.activa ? "" : " inactiva");
  card.onclick = () => abrirDetallePlantilla(p.id);

  const cab = document.createElement("span");
  cab.className = "plantilla-card-cab";

  const nombre = document.createElement("strong");
  nombre.className = "plantilla-nombre";
  nombre.textContent = p.nombre || "Sin nombre";

  const dias = diasDesde(p.referencia);
  const badge = document.createElement("span");
  badge.className = "badge " + colorDias(dias, p);
  badge.textContent = dias === null ? "Sin inicio" : dias === 0 ? "Hoy" : `${dias} día${dias === 1 ? "" : "s"}`;

  cab.append(nombre, badge);

  const ult = ultimoConteo(p.id);
  const meta = document.createElement("span");
  meta.className = "plantilla-card-meta";
  const partes = [ult ? `Último conteo: ${fechaCorta(ult.fecha)}` : "Sin conteos"];
  if (!p.activa) partes.push("Inactiva");
  meta.textContent = partes.join(" · ");

  card.append(cab, meta);

  const pendientes = conteosDe(p.id).filter(c => c.estado === "pendiente").length;
  if (pendientes) {
    const pend = document.createElement("span");
    pend.className = "plantilla-card-pend";
    pend.textContent = `${pendientes} pendiente${pendientes === 1 ? "" : "s"} de revisar`;
    card.append(pend);
  }

  return card;
}

/* =========================================================
   Recordatorio en Inicio
   ========================================================= */
function renderRecordatorio() {
  const card = $("recordatorio-lider");
  if (!card) return;
  if (!esLider()) { card.hidden = true; return; }

  const pendientes = conteos.filter(c => c.estado === "pendiente");
  const ajustes = conteos.filter(c => c.estado === "ajuste_pendiente");

  if (!pendientes.length && !ajustes.length) {
    card.hidden = true;
    return;
  }

  const titulo = $("recordatorio-titulo");
  const detalle = $("recordatorio-detalle");

  if (pendientes.length) {
    titulo.textContent = `${pendientes.length} conteo${pendientes.length === 1 ? "" : "s"} pendiente${pendientes.length === 1 ? "" : "s"} de revisar`;
  } else {
    titulo.textContent = `${ajustes.length} con ajuste pendiente`;
  }

  if (ajustes.length) {
    const masAntiguo = [...ajustes].sort(porFechaAsc)[0];
    const dias = diasDesde(masAntiguo.fecha);
    detalle.textContent = `${ajustes.length} con ajuste pendiente, el más antiguo lleva ${dias ?? 0} día${(dias ?? 0) === 1 ? "" : "s"}`;
  } else {
    detalle.textContent = "Toca para revisarlos.";
  }

  card.hidden = false;
}

/* =========================================================
   Detalle de una plantilla
   ========================================================= */
function abrirDetallePlantilla(id) {
  const p = plantillas.find(x => x.id === id);
  if (!p) return;
  plantillaAbierta = p;
  tabPlantilla = "conteos";
  mostrarTabPlantilla();
  renderDetallePlantilla();
  $("dlg-plantilla-detalle").showModal();
}

function renderDetallePlantilla() {
  if (!plantillaAbierta) return;
  const p = plantillas.find(x => x.id === plantillaAbierta.id) || plantillaAbierta;
  plantillaAbierta = p;

  $("detalle-plantilla-titulo").textContent = p.nombre || "Plantilla";

  const dias = diasDesde(p.referencia);
  const ult = ultimoConteo(p.id);
  const partes = [
    dias === null ? "Sin fecha de referencia" : `${dias} día${dias === 1 ? "" : "s"} desde el último reinicio`,
    ult ? `Último conteo: ${fechaCorta(ult.fecha)}` : "Sin conteos"
  ];
  if (!p.activa) partes.push("Inactiva");
  $("detalle-plantilla-meta").textContent = partes.join(" · ");

  renderTabConteos(p);
  renderTabSku(p);
  renderTabEvolucion(p);
}

function mostrarTabPlantilla() {
  document.querySelectorAll("[data-tab-plantilla]").forEach(b => {
    const activa = b.dataset.tabPlantilla === tabPlantilla;
    b.classList.toggle("activa", activa);
    b.setAttribute("aria-selected", activa ? "true" : "false");
  });

  const paneles = {
    conteos: "tab-plantilla-conteos",
    sku: "tab-plantilla-sku",
    evolucion: "tab-plantilla-evolucion"
  };

  Object.entries(paneles).forEach(([clave, id]) => {
    const panel = $(id);
    if (panel) panel.hidden = clave !== tabPlantilla;
  });
}

document.querySelectorAll("[data-tab-plantilla]").forEach(b => {
  b.onclick = () => {
    tabPlantilla = b.dataset.tabPlantilla;
    mostrarTabPlantilla();
  };
});

function renderTabConteos(p) {
  const cont = $("detalle-conteos");
  cont.replaceChildren();

  const lista = conteosDe(p.id).sort(porFecha);
  if (!lista.length) {
    cont.append(estadoVacio(
      "historia",
      "Todavía no hay conteos",
      "Cuando un empleado envíe uno, aparecerá aquí."
    ));
    return;
  }

  lista.forEach(c => cont.append(filaConteo(c)));
}

function filaConteo(c) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "conteo-fila";
  btn.onclick = () => abrirConteoDetalle(c.id);

  const info = document.createElement("span");
  info.className = "conteo-fila-info";

  const quien = document.createElement("strong");
  quien.textContent = c.empleadoNombre || "Empleado";

  const cuando = document.createElement("span");
  cuando.textContent = fecha(c.fecha);

  info.append(quien, cuando);

  const datos = document.createElement("span");
  datos.className = "conteo-fila-datos";

  const priv = privados.get(c.id);
  const resultado = document.createElement("span");
  if (priv) {
    resultado.className = "resultado " + claseResultado(priv.montoNeto);
    resultado.textContent = textoResultado(priv.montoNeto);
  } else {
    resultado.className = "resultado cero";
    resultado.textContent = "Sin cifras";
  }

  const piezas = document.createElement("span");
  piezas.className = "piezas";
  piezas.textContent = textoPiezas(diferenciaPiezas(c.id));

  const badge = document.createElement("span");
  badge.className = "badge " + (CLASE_ESTADO[c.estado] || "gris");
  badge.textContent = NOMBRE_ESTADO[c.estado] || c.estado || "Sin estado";

  datos.append(resultado, piezas, badge);
  btn.append(info, datos);
  return btn;
}

/* ---------- Comparativa por SKU ---------- */
function renderTabSku(p) {
  const cont = $("detalle-sku");
  cont.replaceChildren();

  const grupos = new Map();

  conteosDe(p.id)
    .filter(c => c.estado !== "anulado")
    .forEach(c => {
      const priv = privados.get(c.id);
      if (!priv?.items?.length) return;

      priv.items.forEach(it => {
        const nombre = (it.nombre || "").trim();
        const clave = `${it.ult4 || ""}|${nombre.toLocaleLowerCase("es-MX")}`;
        if (!grupos.has(clave)) {
          grupos.set(clave, { nombre: nombre || "(Sin nombre)", ult4: it.ult4 || "—", entradas: [] });
        }
        grupos.get(clave).entradas.push({
          conteo: c,
          item: it,
          dif: (Number(it.fisico) || 0) - (Number(it.teorico) || 0)
        });
      });
    });

  if (!grupos.size) {
    cont.append(estadoVacio(
      "portapapeles",
      "Sin cifras para comparar",
      "Todavía no hay conteos con productos capturados."
    ));
    return;
  }

  [...grupos.values()]
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }))
    .forEach(g => cont.append(grupoSku(g)));
}

function grupoSku(g) {
  const caja = document.createElement("article");
  caja.className = "sku-grupo";

  const entradas = [...g.entradas].sort((a, b) => porFechaAsc(a.conteo, b.conteo));
  const conDiferencia = entradas.filter(e => e.dif !== 0);

  const porEmpleado = new Map();
  entradas.forEach(e => {
    const clave = e.conteo.empleadoUid || e.conteo.empleadoNombre || "sin";
    if (!porEmpleado.has(clave)) porEmpleado.set(clave, new Set());
    porEmpleado.get(clave).add(String(e.item.fisico));
  });
  const fisicos = new Set(entradas.map(e => String(e.item.fisico)));
  const conflicto = porEmpleado.size > 1 && fisicos.size > 1;
  const alerta = conDiferencia.length >= 2 || conflicto;

  if (alerta) caja.classList.add("alerta");

  const cab = document.createElement("div");
  cab.className = "sku-cab";

  const titulo = document.createElement("strong");
  titulo.textContent = `${g.nombre} · ${g.ult4}`;

  cab.append(titulo);

  if (alerta) {
    const badge = document.createElement("span");
    badge.className = "badge rojo";
    badge.textContent = "Revisar";
    cab.append(badge);
  }

  const lista = document.createElement("ul");
  lista.className = "sku-entradas";

  entradas.forEach(e => {
    const li = document.createElement("li");

    const quien = document.createElement("span");
    quien.textContent = `${fechaCorta(e.conteo.fecha)} · ${e.conteo.empleadoNombre || "Empleado"}`;

    const cifras = document.createElement("span");
    cifras.className = "dif " + claseResultado(e.dif);
    cifras.textContent = `Físico ${e.item.fisico} · Teórico ${e.item.teorico} · ${e.dif > 0 ? "+" : ""}${e.dif}`;

    li.append(quien, cifras);
    lista.append(li);
  });

  caja.append(cab, lista);

  if (alerta) {
    const nota = document.createElement("p");
    nota.className = "sku-nota";
    nota.textContent = conflicto
      ? "Dos personas registraron un físico distinto para este SKU. Revisa cuál es el correcto."
      : "Este SKU tiene diferencia en varios conteos seguidos.";
    caja.append(nota);
  }

  return caja;
}

/* ---------- Evolución del monto neto ---------- */
function renderTabEvolucion(p) {
  const cont = $("detalle-evolucion");
  cont.replaceChildren();

  const lista = conteosDe(p.id)
    .filter(c => c.estado !== "anulado" && privados.has(c.id))
    .sort(porFechaAsc);

  if (!lista.length) {
    cont.append(estadoVacio(
      "historia",
      "Sin evolución todavía",
      "Cuando existan conteos con cifras, verás aquí cómo cambia el monto neto."
    ));
    return;
  }

  const maximo = Math.max(1, ...lista.map(c => Math.abs(Number(privados.get(c.id).montoNeto) || 0)));

  lista.forEach(c => {
    const monto = Number(privados.get(c.id).montoNeto) || 0;

    const fila = document.createElement("div");
    fila.className = "evolucion-item";

    const cifra = document.createElement("span");
    cifra.className = "evolucion-monto " + claseResultado(monto);
    cifra.textContent = dineroConSigno(monto);

    const centro = document.createElement("span");
    centro.className = "evolucion-centro";

    const barra = document.createElement("span");
    barra.className = "evolucion-barra";

    const relleno = document.createElement("span");
    relleno.className = claseResultado(monto);
    relleno.style.setProperty("--w", `${Math.max(2, Math.round((Math.abs(monto) / maximo) * 100))}%`);
    barra.append(relleno);

    const quien = document.createElement("span");
    quien.className = "evolucion-quien";
    quien.textContent = `${fechaCorta(c.fecha)} · ${c.empleadoNombre || "Empleado"}`;

    centro.append(barra, quien);
    fila.append(cifra, centro);
    cont.append(fila);
  });
}

/* =========================================================
   Detalle de un conteo
   ========================================================= */
function abrirConteoDetalle(id) {
  conteoIdAbierto = id;
  renderConteoDetalle();
  escucharEstados(id);
  $("dlg-conteo-detalle").showModal();
}

function sincronizarDetalle() {
  if (plantillaAbierta && $("dlg-plantilla-detalle")?.open) renderDetallePlantilla();
  if (conteoIdAbierto && $("dlg-conteo-detalle")?.open) renderConteoDetalle();
}

function renderConteoDetalle() {
  const c = conteoActual();
  if (!c) return;

  const priv = privados.get(c.id);

  $("detalle-conteo-titulo").textContent = c.plantillaNombre || "Conteo";
  $("detalle-conteo-meta").textContent = `${fecha(c.fecha)} · ${c.empleadoNombre || "Empleado"}`;

  /* Resumen */
  const resumen = $("detalle-conteo-resumen");
  resumen.replaceChildren();

  const bloqueResultado = document.createElement("div");
  const etResultado = document.createElement("span");
  etResultado.className = "resumen-etiqueta";
  etResultado.textContent = "Resultado";
  const resultado = document.createElement("strong");
  if (priv) {
    resultado.className = "resultado " + claseResultado(priv.montoNeto);
    resultado.textContent = textoResultado(priv.montoNeto);
  } else {
    resultado.className = "resultado cero";
    resultado.textContent = "Sin cifras";
  }
  bloqueResultado.append(etResultado, resultado);

  const bloquePiezas = document.createElement("div");
  const etPiezas = document.createElement("span");
  etPiezas.className = "resumen-etiqueta";
  etPiezas.textContent = "Diferencia total";
  const piezas = document.createElement("strong");
  piezas.className = "resultado " + claseResultado(diferenciaPiezas(c.id));
  piezas.textContent = textoPiezas(diferenciaPiezas(c.id));
  bloquePiezas.append(etPiezas, piezas);

  const estado = document.createElement("span");
  estado.className = "badge " + (CLASE_ESTADO[c.estado] || "gris");
  estado.textContent = NOMBRE_ESTADO[c.estado] || c.estado || "Sin estado";

  resumen.append(bloqueResultado, bloquePiezas, estado);

  if (priv?.corregidoPor) {
    const nota = document.createElement("p");
    nota.className = "corregido";
    nota.textContent = `Corregido por ${priv.corregidoPor}${priv.corregidoEn ? ` · ${fecha(priv.corregidoEn)}` : ""}`;
    resumen.append(nota);
  }

  /* Productos */
  const items = $("detalle-conteo-items");
  items.replaceChildren();

  if (!priv?.items?.length) {
    const p = document.createElement("p");
    p.className = "ayuda";
    p.textContent = "No se encontraron las cifras privadas de este conteo.";
    items.append(p);
  } else {
    priv.items.forEach(it => {
      const dif = (Number(it.fisico) || 0) - (Number(it.teorico) || 0);

      const caja = document.createElement("article");
      caja.className = "detalle-item";

      const cab = document.createElement("div");
      cab.className = "detalle-item-cab";

      const nombre = document.createElement("span");
      nombre.textContent = it.nombre || "(Sin nombre)";

      const ult4 = document.createElement("span");
      ult4.className = "ult4";
      ult4.textContent = it.ult4 || "—";

      cab.append(nombre, ult4);

      const cifras = document.createElement("div");
      cifras.className = "detalle-item-cifras";

      const datos = document.createElement("span");
      datos.textContent = `Teórico ${it.teorico} · Físico ${it.fisico}`;

      const diferencia = document.createElement("span");
      diferencia.className = "dif " + claseResultado(dif);
      diferencia.textContent = `${dif > 0 ? "+" : ""}${dif}`;

      cifras.append(datos, diferencia);
      caja.append(cab, cifras);
      items.append(caja);
    });
  }

  /* Acciones */
  const acciones = $("detalle-conteo-acciones");
  acciones.replaceChildren();

  const siguiente = SIGUIENTE_ESTADO[c.estado];
  if (siguiente) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "primario";
    btn.textContent = siguiente.texto;
    btn.onclick = () => abrirConfirmarEstado(siguiente.estado);
    acciones.append(btn);
  }

  if (priv && c.estado !== "anulado") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "secundario";
    btn.textContent = "Corregir cifras";
    btn.onclick = abrirCorregir;
    acciones.append(btn);
  }

  if (c.estado !== "anulado") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "secundario peligro-texto";
    btn.textContent = "Anular conteo";
    btn.onclick = () => abrirConfirmarEstado("anulado");
    acciones.append(btn);
  }

  const cerrar = document.createElement("button");
  cerrar.type = "button";
  cerrar.className = "secundario";
  cerrar.textContent = "Cerrar";
  cerrar.onclick = () => $("dlg-conteo-detalle").close();
  acciones.append(cerrar);
}

/* ---------- Historial de estados (subcolección) ---------- */
function escucharEstados(id) {
  unsubEstados?.();
  unsubEstados = null;

  const q = query(collection(db, "conteos", id, "estados"), orderBy("fecha", "asc"));
  unsubEstados = onSnapshot(q, snap => {
    if (conteoIdAbierto !== id) return;
    renderHistorial(snap.docs.map(d => ({ id: d.id, ...d.data({ serverTimestamps: "estimate" }) })));
  }, err => {
    console.error(err);
    const lista = $("detalle-conteo-historial");
    lista.replaceChildren();
    const li = document.createElement("li");
    li.className = "historial-vacio";
    li.textContent = "No se pudo cargar el historial.";
    lista.append(li);
  });
}

function renderHistorial(lista) {
  const cont = $("detalle-conteo-historial");
  cont.replaceChildren();

  if (!lista.length) {
    const li = document.createElement("li");
    li.className = "historial-vacio";
    li.textContent = "Todavía no hay cambios de estado.";
    cont.append(li);
    return;
  }

  lista.forEach(e => {
    const li = document.createElement("li");

    const estado = document.createElement("span");
    estado.className = "badge " + (CLASE_ESTADO[e.estado] || "gris");
    estado.textContent = NOMBRE_ESTADO[e.estado] || e.estado || "Estado";

    const cuando = document.createElement("span");
    cuando.className = "cuando";
    cuando.textContent = e.fecha ? fecha(e.fecha) : "Guardando…";

    li.append(estado, cuando);
    cont.append(li);
  });
}

/* ---------- Cambio de estado ---------- */
function abrirConfirmarEstado(nuevo) {
  const c = conteoActual();
  if (!c) return;

  const datos = CONFIRMAR_ESTADO[nuevo];
  if (!datos) return;

  estadoPendiente = nuevo;

  $("confirmar-estado-titulo").textContent = datos.titulo;
  $("confirmar-estado-texto").textContent = datos.texto;

  const filaReinicio = $("confirmar-reinicio-fila");
  filaReinicio.hidden = nuevo !== "validado";
  $("confirmar-reinicio").checked = false;

  const si = $("confirmar-estado-si");
  si.textContent = datos.boton;
  si.className = nuevo === "anulado" ? "peligro" : "primario";

  $("dlg-confirmar-estado").showModal();
}

$("confirmar-estado-no").onclick = () => {
  estadoPendiente = null;
  $("dlg-confirmar-estado").close();
};

$("confirmar-estado-si").onclick = () => {
  const nuevo = estadoPendiente;
  if (!nuevo) return;

  const reiniciar = nuevo === "validado" && $("confirmar-reinicio").checked;
  estadoPendiente = null;
  $("dlg-confirmar-estado").close();
  cambiarEstado(nuevo, reiniciar);
};

function cambiarEstado(nuevo, reiniciar) {
  const c = conteoActual();
  if (!c) return;

  const permitido = nuevo === "anulado" || SIGUIENTE_ESTADO[c.estado]?.estado === nuevo;
  if (!permitido) {
    aviso("El estado del conteo cambió. Vuelve a abrirlo para continuar.");
    return;
  }

  const lote = writeBatch(db);

  lote.update(doc(db, "conteos", c.id), { estado: nuevo });

  // El historial vive en una subcolección para que la fecha venga del servidor.
  lote.set(doc(collection(db, "conteos", c.id, "estados")), {
    estado: nuevo,
    fecha: serverTimestamp()
  });

  if (reiniciar && c.plantillaId) {
    lote.update(doc(db, "plantillas", c.plantillaId), { referencia: serverTimestamp() });
  }

  lote.commit().then(() => {
    registrarAccion("conteo", `Cambió el conteo de ${c.plantillaNombre || "una plantilla"} a ${NOMBRE_ESTADO[nuevo] || nuevo}`);
  }).catch(x => {
    console.error(x);
    aviso("No se pudo guardar el cambio de estado. Intenta de nuevo.");
  });

  aviso(navigator.onLine
    ? "Estado actualizado."
    : "Guardado en el teléfono, se enviará cuando haya internet.");
}

/* =========================================================
   Corrección de cifras
   ========================================================= */
function abrirCorregir() {
  const c = conteoActual();
  const priv = c ? privados.get(c.id) : null;
  if (!c || !priv) return;

  corrigiendoId = c.id;
  $("corregir-titulo").textContent = `Corregir: ${c.plantillaNombre || "conteo"}`;
  $("monto-corregir").value = priv.montoNeto ?? "";
  $("corregir-error").hidden = true;

  const cont = $("filas-corregir");
  cont.replaceChildren();
  (priv.items || []).forEach(it => agregarFilaCorreccion(it));
  if (!cont.children.length) agregarFilaCorreccion();

  $("dlg-corregir").showModal();
}

function agregarFilaCorreccion(item = {}) {
  const fila = document.createElement("div");
  fila.className = "fila";
  fila.dataset.corregir = "";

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

  $("filas-corregir").append(fila);
  renumerarCorreccion();
  pintarDiferencia(fila);
}

function renumerarCorreccion() {
  [...$("filas-corregir").querySelectorAll("[data-corregir]")].forEach((f, i) => {
    f.querySelector(".fila-num").textContent = String(i + 1);
  });
}

function pintarDiferencia(fila) {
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

function leerFilasCorreccion() {
  return [...$("filas-corregir").querySelectorAll("[data-corregir]")].map(f => ({
    nombre: f.querySelector(".f-nombre").value.trim(),
    ult4: f.querySelector(".f-ult4").value.trim(),
    teorico: f.querySelector(".f-teorico").value,
    fisico: f.querySelector(".f-fisico").value
  }));
}

$("btn-fila-corregir").onclick = () => {
  agregarFilaCorreccion();
  $("filas-corregir").lastElementChild?.querySelector(".f-nombre")?.focus();
};

$("filas-corregir").addEventListener("input", e => {
  const fila = e.target.closest("[data-corregir]");
  if (fila) pintarDiferencia(fila);
});

$("filas-corregir").addEventListener("click", e => {
  const quitar = e.target.closest(".quitar");
  if (!quitar) return;
  quitar.closest("[data-corregir]").remove();
  renumerarCorreccion();
});

$("form-corregir").addEventListener("submit", e => {
  e.preventDefault();
  const err = $("corregir-error");

  function fallo(texto) {
    err.textContent = texto;
    err.hidden = false;
    err.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  const items = [];
  for (const f of leerFilasCorreccion()) {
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

  const montoCrudo = $("monto-corregir").value.trim().replace(",", ".");
  if (montoCrudo === "") return fallo("Escribe el monto neto. Si cuadró, escribe 0.");
  const montoNeto = Number(montoCrudo);
  if (!Number.isFinite(montoNeto)) return fallo("El monto neto debe ser un número.");

  const id = corrigiendoId;
  if (!id) return;

  $("dlg-corregir").close();

  updateDoc(doc(db, "conteos_privados", id), {
    items,
    montoNeto,
    corregidoEn: serverTimestamp(),
    corregidoPor: perfil?.nombre || ""
  }).then(() => {
    registrarAccion("conteo", "Corrigió las cifras de un conteo");
  }).catch(x => {
    console.error(x);
    aviso("No se pudo guardar la corrección.");
  });

  aviso(navigator.onLine
    ? "Corrección guardada."
    : "Guardado en el teléfono, se enviará cuando haya internet.");
});

/* =========================================================
   Alta y edición de plantillas
   ========================================================= */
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

$("btn-nueva-plantilla").onclick = () => {
  if (!esLider()) return;
  abrirPlantilla(null);
};

$("editar-plantilla-detalle").onclick = () => {
  if (!esLider() || !plantillaAbierta) return;
  abrirPlantilla(plantillaAbierta);
};

$("cancelar-plantilla").onclick = () => $("dlg-plantilla").close();

$("form-plantilla").addEventListener("submit", e => {
  e.preventDefault();
  if (!esLider()) return;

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
      .then(() => registrarAccion("plantilla", `Editó la plantilla: ${nombre}`))
      .catch(x => { console.error(x); aviso("No se pudo guardar la plantilla."); });
  } else {
    addDoc(collection(db, "plantillas"), {
      nombre,
      referencia: serverTimestamp(),
      diasAmarillo,
      diasRojo,
      activa
    }).then(() => registrarAccion("plantilla", `Creó la plantilla: ${nombre}`))
      .catch(x => { console.error(x); aviso("No se pudo guardar la plantilla."); });
  }

  aviso(navigator.onLine
    ? "Plantilla guardada."
    : "Guardado en el teléfono, se enviará cuando haya internet.");
});

/* =========================================================
   Cierre genérico de ventanas
   ========================================================= */
document.addEventListener("click", e => {
  const btn = e.target.closest("[data-cerrar]");
  if (!btn) return;
  const dlg = $(btn.dataset.cerrar);
  if (dlg) dlg.close();
});

$("dlg-conteo-detalle").addEventListener("close", () => {
  unsubEstados?.();
  unsubEstados = null;
  conteoIdAbierto = null;
});
