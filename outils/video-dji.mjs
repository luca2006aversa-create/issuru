// Lecture partielle des fichiers DJI (vidéos MP4, photos JPG) : modèle, durée, date.
// Jamais le fichier en entier. GPS : seulement gpsPhoto(), pour le carnet local (accord de Luca 02/12/2026).
// Utilisé par vols-index.mjs (carnet) et ranger-vols.mjs (rangement par modèle).
import { openSync, readSync, closeSync, statSync, readFileSync, existsSync } from 'node:fs';

// Code caméra DJI → modèle. FC9470 : confirmé « Neo 2 » par Luca (01/12/2026).
export const MODELES = {
  FC9470: { nom: 'DJI Neo 2', groupe: 'neo-2' },
  FC7303: { nom: 'DJI Mini 2', groupe: 'mini-2' },
};
export const modeleParGroupe = (g) => Object.values(MODELES).find((m) => m.groupe === g);

function lirePartie(fd, taille, pos, n) {
  const b = Buffer.alloc(Math.max(0, Math.min(n, taille - pos)));
  readSync(fd, b, 0, b.length, pos);
  return b;
}

// Code caméra « FCxxxx » : DJI l'écrit au début ou à la fin du MP4, au début du JPG.
function codeCamera(fd, taille, photo) {
  const s = photo
    ? lirePartie(fd, taille, 0, 65536).toString('latin1')
    : lirePartie(fd, taille, 0, 2e6).toString('latin1') + lirePartie(fd, taille, Math.max(0, taille - 6e6), 6e6).toString('latin1');
  const m = s.match(/DJI (FC\d{4})/) || s.match(/\b(FC\d{4})\b/);
  return m ? m[1] : null;
}

// Durée + date de création depuis l'atome mvhd (en-tête MP4).
function enTeteMp4(fd, taille) {
  let pos = 0;
  while (pos + 8 <= taille) {
    const h = lirePartie(fd, taille, pos, 16);
    let t = h.readUInt32BE(0); const type = h.toString('latin1', 4, 8);
    if (t === 1) t = Number(h.readBigUInt64BE(8)); else if (t === 0) t = taille - pos;
    if (t < 8) return null;
    if (type === 'moov') {
      const b = lirePartie(fd, taille, pos, Math.min(t, 1 << 16));
      const i = b.indexOf('mvhd', 0, 'latin1');
      if (i < 0) return null;
      const v = b[i + 4]; const o = i + 8;
      const [cree, echelle, duree] = v === 1
        ? [Number(b.readBigUInt64BE(o)), b.readUInt32BE(o + 16), Number(b.readBigUInt64BE(o + 20))]
        : [b.readUInt32BE(o), b.readUInt32BE(o + 8), b.readUInt32BE(o + 12)];
      const date = cree > 2082844800 ? new Date((cree - 2082844800) * 1000).toISOString().slice(0, 19).replace('T', ' ') : null;
      return { duree_s: echelle ? Math.round(duree / echelle) : null, date };
    }
    pos += t;
  }
  return null;
}

// Date de prise de vue d'une photo (EXIF « AAAA:MM:JJ hh:mm:ss »).
function datePhoto(fd, taille) {
  const m = lirePartie(fd, taille, 0, 65536).toString('latin1').match(/(\d{4}):(\d{2}):(\d{2}) (\d{2}:\d{2}:\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}` : null;
}

// Position d'une photo (EXIF GPS) → { lat, lon } ou null. Usage LOCAL seulement (carnet, globe — accord de Luca 02/12/2026).
export function gpsPhoto(f) {
  const fd = openSync(f, 'r');
  try {
    const b = lirePartie(fd, statSync(f).size, 0, 131072);
    const e = b.indexOf('Exif\0\0', 0, 'latin1');
    if (e < 0) return null;
    const t = e + 6; const le = b.toString('latin1', t, t + 2) === 'II';
    const u16 = (o) => (le ? b.readUInt16LE(t + o) : b.readUInt16BE(t + o));
    const u32 = (o) => (le ? b.readUInt32LE(t + o) : b.readUInt32BE(t + o));
    const tag = (ifd, id) => { const n = u16(ifd); for (let i = 0; i < n; i++) { const o = ifd + 2 + i * 12; if (u16(o) === id) return o; } return -1; };
    const ifd0 = u32(4); const pg = tag(ifd0, 0x8825);
    if (pg < 0) return null;
    const gps = u32(pg + 8);
    const deg = (id) => { const o = tag(gps, id); if (o < 0) return null; const p = u32(o + 8); const r = (k) => u32(p + k * 8) / (u32(p + k * 8 + 4) || 1); return r(0) + r(1) / 60 + r(2) / 3600; };
    const ref = (id) => { const o = tag(gps, id); return o < 0 ? '' : String.fromCharCode(b[t + o + 8]); };
    let lat = deg(2), lon = deg(4);
    if (lat == null || lon == null || (Math.abs(lat) < 1e-4 && Math.abs(lon) < 1e-4)) return null;
    if (ref(1) === 'S') lat = -lat; if (ref(3) === 'W') lon = -lon;
    return { lat: +lat.toFixed(6), lon: +lon.toFixed(6) };
  } catch { return null; } finally { closeSync(fd); }
}

// { code, duree_s?, date? } — rien d'autre.
export function sonder(f) {
  const photo = /\.(jpe?g|dng)$/i.test(f);
  const fd = openSync(f, 'r');
  try {
    const taille = statSync(f).size;
    const code = codeCamera(fd, taille, photo);
    return photo ? { code, date: datePhoto(fd, taille) } : { code, ...(enTeteMp4(fd, taille) || {}) };
  } finally { closeSync(fd); }
}

// DJI_AAAAMMJJhhmmss_NNNN_D.MP4 ou dji_fly_AAAAMMJJ_hhmmss → « 2026-09-11 04:24:52 »
export function dateNom(nom) {
  const m = nom.match(/DJI_(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/i) || nom.match(/dji_fly_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/i);
  return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}` : null;
}

// Lieu de la sortie : ancien dossier « image\drone\<lieu> » du vieux PC (journal log_renommage.csv).
export function lieuxVieuxPc(csv = 'D:/pc vieux/log_renommage.csv') {
  const out = {};
  if (!existsSync(csv)) return out;
  for (const l of readFileSync(csv, 'utf8').split(/\r?\n/).slice(1)) {
    const c = l.split('","').map((s) => s.replace(/^"|"$/g, ''));
    if (c.length < 2) continue;
    const a = c[0].split('\\'); const nouveau = c[1].split('\\').pop();
    const i = a.findIndex((p) => p.toLowerCase() === 'drone');
    if (i < 0) continue;
    const lieu = i + 2 < a.length ? a[i + 1] : (a[i - 1] && a[i - 1] !== 'image' ? a[i - 1] : null);
    if (lieu) out[nouveau] = lieu;
  }
  return out;
}
