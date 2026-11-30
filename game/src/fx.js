// fx.js - opt-in polish flags and the shared WebGL error log.
//
// Flags come from the URL query, comma separated. `-name` (or `!name`, or
// `name=off`) turns one off even when it is on by default.
//   ?fx=fog            turn fog on
//   ?fx=-sky           turn the default sunset sky off
// Polish effects must check their flag (fxOn) and do nothing when it is off.

const DEFAULTS = { sky: true, fog: true, clouds: false, glow: false };
const KNOWN = Object.keys(DEFAULTS);

function parseFlags() {
  const out = Object.create(null);
  for (const name of KNOWN) out[name] = DEFAULTS[name];
  if (typeof window === 'undefined' || !window.location) return out;
  try {
    const params = new URLSearchParams(window.location.search);
    for (const raw of params.getAll('fx')) {
      for (let token of String(raw).split(',')) {
        token = token.trim().toLowerCase();
        let on = true;
        if (token.startsWith('-') || token.startsWith('!')) {
          on = false;
          token = token.slice(1);
        } else if (token.includes('=')) {
          const [name, value] = token.split('=');
          token = name;
          on = !/^(0|off|false|no)$/.test(value.trim());
        }
        if (KNOWN.includes(token)) out[token] = on;
      }
    }
  } catch {
    // a malformed query string just means no flags
  }
  return out;
}

export const FX = parseFlags();

/** True when the named polish effect was requested with ?fx=... */
export function fxOn(name) {
  return !!(FX && FX[name]);
}

if (typeof window !== 'undefined') {
  window.__fx = FX;
  if (!Array.isArray(window.__glErrors)) window.__glErrors = [];
}
