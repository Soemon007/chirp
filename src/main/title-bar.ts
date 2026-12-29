import { release } from 'node:os';

const windows = process.platform === 'win32';

/** On Windows the page draws the title bar, and the system puts its three buttons on top in the same colour. */
export const titleBar = (color: string, height: number) => windows
  ? { titleBarStyle: 'hidden' as const, titleBarOverlay: { color, symbolColor: '#f2f2f3', height } } : {};

/** Windows 11 from 22H2 can frost what is behind a window. Older ones get the plain background. */
export const frosts = () => windows && Number(release().split('.')[2]) >= 22621;
