// Utilidades compartidas por toda la app.

/* ---------- Sesión / rol ---------- */
export let perfil = null;
export const setPerfil = p => { perfil = p; };
export const esLider = () => perfil?.rol === "lider";

/* ---------- DOM ---------- */
export const $ = id => document.getElementById(id);

export function pantalla(nombre) {
  document.querySelectorAll("[data-screen]").forEach(s => {
    s.hidden = s.dataset.screen !== nombre;
  });
}

/* ---------- Avisos ---------- */
export function aviso(texto) {
  const t = $("toast");
  if (!t) return;
  t.textContent = texto;
  t.hidden = false;
  clearTimeout(aviso.id);
  aviso.id = setTimeout(() => { t.hidden = true; }, 4000);
}

/* ---------- Fechas (siempre en hora de Ciudad de México) ---------- */
const ZONA = "America/Mexico_City";

export function fecha(ts) {
  if (!ts) return "";
  return ts.toDate().toLocaleString("es-MX", {
    timeZone: ZONA, dateStyle: "medium", timeStyle: "short"
  });
}

export function hora(ts) {
  if (!ts) return "";
  return ts.toDate().toLocaleTimeString("es-MX", {
    timeZone: ZONA, hour: "2-digit", minute: "2-digit"
  });
}

export function fechaCorta(ts) {
  if (!ts) return "";
  return ts.toDate().toLocaleDateString("es-MX", {
    timeZone: ZONA, day: "numeric", month: "short"
  });
}

export function horaMs(ms) {
  if (!ms) return "";
  return new Date(ms).toLocaleTimeString("es-MX", {
    timeZone: ZONA, hour: "2-digit", minute: "2-digit"
  });
}

export function fechaMs(ms) {
  if (!ms) return "";
  return new Date(ms).toLocaleString("es-MX", {
    timeZone: ZONA, dateStyle: "medium", timeStyle: "short"
  });
}

// Inicio del día en CDMX como milisegundos UTC.
// CDMX es UTC-6 todo el año (sin horario de verano desde 2022).
export function inicioDelDiaCDMX(ahora = new Date()) {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(ahora);
  const p = Object.fromEntries(partes.map(x => [x.type, x.value]));
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), 6, 0, 0);
}

/* ---------- Iconos SVG (inline, sin dependencias) ---------- */
const TRAZOS = {
  campana: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  telefono: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.8 2.1z"/>',
  portapapeles: '<path d="M9 4h6"/><path d="M15 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="M9 12h6M9 16h4"/>',
  soles: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  luna: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  estrella: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
  mas: '<path d="M12 5v14M5 12h14"/>',
  menos: '<path d="M5 12h14"/>',
  historia: '<path d="M3 3v5h5"/><path d="M3.05 13A9 9 0 1 0 6 5.3L3 8"/><path d="M12 7v5l4 2"/>',
  sobre: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'
};

export function icono(nombre, clase = "") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  if (clase) svg.setAttribute("class", clase);
  svg.innerHTML = TRAZOS[nombre] || "";
  return svg;
}

/* ---------- Estado vacío reutilizable ---------- */
export function estadoVacio(nombreIcono, titulo, texto) {
  const caja = document.createElement("div");
  caja.className = "vacio";
  const circulo = document.createElement("span");
  circulo.className = "vacio-icono";
  circulo.append(icono(nombreIcono));
  const h = document.createElement("strong");
  h.textContent = titulo;
  caja.append(circulo, h);
  if (texto) {
    const p = document.createElement("p");
    p.textContent = texto;
    caja.append(p);
  }
  return caja;
}
