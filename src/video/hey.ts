export type Spoken = 'still' | 'clip';

// Recognizers rarely know the word, so these are what “Chirp” tends to come out as.
const NAME = '(?:chirps?|chirpy|chirped|cherp|chip|chips|chup|church|sharp|jerk|shirt|burp)';
const COMMAND = new RegExp(`\\b(?:hey|hay|hi|he|a)[ ]${NAME}[ ](?:(?:please|can you|could you|quickly)[ ])?(?:(take|grab)[ ](?:a |the |another )?screen ?shot|(record|start recording)[ ](?:a |the |another )?(?:clip|click|video))\\b`);

/** The command in what was heard so far, if both the name and one of the two requests are there. */
export function spokenCommand(heard: string): Spoken | null {
  const found = COMMAND.exec(heard.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim());
  return found ? (found[1] ? 'still' : 'clip') : null;
}
