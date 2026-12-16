// Issuru · simulateur — profil du vrai drone : choix dans la flotte, OSD par-dessus l'image, mode essai.
//
//   drones/<id>.json ──► appliquer() ──► R (rates, gaz, angle, caméra) ──► vol
//                              │
//                              └─► R.profil.base (« avant »)
//   réglages changés (« après ») ──► differences() ──► texte CLI (téléchargé, jamais envoyé au drone)
import { courbeGaz, limiteGaz, reglagesCli, differences, texteProposition, profilDepuisDiff } from '../outils/lib/profil-drone.mjs';

const DEG = Math.PI / 180;
const clone = (o) => JSON.parse(JSON.stringify(o));
const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// Libellés des réglages comparés (valeur CLI → texte lisible)
const x10 = (v) => `${v * 10}°/s`;
const exp = (v) => (v / 100).toFixed(2);
const NOMS = {
  rates_type: ['Type de rates', String],
  roll_rc_rate: ['Centre roulis', x10], roll_srate: ['Max roulis', x10], roll_expo: ['Expo roulis', exp],
  pitch_rc_rate: ['Centre tangage', x10], pitch_srate: ['Max tangage', x10], pitch_expo: ['Expo tangage', exp],
  yaw_rc_rate: ['Centre lacet', x10], yaw_srate: ['Max lacet', x10], yaw_expo: ['Expo lacet', exp],
  thr_mid: ['Gaz : milieu', (v) => (v / 100).toFixed(2)], thr_expo: ['Gaz : expo', (v) => (v / 100).toFixed(2)],
  throttle_limit_type: ['Limite gaz', String], throttle_limit_percent: ['Limite gaz %', (v) => `${v} %`],
  angle_limit: ['Limite ANGLE', (v) => `${v}°`], level_angle_limit: ['Limite ANGLE', (v) => `${v}°`],
  small_angle: ['Armement penché', (v) => `${v}°`], fpv_mix_degrees: ['FPV angle mix', (v) => `${v}°`],
};

