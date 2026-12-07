// Small inline SVG icons (stroke style, 24px grid).
const paths = {
  overview: '<path d="M4 13h6V4H4zM14 20h6v-9h-6zM14 4v4h6V4zM4 20h6v-4H4z"/>',
  camera: '<path d="M3 8.5A1.5 1.5 0 0 1 4.5 7h2.3l1.5-2h7.4l1.5 2h2.3A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/><circle cx="12" cy="13" r="3.5"/>',
  checkout: '<path d="M12 5v14M5 12h14"/>',
  list: '<path d="M9 4h6v3H9z"/><path d="M15 5h2.5A1.5 1.5 0 0 1 19 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5v-12A1.5 1.5 0 0 1 6.5 5H9"/><path d="M9 11h6M9 15h4"/>',
  activity: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  photo: '<rect x="3" y="5" width="18" height="14" rx="1.5"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-8 8"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
};

function icon(name, size = 22) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ''}</svg>`;
}

// Pixel Bloom mark: a flower built from five pixels.
function mark(size = 26) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">
    <rect x="8.5" y="1" width="7" height="7" rx="1" fill="#D6336C"/>
    <rect x="1" y="8.5" width="7" height="7" rx="1" fill="#D6336C"/>
    <rect x="16" y="8.5" width="7" height="7" rx="1" fill="#D6336C"/>
    <rect x="8.5" y="16" width="7" height="7" rx="1" fill="#D6336C"/>
    <rect x="8.5" y="8.5" width="7" height="7" rx="1" fill="currentColor"/>
  </svg>`;
}

module.exports = { icon, mark };
