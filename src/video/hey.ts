export type Spoken = 'still' | 'clip';

// Recognizers rarely know the word “Chirp”, and write whatever is nearest: chip, church, chop, sharp, job, “chai up”.
// So any one or two short words may stand where the name belongs, except the names of other assistants.
const GREETING = '(?:hey|hay|hi|he|hello|okay|ok|a|8)';
const NAME = '(?!(?:siri|google|alexa|cortana|you|guys|can|please|let|lets|i|we|to|just|then)[ ])\\p{L}{2,8}(?:[ ](?:up|app|op|up s))?';
const KNOWN = '(?:chirps?|chirpy|chirped|cherp|churp|chip|chips|chup|chop|church)';
const CAPTURE = '(?:(?:please|can you|could you|quickly|just)[ ])*' +
  '(?:(take|took|taking|grab|capture|get)[ ](?:a |an |the |another |one |this )?(?:screen ?(?:shots?|short|shut|shoot)|snapshot)' +
  '|(record|recording|recorded|start recording|capture|take)[ ](?:a |an |the |another |one |this )?(?:clips?|click|video|clib))';
const COMMAND = new RegExp(`(?<!\\p{L})(?:${GREETING}[ ]?${KNOWN}|${GREETING}[ ]${NAME}|${KNOWN})[ ]${CAPTURE}(?!\\p{L})`, 'u');

/** The command in what was heard so far, if both a name and one of the two requests are there. */
export function spokenCommand(heard: string): Spoken | null {
  const found = COMMAND.exec(heard.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim());
  return found ? (found[1] ? 'still' : 'clip') : null;
}
