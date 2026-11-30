'use strict';
/* Qui chante ? — blind test sur tes playlists.
   Aucune donnée n'est envoyée ailleurs : les playlists restent dans le navigateur (localStorage).
   Seul appel extérieur : la recherche publique du catalogue Apple (itunes.apple.com) et ses extraits audio. */
(() => {
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hasard = t => t[Math.floor(Math.random() * t.length)];
const melanger = t => { const a = t.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { toast('Mémoire pleine : impossible d\'enregistrer'); } }
};
let playlists = store.get('qc_playlists', []);
let records = store.get('qc_records', {});
let reglages = store.get('qc_reglages', { jeu: 'solo', mode: 'classique', question: 'titre', manches: 10, joueurs: ['Joueur 1', 'Joueur 2'], invites: ['', '', ''], pls: [] });
const sauver = () => { store.set('qc_playlists', playlists); store.set('qc_records', records); store.set('qc_reglages', reglages); };
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2600); }
function confettis(n = 50) {
  const c = ['#c8553d', '#8fae7e', '#e2b04a', '#e8a5a0', '#fbf5e8'];
  for (let i = 0; i < n; i++) {
    const d = document.createElement('div'); d.className = 'confetti';
    d.style.left = Math.random() * 100 + 'vw'; d.style.background = hasard(c);
    d.style.setProperty('--dx', (Math.random() * 120 - 60) + 'px'); d.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg');
    d.style.animationDuration = (1.3 + Math.random() * 1.3) + 's';
    document.body.appendChild(d); setTimeout(() => d.remove(), 3000);
  }
}

/* ---------- navigation ---------- */
let vueActuelle = 'accueil';
function montrer(v) {
  $$('section[data-vue]').forEach(s => { s.hidden = s.dataset.vue !== v; });
  vueActuelle = v; scrollTo(0, 0);
  document.body.classList.toggle('plein', v === 'duel');
  if (v === 'accueil') afficherAccueil();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-vers]'); if (b) { arreterSon(); montrer(b.dataset.vers); } });

/* ---------- catalogue Apple (recherche publique, sans compte) ---------- */
let viaJsonp = false;
function jsonp(params) {
  return new Promise((ok, ko) => {
    const cb = 'qc' + Math.random().toString(36).slice(2);
    const s = document.createElement('script');
    const fin = () => { clearTimeout(t); delete window[cb]; s.remove(); };
    const t = setTimeout(() => { fin(); ko(new Error('délai')); }, 12000);
    window[cb] = d => { fin(); ok((d && d.results) || []); };
    params.set('callback', cb);
    s.src = 'https://itunes.apple.com/search?' + params;
    s.onerror = () => { fin(); ko(new Error('réseau')); };
    document.head.appendChild(s);
  });
}
async function itunes(term, limit = 10) {
  const p = new URLSearchParams({ term, country: 'FR', media: 'music', entity: 'song', limit: String(limit) });
  if (!viaJsonp) {
    try {
      const r = await fetch('https://itunes.apple.com/search?' + p, { referrerPolicy: 'no-referrer' });
      if (r.status === 403 || r.status === 429) { const e = new Error('limite'); e.limite = true; throw e; }
      const j = await r.json(); return j.results || [];
    } catch (e) { if (e.limite) throw e; viaJsonp = true; }
  }
  return jsonp(p);
}
const versPiste = r => ({
  id: r.trackId, t: r.trackName || '', a: r.artistName || '', p: r.previewUrl || '',
  img: (r.artworkUrl100 || '').replace('100x100bb', '300x300bb'), y: (r.releaseDate || '').slice(0, 4)
});
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\b(feat|ft)\b.*$/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const sur = u => /^https:\/\/[a-z0-9.-]+\.(apple|mzstatic)\.com\//i.test(u) ? u : '';

async function trouver(ligne) {
  const terme = ligne.raw || `${ligne.t} ${ligne.a}`.trim();
  const res = (await itunes(terme.slice(0, 120), 6)).filter(r => r.previewUrl);
  if (!res.length) return null;
  if (ligne.a) {
    const na = norm(ligne.a), nt = norm(ligne.t);
    const meilleur = res.find(r => norm(r.artistName).includes(na.split(' ')[0]) && norm(r.trackName).includes(nt.split(' ')[0]))
      || res.find(r => norm(r.artistName).includes(na.split(' ')[0]));
    if (meilleur) return versPiste(meilleur);
  }
  return versPiste(res[0]);
}

