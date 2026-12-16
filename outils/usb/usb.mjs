// Station Issuru — couche 1 (transport USB). Node seulement, Windows.
// Trouve la carte de vol branchée en USB et ouvre le pont PowerShell `pont-serie.ps1`.
// Le transport rendu a la forme commune à toute la station (vrai drone, faux drone, plus tard Web Serial) :
//   { nom, ecrire(octets), surDonnees(fn) → désabonner, surFin(fn), fermer() }
import { execFile, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PONT = join(dirname(fileURLToPath(import.meta.url)), 'pont-serie.ps1');
const PS = 'powershell.exe';
const PS_ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass'];

// VID:PID d'après le Configurator Betaflight (station/references/betaflight-protocole.md §6).
const CARTES = { '0483:5740': 'STM32', '2E3C:5740': 'AT32', '314B:5740': 'APM32', '28E9:018A': 'GD32', '3997:5740': 'X32', '396A:1000': 'UM32' };
const DFU = { '0483:DF11': 'STM32', '2E3C:DF11': 'AT32', '314B:0106': 'APM32', '28E9:0189': 'GD32' };
const PONTS = { '0403:6001': 'FTDI', '10C4:EA60': 'CP210x', '1A86:7523': 'CH340', '067B:2303': 'PL2303' };
const VID_DJI = '2CA3'; // O3, lunettes, manette DJI : jamais ouverts par la station

/** Appareils USB utiles : [{ nom, port, vidpid, genre: 'carte'|'dfu'|'pont'|'dji', famille }] */
export function listerUsb() {
  const script = 'try{[Console]::OutputEncoding=[Text.Encoding]::UTF8}catch{};'
    + "@(Get-CimInstance Win32_PnPEntity | Where-Object { $_.PNPDeviceID -like 'USB*VID_*' } | "
    + 'ForEach-Object { [pscustomobject]@{ n = [string]$_.Name; id = [string]$_.PNPDeviceID } }) | ConvertTo-Json -Compress';
  return new Promise((ok, ko) => {
    execFile(PS, [...PS_ARGS, '-Command', script], { windowsHide: true, timeout: 30000, maxBuffer: 1 << 20 }, (err, sortie) => {
      if (err) return ko(new Error(`Liste des appareils USB impossible : ${err.message}`));
      let brut;
      try { brut = JSON.parse(sortie.trim() || '[]'); } catch { return ko(new Error('Liste des appareils USB illisible.')); }
      if (!Array.isArray(brut)) brut = [brut];
      const vus = new Map();
      for (const { n, id } of brut) {
        const m = /VID_([0-9A-F]{4})&PID_([0-9A-F]{4})/i.exec(id || '');
        if (!m) continue;
        const vidpid = `${m[1]}:${m[2]}`.toUpperCase();
        const genre = CARTES[vidpid] ? 'carte' : DFU[vidpid] ? 'dfu' : PONTS[vidpid] ? 'pont' : vidpid.startsWith(VID_DJI) ? 'dji' : null;
        if (!genre) continue;
        const port = (/\((COM\d+)\)/i.exec(n || '') || [])[1]?.toUpperCase() || null;
        const cle = port || vidpid; // un appareil a souvent plusieurs entrées : une seule ligne par port
        if (!vus.has(cle)) vus.set(cle, { nom: n, port, vidpid, genre, famille: CARTES[vidpid] || DFU[vidpid] || PONTS[vidpid] || 'DJI' });
      }
      ok([...vus.values()]);
    });
  });
}

/**
 * Choisit le port de la carte de vol → { port, appareil, douteux } ou lance une erreur claire.
 * Règles (relecture du 01/12) : DJI et DFU ne sont JAMAIS ouverts, même avec --port ;
 * un adaptateur série (FTDI, CH340…) seulement si Luca le demande (--port COMx --adaptateur).
 */
export function choisirPort(appareils, portDemande, { adaptateur = false } = {}) {
  if (portDemande) {
    const port = String(portDemande).trim().toUpperCase();
    if (!/^COM\d{1,3}$/.test(port)) throw new Error(`« ${portDemande} » n'est pas un port COM (exemple : --port COM5).`);
    const appareil = appareils.find((a) => a.port === port) || null;
    if (!appareil) throw new Error(`${port} n'est pas reconnu comme une carte de vol (voir --liste).`);
    if (appareil.genre === 'dji') throw new Error(`${port} est un appareil DJI (O3, lunettes, manette) : la station ne l'ouvre jamais.`);
    if (appareil.genre === 'dfu') throw new Error(`${port} est une carte en mode DFU (mise à jour du firmware) : débranche-la et rebranche-la sans appuyer sur BOOT.`);
    if (appareil.genre === 'pont' && !adaptateur) throw new Error(`${port} est un adaptateur série (${appareil.famille}) : ajoute --adaptateur si c'est bien la carte de vol.`);
    return { port, appareil, douteux: appareil.genre === 'pont' };
  }
  const cartes = appareils.filter((a) => a.genre === 'carte' && a.port);
  if (cartes.length === 1) return { port: cartes[0].port, appareil: cartes[0], douteux: false };
  if (cartes.length > 1) throw new Error(`Plusieurs cartes de vol branchées (${cartes.map((c) => c.port).join(', ')}) : choisis avec --port COMx.`);
  if (appareils.some((a) => a.genre === 'dfu')) throw new Error('La carte est en mode DFU (mise à jour du firmware). Débranche-la et rebranche-la sans appuyer sur le bouton BOOT.');
  const ponts = appareils.filter((a) => a.genre === 'pont' && a.port);
  if (ponts.length) throw new Error(`Pas de carte de vol en USB direct, mais un adaptateur série (${ponts.map((p) => `${p.port} ${p.famille}`).join(', ')}). `
    + "Pas d'ouverture automatique : si c'est bien la carte de vol, relance avec --port COMx --adaptateur.");
  const dji = appareils.some((a) => a.genre === 'dji');
  throw new Error('Aucune carte de vol trouvée en USB. '
    + (dji ? "Un appareil DJI est branché : ce n'est pas la carte de vol. Branche le câble sur la prise USB de la carte de vol."
      : 'Câble bien branché sur la carte de vol ? Câble « données » (pas seulement charge) ?'));
}

/**
 * Ouvre le pont série sur `port` → transport.
 * `dtr` : lever DTR/RTS (utile pour une carte en USB direct). JAMAIS sur un adaptateur série :
 * sur certaines cartes, DTR/RTS pilotent RESET ou BOOT0 (redémarrage ou bootloader à l'ouverture).
 */
export function ouvrirPont(port, { vitesse = 115200, delai = 15000, dtr = false } = {}) {
  return new Promise((ok, ko) => {
    const args = [...PS_ARGS, '-File', PONT, '-Port', port, '-Vitesse', String(vitesse)];
    if (dtr) args.push('-Dtr');
    const enfant = spawn(PS, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const abonnes = new Set();
    const fins = new Set();
    let pret = false;
    let fini = false;
    let journal = '';
    const minuteur = setTimeout(() => { if (!pret) { enfant.kill(); ko(new Error(`Le pont série ne démarre pas (${port}).`)); } }, delai);

    const transport = {
      nom: port,
      ecrire(octets) { if (!fini) enfant.stdin.write(Buffer.from(octets)); },
      surDonnees(f) { abonnes.add(f); return () => abonnes.delete(f); },
      surFin(f) { fins.add(f); return () => fins.delete(f); },
      fermer() {
        if (fini) return Promise.resolve();
        return new Promise((res) => {
          const t = setTimeout(() => { enfant.kill(); res(); }, 2000);
          enfant.once('close', () => { clearTimeout(t); res(); });
          enfant.stdin.end();
        });
      },
    };

    enfant.stdin.on('error', () => {}); // écrire après la fin du pont ne doit pas planter Node
    enfant.stdout.on('data', (b) => { for (const f of abonnes) f(b); });
    enfant.stderr.setEncoding('utf8');
    enfant.stderr.on('data', (t) => {
      journal += t;
      if (!pret && /^PRET\s*$/m.test(journal)) { pret = true; clearTimeout(minuteur); ok(transport); }
    });
    enfant.on('error', (e) => { clearTimeout(minuteur); if (!pret) ko(new Error(`PowerShell introuvable : ${e.message}`)); });
    enfant.on('close', (code) => { // 'close' (et pas 'exit') : stderr est lu jusqu'au bout
      fini = true;
      clearTimeout(minuteur);
      const err = /^ERREUR (.*)$/m.exec(journal);
      if (!pret) return ko(new Error(expliquerErreur(err ? err[1] : journal.trim() || `code ${code}`, port)));
      for (const f of fins) f(err ? err[1] : null);
    });
  });
}

function expliquerErreur(texte, port) {
  if (/refus|denied|acc[eè]s/i.test(texte)) return `Le port ${port} est déjà utilisé par un autre programme : ferme Betaflight (onglet Chrome compris) et DJI Assistant, puis relance.`;
  if (/does not exist|n'existe pas|introuvable|not found|cannot find/i.test(texte)) return `Le port ${port} n'existe pas (carte débranchée ?).`;
  return `Pont série (${port}) : ${texte}`;
}
