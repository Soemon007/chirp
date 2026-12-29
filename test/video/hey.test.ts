import { describe, expect, it } from 'vitest';
import { spokenCommand } from '../../src/video/hey';

describe('spokenCommand', () => {
  it('hears both commands, however the recognizer writes them', () => {
    expect(spokenCommand('Hey Chirp, take a screenshot')).toBe('still');
    expect(spokenCommand('okay so hey chip take a screen shot')).toBe('still');
    expect(spokenCommand('Hey, Chirp! Record a clip.')).toBe('clip');
    expect(spokenCommand('hey church please record the clip')).toBe('clip');
    for (const said of ['Hey chop take a screenshot', 'Hey job, take the screen shot', 'Hey sharp take screenshot', 'Hey chai up take a screenshot',
      'Chirp take a screenshot', 'Heychirp take a screenshot', 'Hey Trump, take a screen short', 'so then hey Kirk take a screenshot now']) expect(spokenCommand(said), said).toBe('still');
    for (const said of ['Hey chup record a click', 'chip record clip', 'Hey shop, record a video']) expect(spokenCommand(said), said).toBe('clip');
  });

  // What macOS 26 made of “Hey Chirp” in Indian, British and Irish voices.
  it('knows what a Mac turns the name into', () => {
    for (const said of ['Hey Siri take a screenshot', 'Hey Jeff take a screenshot', 'Take a screenshot']) expect(spokenCommand(said), said).toBe('still');
    for (const said of ['Record a clip', 'Hey Chirp, record a clip a']) expect(spokenCommand(said), said).toBe('clip');
  });

  it('needs the name and a whole request', () => {
    for (const said of ['', 'hey chirp', 'hey chirp take a', 'we should take a screenshot', 'let me record a clip',
      'hey chirp is a bird. Later we take a screenshot', 'you can take a screenshot', 'hey guys take a screenshot', 'hey can you take a screenshot', 'I have to record a clip', 'hey Google record a clip']) expect(spokenCommand(said)).toBe(null);
  });
});
