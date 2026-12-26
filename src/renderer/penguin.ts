/**
 * The character: a midnight-blue penguin in three-quarter view, looking into the screen.
 * Groups nest so each motion owns one transform: .pop (rise) > .lean (tilt, hop) > .breath > .face > .eye / beak.
 * The body runs past the bottom of the viewBox so it always looks cut off by the Dock or taskbar.
 */
export const PENGUIN = `
<svg viewBox="0 0 160 150" width="160" height="150">
  <g class="pop"><g class="lean"><g class="breath">
    <g class="far-wing">
      <path d="M18.4 159 H38 Q38 184 28.2 184 Q18.4 184 18.4 159Z" fill="#1b2138"/>
      <path class="rim" d="M40.8 93.8 Q24 106.4 17 124.6 Q12.8 138.6 18.4 159.6 L38 159.6Z" fill="#1b2138"/>
      <path d="M40.8 93.8 Q25.4 106.4 18.4 124.6 L24 127.4 Q32.4 112 40.8 100.8Z" fill="#3a4468"/>
    </g>
    <g class="body">
      <path d="M24 159 H133.2 V215 H24Z" fill="#28304c"/><path d="M56.2 159 H102.4 V215 H56.2Z" fill="#f8f7f3"/><path d="M32.4 159 H56.2 V215 H32.4Z" fill="#e3e4ee"/>
      <path class="rim" d="M133.2 159.6 Q127.6 124.6 116.4 99.4 Q110.8 85.4 98.2 82.6 L52 82.6 Q40.8 85.4 35.2 99.4 Q26.8 124.6 24 159.6Z" fill="#28304c"/>
      <path d="M52 82.6 Q40.8 85.4 35.2 99.4 Q26.8 124.6 24 159.6 L35.2 159.6 Q39.4 124.6 45 98Z" fill="#1b2138"/>
      <path d="M98.2 82.6 Q110.8 85.4 116.4 99.4 Q127.6 124.6 133.2 159.6 L102.4 159.6 Q99.6 121.8 92.6 96.6Z" fill="#3a4468"/>
      <path d="M102.4 159.6 Q98.2 119 87 95.2 Q78.6 81.2 64.6 81.2 Q52 81.2 45 93.8 Q36.6 112 32.4 159.6Z" fill="#f8f7f3"/>
      <path d="M61.8 81.5 Q52 82.2 45 93.8 Q36.6 112 32.4 159.6 L56.2 159.6 Q58.3 117.6 61.8 81.5Z" fill="#e3e4ee"/>
      <path d="M89.8 100.8 Q78.6 82.6 64.6 81.2 Q53.4 81.9 46.4 92.4 Q59 99.4 74.4 101.5 Q84.2 102.2 89.8 100.8Z" fill="#c9cddf" fill-opacity="0.6"/>
      <path d="M61.8 81.9 Q58.3 119 56.2 159.6" fill="none" stroke="#c9cddf" stroke-width="1" stroke-linecap="round"/>
      <ellipse cx="76" cy="83" rx="27" ry="9" fill="#28304c"/>
      <path d="M131.3 116.9 L134.2 127Z" fill="none" stroke="#f3512c" stroke-width="3" stroke-linecap="round"/><path d="M125.8 116.9 L128.7 127Z" fill="none" stroke="#f3512c" stroke-width="3" stroke-linecap="round"/>
    </g>
    <g class="wing">
      <path d="M116.4 159 H144.4 Q144.4 184 130.4 184 Q116.4 184 116.4 159Z" fill="#1b2138"/>
      <path class="rim" d="M112.2 92.4 Q131.8 106.4 141.6 127.4 Q147.2 141.4 144.4 159.6 L116.4 159.6 Q110.8 131.6 108 112Z" fill="#3a4468"/>
      <path d="M112.2 92.4 Q122 112 127.6 131.6 Q130.4 145.6 130.4 159.6 L116.4 159.6 Q110.8 131.6 108 112Z" fill="#1b2138"/>
      <path d="M114.3 95.2 Q131.8 109.2 140.9 128.8 Q144.4 138.6 144.4 151.2" fill="none" stroke="#5f6d9c" stroke-width="1" stroke-linecap="round"/>
    </g>
    <g class="face">
      <path class="rim" d="M102.4 82.6 Q112.2 77 116.4 64.4 Q120.6 47.6 115 32.2 Q108 15.4 88.4 7 Q73 1.4 57.6 8.4 Q40.8 16.8 35.2 33.6 Q31 50.4 39.4 68.6 Q45 79.8 54.8 82.6Z" fill="#28304c"/>
      <path d="M102.4 82.6 Q112.2 77 116.4 64.4 Q120.6 47.6 115 32.2 Q109.4 18.2 98.2 11.9 Q94 36.4 98.2 63Z" fill="#1b2138"/>
      <path d="M98.2 12.6 Q85.6 5.6 71.6 3.5 Q59 4.9 46.4 15.4 Q60.4 21 74.4 19.6 Q87 18.2 98.2 12.6Z" fill="#4b5784"/>
      <path d="M96.8 12.6 Q84.2 6.3 71.6 4.2 Q60.4 5.6 47.8 14.7" fill="none" stroke="#6d7bab" stroke-width="0.9" stroke-linecap="round"/>
      <path d="M95.4 33.6 Q85.6 25.9 73 28 Q63.2 32.2 61.8 46.2 L64.6 77 Q78.6 79.8 91.2 72.8 Q99.6 63 98.2 46.2 Q98.2 37.8 95.4 33.6Z" fill="#f8f7f3"/>
      <path d="M57.6 40.6 Q47.8 28 40.1 32.2 Q33.8 40.6 36.6 54.6 Q39.4 70 49.2 75.6 Q57.6 77 59 67.2Z" fill="#e3e4ee"/>
      <path d="M74.4 18.2 Q60.4 18.2 47.8 25.2 Q56.2 36.4 61.1 46.9 Q67.4 35 74.4 18.2Z" fill="#28304c"/>
      <path d="M70.9 19.6 Q64.6 30.8 61.1 44.8" fill="none" stroke="#4b5784" stroke-width="0.8" stroke-linecap="round"/>
      <g class="eye near">
        <path d="M89.8 46.5 C89.8 42.1 85.2 40 79.3 40.7 C73.3 41.4 69.6 44 70.1 47.7 C70.5 51.7 74.4 54 80.6 53.5 C86.6 52.9 89.8 50.5 89.8 46.5Z" fill="#1b2138" stroke="#c9cddf" stroke-width="0.6"/>
        <g class="pupil"><ellipse cx="79.3" cy="46.9" rx="4.6" ry="4.8" fill="#0f1322"/><circle cx="77.6" cy="44.9" r="2" fill="#fff"/><circle cx="80.8" cy="48.7" r="0.9" fill="#ffb22e"/></g>
      </g>
      <g class="eye far">
        <path d="M53.8 47.2 C53.8 43.7 50.5 41.4 45.8 41.4 C41.4 41.4 38 43.5 38.1 47 C38.3 50.5 41.4 52.8 46.1 52.8 C50.7 52.8 53.8 50.7 53.8 47.2Z" fill="#1b2138" stroke="#c9cddf" stroke-width="0.6"/>
        <g class="pupil"><ellipse cx="45.8" cy="47" rx="3.9" ry="4.3" fill="#0f1322"/><circle cx="44.6" cy="45.1" r="1.8" fill="#fff"/><circle cx="47.2" cy="48.6" r="0.8" fill="#ffb22e"/></g>
      </g>
      <g class="lids" fill="none" stroke="#1b2138" stroke-width="2.8" stroke-linecap="round"><path class="lid-near" d="M71.500 46 Q80.500 53.500 89.500 46"/><path d="M39.500 46 Q46 53 52.500 46"/></g>
      <g class="smiles" fill="none" stroke="#1b2138" stroke-width="2.800" stroke-linecap="round"><path d="M88 49 Q79.7 40.6 71.2 49"/><path d="M52.7 49 Q45.7 41.3 39.1 48.6"/></g>
      <g class="brows" fill="none" stroke="#1b2138" stroke-width="4.400" stroke-linecap="round"><path class="brow-far" d="M37 35 L53 41.500"/><path class="brow-near" d="M69.500 41.500 L92 33.500"/></g>
      <path class="mouth" d="M66 54 L27 58 Q35 71 66 63Z" fill="#8f2413"/>
      <g class="beak-low">
        <path d="M66.7 54.6 L54.8 58.1 Q40.8 58.8 24.7 58.4 Q26.8 60.2 33.8 61.2 Q47.8 63 56.2 62.3 L66.7 58.8Z" fill="#f59a1b"/>
        <path d="M66.7 58.8 L56.2 62.3 Q45 63 33.8 61.2 Q40.8 65.1 53.4 65.8 Q61.8 65.5 66.7 62.3Z" fill="#d97808"/>
      </g>
      <path d="M66.7 48.3 Q50.6 47.6 25.4 56 Q22.6 57 24.7 58.4 Q40.8 58.8 54.8 58.1 L66.7 54.6Z" fill="#ffb938"/>
      <path d="M65.3 56.3 Q49.2 59.1 26.8 58.5" fill="none" stroke="#8c4a06" stroke-width="0.9" stroke-linecap="round"/>
      <path d="M64.6 49.3 Q49.2 49.3 28.2 56" fill="none" stroke="#ffdc92" stroke-width="1" stroke-linecap="round"/>
    </g>
  </g></g></g>
</svg>`;

/** The same drawing as a still picture, for places without the stylesheet that moves it. `open` is how wide the beak is, 0 to 1. */
export function portrait(mood: 'calm' | 'angry' | 'happy', open = 0): string {
  const drop = (svg: string, group: string) => svg.replace(new RegExp(`\\s*<g class="${group}".*?</g>(?=\\n)`, 's'), '');
  let svg = drop(PENGUIN, 'lids');
  if (mood !== 'angry') svg = drop(svg, 'brows');
  if (mood !== 'happy') svg = drop(svg, 'smiles');
  else svg = svg.replaceAll(/<g class="eye (near|far)">/g, '<g opacity="0">');
  return svg
    .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')
    .replaceAll('class="rim"', 'stroke="#cfd7f0" stroke-opacity="0.24" stroke-width="0.8"')
    .replace('<path class="mouth"', `<path transform="translate(0 56) scale(1 ${open}) translate(0 -56)"`)
    .replace('<g class="beak-low">', `<g transform="translate(0 ${open * 1.5}) rotate(${open * -17} 66 57)">`);
}