/* ---------- lecture des fichiers exportés par Musique ---------- */
async function lireFichier(f) {
  if (f.size > 5e6) throw new Error('Fichier trop gros');
  const buf = await f.arrayBuffer(), b = new Uint8Array(buf);
  let txt;
  if (b[0] === 0xFF && b[1] === 0xFE) txt = new TextDecoder('utf-16le').decode(buf);
  else if (b[0] === 0xFE && b[1] === 0xFF) txt = new TextDecoder('utf-16be').decode(buf);
  else txt = new TextDecoder('utf-8').decode(buf);
  return analyser(txt);
}
function analyser(txt) {
  txt = txt.replace(/^﻿/, '');
  if (/<plist/i.test(txt)) return analyserPlist(txt);
  const lignes = txt.split(/\r\n|\r|\n/).map(l => l.trim()).filter(Boolean);
  if (!lignes.length) return [];
  if (lignes[0].includes('\t')) {
    const tete = lignes[0].split('\t').map(x => x.trim().toLowerCase());
    const iN = tete.findIndex(x => ['name', 'nom', 'titre', 'title'].includes(x));
    const iA = tete.findIndex(x => ['artist', 'artiste'].includes(x));
    if (iN >= 0) return lignes.slice(1).map(l => { const c = l.split('\t'); return { t: (c[iN] || '').trim(), a: iA >= 0 ? (c[iA] || '').trim() : '' }; }).filter(x => x.t);
  }
  if (/[,;]/.test(lignes[0])) {
    const sep = (lignes[0].match(/;/g) || []).length > (lignes[0].match(/,/g) || []).length ? ';' : ',';
    const tete = champsCsv(lignes[0], sep).map(x => x.trim().toLowerCase());
    const iN = [/^(track|song)\s*(name|title)?$/, /^(title|titre|name|nom)$/, /track|title|titre|song/].map(r => tete.findIndex(x => r.test(x) && !/playlist|album/.test(x))).find(i => i >= 0);
    const iA = tete.findIndex(x => /artist/.test(x));
    if (iN >= 0 && iA >= 0) return lignes.slice(1).map(l => { const c = champsCsv(l, sep); return { t: (c[iN] || '').trim(), a: (c[iA] || '').split(/[;,]\s*/)[0].trim() }; }).filter(x => x.t);
  }
  if (/^#EXTM3U/i.test(lignes[0])) return lignes.filter(l => /^#EXTINF/i.test(l)).map(l => ({ raw: l.replace(/^#EXTINF:[^,]*,/i, '').trim() })).filter(x => x.raw);
  return lignes.filter(l => !l.startsWith('#')).map(l => {
    const m = l.split(/\s+[-–—]\s+/);
    return m.length >= 2 ? { t: m[0].trim(), a: m.slice(1).join(' ').trim() } : { raw: l };
  });
}
function champsCsv(l, sep) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < l.length; i++) {
    const ch = l[i];
    if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === sep) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur); return out;
}
function analyserPlist(txt) {
  const doc = new DOMParser().parseFromString(txt, 'application/xml'), out = [];
  doc.querySelectorAll('dict').forEach(d => {
    const k = [...d.children]; let t = '', a = '';
    for (let i = 0; i < k.length - 1; i++) {
      if (k[i].tagName !== 'key' || k[i + 1].tagName !== 'string') continue;
      if (k[i].textContent === 'Name') t = k[i + 1].textContent;
      if (k[i].textContent === 'Artist') a = k[i + 1].textContent;
    }
    if (t && a) out.push({ t, a });
  });
  return out;
}

/* ---------- accueil ---------- */
function mosaique(pl) {
  const imgs = pl.pistes.filter(p => sur(p.img)).slice(0, 4);
  if (!imgs.length) return '<div class="mosaique" style="display:grid;place-items:center;font-size:26px">♪</div>';
  if (imgs.length < 4) return `<div class="mosaique" style="grid-template-columns:1fr"><img src="${esc(sur(imgs[0].img))}" alt=""></div>`;
  return '<div class="mosaique">' + imgs.map(p => `<img src="${esc(sur(p.img))}" alt="">`).join('') + '</div>';
}
function afficherAccueil() {
  const m = store.get('qc_mariage', null);
  $('#surTitre').textContent = m ? 'La kermesse de' : 'Le blind test';
  $('#titreAccueil').textContent = m ? m.prenoms : 'Qui chante\u00a0?';
  $('#sousTitre').textContent = m ? 'Qui chante ? · le grand blind test' : 'de tes playlists';
  $('#dateMariage').textContent = m && m.date ? m.date : ''; $('#dateMariage').hidden = !(m && m.date);
  $('#listePl').innerHTML = playlists.length ? playlists.map(pl => `
    <button class="pl" data-pl="${esc(pl.id)}">${mosaique(pl)}<span><span class="nom">${esc(pl.nom)}</span><span class="nb">${pl.pistes.length} morceau${pl.pistes.length > 1 ? 'x' : ''}</span></span></button>`).join('')
    : '<div class="vide">Aucune playlist pour l\'instant.<br>Crée ta première avec <b>＋ Nouvelle</b> 🎶</div>';
}
$('#listePl').onclick = e => { const b = e.target.closest('[data-pl]'); if (b) ouvrirEdition(b.dataset.pl); };
$('#btNouvelle').onclick = () => { $('#nomPl').value = ''; $('#zoneColler').hidden = true; $('#zoneApple').hidden = true; $('#errNouvelle').textContent = ''; montrer('nouvelle'); };
$('#btAide').onclick = () => montrer('aide');
$('#btMariage').onclick = () => { const m = store.get('qc_mariage', {}) || {}; $('#mPrenoms').value = m.prenoms || ''; $('#mDate').value = m.date || ''; montrer('mariage'); };
$('#btMariageOk').onclick = () => {
  const prenoms = $('#mPrenoms').value.trim().slice(0, 40);
  if (!prenoms) { toast('Indique les prénoms des mariés'); return; }
  store.set('qc_mariage', { prenoms, date: $('#mDate').value.trim().slice(0, 50) }); confettis(70); montrer('accueil');
};
$('#btMariageOff').onclick = () => { try { localStorage.removeItem('qc_mariage'); } catch (e) {} montrer('accueil'); };

