import type { MediaAsset } from './types';

/** Each panel is an illustration of the labeled Tidepool fixture, drawn locally. */
export const tidepoolPanels = [
  { title: 'Polling refresh', note: 'Refresh test fails', color: '#F58277', bars: [0.7, 0.56, 0.83], phase: 'failure' },
  { title: 'Update strategy', note: 'Poll the whole feed', color: '#FAC678', bars: [0.8, 0.8, 0.8], phase: 'failure' },
  { title: 'Cache the forecast', note: 'Refresh stale entries', color: '#87DDD1', bars: [0.32, 0.62, 0.36], phase: 'change' },
  { title: 'Repeat the test', note: 'Same harbour fixture', color: '#87DDD1', bars: [0.36, 0.36, 0.36], phase: 'change' },
  { title: 'Cached refresh', note: 'Refresh test passes', color: '#9CE89F', bars: [0.84, 0.42, 0.42], phase: 'change' },
] as const;

export function samplePanel(panel: typeof tidepoolPanels[number]): Uint8Array {
  const { color, title, note, bars } = panel;
  return new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="610" viewBox="0 0 900 610">
    <rect width="900" height="610" rx="35" fill="#1E2D32"/>
    <rect x="48" y="54" width="804" height="500" rx="20" fill="#121B1F" stroke="#445D61" stroke-width="3"/>
    <circle cx="96" cy="107" r="9" fill="${color}"/><circle cx="128" cy="107" r="9" fill="#53676B"/>
    <text x="165" y="119" font-family="sans-serif" font-size="32" fill="#A9C1BD">TIDEPOOL / SAMPLE</text>
    <text x="88" y="230" font-family="sans-serif" font-size="59" fill="#FAF8F2">${title}</text>
    <text x="88" y="302" font-family="sans-serif" font-size="42" fill="${color}">${note}</text>
    ${bars.map((bar, i) => `<rect x="88" y="${357 + i * 50}" width="${bar * 710}" height="20" rx="10" fill="${color}" opacity="${0.65 + i / 6}"/>`).join('')}
  </svg>`);
}

export const shotNote = (asset: MediaAsset) => asset.origin === 'sample' ? 'Sample illustration'
  : asset.relation === 'later_demo' ? `Later demo · ${asset.recordedAt.slice(0, 10)}`
  : asset.relation === 'proof' ? 'Linked evidence' : 'Project footage';
