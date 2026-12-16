// Essai voix pour le SIMULATEUR seulement (rien d'installé, rien de modifié dans le sim).
// Mode d'emploi : ouvrir http://127.0.0.1:8777/simulateur/ dans Chrome ou Edge,
// F12 → Console → coller tout ce fichier → autoriser le micro.
// Il envoie des touches du clavier au sim, comme si Luca appuyait dessus.
(() => {
  const touche = (k) => { for (const t of ['keydown', 'keyup']) dispatchEvent(new KeyboardEvent(t, { key: k })); };
  const COMMANDES = [
    [/recommenc|repart|reset/, () => touche('r'), 'recommence'],
    [/vue|cam[ée]ra|fpv/, () => touche('v'), 'change la vue'],
    [/mode|angle|horizon/, () => touche('h'), 'angle / acro'],
    [/monde|carte|terrain/, () => touche('m'), 'monde suivant'],
  ];
  const INTERDIT = /arm|moteur|coupe|stop|gaz/; // reste sur la manette, même dans le sim
  const parle = (t) => speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(t), { lang: 'fr-FR' }));
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return console.warn('Pas de reconnaissance vocale dans ce navigateur (essayer Chrome ou Edge).');
  const r = new SR();
  r.lang = 'fr-FR'; r.continuous = true; r.interimResults = false;
  r.onresult = (e) => {
    const t = e.results[e.results.length - 1][0].transcript.toLowerCase().trim();
    const t0 = performance.now();
    if (INTERDIT.test(t)) { console.log('🚫', t); return parle('Ça, c’est sur la manette.'); }
    const c = COMMANDES.find(([re]) => re.test(t));
    if (!c) return console.log('❓', t);
    c[1](); parle(c[2]);
    console.log('✅', t, '→', c[2], Math.round(performance.now() - t0) + ' ms après la reconnaissance');
  };
  r.onend = () => r.start(); // relance si coupé
  r.start();
  console.log('🎙️ écoute : "recommence", "change la vue", "mode angle", "monde suivant". "arme" est refusé.');
})();