/* ---------- décor : guirlande d'ampoules + fanions ---------- */
(function deco() {
  const W = 400, cols = ['#c8553d', '#8fae7e', '#e2b04a', '#e8a5a0'];
  const q = (y0, creux, x) => { const t = x / W; return (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * (y0 + creux) + t * t * y0; };
  let svg = `<svg viewBox="0 0 ${W} 74" preserveAspectRatio="xMidYMin meet">`;
  svg += `<path d="M0 6 Q${W / 2} 46 ${W} 6" fill="none" stroke="#11201a" stroke-width="1.6"/>`;
  for (let i = 1; i < 12; i++) { const x = i * W / 12, y = q(6, 20, x); svg += `<g class="ampoule"><circle cx="${x}" cy="${y + 8}" r="9" fill="#ffd98a" opacity=".22"/><rect x="${x - 2.5}" y="${y}" width="5" height="4" fill="#3a3a3a"/><ellipse cx="${x}" cy="${y + 9}" rx="4.2" ry="5.5" fill="#ffe7b0"/></g>`; }
  svg += `<path d="M0 30 Q${W / 2} 62 ${W} 30" fill="none" stroke="#d9c49c" stroke-width="1.2"/>`;
  for (let i = 0; i < 16; i++) { const x = 8 + i * (W - 16) / 15, y = q(30, 16, x); svg += `<path d="M${x - 9} ${y} L${x + 9} ${y} L${x} ${y + 17} Z" fill="${cols[i % 4]}"/>`; }
  $('#deco').innerHTML = svg + '</svg>';
})();
$('#btJouer').onclick = () => { if (!playlists.some(p => p.pistes.length)) { toast('Crée d\'abord une playlist 🙂'); montrer('nouvelle'); return; } ouvrirReglages(); };

/* ---------- nouvelle playlist ---------- */
const nouvelId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function nomSaisi(defaut) { return ($('#nomPl').value.trim() || defaut).slice(0, 60); }
$('#btFichier').onclick = () => $('#fichier').click();
/* --- playlists Apple Music publiques (lues par GitHub, voir outils/playlist_apple.py) --- */
const LIEN_ROBOT = 'https://github.com/tomhamelin14-lang/blindtest/actions/workflows/importer-playlist.yml';
const ID_OK = /^pl\.[A-Za-z0-9.\-]+$/;
async function chargerApple() {
  const z = $('#plApple');
  try {
    const r = await fetch('playlists/index.json?' + Date.now(), { cache: 'no-store' });
    const liste = (await r.json()).filter(p => ID_OK.test(p.id));
    z.innerHTML = liste.length ? '<ul class="pistes">' + liste.map(p => `<li><span class="txt"><span class="t">${esc(p.nom)}</span><span class="a">${Number(p.nb) || 0} morceaux · ${esc(p.date || '')}</span></span><button class="petit" data-apple="${esc(p.id)}">Importer</button></li>`).join('') + '</ul>'
      : '<p class="doux">Aucune pour l\'instant.</p>';
  } catch (e) { z.innerHTML = '<p class="doux">Impossible de charger la liste.</p>'; }
}
$('#btApple').onclick = () => { $('#zoneApple').hidden = false; $('#zoneColler').hidden = true; chargerApple(); $('#zoneApple').scrollIntoView({ behavior: 'smooth' }); };
$('#btActualiser').onclick = chargerApple;
$('#btPreparer').onclick = async () => {
  const l = $('#lienApple').value.trim();
  if (!/^https:\/\/music\.apple\.com\/[a-z]{2}\/playlist\/[^\s]*pl\.[A-Za-z0-9.\-]+/.test(l)) { $('#errNouvelle').textContent = 'Ce lien ne ressemble pas à une playlist Apple Music.'; return; }
  $('#errNouvelle').textContent = '';
  try { await navigator.clipboard.writeText(l); toast('Lien copié : colle-le dans GitHub'); } catch (e) {}
  window.open(LIEN_ROBOT, '_blank', 'noopener');
};
$('#plApple').onclick = async e => {
  const b = e.target.closest('[data-apple]'); if (!b || !ID_OK.test(b.dataset.apple)) return;
  try {
    const d = await (await fetch('playlists/' + b.dataset.apple + '.json', { cache: 'no-store' })).json();
    const lignes = (d.titres || []).filter(x => x && typeof x.t === 'string').map(x => ({ t: String(x.t).slice(0, 200), a: String(x.a || '').slice(0, 200) }));
    if (!lignes.length) { toast('Playlist vide'); return; }
    importer(lignes, nomSaisi(String(d.nom || 'Apple Music')));
  } catch (err) { toast('Impossible de charger cette playlist'); }
};
$('#fichier').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const lignes = await lireFichier(f);
    if (!lignes.length) { $('#errNouvelle').textContent = 'Je n\'ai trouvé aucune chanson dans ce fichier. Exporte-le au format « Texte Unicode ».'; return; }
    importer(lignes, nomSaisi(f.name.replace(/\.[^.]+$/, '')));
  } catch (err) { $('#errNouvelle').textContent = 'Impossible de lire ce fichier.'; }
};
$('#btColler').onclick = () => { $('#zoneApple').hidden = true; $('#zoneColler').hidden = false; $('#texteColler').focus(); };
$('#btImporterTexte').onclick = () => {
  const lignes = analyser($('#texteColler').value);
  if (!lignes.length) { $('#errNouvelle').textContent = 'Colle au moins une chanson, une par ligne.'; return; }
  importer(lignes, nomSaisi('Ma playlist'));
};
$('#btChercher').onclick = () => {
  const pl = { id: nouvelId(), nom: nomSaisi('Ma playlist'), pistes: [] };
  playlists.push(pl); sauver(); ouvrirEdition(pl.id); setTimeout(() => $('#rech').focus(), 100);
};

