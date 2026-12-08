// Mejora progresiva del directorio /clubes/: buscador y «Ver los N». Sin JS la pagina es completa. Especificacion: ClubDirectorio-spec.md §3.4, §4.3.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const norm = (t) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const root = $('.cl-dir');
const sections = $$('.cl-dcity');

// «Ver los N»: muestra las tarjetas plegadas, retira el boton y lleva el foco a la 7.ª.
for (const btn of $$('[data-dir-more]')) {
  btn.hidden = false;
  btn.addEventListener('click', () => {
    const extra = $$('li.is-extra', btn.closest('.cl-dcity'));
    extra.forEach((li) => li.classList.remove('is-extra'));
    btn.hidden = true;
    btn.dataset.done = '1';
    $('a', extra[0])?.focus();
  });
}

const box = $('[data-dir-search]');
if (root && box) {
  const input = $('input', box);
  const clear = $('.cl-dsearch__x', box);
  const status = $('.cl-dsearch__st', box);
  const none = $('[data-dir-none]');
  const total = $$('li[data-q]').length;
  box.hidden = false;
  const run = () => {
    const q = norm(input.value);
    root.classList.toggle('is-q', q !== '');
    clear.hidden = q === '';
    let shown = 0;
    for (const sec of sections) {
      let n = 0;
      for (const li of $$('li[data-q]', sec)) {
        const ok = !q || li.dataset.q.includes(q);
        li.hidden = !ok;
        if (ok) n++;
      }
      sec.hidden = n === 0;
      shown += n;
      const more = $('[data-dir-more]', sec);
      if (more) more.hidden = q !== '' || more.dataset.done === '1';
    }
    status.textContent = q ? (shown ? `${shown} de ${total} clubes` : 'Ningún club coincide.') : '';
    if (none) {
      none.hidden = !(q && !shown);
      if (!none.hidden) $('[data-dir-none-t]', none).textContent = `Nada con «${input.value.trim()}» por ahora`;
    }
  };
  const reset = () => { input.value = ''; run(); input.focus(); };
  input.addEventListener('input', run);
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') reset(); });
  clear.addEventListener('click', reset);
  $('[data-dir-clear]')?.addEventListener('click', reset);
}
