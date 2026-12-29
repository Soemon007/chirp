/** One set of line icons for every window: 20 by 20, the same stroke, in the colour of the text around them. */
const PATHS = {
  folder: '<path d="M2.5 15V5.500A1.5 1.5 0 0 1 4 4h3.400l1.9 2.200H16a1.5 1.5 0 0 1 1.5 1.500V15a1.5 1.5 0 0 1-1.5 1.500H4A1.5 1.5 0 0 1 2.5 15Z"/>',
  bird: '<path d="M5.5 17v-6.500a4.5 4.5 0 0 1 9 0V17M5.5 12.5 3.5 15M14.5 12.500l2 2.500M10 9.200l-1.3 1.300h2.600Z"/><path d="M8.2 7.800v.01M11.8 7.800v.01"/><path d="M4.5 17h11"/>',
  voice: '<path d="M3 8v4h2.800L10 15.500v-11L5.8 8ZM13 7.500a3.5 3.5 0 0 1 0 5M15.3 5.200a6.8 6.8 0 0 1 0 9.6"/>',
  muted: '<path d="M3 8v4h2.800L10 15.500v-11L5.8 8ZM13 8l4 4M17 8l-4 4"/>',
  bell: '<path d="M5 13.500V9a5 5 0 0 1 10 0v4.500l1.5 1.500h-13ZM8.3 17.300a2 2 0 0 0 3.4 0"/>',
  film: '<rect x="2.5" y="5" width="10.5" height="10" rx="1.5"/><path d="m13 9 4.5-2.500v7L13 11"/>',
  post: '<path d="M4 16l.8-3.300L13.5 4a1.5 1.5 0 0 1 2.1 0l.4.400a1.5 1.5 0 0 1 0 2.100L7.3 15.200ZM12 5.5 14.5 8"/>',
  keys: '<rect x="2" y="5" width="16" height="10" rx="1.8"/><path d="M5.2 8.200v.01M8.4 8.200v.01M11.6 8.200v.01M14.8 8.200v.01M7 11.800h6"/>',
  access: '<circle cx="10" cy="10" r="7.5"/><path d="M10 6.300v.01M6.5 8.500c2.3.7 4.7.7 7 0M10 9v2.500M10 11.5 8.3 14.500M10 11.500l1.7 3"/>',
  general: '<path d="M3 6h7M14 6h3M3 14h3M10 14h7"/><circle cx="12" cy="6" r="2"/><circle cx="8" cy="14" r="2"/>',
  check: '<path d="m4.5 10.5 3.5 3.5 7.5-8"/>',
  close: '<path d="m5.5 5.5 9 9M14.5 5.500l-9 9"/>',
  mic: '<rect x="7.5" y="2.5" width="5" height="9" rx="2.5"/><path d="M4.5 9.500a5.5 5.5 0 0 0 11 0M10 15v2.5"/>',
  up: '<path d="m5 12 5-5 5 5"/>',
  down: '<path d="m5 8 5 5 5-5"/>',
  lock: '<rect x="4.5" y="9" width="11" height="8" rx="1.5"/><path d="M7 9V6.500a3 3 0 0 1 6 0V9"/>',
  camera: '<path d="M2.5 7A1.5 1.5 0 0 1 4 5.500h2.200L7.5 3.500h5l1.3 2H16A1.5 1.5 0 0 1 17.5 7v7.500A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.500Z"/><circle cx="10" cy="10.5" r="3"/>',
} as const;
export type IconName = keyof typeof PATHS;

export function icon(name: IconName): SVGSVGElement {
  const holder = document.createElement('div');
  holder.innerHTML = `<svg class="icon" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
  return holder.firstElementChild as SVGSVGElement;
}