let importEnCours = false;
async function importer(lignes, nom) {
  if (importEnCours) return;
  importEnCours = true;
  if (lignes.length > 150) { lignes = melanger(lignes).slice(0, 150); toast('Grande playlist : 150 titres piochés au hasard'); }
  const pl = { id: nouvelId(), nom, pistes: [] };
  playlists.push(pl); sauver();
  montrer('import');
  $('#impTitre').textContent = 'Import de « ' + nom + ' »';
  $('#impManquants').innerHTML = ''; $('#btImpFin').hidden = true;
  const vus = new Set(); let manquants = 0;
  for (let i = 0; i < lignes.length; i++) {
    $('#impJauge').style.width = Math.round(i / lignes.length * 100) + '%';
    $('#impCompte').textContent = `${i} / ${lignes.length} · ${pl.pistes.length} trouvés · encore ~${Math.ceil((lignes.length - i) * 2.8 / 60)} min`;
    let res = null;
    for (let essai = 0; essai < 3; essai++) {
      try { res = await trouver(lignes[i]); break; }
      catch (e) { $('#impInfo').textContent = 'Apple me demande de ralentir, je reprends dans quelques secondes…'; await pause(e.limite ? 30000 : 4000); }
    }
    $('#impInfo').textContent = 'Je cherche chaque morceau dans le catalogue Apple. Ça prend quelques secondes par titre.';
    if (res && !vus.has(res.id)) { vus.add(res.id); pl.pistes.push(res); sauver(); }
    else if (!res) {
      manquants++;
      const li = document.createElement('li');
      li.textContent = lignes[i].raw || `${lignes[i].t} - ${lignes[i].a}`;
      $('#impManquants').appendChild(li);
    }
    await pause(viaJsonp ? 3100 : 2600);
  }
  $('#impJauge').style.width = '100%';
  $('#impCompte').textContent = `${pl.pistes.length} morceaux trouvés sur ${lignes.length}` + (manquants ? ` · ${manquants} introuvable${manquants > 1 ? 's' : ''} :` : ' 🎉');
  $('#btImpFin').hidden = false;
  $('#btImpFin').onclick = () => ouvrirEdition(pl.id);
  importEnCours = false;
}

/* ---------- édition d'une playlist ---------- */
let plEdition = null, resultatsRech = [];
function ouvrirEdition(id) {
  plEdition = playlists.find(p => p.id === id); if (!plEdition) return;
  $('#rech').value = ''; $('#resultats').innerHTML = '';
  afficherEdition(); montrer('edition');
}
function lignePiste(p, bouton) {
  return `<li><img src="${esc(sur(p.img))}" alt="" loading="lazy"><span class="txt"><span class="t">${esc(p.t)}</span><span class="a">${esc(p.a)}${p.y ? ' · ' + esc(p.y) : ''}</span></span>
    <button class="rond" data-ecoute="${esc(p.id)}" aria-label="Écouter">▶</button>${bouton}</li>`;
}
function afficherEdition() {
  $('#edTitre').textContent = plEdition.nom;
  $('#edCompte').textContent = plEdition.pistes.length + ' morceau' + (plEdition.pistes.length > 1 ? 'x' : '');
  $('#edPistes').innerHTML = plEdition.pistes.map(p => lignePiste(p, `<button class="rond" data-retirer="${esc(p.id)}" aria-label="Retirer">✕</button>`)).join('');
}
function afficherResultats() {
  const ids = new Set(plEdition.pistes.map(p => String(p.id)));
  $('#resultats').innerHTML = resultatsRech.map(p => lignePiste(p, ids.has(String(p.id))
    ? `<button class="rond ok" aria-label="Déjà ajouté">✓</button>` : `<button class="rond" data-ajout="${esc(p.id)}" aria-label="Ajouter">＋</button>`)).join('');
}
let tRech = 0, numRech = 0;
$('#rech').oninput = () => {
  clearTimeout(tRech);
  const q = $('#rech').value.trim();
  if (q.length < 2) { resultatsRech = []; $('#resultats').innerHTML = ''; return; }
  tRech = setTimeout(async () => {
    const n = ++numRech;
    try {
      const r = (await itunes(q, 12)).filter(x => x.previewUrl).map(versPiste);
      if (n !== numRech) return;
      resultatsRech = r; afficherResultats();
      if (!r.length) $('#resultats').innerHTML = '<li class="doux">Aucun résultat.</li>';
    } catch (e) { toast('Recherche impossible, vérifie ta connexion'); }
  }, 500);
};
function pisteParId(id) { return resultatsRech.find(p => String(p.id) === id) || plEdition.pistes.find(p => String(p.id) === id); }
$('section[data-vue="edition"]').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.ajout) { const p = pisteParId(b.dataset.ajout); if (p) { plEdition.pistes.unshift(p); sauver(); afficherResultats(); afficherEdition(); toast('Ajouté : ' + p.t); } }
  if (b.dataset.retirer) { plEdition.pistes = plEdition.pistes.filter(p => String(p.id) !== b.dataset.retirer); sauver(); afficherEdition(); if (resultatsRech.length) afficherResultats(); }
  if (b.dataset.ecoute) { const p = pisteParId(b.dataset.ecoute); if (p) ecouterApercu(p, b); }
});
$('#btRenommer').onclick = () => {
  const n = window.prompt('Nouveau nom', plEdition.nom);
  if (n && n.trim()) { plEdition.nom = n.trim().slice(0, 40); sauver(); afficherEdition(); }
};
$('#btSupprPl').onclick = () => {
  const b = $('#btSupprPl');
  if (b.dataset.sur !== '1') { b.dataset.sur = '1'; b.textContent = 'Toucher encore pour confirmer'; setTimeout(() => { b.dataset.sur = ''; b.textContent = 'Supprimer la playlist'; }, 4000); return; }
  playlists = playlists.filter(p => p !== plEdition); sauver(); b.dataset.sur = ''; b.textContent = 'Supprimer la playlist'; montrer('accueil');
};

