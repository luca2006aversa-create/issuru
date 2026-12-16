// Station Issuru — onglets de réglages précis : Rates, PID, Moteurs et filtres, OSD, Tous les réglages.
// Tout est LU dans le « diff all » du bilan (jamais écrit dans le drone). L'éditeur d'OSD produit seulement
// des commandes à copier. Une valeur absente du diff = valeur par défaut de Betaflight (affichée « défaut »).
import { lireDiff } from '/outils/lib/betaflight.mjs';
import { courbe as courbeRates } from '/outils/lib/rates.mjs';
import { profilDepuisDiff, courbeGaz, limiteGaz, coderPosOsd, SOURCES_CHRONO } from '/outils/lib/profil-drone.mjs';

// Valeurs par défaut de Betaflight 4.5 (PID). Données de mémoire du firmware : à confirmer sur le drone (marquées « défaut supposé »).
const PID_DEFAUT_45 = {
  roll: { p: 45, i: 80, d: 30, f: 120, d_min: 23 },
  pitch: { p: 47, i: 84, d: 34, f: 125, d_min: 25 },
  yaw: { p: 45, i: 80, d: 0, f: 120, d_min: 0 },
};
const AXES = [['roll', 'Roulis'], ['pitch', 'Tangage'], ['yaw', 'Lacet']];

