// Tema claro/oscuro elegido por el usuario. Se recuerda en el teléfono.
import { $ } from "./util.js";

const CLAVE = "tema";
const COLOR_BARRA = { claro: "#ffffff", oscuro: "#101116" };

export const temaActual = () =>
  document.documentElement.dataset.tema === "oscuro" ? "oscuro" : "claro";

function pintarInterfaz(tema) {
  const btn = $("btn-tema");
  if (btn) {
    btn.setAttribute("aria-label", tema === "oscuro" ? "Cambiar a tema claro" : "Cambiar a tema oscuro");
    btn.setAttribute("aria-pressed", tema === "oscuro" ? "true" : "false");
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", COLOR_BARRA[tema]);
}

export function aplicarTema(tema) {
  document.documentElement.dataset.tema = tema;
  pintarInterfaz(tema);
}

export function iniciarTema() {
  pintarInterfaz(temaActual());

  $("btn-tema")?.addEventListener("click", () => {
    const nuevo = temaActual() === "oscuro" ? "claro" : "oscuro";
    aplicarTema(nuevo);
    try { localStorage.setItem(CLAVE, nuevo); } catch { /* sin almacenamiento: solo esta sesión */ }
  });

  // Si el tema cambia en otra pestaña, se refleja aquí.
  addEventListener("storage", e => {
    if (e.key === CLAVE && (e.newValue === "claro" || e.newValue === "oscuro")) aplicarTema(e.newValue);
  });
}