/* ---------- audio ---------- */
const lecteur = new Audio();
lecteur.preload = 'auto';
let finExtrait = 0, boutonApercu = null;
function arreterSon() { lecteur.pause(); clearTimeout(finExtrait); if (boutonApercu) { boutonApercu.textContent = '▶'; boutonApercu = null; } }
function jouer(p, debut = 0, duree = 0) {
  arreterSon();
  return new Promise(ok => {
    const go = () => {
      try { lecteur.currentTime = debut; } catch (e) {}
      lecteur.play().then(ok, () => { toast('Touchez l\'écran pour activer le son'); ok(); });
      if (duree) finExtrait = setTimeout(() => lecteur.pause(), duree * 1000);
    };
    if (lecteur.src !== sur(p.p)) { lecteur.src = sur(p.p); lecteur.addEventListener('loadedmetadata', go, { once: true }); lecteur.load(); }
    else go();
  });
}
function ecouterApercu(p, bouton) {
  if (boutonApercu === bouton && !lecteur.paused) { arreterSon(); return; }
  jouer(p, 0, 12); boutonApercu = bouton; bouton.textContent = '❚❚';
}
lecteur.addEventListener('pause', () => { if (boutonApercu) { boutonApercu.textContent = '▶'; boutonApercu = null; } });

/* ---------- réglages de partie ---------- */
const DESC_JEU = {
  solo: 'Seul face à la musique : 4 propositions, le plus vite possible.',
  duel: 'Deux joueurs face à face sur le même téléphone posé à plat. Le premier qui trouve marque.',
  soiree: 'Toi tu animes : le téléphone joue la musique, tout le monde crie la réponse, tu donnes les points.'
};
const DESC_MODE = {
  classique: 'Un extrait au hasard dans la chanson, 20 secondes pour répondre. Plus tu es rapide, plus tu marques.',
  express: '1 seconde d\'extrait seulement ! Tu peux demander 3 s puis 5 s, mais ça rapporte moins.'
};
function segment(id, cle, apres) {
  const el = $(id);
  el.querySelectorAll('button').forEach(b => b.classList.toggle('on', String(reglages[cle]) === b.dataset.v));
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    reglages[cle] = cle === 'manches' ? Number(b.dataset.v) : b.dataset.v;
    el.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    sauver(); if (apres) apres();
  };
}
function ouvrirReglages() {
  const avec = playlists.filter(p => p.pistes.length);
  reglages.pls = reglages.pls.filter(id => avec.some(p => p.id === id));
  if (!reglages.pls.length) reglages.pls = [avec[0].id];
  $('#choixPl').innerHTML = avec.map(p => `<label><input type="checkbox" value="${esc(p.id)}" ${reglages.pls.includes(p.id) ? 'checked' : ''}>${esc(p.nom)} <span class="doux">(${p.pistes.length})</span></label>`).join('');
  segment('#segJeu', 'jeu', majJeu); segment('#segMode', 'mode', majJeu); segment('#segQuestion', 'question'); segment('#segManches', 'manches');
  majJeu(); $('#errReglages').textContent = '';
  montrer('reglages');
}
$('#choixPl').onchange = () => { reglages.pls = $$('#choixPl input:checked').map(i => i.value); sauver(); };
function majJeu() {
  $('#descJeu').textContent = DESC_JEU[reglages.jeu];
  $('#descMode').textContent = DESC_MODE[reglages.mode];
  $('#zoneMode').hidden = reglages.jeu === 'soiree';
  const z = $('#zoneJoueurs');
  if (reglages.jeu === 'duel') {
    z.innerHTML = '<div class="joueurs">' + [0, 1].map(i => `<div><input data-j="${i}" maxlength="14" placeholder="Joueur ${i + 1}" value="${esc(reglages.joueurs[i] || '')}"></div>`).join('') + '</div>';
  } else if (reglages.jeu === 'soiree') {
    z.innerHTML = '<div class="joueurs">' + reglages.invites.map((n, i) => `<div><input data-i="${i}" maxlength="14" placeholder="Joueur ${i + 1}" value="${esc(n)}">${reglages.invites.length > 2 ? `<button class="rond" data-moins="${i}" aria-label="Retirer">✕</button>` : ''}</div>`).join('')
      + '</div>' + (reglages.invites.length < 10 ? '<button class="petit" id="btPlusJoueur" style="margin-top:8px">＋ Ajouter un joueur</button>' : '');
  } else z.innerHTML = '';
}
$('#zoneJoueurs').oninput = e => {
  const i = e.target;
  if (i.dataset.j) reglages.joueurs[+i.dataset.j] = i.value.trim();
  if (i.dataset.i) reglages.invites[+i.dataset.i] = i.value.trim();
  sauver();
};
$('#zoneJoueurs').onclick = e => {
  if (e.target.id === 'btPlusJoueur') { reglages.invites.push(''); majJeu(); }
  const m = e.target.closest('[data-moins]'); if (m) { reglages.invites.splice(+m.dataset.moins, 1); majJeu(); }
  sauver();
};

