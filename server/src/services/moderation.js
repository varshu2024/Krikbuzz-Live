const LEET_MAP = {
  '0': 'o',
  '1': 'i',
  '!': 'i',
  '3': 'e',
  '4': 'a',
  '@': 'a',
  '5': 's',
  '$': 's',
  '7': 't',
  '8': 'b',
  '+': 't',
};

function normalizeText(raw) {
  const lower = String(raw || '').toLowerCase();
  const deLeeted = lower
    .split('')
    .map((ch) => LEET_MAP[ch] ?? ch)
    .join('');
  // Collapse 3+ repeated letters ("fuuuuuck" -> "fuuck") and strip symbols between single chars
  return deLeeted
    .replace(/(.)\1{2,}/g, '$1$1')
    .replace(/[._*\-]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const BANNED_WORD_PATTERNS = [
  { label: 'profanity or abuse', re: /\b(f+u+c+k\w*|s+h+i+t+t?\w*|b+i+t+c+h\w*|a+s+s+h+o+l+e\w*|m+o+t+h+e+r+f+u+c+k\w*|c+u+n+t\w*|b+a+s+t+a+r+d\w*|w+h+o+r+e\w*|s+l+u+t\w*|d+i+c+k+h+e+a+d\w*|p+r+i+c+k\w*|d+o+u+c+h+e\w*)\b/i },
  { label: 'hate speech or slur', re: /\b(n+i+g+g+[ae]+r?s?|f+a+g+g?o*t?s?|r+e+t+a+r+d\w*|k+i+k+e+s?|c+h+i+n+k+s?|p+a+k+i+s?|s+p+i+c+s?|t+e+r+r+o+r+i+s+t\w*)\b/i },
  { label: 'abusive Hinglish slur', re: /\b(b+h+o+s+d\w*|b+e+h+e+n+c+h+o+d\w*|m+a+d+a+r+c+h+o+d\w*|c+h+u+t+i+y+a\w*|g+a+a?n+d+u*\w*|h+a+r+a+m+i+\w*|r+a+n+d+i+\w*|l+a+u+d+e?\w*|l+o+d+e?\w*|k+u+t+t+[ae]+\w*|k+a+m+i+n+[ae]+\w*|b+c|m+c|b+k+l|m+k+c)\b/i },
  { label: 'harassment or threat', re: /\b(k+i+l+l+\s+(?:you|yourself|him|her|them|the\s+umpire)|go\s+die|die\s+you|i\s+will\s+(?:hurt|beat|find|murder|shoot|stab)\s+you|kys|hang\s+yourself|rape\w*|bomb\s+the\s+stadium)\b/i },
  { label: 'targeted insult', re: /\b(you\s+are\s+(?:an?\s+)?(?:idiot|moron|loser|trash|garbage|scum|vermin|stupid)|(?:idiot|loser|trash|scum)\s+fan)\b/i },
];

export function moderateWithRules(text) {
  const original = String(text || '').trim();
  if (!original) {
    return { blocked: true, reason: 'Message cannot be empty.', severity: 'low', source: 'rules' };
  }

  const normalized = normalizeText(original);
  const compact = original.toLowerCase().replace(/[^a-z0-9]/g, '');

  for (const rule of BANNED_WORD_PATTERNS) {
    if (rule.re.test(original) || rule.re.test(normalized)) {
      return {
        blocked: true,
        reason: `Flagged for ${rule.label}. Please keep fan chat respectful.`,
        severity: 'high',
        source: 'rules',
      };
    }
  }

  // Catch spaced-out obfuscation like "f u c k" or "m c" (only when >= 4 chars token collapses)
  if (/f+u+c+k|m+a+d+a+r+c+h+o+d|b+e+h+e+n+c+h+o+d|b+h+o+s+d|n+i+g+g+e+r|k+i+l+l+y+o+u+r+s+e+l+f/.test(compact)) {
    return {
      blocked: true,
      reason: 'Flagged for obfuscated abuse or harassment.',
      severity: 'high',
      source: 'rules',
    };
  }

  // Excessive spam check: single character repeated 16+ times
  if (/(.)\1{15,}/.test(original)) {
    return {
      blocked: true,
      reason: 'Flagged as spam (excessive repeated characters).',
      severity: 'medium',
      source: 'rules',
    };
  }

  return { blocked: false, reason: null, severity: 'none', source: 'rules' };
}
