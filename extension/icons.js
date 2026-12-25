// The few icons of Gomme, drawn for it.
(() => {
  const line = (d) =>
    `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  globalThis.GommeIcons = {
    eraser: line('<path d="M8 15.5 3.6 11.1a1.5 1.5 0 0 1 0-2.1L9.9 2.7a1.5 1.5 0 0 1 2.1 0l4.6 4.6a1.5 1.5 0 0 1 0 2.1L10.5 15.5Z"/><path d="m6.6 6 6.6 6.8"/><path d="M8 17.5h8.5"/>'),
    clock: line('<circle cx="10" cy="10" r="7"/><path d="M10 6v4.2l2.8 1.6"/>'),
    pen: line('<path d="m3.5 16.5.8-3.4L13.2 4.2a1.5 1.5 0 0 1 2.1 0l.5.5a1.5 1.5 0 0 1 0 2.1L6.9 15.7Z"/>'),
    bin: line('<path d="M4 5.5h12M8 5.5V3.5h4v2M5.5 5.5l.7 11h7.6l.7-11M8.5 8.5v5M11.5 8.5v5"/>'),
    list: line('<path d="M3.5 5h13M3.5 10h13M3.5 15h13"/>'),
    out: line('<path d="M8 4.5H4.5v11h11V12M11.5 3.5h5v5M16 4l-6.5 6.5"/>'),
    server: line('<rect x="3" y="3.5" width="14" height="5.5" rx="1"/><rect x="3" y="11" width="14" height="5.5" rx="1"/><path d="M6 6.250h.01M6 13.750h.01"/>'),
    fresh: line('<path d="M16.5 10a6.5 6.5 0 1 1-2-4.7M16.5 3v3.5H13"/>'),
    back: line('<path d="M7 5 3 9l4 4M3.5 9H12a4 4 0 0 1 0 8h-2"/>'),
  };
  for (const e of document.querySelectorAll("[data-icon]")) e.insertAdjacentHTML("afterbegin", GommeIcons[e.dataset.icon]);
})();