/* ---------- partie ---------- */
let partie = null;
$('#btGo').onclick = () => {
  const pool = [], vus = new Set();
  playlists.filter(p => reglages.pls.includes(p.id)).forEach(pl => pl.pistes.forEach(p => { if (sur(p.p) && !vus.has(p.id)) { vus.add(p.id); pool.push(p); } }));
  if (!reglages.pls.length) { $('#errReglages').textContent = 'Choisis au moins une playlist.'; return; }
  if (pool.length < 4) { $('#errReglages').textContent = 'Il faut au moins 4 morceaux pour jouer.'; return; }
  let joueurs = ['Toi'];
  if (reglages.jeu === 'duel') joueurs = [reglages.joueurs[0] || 'Joueur 1', reglages.joueurs[1] || 'Joueur 2'];
  if (reglages.jeu === 'soiree') {
    joueurs = reglages.invites.map((n, i) => n || 'Joueur ' + (i + 1));
    if (joueurs.length < 2) { $('#errReglages').textContent = 'Il faut au moins 2 joueurs.'; return; }
  }
  partie = { jeu: reglages.jeu, mode: reglages.jeu === 'soiree' ? 'classique' : reglages.mode, question: reglages.question,
    pool, ordre: melanger(pool).slice(0, Math.min(reglages.manches, pool.length)), i: -1, joueurs, scores: joueurs.map(() => 0), histo: [] };
  mancheSuivante();
};
function preparerQuestion(p) {
  let type = partie.question === 'mixte' ? hasard(['titre', 'artiste']) : partie.question;
  const cle = type === 'titre' ? 't' : 'a';
  const bonne = p[cle];
  const autres = [], vus = new Set([norm(bonne)]);
  for (const x of melanger(partie.pool)) {
    const v = x[cle], n = norm(v);
    if (!vus.has(n) && n) { vus.add(n); autres.push(v); }
    if (autres.length === 3) break;
  }
  if (autres.length < 3 && type === 'artiste') return preparerQuestion2(p, 'titre');
  return { type, bonne, choix: melanger([bonne, ...autres]) };
}
function preparerQuestion2(p, type) { const sauvQ = partie.question; partie.question = type; const q = preparerQuestion(p); partie.question = sauvQ; return q; }
function debutAleatoire() { return lecteur.duration && isFinite(lecteur.duration) ? Math.random() * Math.max(0, lecteur.duration - 12) : Math.random() * 12; }

function mancheSuivante() {
  arreterSon();
  partie.i++;
  if (partie.i >= partie.ordre.length) return finPartie();
  const p = partie.ordre[partie.i];
  partie.q = preparerQuestion(p);
  partie.repondu = false;
  const suivant = partie.ordre[partie.i + 1];
  if (suivant) { const l = new Image(); l.src = sur(suivant.img); }
  if (partie.jeu === 'solo') mancheSolo(p);
  else if (partie.jeu === 'duel') mancheDuel(p);
  else mancheSoiree(p);
}
const libelleQ = q => q.type === 'titre' ? 'Quel est le titre ?' : 'Qui chante ?';
const numManche = () => `Manche ${partie.i + 1}/${partie.ordre.length}`;
function pochetteMystere(sel) { $(sel).innerHTML = '<span>♪</span>'; }
function pochetteReveal(sel, p) { $(sel).innerHTML = sur(p.img) ? `<img src="${esc(sur(p.img))}" alt="">` : '<span>♪</span>'; }
function revealHtml(p, pts) {
  return `<span class="t">${esc(p.t)}</span><span class="a">${esc(p.a)}${p.y ? ' · ' + esc(p.y) : ''}</span>${pts !== undefined ? `<span class="pts">${pts > 0 ? '+' + pts + ' points' : 'Raté !'}</span>` : ''}`;
}