export function creer({ esc, nb, ico, carte, borne }) {
  const diffDe = (j) => { try { return j.cli?.diff ? lireDiff(j.cli.diff) : null; } catch { return null; } };
  const profilDe = (j) => { try { return j.cli?.diff ? profilDepuisDiff(j.cli.diff, { colonnes: j.osd?.colonnes, lignes: j.osd?.lignes }) : null; } catch { return null; } };
  const vide = (mot) => `<div class="a-carte creuse"><p class="a-discret">${esc(mot)}</p></div>`;
  const SANS_DIFF = 'Réglages (CLI) non lus dans ce bilan.';
  const pastilleDefaut = (oui) => (oui ? '<span class="defaut">défaut</span>' : '');

  // ---------- graphique en lignes (axes, quadrillage, plusieurs courbes) ----------
  function graphe({ courbes, maxY, pasY, unite, libelleX = ['0', '50 %', '100 %'], diagonale = false, titreY = '' }) {
    const W = 340, H = 230, gauche = 38, bas = 26, haut = 10, droite = 8;
    const px = (x) => gauche + x * (W - gauche - droite);
    const py = (y) => H - bas - (y / maxY) * (H - bas - haut);
    let grille = '';
    for (let v = 0; v <= maxY + 0.001; v += pasY) {
      grille += `<line class="grille" x1="${gauche}" x2="${W - droite}" y1="${py(v)}" y2="${py(v)}"/><text class="axe" x="${gauche - 5}" y="${py(v) + 3}" text-anchor="end">${nb(v, 0)}</text>`;
    }
    for (let i = 0; i < libelleX.length; i++) {
      const x = i / (libelleX.length - 1);
      grille += `<line class="grille" x1="${px(x)}" x2="${px(x)}" y1="${haut}" y2="${H - bas}"/><text class="axe" x="${px(x)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === libelleX.length - 1 ? 'end' : 'middle'}">${libelleX[i]}</text>`;
    }
    const traits = courbes.map((c) => `<path class="trace ${c.classe}" d="${c.pts.map(([x, y], i) => `${i ? 'L' : 'M'}${px(x).toFixed(1)} ${py(y).toFixed(1)}`).join(' ')}"/>`).join('');
    const ref = diagonale ? `<line class="reference" x1="${px(0)}" y1="${py(0)}" x2="${px(1)}" y2="${py(maxY)}"/>` : '';
    return `<svg class="graphe" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(titreY)}">${grille}${ref}${traits}</svg>
      <div class="legende">${courbes.map((c) => `<span class="leg ${c.classe}"><i></i>${esc(c.nom)}${c.valeur != null ? ` <b>${esc(c.valeur)}</b>` : ''}</span>`).join('')}<span class="a-discret petit">${esc(unite)}</span></div>`;
  }

  // ---------- Rates ----------
  function htmlRates(j) {
    const p = profilDe(j);
    if (!p) return vide(SANS_DIFF);
    const def = new Set(p.defauts);
    const courbes = AXES.map(([k, nom], i) => ({
      nom, classe: `c${i}`, valeur: `${nb(p.rates.max[k], 0)} °/s`,
      pts: courbeRates(p.rates.type, p.rates[k], 41),
    }));
    const maxY = Math.max(400, Math.ceil(Math.max(...Object.values(p.rates.max)) / 200) * 200);
    const jauges = AXES.map(([k, nom]) => `<div class="jauge"><span>${nom}</span><div class="jauge-barre"><i style="--v:${borne(p.rates.max[k] / maxY * 100)}"></i></div><b>${nb(p.rates.max[k], 0)} °/s</b>
      <small class="a-discret">1 tour en ${nb(360 / Math.max(1, p.rates.max[k]), 2)} s</small></div>`).join('');
    const lignes = AXES.map(([k, nom]) => {
      const a = p.rates[k];
      const d = (cle) => pastilleDefaut(def.has(`${k}_${cle}`));
      return `<tr><th>${nom}</th><td>${nb(a.rc, 0)}${d('rc_rate')}</td><td>${nb(a.srate, 0)}${d('srate')}</td><td>${nb(a.expo, 0)}${d('expo')}</td><td>${nb(p.rates.max[k], 0)} °/s</td><td>${nb(courbeRates(p.rates.type, a, 3)[1][1], 0)} °/s</td></tr>`;
    }).join('');
    const gaz = [{ nom: 'Gaz envoyé', classe: 'c1', valeur: null, pts: Array.from({ length: 41 }, (_, i) => { const x = i / 40; return [x, limiteGaz(courbeGaz(x, p.gaz.mid, p.gaz.expo), p.gaz.limiteType, p.gaz.limitePct) * 100]; }) }];
    return `<div class="a-grille deux">
      ${carte('gyro', `Courbes de rotation · profil ${p.rateprofil} · type ${p.rates.type}`, graphe({ courbes, maxY, pasY: maxY / 4, unite: 'vitesse de rotation selon la position du manche (0 = centre, 100 % = bout de course)', titreY: 'Rates' }))}
      <div class="a-pile">
        ${carte('gyro', 'Vitesse maximale', `<div class="jauges">${jauges}</div>`)}
        ${carte('reglages', 'Valeurs lues', `<div class="tableau"><table class="ports"><thead><tr><th></th><th>rc rate</th><th>super rate</th><th>expo</th><th>maxi</th><th>mi-course</th></tr></thead><tbody>${lignes}</tbody></table></div>
          <span class="a-discret petit">« défaut » = absent du diff, donc valeur d'usine de Betaflight.</span>`)}
      </div></div>
      <div class="a-grille deux">
        ${carte('gaz', `Courbe des gaz · milieu ${nb(p.gaz.mid, 0)} % · expo ${nb(p.gaz.expo, 0)} %`, graphe({ courbes: gaz, maxY: 100, pasY: 25, unite: 'poussée demandée (%) selon la position du manche des gaz', diagonale: true, titreY: 'Gaz' }))}
        ${carte('horizon', 'Mode ANGLE', `<dl class="fiche"><dt>Inclinaison maxi</dt><dd>${nb(p.angle.limite, 0)}°${pastilleDefaut(def.has(p.angle.cleLimite))}</dd>
          <dt>Armement si penché de moins de</dt><dd>${nb(p.angle.smallAngle, 0)}°${pastilleDefaut(def.has('small_angle'))}</dd>
          <dt>Limite de gaz</dt><dd>${esc(p.gaz.limiteType)}${p.gaz.limiteType === 'OFF' ? '' : ` à ${nb(p.gaz.limitePct, 0)} %`}</dd></dl>`)}
      </div>`;
  }

  // ---------- PID ----------
  function htmlPid(j) {
    const r = diffDe(j);
    if (!r) return vide(SANS_DIFF);
    const pp = r.profils?.[r.profilActif] || {};
    const v = (j.carte?.version || '').match(/^4\.5/) ? PID_DEFAUT_45 : null;
    const lettres = [['p', 'P', 250], ['i', 'I', 250], ['d', 'D', 100], ['f', 'F (feedforward)', 500]];
    const cartes = AXES.map(([ax, nom]) => {
      const rows = lettres.map(([l, mot, maxi]) => {
        const brut = pp[`${l}_${ax}`];
        const dflt = v?.[ax]?.[l];
        const val = brut !== undefined ? Number(brut) : dflt;
        const estDef = brut === undefined;
        return `<div class="canal"><span>${mot}</span><div class="canal-barre"><i style="--v:${val == null ? 0 : borne(val / maxi * 100)}"></i></div><b>${val == null ? '—' : nb(val, 0)}</b>
          <span class="defaut-col">${estDef ? (v ? '<span class="defaut">défaut supposé</span>' : '<span class="defaut">défaut inconnu</span>') : ''}</span></div>`;
      }).join('');
      const dm = pp[`d_min_${ax}`] ?? v?.[ax]?.d_min;
      return carte('reglages', nom, `<div class="canaux pid">${rows}</div><span class="a-discret petit">D mini (stabilité au repos) : ${dm == null ? '—' : nb(Number(dm), 0)}</span>`);
    }).join('');
    const gen = [
      ['tpa_rate', 'TPA : atténuation à plein gaz (%)', 65], ['tpa_breakpoint', 'TPA : début (µs)', 1350],
      ['anti_gravity_gain', 'Anti-gravité (gain)', 80], ['iterm_relax', 'Iterm relax', 'RP'], ['iterm_relax_cutoff', 'Iterm relax : coupure', 15],
      ['feedforward_averaging', 'Feedforward : moyenne', 'OFF'], ['feedforward_smooth_factor', 'Feedforward : lissage', 25], ['feedforward_jitter_factor', 'Feedforward : anti-saccade', 7],
      ['dyn_idle_min_rpm', 'Ralenti dynamique (tr/min ÷ 100)', 0],
    ];
    const lignes = gen.map(([k, mot, d]) => `<dt>${esc(mot)}</dt><dd>${pp[k] !== undefined ? esc(pp[k]) : `${esc(d)} <span class="defaut">défaut supposé</span>`}</dd>`).join('');
    return `<div class="a-bandeau info">${ico('info')} Profil PID <b>${r.profilActif}</b> · ${v ? 'les valeurs absentes du diff sont les défauts de Betaflight 4.5 (de mémoire, à confirmer dans le CLI avec <code>get p_roll</code>)' : 'version ≠ 4.5 : les valeurs absentes du diff ne sont pas affichées'}.</div>
      <div class="a-grille trois">${cartes}</div>
      ${carte('reglages', 'Réglages généraux du profil', `<dl class="fiche large">${lignes}</dl>`)}`;
  }

  // ---------- Moteurs et filtres ----------
  const MOTEUR = [
    ['motor_pwm_protocol', 'Protocole moteurs', 'DSHOT600', 'Langage entre la carte de vol et les variateurs.'],
    ['dshot_bidir', 'DShot bidirectionnel', 'OFF', 'Les variateurs renvoient leur vitesse : nécessaire au filtre RPM.'],
    ['motor_poles', 'Pôles des moteurs', '14', 'Gravé sur la cloche (14 pour la plupart des 5").'],
    ['dshot_idle_value', 'Ralenti (centièmes de %)', '550', '550 = 5,5 % de poussée au ralenti.'],
    ['motor_output_limit', 'Limite de sortie (%)', '100', 'Poussée maximale permise.'],
    ['dyn_idle_min_rpm', 'Ralenti dynamique', '0', 'Garde les hélices au-dessus de ce régime (×100 tr/min) ; 0 = coupé.'],
  ];
  const FILTRES = [
    ['gyro_lpf1_static_hz', 'Gyro : passe-bas 1 (Hz)', '0', '0 = coupé (le filtre RPM fait le travail).'],
    ['gyro_lpf1_dyn_min_hz', 'Gyro : passe-bas 1 dynamique mini (Hz)', '0', ''],
    ['gyro_lpf2_static_hz', 'Gyro : passe-bas 2 (Hz)', '500', ''],
    ['dterm_lpf1_dyn_min_hz', 'D : passe-bas 1 mini (Hz)', '75', ''],
    ['dterm_lpf1_dyn_max_hz', 'D : passe-bas 1 maxi (Hz)', '150', ''],
    ['dterm_lpf2_static_hz', 'D : passe-bas 2 (Hz)', '150', ''],
    ['dyn_notch_count', 'Notch dynamique : nombre', '3', ''],
    ['dyn_notch_q', 'Notch dynamique : Q', '300', 'Plus haut = plus étroit.'],
    ['dyn_notch_min_hz', 'Notch dynamique : mini (Hz)', '100', ''],
    ['dyn_notch_max_hz', 'Notch dynamique : maxi (Hz)', '600', ''],
    ['rpm_filter_harmonics', 'Filtre RPM : harmoniques', '3', '0 = filtre RPM coupé.'],
    ['rpm_filter_min_hz', 'Filtre RPM : mini (Hz)', '100', ''],
  ];
  function htmlMoteurs(j) {
    const r = diffDe(j);
    if (!r) return vide(SANS_DIFF);
    const m = { ...r.set, ...(r.profils?.[r.profilActif] || {}) };
    const ligne = ([k, mot, d, aide]) => {
      const brut = m[k];
      return `<tr title="${esc(k)}"><th>${esc(mot)}</th><td class="valeur">${brut !== undefined ? esc(brut) : `${esc(d)}${pastilleDefaut(true)}`}</td><td class="a-discret">${esc(aide)}</td></tr>`;
    };
    const tab = (liste) => `<div class="tableau"><table class="ports reglages"><tbody>${liste.map(ligne).join('')}</tbody></table></div>`;
    const cycle = j.statut?.cycleUs;
    const denom = Number(m.pid_process_denom ?? 1);
    const bidir = String(m.dshot_bidir ?? 'OFF').toUpperCase() === 'ON';
    const harm = Number(m.rpm_filter_harmonics ?? 3);
    const alertes = [];
    if (!bidir && harm > 0) alertes.push('Le filtre RPM est actif mais DShot bidirectionnel est coupé : il ne reçoit rien.');
    if (bidir && harm === 0) alertes.push('DShot bidirectionnel allumé mais filtre RPM coupé (harmoniques = 0) : les variateurs renvoient des données inutilisées.');
    const freq = cycle ? 1e6 / cycle : null;
    return `${alertes.map((a) => `<div class="a-bandeau">${ico('alerte')} ${esc(a)}</div>`).join('')}
      <div class="a-grille deux">
        ${carte('horloge', 'Cadence de la boucle', `<div class="grosse">${freq ? nb(freq / 1000, 1) : '—'}<small> kHz gyro</small></div>
          <dl class="fiche"><dt>Boucle gyro</dt><dd>${cycle ? `${cycle} µs` : '—'}</dd><dt>Boucle PID</dt><dd>${freq ? `${nb(freq / denom / 1000, 1)} kHz` : '—'} <span class="a-discret">(÷ ${denom})</span></dd>
          <dt>Charge CPU</dt><dd>${j.statut?.chargeCpu != null ? `${j.statut.chargeCpu} %` : '—'}</dd><dt>Température</dt><dd>${j.statut?.tempCpu != null ? `${j.statut.tempCpu} °C` : '—'}</dd></dl>`)}
        ${carte('moteur', 'Moteurs', tab(MOTEUR))}
      </div>
      ${carte('gyro', 'Filtres', tab(FILTRES))}
      <span class="a-discret petit">Les valeurs « défaut » sont celles d'usine de Betaflight 4.5 (de mémoire, à confirmer). Une clé d'un autre profil n'apparaît pas ici.</span>`;
  }

  // ---------- OSD : aperçu des Goggles + éditeur de positions (produit des commandes, n'écrit rien) ----------
  const COURTS = { vbat: '25.2V', avg_cell_voltage: '4.20V', current: '12A', mah_drawn: '640', throttle: 'T 45', crosshairs: '+', link_quality: 'LQ 100',
    link_tx_power: '100mW', rssi_dbm: '-60dBm', gps_speed: '38km/h', gps_sats: 'S 9', home_dir: '→', home_dist: '120m', flight_dist: '240m', altitude: '35m',
    warnings: 'ALERTES', tim_1: '02:10', tim_2: '03:05', flymode: 'ACRO', craft_name: 'DRONE', rssi_value: 'R 99', stat_battery: '' };
  function htmlOsd(j) {
    const p = profilDe(j);
    if (!p) return vide(SANS_DIFF);
    const { colonnes, lignes, elements } = p.osd;
    const vis = elements.filter((e) => e.visible);
    const masques = elements.filter((e) => !e.visible);
    const chips = vis.map((e) => {
      const txt = COURTS[e.cle] ?? e.nom;
      return `<div class="osd-el" data-cle="${esc(e.cle)}" data-x="${e.x}" data-y="${e.y}" data-profils="${e.brut ? (e.brut >> 11) & 7 : 1}" data-variante="${e.variante ?? 0}" style="--x:${e.x};--y:${e.y}" title="${esc(e.nom)}">${esc(txt)}</div>`;
    }).join('');
    const liste = vis.map((e) => `<li data-cle="${esc(e.cle)}"><span>${esc(e.nom)}</span><small class="a-discret">${esc(e.cle)}</small><b data-coord>${e.x} , ${e.y}</b></li>`).join('');
    const chrono = (c) => `${SOURCES_CHRONO[c.source] ?? c.source}`;
    return `<div class="osd" data-cols="${colonnes}" data-rows="${lignes}">
      <div class="a-grille osd-grille">
        ${carte('lunettes', `Aperçu des Goggles · grille ${colonnes} × ${lignes} · profil OSD ${p.osd.profil}`, `
          <div class="osd-ecran" style="--cols:${colonnes};--rows:${lignes}"><div class="osd-quadrillage"></div>${chips}</div>
          <span class="a-discret petit">Glisse un élément pour le déplacer (case par case). Valeurs d'exemple : l'aperçu ne montre pas ta vraie vidéo.</span>`)}
        <div class="a-pile">
          ${carte('reglages', 'Éléments visibles', `<ul class="osd-liste">${liste}</ul>
            <span class="a-discret petit">${masques.length ? `${masques.length} masqué(s) dans ce profil : ${esc(masques.map((e) => e.nom).join(', '))}.` : 'Aucun élément masqué dans le diff.'} Les éléments absents du diff gardent leur place d'usine.</span>`)}
          ${carte('lancer', 'Commandes à coller dans le CLI', `<pre class="osd-cli" id="osd-cli"># aucun changement</pre>
            <div class="a-rangee"><button class="a-bouton principal" id="osd-copier" type="button" disabled>${ico('presse')} Copier</button><button class="a-bouton" id="osd-annuler" type="button" disabled>Annuler</button></div>
            <span class="a-discret petit">La station n'écrit jamais dans le drone : colle ces lignes dans le CLI de Betaflight, puis tape <code>save</code>.</span>`)}
          ${carte('horloge', 'Chronomètres', `<dl class="fiche"><dt>Chrono 1</dt><dd>${esc(chrono(p.osd.chrono1))}</dd><dt>Chrono 2</dt><dd>${esc(chrono(p.osd.chrono2))}</dd></dl>`)}
        </div></div></div>`;
  }

  /** Branche le glisser-déposer de l'OSD (après l'affichage de la page). */
  function lierOsd(racine) {
    const osd = racine.querySelector('.osd');
    if (!osd) return;
    const cols = Number(osd.dataset.cols), rows = Number(osd.dataset.rows);
    const ecran = osd.querySelector('.osd-ecran');
    const sortie = osd.querySelector('#osd-cli');
    const bCopier = osd.querySelector('#osd-copier');
    const bAnnuler = osd.querySelector('#osd-annuler');
    const origine = new Map();
    for (const el of osd.querySelectorAll('.osd-el')) origine.set(el.dataset.cle, { x: Number(el.dataset.x), y: Number(el.dataset.y) });
    const lignesCli = () => {
      const out = [];
      for (const el of osd.querySelectorAll('.osd-el')) {
        const o = origine.get(el.dataset.cle);
        const x = Number(el.dataset.x), y = Number(el.dataset.y);
        if (x === o.x && y === o.y) continue;
        out.push(`set osd_${el.dataset.cle}_pos = ${coderPosOsd({ x, y, profils: Number(el.dataset.profils) || 1, variante: Number(el.dataset.variante) || 0 })}`);
      }
      return out;
    };
    const maj = () => {
      const l = lignesCli();
      sortie.textContent = l.length ? `${l.join('\n')}` : '# aucun changement';
      bCopier.disabled = bAnnuler.disabled = !l.length;
      for (const el of osd.querySelectorAll('.osd-el')) osd.querySelector(`li[data-cle="${el.dataset.cle}"] [data-coord]`).textContent = `${el.dataset.x} , ${el.dataset.y}`;
    };
    const placer = (el, x, y) => { el.dataset.x = x; el.dataset.y = y; el.style.setProperty('--x', x); el.style.setProperty('--y', y); };
    let pris = null;
    ecran.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('.osd-el');
      if (!el) return;
      pris = el; el.setPointerCapture(e.pointerId); el.classList.add('pris'); e.preventDefault();
    });
    ecran.addEventListener('pointermove', (e) => {
      if (!pris) return;
      const r = ecran.getBoundingClientRect();
      const x = Math.max(0, Math.min(cols - 1, Math.floor((e.clientX - r.left) / r.width * cols)));
      const y = Math.max(0, Math.min(rows - 1, Math.floor((e.clientY - r.top) / r.height * rows)));
      placer(pris, x, y); maj();
    });
    const lacher = () => { if (pris) pris.classList.remove('pris'); pris = null; };
    ecran.addEventListener('pointerup', lacher);
    ecran.addEventListener('pointercancel', lacher);
    bAnnuler.addEventListener('click', () => { for (const el of osd.querySelectorAll('.osd-el')) { const o = origine.get(el.dataset.cle); placer(el, o.x, o.y); } maj(); });
    bCopier.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(`${lignesCli().join('\n')}\n`); bCopier.textContent = 'Copié'; } catch { bCopier.textContent = 'Copie refusée'; }
      setTimeout(() => { bCopier.innerHTML = `${ico('presse')} Copier`; }, 1600);
    });
    maj();
  }

  // ---------- Tous les réglages (recherche) ----------
  function htmlTout(j) {
    const r = diffDe(j);
    if (!r) return vide(SANS_DIFF);
    const rows = [];
    for (const [k, v] of Object.entries(r.set)) rows.push(['général', k, v]);
    for (const [n, o] of Object.entries(r.profils)) for (const [k, v] of Object.entries(o)) rows.push([`profil PID ${n}`, k, v]);
    for (const [n, o] of Object.entries(r.rateprofils)) for (const [k, v] of Object.entries(o)) rows.push([`profil rates ${n}`, k, v]);
    if (!rows.length) return vide('Aucun réglage dans le diff.');
    const groupes = [...new Set(rows.map((x) => x[0]))];
    return `<div class="a-carte tout">
      <div class="a-rangee recherche"><input type="search" id="filtre" placeholder="Chercher un réglage (ex. gps, osd, filter, failsafe)" autocomplete="off">
        <select id="groupe"><option value="">Tous les groupes</option>${groupes.map((g) => `<option>${esc(g)}</option>`).join('')}</select><span class="a-discret petit" id="compte"></span></div>
      <div class="tableau"><table class="ports reglages" id="tout"><thead><tr><th>Groupe</th><th>Clé</th><th>Valeur</th></tr></thead>
        <tbody>${rows.map(([g, k, v]) => `<tr data-g="${esc(g)}"><td class="a-discret">${esc(g)}</td><th>${esc(k)}</th><td class="valeur">${esc(v)}</td></tr>`).join('')}</tbody></table></div>
      <span class="a-discret petit">Ce sont les écarts avec les valeurs d'usine : tout ce qui n'est pas ici est resté par défaut. ${rows.length} réglages.</span></div>`;
  }
  function lierTout(racine) {
    const f = racine.querySelector('#filtre');
    if (!f) return;
    const g = racine.querySelector('#groupe');
    const lignes = [...racine.querySelectorAll('#tout tbody tr')];
    const compte = racine.querySelector('#compte');
    const filtrer = () => {
      const q = f.value.trim().toLowerCase();
      let n = 0;
      for (const tr of lignes) {
        const ok = (!g.value || tr.dataset.g === g.value) && (!q || tr.textContent.toLowerCase().includes(q));
        tr.hidden = !ok; if (ok) n++;
      }
      compte.textContent = `${n} affichés`;
    };
    f.addEventListener('input', filtrer); g.addEventListener('change', filtrer); filtrer();
  }

  return { htmlRates, htmlPid, htmlMoteurs, htmlOsd, htmlTout, lier: (racine) => { lierOsd(racine); lierTout(racine); } };
}
