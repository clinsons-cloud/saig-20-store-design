const paths = {
  layout: 'M3 4h18v16H3z M9 4v16 M9 10h12',
  folder: 'M2 7V5a1 1 0 0 1 1-1h7l2 3h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z M2 10h20',
  chart: 'M4 20V4 M4 20h17 M9 15V9 M14 15V5 M19 15v-3',
  phone: 'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2 M11 18h2',
  moon: 'M21 14A9.5 9.5 0 0 1 10 3a9.3 9.3 0 1 0 11 11z',
  sun: 'M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1 1 M18 18l1 1 M5 19l1-1 M18 6l1-1 M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
  save: 'M4 3h13l4 4v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4z M7 3v6h9V3 M7 21v-7h10v7',
  download: 'M12 3v12 M7 10l5 5 5-5 M3 15v4q0 2 2 2h14q2 0 2-2v-4',
  upload: 'M12 16V3 M7 8l5-5 5 5 M3 15v4q0 2 2 2h14q2 0 2-2v-4',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  refresh: 'M3 5v6h6 M3 11a9 9 0 1 1 2 7',
  undo: 'M8 5l-5 5 5 5 M3 10h11q7 0 7 6v3',
  redo: 'M16 5l5 5-5 5 M21 10H10q-7 0-7 6v3',
  expand: 'M9 3H3v6 M15 3h6v6 M3 15v6h6 M21 15v6h-6',
  fit: 'M3 7V3h4 M17 3h4v4 M3 17v4h4 M17 21h4v-4 M7 7h10v10H7z',
  minus: 'M5 12h14', plus: 'M5 12h14 M12 5v14', right: 'M9 5l7 7-7 7', left: 'M15 5l-7 7 7 7',
  spark: 'M10 3c0 6-3 10-8 10 5 0 8 3 8 9 0-6 3-9 9-9-6 0-9-4-9-10 M19 2v6 M16 5h6',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  edit: 'M17 3l4 4L8 20l-5 1 1-5z M14 6l4 4',
  close: 'M5 5l14 14 M19 5L5 19', check:'M5 12l4 4L20 5',
  image: 'M3 3h18v18H3z M3 17l5-5 4 4 4-5 5 5 M11 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  copy: 'M9 9h12v12H9z M15 5V3H3v12h2', layers:'M12 2l10 5-10 5L2 7z M2 12l10 5 10-5 M2 17l10 5 10-5',
  file: 'M5 2h10l5 5v15H5z M14 2v6h6 M9 13h7 M9 17h5'
}
export function icon(name) {
  return '<svg aria-hidden="true" class="glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8"><path d="' + paths[name] + '"/></svg>'
}
