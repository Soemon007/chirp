import { describe, expect, it } from 'vitest';
import { spokenCommand } from '../../src/video/hey';

describe('spokenCommand', () => {
  it('hears both commands, however the recognizer writes them', () => {
    expect(spokenCommand('Hey Chirp, take a screenshot')).toBe('still');
    expect(spokenCommand('okay so hey chip take a screen shot')).toBe('still');
    expect(spokenCommand('Hey, Chirp! Record a clip.')).toBe('clip');
    expect(spokenCommand('hey church please record the clip')).toBe('clip');
  });

  it('needs the name and a whole request', () => {
    for (const said of ['', 'hey chirp', 'hey chirp take a', 'take a screenshot', 'record a clip', 'hey Siri take a screenshot',
      'hey chirp is a bird. Later we take a screenshot', 'they chirp take a screenshot']) expect(spokenCommand(said)).toBe(null);
  });
});
