export type Spoken = 'still' | 'clip';

// Recognizers rarely know the word “Chirp”, and write whatever is nearest: chip, church, chop, sharp, job, “chai up”.
// A Mac even turns it into “Siri”, or drops the name when the rest is clear. So any one or two short words may stand
// where the name belongs, and a request also counts when it is all that was said.
const GREETING = '(?:hey|hay|hi|he|hello|okay|ok|a|8)';
const NAME = '(?!(?:google|alexa|cortana|you|guys|can|please|let|lets|i|we|to|just|then)[ ])\\p{L}{2,8}(?:[ ](?:up|app|op|up s))?';
const KNOWN = '(?:chirps?|chirpy|chirped|cherp|churp|chip|chips|chup|chop|church)';
const CAPTURE = '(?:(?:please|can you|could you|quickly|just)[ ])*' +
  '(?:(take|took|taking|grab|capture|get)[ ](?:a |an |the |another |one |this )?(?:screen ?(?:shots?|short|shut|shoot)|snapshot)' +
  '|(record|recording|recorded|start recording|capture|take)[ ](?:a |an |the |another |one |this )?(?:clips?|click|video|clib))';
const COMMAND = new RegExp(`(?<!\\p{L})(?:^|(?:${GREETING}[ ]?${KNOWN}|${GREETING}[ ]${NAME}|${KNOWN})[ ])${CAPTURE}(?!\\p{L})`, 'u');

/** The command in what was heard so far. In the middle of a sentence it needs a name before it. */
export function spokenCommand(heard: string): Spoken | null {
  const found = COMMAND.exec(heard.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim());
  return found ? (found[1] ? 'still' : 'clip') : null;
}