/* --- solo --- */
const PALIERS = [1, 3, 5];
let tMinuteur = 0, debutManche = 0;
function lancerMinuteur(sec, barre, finFn) {
  cancelAnimationFrame(tMinuteur); debutManche = performance.now();
  const pas = t => {
    const k = Math.min(1, (t - debutManche) / (sec * 1000));
    $(barre).style.transform = `scaleX(${1 - k})`;
    if (k < 1 && !partie.repondu) tMinuteur = requestAnimationFrame(pas); else if (k >= 1 && !partie.repondu) finFn();
  };
  tMinuteur = requestAnimationFrame(pas);
}
async function mancheSolo(p) {
  montrer('solo');
  $('#soloManche').textContent = numManche(); $('#soloScore').textContent = partie.scores[0] + ' pts';
  pochetteMystere('#soloPochette'); $('#soloQuestion').textContent = libelleQ(partie.q);
  $('#soloReveal').hidden = true; $('#btSuivant1').hidden = true;
  $('#soloReponses').innerHTML = partie.q.choix.map((c, i) => `<button data-c="${i}">${esc(c)}</button>`).join('');
  partie.palier = 0;
  $('#btPlusLong').hidden = partie.mode !== 'express';
  $('#btPlusLong').textContent = 'Écouter 3 secondes';
  if (partie.mode === 'express') {
    $('#soloMinuteur').style.transform = 'scaleX(1)';
    await jouer(p, 0, PALIERS[0]);
  } else {
    await jouer(p, 0); try { lecteur.currentTime = debutAleatoire(); } catch (e) {}
    lancerMinuteur(20, '#soloMinuteur', () => repondreSolo(-1));
  }
}
$('#btPlusLong').onclick = () => {
  if (partie.palier < PALIERS.length - 1) partie.palier++;
  else partie.palier = 3;
  const p = partie.ordre[partie.i];
  jouer(p, 0, partie.palier === 3 ? 0 : PALIERS[partie.palier]);
  $('#btPlusLong').textContent = partie.palier === 1 ? 'Écouter 5 secondes' : partie.palier === 2 ? 'Tout écouter' : 'Écoute en cours…';
  $('#btPlusLong').disabled = partie.palier === 3;
};
$('#soloReponses').onclick = e => { const b = e.target.closest('button'); if (b && !partie.repondu) repondreSolo(+b.dataset.c); };
function repondreSolo(i) {
  partie.repondu = true; cancelAnimationFrame(tMinuteur);
  const p = partie.ordre[partie.i], q = partie.q, bon = i >= 0 && q.choix[i] === q.bonne;
  let pts = 0;
  if (bon) pts = partie.mode === 'express' ? [1000, 600, 300, 100][partie.palier]
    : Math.max(100, Math.round(1000 * (1 - (performance.now() - debutManche) / 20000) / 10) * 10);
  partie.scores[0] += pts;
  partie.histo.push({ p, ok: bon });
  $$('#soloReponses button').forEach((b, k) => { b.disabled = true; if (q.choix[k] === q.bonne) b.classList.add('bon'); else if (k === i) b.classList.add('faux'); });
  $('#btPlusLong').hidden = true; $('#btPlusLong').disabled = false;
  pochetteReveal('#soloPochette', p);
  $('#soloReveal').innerHTML = revealHtml(p, pts); $('#soloReveal').hidden = false;
  $('#soloScore').textContent = partie.scores[0] + ' pts';
  $('#btSuivant1').hidden = false;
  if (partie.mode === 'express' || lecteur.paused) jouer(p, debutAleatoire(), 8);
  if (bon && pts >= 800) confettis(30);
}
$('#btSuivant1').onclick = mancheSuivante;

/* --- duel --- */
function moitieHtml(j) {
  const couleur = j === 0 ? 'var(--j1)' : 'var(--j2)';
  return `<div class="qui"><span style="color:${couleur}">${esc(partie.joueurs[j])}</span><span>${partie.scores[j]} pts</span></div>
    <div class="grille">${partie.q.choix.map((c, i) => `<button data-j="${j}" data-c="${i}">${esc(c)}</button>`).join('')}</div>`;
}
async function mancheDuel(p) {
  montrer('duel');
  partie.bloques = [false, false];
  $('#duelJ1').innerHTML = moitieHtml(0); $('#duelJ2').innerHTML = moitieHtml(1);
  $('#duelJ1').classList.remove('bloque'); $('#duelJ2').classList.remove('bloque');
  $('#duelInfo').textContent = numManche() + ' · ' + libelleQ(partie.q);
  $('#btSuivant2').hidden = true;
  if (partie.mode === 'express') {
    partie.palier = 0; await jouer(p, 0, 1);
    partie.relances = [setTimeout(() => { if (!partie.repondu) jouer(p, 0, 3); }, 4000), setTimeout(() => { if (!partie.repondu) jouer(p, 0, 5); }, 9000), setTimeout(() => { if (!partie.repondu) jouer(p, 0); }, 16000)];
  } else { await jouer(p, 0); try { lecteur.currentTime = debutAleatoire(); } catch (e) {} }
  debutManche = performance.now();
  partie.tFin = setTimeout(() => { if (!partie.repondu) finDuel(-1); }, 30000);
}
$('section[data-vue="duel"]').addEventListener('click', e => {
  const b = e.target.closest('button[data-j]'); if (!b || partie.repondu) return;
  const j = +b.dataset.j, i = +b.dataset.c;
  if (partie.bloques[j]) return;
  if (partie.q.choix[i] === partie.q.bonne) { b.classList.add('bon'); finDuel(j); }
  else {
    b.classList.add('faux'); partie.bloques[j] = true;
    (j === 0 ? $('#duelJ1') : $('#duelJ2')).classList.add('bloque');
    if (partie.bloques[0] && partie.bloques[1]) finDuel(-1);
  }
});
function finDuel(gagnant) {
  partie.repondu = true; clearTimeout(partie.tFin); (partie.relances || []).forEach(clearTimeout);
  const p = partie.ordre[partie.i];
  if (gagnant >= 0) partie.scores[gagnant] += 1;
  partie.histo.push({ p, ok: gagnant >= 0, qui: gagnant >= 0 ? partie.joueurs[gagnant] : '' });
  $$('section[data-vue="duel"] button[data-c]').forEach(b => { b.disabled = true; if (partie.q.choix[+b.dataset.c] === partie.q.bonne) b.classList.add('bon'); });
  [0, 1].forEach(j => { (j === 0 ? $('#duelJ1') : $('#duelJ2')).querySelector('.qui span:last-child').textContent = partie.scores[j] + ' pts'; });
  $('#duelInfo').innerHTML = (sur(p.img) ? `<img src="${esc(sur(p.img))}" alt="">` : '') + esc(p.t) + ' · ' + esc(p.a)
    + (gagnant >= 0 ? `<br><small>Point pour ${esc(partie.joueurs[gagnant])} !</small>` : '<br><small>Personne ne marque</small>');
  $('#btSuivant2').hidden = false;
  if (lecteur.paused) jouer(p, debutAleatoire(), 8);
}
$('#btSuivant2').onclick = mancheSuivante;

