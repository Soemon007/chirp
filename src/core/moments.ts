import { basename } from 'node:path';
import type { DiaryEntry, Language, Line, Moment } from '../shared/types';
import { redactSecrets } from './redact';

const same = (text: string): Line => ({ text, spoken: text });
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** "50 min", "2 h", "2 h 10 min" */
export function duration(minutes: number): string {
  const m = Math.floor(minutes);
  const h = Math.floor(m / 60);
  return h === 0 ? `${m} min` : m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

/** The small line above the question that shows why Chirp is asking. */
export function evidence(m: Moment): string {
  switch (m.kind) {
    case 'struggle': return `${basename(m.file)}, ${duration(m.minutes)}`;
    case 'reverted': return `${basename(m.file)}, back to how it was`;
    case 'results': return basename(m.file); // the question has the numbers
    case 'logged': return '';
  }
}

/** The commit subject without "feat(ui):" and the full stop. */
export function plainSubject(subject: string): string {
  return subject.replace(/^\w+(\([^)]*\))?!?:\s+/, '').replace(/\.+$/, '').trim();
}

/** Rounded down, so that Chirp never claims more time than it saw. */
function spent(minutes: number): { n: number; hours: boolean } {
  return minutes >= 120 ? { n: Math.floor(minutes / 60), hours: true } : { n: Math.floor(minutes / 5) * 5, hours: false };
}

/** What Chirp asks when the model can't be used. */
export function fallbackQuestion(m: Moment, language: Language): Line {
  const english = language === 'english';
  switch (m.kind) {
    case 'struggle': {
      const { n, hours } = spent(m.minutes);
      if (english) return same(`${n} ${hours ? 'hours' : 'minutes'}, one file. What broke?`);
      return { text: `${n} ${hours ? 'ghante' : 'minute'}, ek file. Kya toot gaya tha?`, spoken: `${n} ${hours ? 'घंटे' : 'मिनट'}, एक file। क्या टूट गया था?` };
    }
    case 'reverted': {
      const what = cut(plainSubject(m.abandoned), 48);
      if (english) return same(`"${what}" is gone again. What didn't work?`);
      return { text: `"${what}" hata diya. Kya kaam nahi aaya?`, spoken: `"${what}" हटा दिया। क्या काम नहीं आया?` };
    }
    case 'results': {
      if (!m.metric) return english ? same('New results are in. What did they show?') : { text: 'Naye results aa gaye. Kya dikha?', spoken: 'नए results आ गए। क्या दिखा?' };
      const { before, after } = m.metric;
      const name = m.metric.name.charAt(0).toUpperCase() + m.metric.name.slice(1);
      if (english) return same(`${name} went from ${before} to ${after}. What changed?`);
      return { text: `${name} ${before} se ${after}. Kya badla?`, spoken: `${name} ${before} से ${after}। क्या बदला?` };
    }
    case 'logged':
      return english ? same("What happened? Tell me and I'll put it in the diary.") : { text: 'Kya hua? Bolo, diary mein likh doon.', spoken: 'क्या हुआ? बोलो, diary में लिख दूँ।' };
  }
}

export function redactMoment(m: Moment): Moment {
  switch (m.kind) {
    case 'struggle': return { ...m, file: redactSecrets(m.file), subject: redactSecrets(m.subject) };
    case 'reverted': return { ...m, file: redactSecrets(m.file), abandoned: redactSecrets(m.abandoned) };
    case 'results': return { ...m, file: redactSecrets(m.file) };
    case 'logged': return m;
  }
}

export const redactEntry = (e: DiaryEntry): DiaryEntry =>
  ({ ...e, evidence: redactSecrets(e.evidence), question: redactSecrets(e.question), answer: redactSecrets(e.answer) });