export function brancherProfil({ R, sauver, etat, entrees, majCurseurs, $ }) {
  // ---------- état du vol vu par l'OSD ----------
  const s = { maison: null, distance: 0, mah: 0, courant: 0, arme: false, totalArme: 0, dernierArme: 0, allume: 0, prec: null, vy: 0 };

  /** Gaz moteur après la courbe du drone (thr_mid / thr_expo / limite). */
  function gazMoteur(x) {
    const g = R.gaz || {};
    return limiteGaz(courbeGaz(x, g.mid ?? 50, g.expo ?? 0), g.limiteType, g.limitePct ?? 100);
  }

  function maj(dt) {
    s.allume += dt;
    if (etat.arme && !s.arme) { s.maison = etat.pos.clone(); s.dernierArme = 0; s.distance = 0; s.prec = etat.pos.clone(); }
    s.arme = etat.arme;
    if (!dt) return;
    const g = gazMoteur(entrees.gaz);
    s.courant = etat.arme ? 1.2 + 58 * Math.pow(g, 1.6) : 0.3;
    s.mah += (s.courant * 1000 * dt) / 3600;
    s.vy = etat.vel.y;
    if (etat.arme) {
      s.totalArme += dt; s.dernierArme += dt;
      if (s.prec) { s.distance += etat.pos.distanceTo(s.prec); s.prec.copy(etat.pos); }
    }
  }

  // ---------- OSD du drone (grille Betaflight, ex. 53 × 20 pour la O3) ----------
  const couche = $('osdDrone');
  let elements = [];
  function construireOsd() {
    couche.innerHTML = '';
    elements = [];
    const osd = R.profil?.osd;
    if (!osd) return;
    for (const e of osd.elements) {
      if (!e.visible) continue;
      const span = document.createElement('span');
      span.dataset.cle = e.cle;
      couche.appendChild(span);
      elements.push({ ...e, span });
    }
    placerOsd();
  }
  function placerOsd() {
    const osd = R.profil?.osd;
    if (!osd) return;
    // image de la O3 = 16:9, centrée dans la fenêtre
    let w = innerWidth, h = innerWidth * 9 / 16;
    if (h > innerHeight) { h = innerHeight; w = h * 16 / 9; }
    const cw = w / osd.colonnes, ch = h / osd.lignes;
    const fs = Math.min(ch * 0.78, cw / 0.62);
    Object.assign(couche.style, { left: `${(innerWidth - w) / 2}px`, top: `${(innerHeight - h) / 2}px`, width: `${w}px`, height: `${h}px`, fontSize: `${fs}px`, letterSpacing: `${Math.max(0, cw - fs * 0.6)}px` });
    for (const e of elements) { e.span.style.left = `${e.x * cw}px`; e.span.style.top = `${e.y * ch + (ch - fs) / 2}px`; }
  }
  addEventListener('resize', placerOsd);

  function cellules() { return R.profil?.cellules || 4; }
  function chrono(c) {
    const src = c?.source ?? 0;
    if (src === 1) return `ARM ${fmtT(s.totalArme)}`;
    if (src === 2) return `ARM ${fmtT(s.dernierArme)}`;
    return `ON ${fmtT(s.allume)}`;
  }
  function texte(cle) {
    const n = cellules();
    const vCell = Math.max(3.3, 4.2 - 0.7 * Math.min(1, s.mah / 1300) - 0.006 * s.courant);
    const kmh = Math.round(etat.vel.length() * 3.6);
    const alt = s.maison ? etat.pos.y - s.maison.y : 0;
    const dMaison = s.maison ? Math.hypot(etat.pos.x - s.maison.x, etat.pos.z - s.maison.z) : 0;
    switch (cle) {
      case 'crosshairs': return '-+-';
      case 'throttle': return `THR ${Math.round(gazMoteur(entrees.gaz) * 100)}`;
      case 'vbat': return `${(vCell * n).toFixed(1)}V`;
      case 'avg_cell_voltage': return `${vCell.toFixed(2)}V`;
      case 'current': return `${s.courant.toFixed(1)}A`;
      case 'mah_drawn': return `${Math.round(s.mah)}MAH`;
      case 'power': return `${Math.round(s.courant * vCell * n)}W`;
      case 'gps_speed': return `${kmh}KM/H`;
      case 'altitude': return `${alt.toFixed(1)}M`;
      case 'home_dist': return `${Math.round(dMaison)}M`;
      case 'flight_dist': return `${Math.round(s.distance)}M`;
      case 'home_dir': return '↑';
      case 'tim_1': return chrono(R.profil.osd.chrono1);
      case 'tim_2': return chrono(R.profil.osd.chrono2);
      case 'disarmed': return etat.arme ? '' : 'DISARMED';
      case 'craft_name': case 'display_name': return (R.profil.nomCourt || '').toUpperCase();
      case 'numerical_vario': return `${s.vy >= 0 ? '+' : ''}${s.vy.toFixed(1)}`;
      case 'warnings':
        if (etat.crash) return 'CRASH';
        if (!etat.arme && entrees.gaz > 0.05) return 'THROTTLE';
        if (etat.arme && vCell < 3.5) return 'LAND NOW';
        return '';
      // radio et GPS : pas simulés → valeurs fixes (affichées plus pâles)
      case 'link_quality': return '9:100';
      case 'rssi_dbm': return '-48DBM';
      case 'rssi': return '99';
      case 'link_tx_power': return '250MW';
      case 'gps_sats': return 'SAT 10';
      case 'gps_lat': case 'gps_lon': return '---';
      default: return cle.toUpperCase();
    }
  }
  const FIXES = new Set(['link_quality', 'rssi_dbm', 'rssi', 'link_tx_power', 'gps_sats', 'gps_lat', 'gps_lon']);
  function osd() {
    const actif = !!(R.profil?.osd && R.osdDrone);
    document.body.classList.toggle('osd-drone', actif);
    if (!actif) return;
    for (const e of elements) {
      const t = texte(e.cle);
      if (e.span.textContent !== t) e.span.textContent = t;
      e.span.className = FIXES.has(e.cle) ? 'fixe' : SIMULES.has(e.cle) ? '' : 'inconnu';
      if (e.cle === 'home_dir' && s.maison) {
        const cap = Math.atan2(-(s.maison.x - etat.pos.x), -(s.maison.z - etat.pos.z)); // angle vers la maison (avant = −Z)
        const lacet = Math.atan2(2 * (etat.q.w * etat.q.y + etat.q.x * etat.q.z), 1 - 2 * (etat.q.y ** 2 + etat.q.x ** 2));
        e.span.style.display = 'inline-block';
        e.span.style.transform = `rotate(${(lacet - cap) / DEG}deg)`;
      }
    }
  }
  const SIMULES = new Set(['crosshairs', 'throttle', 'vbat', 'avg_cell_voltage', 'current', 'mah_drawn', 'power', 'gps_speed', 'altitude', 'home_dist', 'flight_dist', 'home_dir', 'tim_1', 'tim_2', 'disarmed', 'craft_name', 'display_name', 'numerical_vario', 'warnings']);

  // ---------- appliquer un profil ----------
  /** fiche = sortie de profilDepuisDiff (+ id, nomFlotte, source). */
  function appliquer(fiche) {
    const base = {
      rates: { type: fiche.rates.type, roll: { ...fiche.rates.roll }, pitch: { ...fiche.rates.pitch }, yaw: { ...fiche.rates.yaw } },
      gaz: { ...fiche.gaz },
      angle: { ...fiche.angle },
      camera: { fpvMix: fiche.camera.fpvMix, inclinaison: fiche.camera.inclinaison ?? R.tilt },
    };
    R.profil = {
      id: fiche.id, nom: fiche.nomFlotte || fiche.id, nomCourt: fiche.nom || fiche.nomFlotte || '',
      carte: fiche.carte, firmware: fiche.firmware || (fiche.versionNum ? fiche.versionNum.join('.') : ''),
      source: fiche.source || null, rateprofil: fiche.rateprofil ?? 0, pidprofil: fiche.pidprofil ?? 0,
      osd: fiche.osd, defauts: fiche.defauts || [], base,
    };
    revenir();
    construireOsd();
  }
  /** Remet les réglages du simulateur sur ceux du drone (« avant »). */
  function revenir() {
    const b = R.profil?.base;
    if (!b) return;
    R.rates = clone(b.rates);
    R.gaz = clone(b.gaz);
    R.angleLimite = b.angle.limite;
    R.smallAngle = b.angle.smallAngle;
    R.tilt = b.camera.inclinaison;
    sauver(); majCurseurs(); majEssai();
  }
  function libre() { R.profil = null; sauver(); construireOsd(); majEssai(); majInfo(); }

  // ---------- mode essai : avant / après ----------
  const essai = () => ({
    rates: R.rates, gaz: R.gaz,
    angle: { limite: R.angleLimite, smallAngle: R.smallAngle, cleLimite: R.profil.base.angle.cleLimite },
    camera: { fpvMix: R.profil.base.camera.fpvMix, inclinaison: R.tilt },
  });
  function lesDifferences() {
    if (!R.profil) return { cli: [], camera: null };
    const cli = differences(reglagesCli(R.profil.base), reglagesCli(essai()));
    const ti = R.profil.base.camera.inclinaison;
    return { cli, camera: ti !== R.tilt ? { avant: ti, apres: R.tilt } : null };
  }
  function majEssai() {
    const liste = $('essaiListe');
    if (!R.profil) { liste.innerHTML = '<p class="petit">Choisis d’abord un drone : ses réglages deviennent la référence « avant ».</p>'; $('essaiCli').disabled = true; return; }
    $('essaiCli').disabled = false;
    const { cli, camera } = lesDifferences();
    const ligne = (nom, a, b) => `<div class="diff"><span>${nom}</span><s>${a}</s><b>${b}</b></div>`;
    let html = cli.map((d) => { const [nom, f] = NOMS[d.cle] || [d.cle, String]; return ligne(nom, d.avant === undefined ? 'défaut' : f(d.avant), f(d.apres)); }).join('');
    if (camera) html += ligne('Caméra (vis)', `${camera.avant}°`, `${camera.apres}°`);
    liste.innerHTML = html || '<p class="petit">Aucun changement : tu voles avec les réglages du drone.</p>';
  }
  function proposition() {
    const { cli, camera } = lesDifferences();
    const notes = [];
    if (camera) notes.push(`Camera : incliner de ${camera.avant} a ${camera.apres} degres (vis sur le cadre, pas de commande CLI).`);
    if (R.profil.source?.exemple) notes.push('ATTENTION : reglages de depart = exemple invente, pas le vrai drone.');
    else if (R.profil.source && R.profil.source.complet === false) notes.push('Reglages de depart lus dans un diff all incomplet (bilan) : verifier les valeurs "avant".');
    const d = new Date();
    const date = `${d.toISOString().slice(0, 10)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return texteProposition(cli, { drone: R.profil.nom, date, rateprofil: R.profil.rateprofil, pidprofil: R.profil.pidprofil, notes });
  }
  $('essaiRevenir').onclick = () => { if (R.profil) revenir(); };
  $('essaiCli').onclick = () => {
    const t = proposition();
    $('essaiTexte').value = t; $('essaiTexte').hidden = false; $('essaiActions').hidden = false;
  };
  $('essaiTelecharger').onclick = () => {
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    const nom = `proposition-${R.profil.id}-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}.txt`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([$('essaiTexte').value], { type: 'text/plain' }));
    a.download = nom; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('essaiCopier').onclick = async () => {
    try { await navigator.clipboard.writeText($('essaiTexte').value); $('essaiCopier').textContent = 'Copié'; }
    catch { $('essaiTexte').select(); }
    setTimeout(() => { $('essaiCopier').textContent = 'Copier'; }, 1500);
  };

  // ---------- flotte ----------
  function majInfo() {
    const p = R.profil, el = $('droneInfo');
    if (!p) { el.textContent = 'Réglages libres du simulateur.'; return; }
    const src = p.source?.type === 'diff' ? 'diff all' : p.source?.type === 'bilan' ? `bilan du ${(p.source.date || '').slice(0, 10)}${p.source.complet ? '' : ' (diff incomplet)'}` : p.source?.type === 'exemple' ? '<b class="orange">exemple inventé</b>' : 'diff collé';
    const max = ['roll', 'pitch', 'yaw'].map((a) => p.base.rates[a].srate * (p.base.rates.type === 'ACTUAL' ? 10 : 1));
    el.innerHTML = `${p.carte || ''} · ${p.firmware || ''}<br>Source : ${src}<br>Rates ${p.base.rates.type} · max ${max.join(' / ')}°/s · OSD ${p.osd.colonnes}×${p.osd.lignes}`;
  }
  async function chargerFlotte() {
    const sel = $('droneChoix');
    let index = { drones: [] };
    try { index = await (await fetch('drones/index.json', { cache: 'no-store' })).json(); } catch { /* pas encore généré */ }
    sel.innerHTML = '<option value="">Aucun (réglages libres)</option>' + index.drones.map((d) => `<option value="${d.id}">${d.nom} · ${d.carte || ''}</option>`).join('');
    if (R.profil?.id === 'colle') sel.insertAdjacentHTML('beforeend', '<option value="colle">Diff collé</option>');
    sel.value = R.profil?.id ?? '';
    if (!index.drones.length) $('droneInfo').textContent = 'Aucun drone : lancer node D:/Issuru/outils/profils-sim.mjs';
    sel.onchange = async () => {
      if (!sel.value) return libre();
      if (sel.value === 'colle') return;
      try {
        const fiche = await (await fetch(`drones/${sel.value}.json`, { cache: 'no-store' })).json();
        appliquer(fiche); majInfo();
      } catch (e) { $('droneInfo').textContent = `Lecture impossible : ${e.message}`; }
    };
    majInfo();
  }
  /** Diff collé à la main dans le panneau. */
  function chargerTexte(t) {
    const fiche = profilDepuisDiff(t);
    appliquer({ ...fiche, id: 'colle', nomFlotte: fiche.nom || 'Diff collé', source: { type: 'colle' } });
    chargerFlotte();
    return fiche;
  }

  $('osdDroneOn').checked = R.osdDrone !== false;
  $('osdDroneOn').onchange = (e) => { R.osdDrone = e.target.checked; sauver(); };
  construireOsd();
  chargerFlotte();
  majEssai();

  return {
    gazMoteur, maj, osd, majEssai, chargerTexte, appliquer, revenir, proposition,
    ratesBase: () => R.profil?.base.rates || null,
    etatOsd: s,
  };
}