/* --- soirée --- */
async function mancheSoiree(p) {
  montrer('soiree');
  $('#soirManche').textContent = numManche();
  $('#soirScores').innerHTML = partie.joueurs.map((n, i) => `<span>${esc(n)}<b>${partie.scores[i]}</b></span>`).join('');
  pochetteMystere('#soirPochette');
  $('#soirQuestion').textContent = (partie.q.type === 'titre' ? 'Trouvez le titre' : 'Trouvez l\'artiste') + '… et criez la réponse !';
  $('#btReveler').hidden = false; $('#soirReveal').hidden = true;
  partie.debutSoiree = 0;
  await jouer(p, 0); try { partie.debutSoiree = debutAleatoire(); lecteur.currentTime = partie.debutSoiree; } catch (e) {}
}
$('#btReecouter').onclick = () => { const p = partie.ordre[partie.i]; jouer(p, partie.debutSoiree || 0); };
$('#btReveler').onclick = () => {
  const p = partie.ordre[partie.i];
  pochetteReveal('#soirPochette', p);
  $('#soirRep').innerHTML = revealHtml(p);
  $('#soirGagnants').innerHTML = partie.joueurs.map((n, i) => `<button data-g="${i}">${esc(n)}</button>`).join('');
  $('#btReveler').hidden = true; $('#soirReveal').hidden = false;
  partie.gagnants = new Set();
};
$('#soirGagnants').onclick = e => {
  const b = e.target.closest('[data-g]'); if (!b) return;
  const g = +b.dataset.g;
  if (partie.gagnants.has(g)) partie.gagnants.delete(g); else partie.gagnants.add(g);
  b.classList.toggle('on', partie.gagnants.has(g));
};
$('#btSuivant3').onclick = () => {
  partie.gagnants.forEach(g => { partie.scores[g] += 1; });
  partie.histo.push({ p: partie.ordre[partie.i], ok: partie.gagnants.size > 0, qui: [...partie.gagnants].map(g => partie.joueurs[g]).join(', ') });
  mancheSuivante();
};

/* --- quitter / fin --- */
['#quitter1', '#quitter2', '#quitter3'].forEach(s => $(s).onclick = () => {
  const b = $(s);
  if (b.dataset.sur !== '1') { b.dataset.sur = '1'; toast('Touchez encore ✕ pour quitter la partie'); setTimeout(() => { b.dataset.sur = ''; }, 3000); return; }
  b.dataset.sur = ''; cancelAnimationFrame(tMinuteur); clearTimeout(partie.tFin); (partie.relances || []).forEach(clearTimeout);
  partie.repondu = true; arreterSon(); $('#toast').classList.remove('on'); montrer('accueil');
});
function finPartie() {
  arreterSon();
  const s = partie.scores;
  if (partie.jeu === 'solo') {
    const cle = [...reglages.pls].sort().join('+') + '|' + partie.mode;
    const ancien = records[cle] || 0, record = s[0] > ancien;
    if (record) records[cle] = s[0];
    sauver();
    const trouves = partie.histo.filter(h => h.ok).length;
    $('#podium').innerHTML = `<div class="trophee">${trouves >= partie.ordre.length * .8 ? '🏆' : trouves >= partie.ordre.length / 2 ? '🎧' : '🙈'}</div>
      <div class="gros-score">${s[0]}</div><p>${trouves} bonne${trouves > 1 ? 's' : ''} réponse${trouves > 1 ? 's' : ''} sur ${partie.ordre.length}</p>
      <p class="doux">${record ? '🎉 Nouveau record !' : 'Record : ' + ancien + ' pts'}</p>`;
    if (record) confettis(80);
  } else {
    const classement = partie.joueurs.map((n, i) => ({ n, s: s[i] })).sort((a, b) => b.s - a.s);
    const ex = classement.length > 1 && classement[0].s === classement[1].s;
    const marche = (c, k) => c ? `<div class="marche m${k}">${esc(c.n)}<small>${c.s} pt${c.s > 1 ? 's' : ''}</small></div>` : '';
    $('#podium').innerHTML = `<div class="trophee">🏆</div><h2>${ex ? 'Égalité !' : esc(classement[0].n) + ' gagne !'}</h2>
      <div class="marches">${marche(classement[1], 2)}${marche(classement[0], 1)}${marche(classement[2], 3)}</div>`
      + (classement.length > 3 ? '<p class="doux">' + classement.slice(3).map(c => esc(c.n) + ' : ' + c.s).join(' · ') + '</p>' : '');
    confettis(80);
  }
  $('#recap').innerHTML = partie.histo.map(h => `<li><img src="${esc(sur(h.p.img))}" alt="" loading="lazy"><span class="txt"><span class="t">${esc(h.p.t)}</span><span class="a">${esc(h.p.a)}${h.qui ? ' · ' + esc(h.qui) : ''}</span></span><span>${h.ok ? '✅' : '❌'}</span></li>`).join('');
  montrer('resultats');
}
$('#btRejouer').onclick = () => $('#btGo').onclick();

window.addEventListener('pagehide', arreterSon);
montrer('accueil');
})();
