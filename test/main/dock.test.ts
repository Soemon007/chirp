import { expect, it } from 'vitest';
import { parseAction, parseDrag, parseRect } from '../../src/main/actions';
import { dockWidth } from '../../src/main/dock';

it('guesses the Dock width from its icons and their size', () => {
  const tile = '{ "tile-data" = { bundle = 1; }; "tile-type" = "file-tile"; }';
  expect(dockWidth(`{ "persistent-apps" = ( ${tile}, ${tile}, ${tile} ); "persistent-others" = ( ${tile} ); tilesize = 50; largesize = 90; }`)).toBe(300);
  expect(dockWidth('{ autohide = 1; }')).toBe(96);
  expect(dockWidth(`{ tilesize = "63.5"; }`)).toBe(127);
});

it('only lets sensible positions through from the page', () => {
  expect(parseRect({ x: 1, y: 2, width: 3, height: 4, opacity: 1, extra: 1 })).toEqual({ x: 1, y: 2, width: 3, height: 4, opacity: 1 });
  expect(parseRect({ x: 1, y: 2, width: Infinity, height: 4, opacity: 1 })).toBeNull();
  expect(parseRect(null)).toBeNull();
  expect(parseDrag(-12)).toBe(-12);
  expect(parseDrag('12')).toBeNull();
  expect(parseAction({ type: 'drop-folder', path: '/a/b' })).toEqual({ type: 'drop-folder', path: '/a/b' });
  expect(parseAction({ type: 'drop-folder', path: '' })).toBeNull();
  expect(parseAction({ type: 'wake' })).toEqual({ type: 'wake' });
});
