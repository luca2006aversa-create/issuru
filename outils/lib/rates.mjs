// Rates Betaflight — module partagé (outils node + simulateur navigateur).
// Unités = celles de la config Betaflight (CLI) :
//   ACTUAL     : rc_rate 7 = 70 °/s au centre · srate 67 = 670 °/s max · expo 54 = 0,54
//   BETAFLIGHT : rc_rate 100 = 1,00 · srate 70 = 0,70 · expo 0..100
// rc = position du manche de -1 à +1.

/** Rates « Actual » (formule de Betaflight 4.x, applyActualRates). */
export function actualRate(rc, rcRate, srate, expo) {
  const a = Math.abs(rc);
  const e = expo / 100;
  const expof = a * (Math.pow(rc, 5) * e + rc * (1 - e));
  const center = rcRate * 10;
  const stick = Math.max(0, srate * 10 - center);
  return rc * center + stick * expof;
}

/** Rates « Betaflight » classiques (applyBetaflightRates). */
export function betaflightRate(rc, rcRate, srate, expo) {
  const a = Math.abs(rc);
  let cmd = rc;
  if (expo) { const e = expo / 100; cmd = rc * a * a * a * e + rc * (1 - e); }
  let r = rcRate / 100;
  if (r > 2) r += 14.54 * (r - 2);
  let angle = 200 * r * cmd;
  if (srate) angle *= 1 / Math.min(1, Math.max(0.01, 1 - a * srate / 100));
  return angle;
}

/** Valeurs par défaut de Betaflight 4.3+ (ACTUAL). */
export const RATES_DEFAUT = {
  type: 'ACTUAL',
  roll: { rc: 7, srate: 67, expo: 0 },
  pitch: { rc: 7, srate: 67, expo: 0 },
  yaw: { rc: 7, srate: 67, expo: 0 },
};

export function rate(type, rc, ax) {
  return (String(type).toUpperCase() === 'BETAFLIGHT' ? betaflightRate : actualRate)(rc, ax.rc, ax.srate, ax.expo);
}

/** Points de la courbe (rc de 0 à 1) pour un axe. */
export function courbe(type, ax, n = 21) {
  const pts = [];
  for (let i = 0; i < n; i++) { const rc = i / (n - 1); pts.push([rc, rate(type, rc, ax)]); }
  return pts;
}

/** Lit les rates d'un objet `set` Betaflight (clés roll_rc_rate…). Valeurs manquantes = défaut. */
export function ratesDepuisSet(set = {}) {
  const num = (k, d) => (set[k] !== undefined && set[k] !== '' ? Number(set[k]) : d);
  const type = (set.rates_type || 'ACTUAL').toUpperCase();
  const def = type === 'ACTUAL' ? { rc: 7, srate: 67, expo: 0 } : { rc: 100, srate: 70, expo: 0 };
  const out = { type };
  for (const ax of ['roll', 'pitch', 'yaw']) {
    out[ax] = {
      rc: num(`${ax}_rc_rate`, def.rc),
      srate: num(`${ax}_srate`, def.srate),
      expo: num(`${ax}_expo`, def.expo),
    };
  }
  return out;
}
