// Aplica el modo noche guardado antes del primer pintado (evita el destello claro).
// Va en un archivo aparte porque la política de seguridad del servidor bloquea scripts inline.
;(function () {
  try {
    if (localStorage.getItem('don-antonio:tema') !== 'oscuro') return
  } catch {
    return // sin almacenamiento disponible: queda el modo claro
  }
  document.documentElement.dataset.tema = 'oscuro'
  var meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', '#10201A')
})()
