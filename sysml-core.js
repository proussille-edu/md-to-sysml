/*
 * sysml-core.js — cœur du générateur de diagrammes SysML.
 * Fonctionne dans le navigateur (window.SysML) et dans Node (require).
 *
 *   parseMarkdown(md)          -> [systeme, ...]          (un système par titre « # »)
 *   toMarkdown(systeme)        -> texte Markdown
 *   kinds(systeme)             -> ['ctx', 'uc', 'req']     (diagrammes présents dans le fichier)
 *   render(systeme, kind, opts)-> { svg, vb, P }           (opts: measure, fontCss, interactive, style)
 *   reqCodes(systeme)          -> { id du noeud: 'E1.2' }  (numérotation des exigences)
 *
 * Un système :
 * { title, theme, disc, style, pre,
 *   ctx: { items: [{ id, t, k: 'actor'|'block'|'env', lab, x?, y? }] },
 *   uc:  { actors: [{ id, t, x?, y? }], cases: [{ id, t, p, rel: 'include'|'extend', act: [noms], x?, y? }] },
 *   req: { items: [{ id, t, txt, p, rel: 'contain'|'derive', rid?, x?, y? }] } }
 *
 * Chaque élément peut porter une bulle de légende { tag, tagC? } : « {M} » ou « {M #c4540f} » dans le Markdown.
 * « legende: M=#b7791f, E=#c0392b, I=#2b6cb0 » donne la couleur de chaque légende.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SysML = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FONT_PH = "'Patrick Hand', 'Comic Sans MS', cursive", FONT_SS = "'Source Sans 3', 'Source Sans Pro', Arial, sans-serif";
  const INK = '#1d1a17';
  // « norme » : tracé net, proche des manuels (par défaut) ; « feutre » : tracé à la main, comme les neurones descriptifs
  const STYLES = {
    norme: { font: FONT_SS, hfont: FONT_SS, acc: '#c4540f', ink: INK, line: '#3a3530', sys: '#fdeee3', req: '#eef2f8', uc: '#fff', head: '#333', rule: '#999', hand: false },
    feutre: { font: FONT_PH, hfont: 'Atkinson Hyperlegible, Arial, sans-serif', acc: '#ec6a1c', ink: INK, line: '#ec6a1c', sys: '#fff4ec', req: '#fff', uc: '#fff', head: '#333', rule: '#999', hand: true }
  };
  const styleKey = v => { const k = norm(v || ''); return k === 'feutre' || k === 'main' || k === 'orange' ? 'feutre' : 'norme'; };
  let PAL = STYLES.norme;

  const KINDS = { ctx: 'Contexte', uc: "Cas d'utilisation", req: 'Exigences' };
  const TABS = { ctx: 'bdd [Contexte]', uc: 'uc [Système]', req: 'req [Exigences]' };

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  let seq = 0;
  const nid = () => 's' + Date.now().toString(36).slice(-4) + (++seq).toString(36);
  const slug = t => String(t || 'systeme').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();

  /* ---------- Markdown ---------- */

  const META = { theme: 'theme', discipline: 'disc', matiere: 'disc', style: 'style', couleurs: 'style', prefixe: 'pre', prefix: 'pre', legende: 'leg', legend: 'leg', legendes: 'leg' };
  // bulle de légende « {M} » ou « {M #c4540f} » retirée du texte
  const TAG = /\{\s*([^{}#]{1,16}?)\s*(#[0-9a-fA-F]{3,8})?\s*\}/;
  function takeTag(t, o) {
    const m = t.match(TAG);
    if (m) { o.tag = m[1].trim(); if (m[2]) o.tagC = m[2]; t = t.replace(TAG, ' ').replace(/\s+/g, ' '); }
    return t.trim();
  }
  const tagMark = n => n.tag ? ' {' + n.tag + (n.tagC ? ' ' + n.tagC : '') + '}' : '';
  const POS = /\[\s*@\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]/;
  const ACTOR_K = /^(acteur|acteurs|humain|personne|utilisateur|actor)$/;
  const ENV_K = /^(environnement|milieu|milieu exterieur|env)$/;
  const BLOCK_K = /^(bloc|element|objet|block)$/;

  function sectionKey(t) {
    const k = norm(t);
    if (/contexte|context/.test(k)) return 'ctx';
    if (/cas d.?utilisation|use ?case|^uc$|^cas$/.test(k)) return 'uc';
    if (/exigence|requirement|^req$/.test(k)) return 'req';
    return null;
  }
  // position [@x,y] retirée du texte
  function takePos(t, o) {
    const m = t.match(POS);
    if (m) { o.x = +m[1]; o.y = +m[2]; t = t.replace(POS, ''); }
    return t.trim();
  }
  // « Nom : texte » (le premier deux-points sépare)
  const splitColon = t => { const i = t.search(/\s*:\s/); return i < 0 ? [t.replace(/\s*:$/, '').trim(), ''] : [t.slice(0, i).trim(), t.slice(i).replace(/^\s*:\s*/, '').trim()]; };
  // marqueur de type entre parenthèses ou guillemets « » à la fin du nom
  function takeMarker(t, test) {
    let found = '';
    t = t.replace(/\s*(?:\(([^()]{2,30})\)|«\s*([^«»]{2,30})\s*»)/g, (m, a, b) => {
      const v = norm(a || b);
      if (!found && test(v)) { found = v; return ''; }
      return m;
    });
    return [t.trim(), found];
  }

  function parseCtx(raw) {
    const n = { id: nid(), t: '', k: 'block', lab: '' };
    let t = takeTag(takePos(raw, n), n);
    let [name, lab] = splitColon(t);
    const [nm, mk] = takeMarker(name, v => ACTOR_K.test(v) || ENV_K.test(v) || BLOCK_K.test(v));
    n.t = nm; n.lab = lab;
    if (ACTOR_K.test(mk)) n.k = 'actor'; else if (ENV_K.test(mk)) n.k = 'env';
    return n;
  }
  const REL_INC = /^(include|inclut|inclusion|inclus|includes)$/, REL_EXT = /^(extend|etend|extension|extends)$/;
  function parseUc(raw) {
    const n = { id: nid(), t: '', p: '', rel: 'include', act: [] };
    let t = takeTag(takePos(raw, n), n);
    t = t.replace(/\[([^\]@#][^\]]*)\]/g, (m, a) => { a.split(/[,;]/).map(s => s.trim()).filter(Boolean).forEach(s => n.act.push(s)); return ''; }).trim();
    const [nm, mk] = takeMarker(t, v => REL_INC.test(v) || REL_EXT.test(v));
    n.t = nm; if (REL_EXT.test(mk)) n.rel = 'extend';
    return n;
  }
  const REL_DER = /^(derive|derivee|deriv|derivereqt|derive de)$/;
  function parseReq(raw) {
    const n = { id: nid(), t: '', txt: '', p: '', rel: 'contain' };
    let t = takeTag(takePos(raw, n), n);
    t = t.replace(/\[\s*#\s*([^\]]+?)\s*\]/, (m, a) => { n.rid = a; return ''; }).trim();
    const [body, mk] = takeMarker(t, v => REL_DER.test(v));
    if (mk) n.rel = 'derive';
    const [name, txt] = splitColon(body);
    if (txt) { n.t = name; n.txt = txt; } else { n.t = ''; n.txt = name; }
    return n;
  }

  /** Lit un fichier Markdown et renvoie la liste des systèmes (un par titre « # »). */
  function parseMarkdown(md) {
    const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
    const defaults = { theme: '', disc: '', style: '', pre: '', leg: '' };
    let i = 0;
    if (lines[0] && lines[0].trim() === '---') {
      for (i = 1; i < lines.length && lines[i].trim() !== '---'; i++) {
        const m = lines[i].match(/^\s*([^:]+?)\s*:\s*(.*)$/);
        if (m && META[norm(m[1])]) defaults[META[norm(m[1])]] = m[2].trim();
      }
      i++;
    }
    const out = [];
    let S = null, sec = null, stack = [], last = null;
    for (; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      let m;
      if ((m = line.match(/^#\s+(.+?)\s*#*\s*$/))) {
        S = { title: m[1].trim(), theme: defaults.theme, disc: defaults.disc, style: defaults.style, pre: defaults.pre, leg: defaults.leg };
        out.push(S); sec = null; stack = []; last = null; continue;
      }
      if (!S) continue;
      if ((m = line.match(/^##+\s+(.+?)\s*#*\s*$/))) {
        sec = sectionKey(m[1]); stack = []; last = null;
        if (sec && !S[sec]) S[sec] = sec === 'uc' ? { actors: [], cases: [] } : { items: [] };
        continue;
      }
      if ((m = line.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/))) {
        if (!sec) continue;
        const ind = m[1].replace(/\t/g, '  ').length;
        const n = sec === 'ctx' ? parseCtx(m[2]) : sec === 'uc' ? parseUc(m[2]) : parseReq(m[2]);
        if (sec !== 'ctx') {
          while (stack.length && stack[stack.length - 1].ind >= ind) stack.pop();
          n.p = stack.length ? stack[stack.length - 1].id : '';
          stack.push({ ind, id: n.id });
        }
        (sec === 'uc' ? S.uc.cases : S[sec].items).push(n); last = n; continue;
      }
      if ((m = line.match(/^([^\s:][^:]{0,24}?)\s*:\s*(.*)$/))) {
        const key = norm(m[1]);
        if (sec === 'uc' && /^acteurs?$/.test(key)) {
          m[2].split(/[,;](?![^\[]*\])/).forEach(part => {
            const a = { id: nid(), t: '' }; a.t = takePos(part, a);
            if (!a.t) return;
            const old = S.uc.actors.find(x => norm(x.t) === norm(a.t));
            if (old) { if (a.x != null) { old.x = a.x; old.y = a.y; } } else S.uc.actors.push(a);
          });
          continue;
        }
        if (META[key]) { S[META[key]] = m[2].trim(); continue; }
      }
      // ligne de continuation d'un élément de liste
      if (last && /^\s+\S/.test(line)) {
        if (sec === 'req') { if (last.txt) last.txt += ' ' + line.trim(); else last.txt = line.trim(); }
        else if (sec === 'ctx' && last.lab) last.lab += ' ' + line.trim();
        else last.t += ' ' + line.trim();
      }
    }
    out.forEach(fixActors);
    return out;
  }

  // chaque acteur cité entre crochets existe dans la liste des acteurs
  function fixActors(S) {
    if (!S.uc) return;
    S.uc.cases.forEach(c => c.act.forEach(a => {
      if (!S.uc.actors.some(x => norm(x.t) === norm(a))) S.uc.actors.push({ id: nid(), t: a });
    }));
  }

  const fmt = v => String(Math.round(v));
  const posTag = n => n.x != null ? ' [@' + fmt(n.x) + ',' + fmt(n.y) + ']' : '';

  /** Écrit un système en Markdown. */
  function toMarkdown(S) {
    const out = ['# ' + S.title];
    if (S.theme) out.push('theme: ' + S.theme);
    if (S.disc) out.push('discipline: ' + S.disc);
    if (S.style && styleKey(S.style) !== 'norme') out.push('style: ' + styleKey(S.style));
    if (S.leg) out.push('legende: ' + S.leg);
    const tree = (list, item) => {
      const kids = childrenMap(list);
      const walk = (n, d) => { out.push('  '.repeat(d) + '- ' + item(n, d)); (kids[n.id] || []).forEach(c => walk(c, d + 1)); };
      (kids[''] || []).forEach(n => walk(n, 0));
    };
    if (S.ctx) {
      out.push('', '## Contexte');
      S.ctx.items.forEach(n => out.push('- ' + n.t + (n.k === 'actor' ? ' (acteur)' : n.k === 'env' ? ' (environnement)' : '') + (n.lab ? ' : ' + n.lab : '') + tagMark(n) + posTag(n)));
    }
    if (S.uc) {
      out.push('', "## Cas d'utilisation");
      // la ligne « acteurs: » n'est utile que si l'ordre ou les positions diffèrent de ce que donnent les crochets
      const seen = []; S.uc.cases.forEach(c => c.act.forEach(a => { if (!seen.includes(norm(a))) seen.push(norm(a)); }));
      const same = seen.length === S.uc.actors.length && S.uc.actors.every((a, i) => norm(a.t) === seen[i] && a.x == null);
      if (!same) out.push('acteurs: ' + S.uc.actors.map(a => a.t + posTag(a)).join(', '));
      tree(S.uc.cases, (n) => n.t + (n.p ? (n.rel === 'extend' ? ' (extend)' : ' (include)') : '') + (n.act.length ? ' [' + n.act.join(', ') + ']' : '') + tagMark(n) + posTag(n));
    }
    if (S.req) {
      out.push('', '## Exigences');
      if (S.pre && S.pre !== 'E') out.push('prefixe: ' + S.pre);
      tree(S.req.items, n => (n.t ? n.t + ' : ' : '') + n.txt + (n.p && n.rel === 'derive' ? ' (derive)' : '') + (n.rid ? ' [#' + n.rid + ']' : '') + tagMark(n) + posTag(n));
    }
    return out.join('\n') + '\n';
  }

  function childrenMap(list) {
    const ids = new Set(list.map(n => n.id)), kids = { '': [] };
    list.forEach(n => { if (n.p && (!ids.has(n.p) || n.p === n.id)) n.p = ''; (kids[n.p] = kids[n.p] || []).push(n); });
    return kids;
  }

  const kinds = S => ['ctx', 'uc', 'req'].filter(k => S[k] && (k === 'uc' ? S.uc.cases.length || S.uc.actors.length : S[k].items.length));

  /** Numérotation des exigences : E1, E1.1, E1.2… ; [#id] impose un identifiant (et sert de base à ses enfants). */
  function reqCodes(S) {
    const res = {}; if (!S.req) return res;
    const kids = childrenMap(S.req.items), pre = S.pre || 'E';
    const walk = (p, base) => (kids[p] || []).forEach((n, i) => {
      const code = n.rid || (base ? base + '.' + (i + 1) : pre + (i + 1));
      res[n.id] = code; walk(n.id, code);
    });
    walk('', '');
    return res;
  }

  /* ---------- mesure du texte ---------- */

  // largeurs (pour 100 px) de Patrick Hand et de Source Sans 3, utilisées hors navigateur
  const GW = {}; ('a39b41c39d39e40f36g44h42i22j23k41l27m68n45o40p43q46r38s38t34u40v40w46x45y42z43A49B51C55D47E44F37G48H47I23J37K52L37M59N53O56P48Q65R45S46T47U55V56W62X60Y44Z51' +
    'à39â39ç39é40è40ê40ë40î22ï22ô40û40ù40œ69 23\'16’22·20.21,20;23:23-40(33)36/42×49«40»40=44"30').replace(/(\D)(\d+)/g, (m, c, w) => { GW[c] = +w; return ''; });
  const GWSS = {}; ('a50b55c46d55e50f29g50h54i25j25k49l25m83n55o54p55q55r35s42t34u54v47w72x45y47z42A54B59C57D61E53F49G62H65I26J48K58L49M73N65O66P57Q66R57S53T54U64V51W79X51Y48Z54' +
    'à50â50ç46é50è50ê50ë50î25ï25ô54û54ù54œ84 20\'25’25·25.25,25;25:25-31(30)30/35×50«45»45=50"40').replace(/(\D)(\d+)/g, (m, c, w) => { GWSS[c] = +w; return ''; });
  const approxMeasure = (t, px, font, bold) => {
    const T = /Patrick/.test(font || PAL.font) ? GW : GWSS; let s = 0;
    for (const ch of String(t)) s += T[ch] ?? (/\d/.test(ch) ? 50 : 52);
    return s * px / 100 * (bold ? 1.07 : 1);
  };
  let MEASURE = approxMeasure;
  function wrap(t, max, px, bold) {
    const words = String(t || '').split(/\s+/).filter(Boolean);
    if (!words.length) return { lines: [], w: 0, h: 0, px, bold };
    const lines = []; let l = '';
    words.forEach(w => { const tr = l ? l + ' ' + w : w; if (MEASURE(tr, px, PAL.font, bold) > max && l) { lines.push(l); l = w; } else l = tr; });
    lines.push(l);
    return { lines, w: Math.max(...lines.map(x => MEASURE(x, px, PAL.font, bold))), h: lines.length * px * 1.18, px, bold };
  }

  /* ---------- tracé ---------- */

  const f1 = v => (+v).toFixed(1);
  const hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
  function textEl(m, x, y, fill, extra = '') {
    if (!m.lines.length) return '';
    const lh = m.px * 1.18, y0 = y - (m.lines.length - 1) * lh / 2;
    return `<text x="${f1(x)}" y="${f1(y0)}" font-size="${m.px}" fill="${fill}" text-anchor="middle" dominant-baseline="middle"${m.bold ? ' font-weight="bold"' : ''}${extra}>` +
      m.lines.map((l, i) => `<tspan x="${f1(x)}" dy="${i ? lh : 0}">${esc(l)}</tspan>`).join('') + '</text>';
  }
  const edgePt = (p, s, tx, ty) => {
    const dx = tx - p.x, dy = ty - p.y; if (!dx && !dy) return { x: p.x, y: p.y };
    if (s.shape !== 'ellipse') { const t = Math.min(s.rx / Math.abs(dx || 1e-9), s.ry / Math.abs(dy || 1e-9)); return { x: p.x + dx * t, y: p.y + dy * t }; }
    const t = 1 / Math.sqrt((dx / s.rx) ** 2 + (dy / s.ry) ** 2); return { x: p.x + dx * t, y: p.y + dy * t };
  };

  // --- tracé « feutre » (repris des neurones descriptifs) ---
  const rng = seed => { let x = (Math.abs(seed) % 2147483646) + 1; return () => (x = x * 16807 % 2147483647) / 2147483647; };
  const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
  function closedPath(pts) {
    const n = pts.length, P = i => pts[(i + n) % n];
    let d = `M${f1(pts[0].x)},${f1(pts[0].y)}`;
    for (let i = 0; i < n; i++) {
      const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
      d += `C${f1(p1.x + (p2.x - p0.x) / 6)},${f1(p1.y + (p2.y - p0.y) / 6)} ${f1(p2.x - (p3.x - p1.x) / 6)},${f1(p2.y - (p3.y - p1.y) / 6)} ${f1(p2.x)},${f1(p2.y)}`;
    }
    return d + 'Z';
  }
  function brush(line, half) {
    const L = [], R = [], n = line.length;
    for (let i = 0; i < n; i++) {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(n - 1, i + 1)];
      let nx = -(b.y - a.y), ny = b.x - a.x; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
      const w = Math.max(.35, half[i]);
      L.push({ x: line[i].x + nx * w, y: line[i].y + ny * w });
      R.push({ x: line[i].x - nx * w, y: line[i].y - ny * w });
    }
    return closedPath(L.concat(R.reverse()));
  }
  function inkEllipse(cx, cy, rx, ry, width, seed) {
    const r = rng(seed), a0 = r() * Math.PI * 2, over = .28 + r() * .25, N = 72;
    const ph = [r() * 6.3, r() * 6.3, r() * 6.3], tilt = (r() - .5) * .05, k1 = .018 + r() * .012, k2 = .01 + r() * .008;
    const line = [], half = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N, t = a0 + u * (Math.PI * 2 + over);
      const wob = 1 + k1 * Math.sin(2 * t + ph[0]) + k2 * Math.sin(3 * t + ph[1]) + (u - .5) * .035;
      const ex = Math.cos(t) * rx * wob, ey = Math.sin(t) * ry * wob;
      line.push({ x: cx + ex * Math.cos(tilt) - ey * Math.sin(tilt), y: cy + ex * Math.sin(tilt) + ey * Math.cos(tilt) });
      const press = .62 + .38 * (.5 + .5 * Math.cos(t - ph[2]));
      half.push(width / 2 * press * (.25 + .75 * smooth(u / .07)) * (.2 + .8 * smooth((1 - u) / .1)));
    }
    return `<path d="${brush(line, half)}"/>`;
  }
  function inkCurve(a, c, b, width) {
    const line = [], half = [], N = 20;
    for (let i = 0; i <= N; i++) {
      const t = i / N, m = 1 - t;
      line.push({ x: m * m * a.x + 2 * m * t * c.x + t * t * b.x, y: m * m * a.y + 2 * m * t * c.y + t * t * b.y });
      half.push(width / 2 * (1.1 - .4 * t) * (.45 + .55 * smooth(t / .08)) * (.35 + .65 * smooth((1 - t) / .06)));
    }
    return `<path d="${brush(line, half)}"/>`;
  }
  function inkSeg(a, b, width, seed) {
    const r = rng(seed), dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, k = (r() - .5) * Math.min(10, L * .05);
    return inkCurve(a, { x: (a.x + b.x) / 2 - dy / L * k, y: (a.y + b.y) / 2 + dx / L * k }, b, width);
  }
  function inkRect(x, y, w, h, width, seed) {
    const r = rng(seed), j = () => (r() - .5) * 3, o = () => 3 + r() * 4;
    const seg = (x1, y1, x2, y2) => {
      const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L, s1 = o(), s2 = o();
      const a = { x: x1 - ux * s1 + j(), y: y1 - uy * s1 + j() }, b = { x: x2 + ux * s2 + j(), y: y2 + uy * s2 + j() };
      const c = { x: (a.x + b.x) / 2 - uy * (r() - .5) * 3, y: (a.y + b.y) / 2 + ux * (r() - .5) * 3 };
      return inkCurve(a, c, b, width);
    };
    return seg(x, y, x + w, y) + seg(x + w, y, x + w, y + h) + seg(x + w, y + h, x, y + h) + seg(x, y + h, x, y);
  }

  // --- primitives communes aux deux styles ---
  const D = {
    // trait (plein ou pointillé), couleur c
    line(a, b, c, o = {}) {
      const w = o.w || (PAL.hand ? 3 : 1.6);
      if (!PAL.hand) return `<line x1="${f1(a.x)}" y1="${f1(a.y)}" x2="${f1(b.x)}" y2="${f1(b.y)}" stroke="${c}" stroke-width="${w}"${o.dash ? ' stroke-dasharray="7 5"' : ''}/>`;
      if (!o.dash) return `<g fill="${c}">${inkSeg(a, b, w, hash(a.x + ',' + b.y))}</g>`;
      const L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.round(L / 17)); let s = '';
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + .58) / n;
        s += inkSeg({ x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 }, { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 }, w * .9, i * 7 + 3);
      }
      return `<g fill="${c}">${s}</g>`;
    },
    // ligne brisée (tracé à angle droit)
    poly(pts, c, o = {}) {
      if (!PAL.hand) return `<polyline points="${pts.map(p => f1(p.x) + ',' + f1(p.y)).join(' ')}" fill="none" stroke="${c}" stroke-width="${o.w || 1.6}" stroke-linejoin="round"${o.dash ? ' stroke-dasharray="7 5"' : ''}/>`;
      let s = ''; for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) > .5) s += D.line(pts[i - 1], pts[i], c, o);
      return s;
    },
    // pointe de flèche ouverte en b, direction dir
    arrow(b, dir, c) {
      const len = PAL.hand ? 15 : 12, pts = [-1, 1].map(sg => ({ x: b.x + Math.cos(dir + Math.PI + sg * .45) * len, y: b.y + Math.sin(dir + Math.PI + sg * .45) * len }));
      if (!PAL.hand) return `<polyline points="${f1(pts[0].x)},${f1(pts[0].y)} ${f1(b.x)},${f1(b.y)} ${f1(pts[1].x)},${f1(pts[1].y)}" fill="none" stroke="${c}" stroke-width="1.6"/>`;
      return `<g fill="${c}">${inkSeg(b, pts[0], 2.8, 11)}${inkSeg(b, pts[1], 2.8, 13)}</g>`;
    },
    rect(x, y, w, h, o = {}) {
      const fill = o.fill || '#fff', c = o.c || PAL.ink, sw = o.w || (PAL.hand ? 3.2 : 1.6);
      if (!PAL.hand) return `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" rx="${o.r || 0}" fill="${fill}" stroke="${c}" stroke-width="${sw}"${o.dash ? ' stroke-dasharray="7 5"' : ''}/>`;
      let s = `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" rx="${o.r || 0}" fill="${fill}"/>`;
      if (o.dash) s += [[x, y, x + w, y], [x + w, y, x + w, y + h], [x + w, y + h, x, y + h], [x, y + h, x, y]].map(([a, b, cc, d]) => D.line({ x: a, y: b }, { x: cc, y: d }, c, { dash: 1, w: sw * .8 })).join('');
      else s += `<g fill="${c}">${inkRect(x, y, w, h, sw, o.seed || hash(x + ':' + y))}</g>`;
      return s;
    },
    ellipse(cx, cy, rx, ry, o = {}) {
      const fill = o.fill || '#fff', c = o.c || PAL.ink;
      if (!PAL.hand) return `<ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx)}" ry="${f1(ry)}" fill="${fill}" stroke="${c}" stroke-width="1.6"/>`;
      return `<ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx - 1)}" ry="${f1(ry - 1)}" fill="${fill}"/><g fill="${c}">${inkEllipse(cx, cy, rx, ry, 3.6, o.seed || hash(cx + ':' + cy))}</g>`;
    },
    // bonhomme UML : tête, corps, bras, jambes (haut de la figure en y0)
    stick(cx, y0, c) {
      const H = 9, segs = [[cx, y0 + 2 * H, cx, y0 + 38], [cx - 15, y0 + 26, cx + 15, y0 + 26], [cx, y0 + 38, cx - 13, y0 + 56], [cx, y0 + 38, cx + 13, y0 + 56]];
      if (!PAL.hand) return `<g fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round"><circle cx="${f1(cx)}" cy="${f1(y0 + H)}" r="${H}" fill="#fff"/>` +
        segs.map(([a, b, d, e]) => `<line x1="${f1(a)}" y1="${f1(b)}" x2="${f1(d)}" y2="${f1(e)}"/>`).join('') + '</g>';
      return `<circle cx="${f1(cx)}" cy="${f1(y0 + H)}" r="${H}" fill="#fff"/><g fill="${c}">${inkEllipse(cx, y0 + H, H, H, 2.8, hash('h' + cx))}` +
        segs.map(([a, b, d, e], i) => inkSeg({ x: a, y: b }, { x: d, y: e }, 3, i + 5)).join('') + '</g>';
    },
    // losange avec croix (⊕) : relation de contenance entre exigences
    contain(p, c) {
      const r = 7;
      return `<circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="${r}" fill="#fff" stroke="${c}" stroke-width="${PAL.hand ? 2.4 : 1.6}"/><path d="M${f1(p.x - r)},${f1(p.y)}h${2 * r}M${f1(p.x)},${f1(p.y - r)}v${2 * r}" stroke="${c}" stroke-width="${PAL.hand ? 2.2 : 1.4}"/>`;
    }
  };
  const label = (m, x, y, c) => textEl(m, x, y, c, ' style="paint-order:stroke;stroke:#fff;stroke-width:5px;stroke-linejoin:round"');

  /* ---------- tailles ---------- */

  const ACTOR_FIG = 58;
  function actorSize(t) { const m = wrap(t, 130, 16); return { rx: Math.max(m.w / 2 + 4, 24), ry: (ACTOR_FIG + 6 + m.h) / 2, m, shape: 'actor' }; }

  /* ---------- relaxation : écarte les formes qui se chevauchent ---------- */
  function relax(ids, P, S, fixed, gap, rounds = 150) {
    for (let it = 0; it < rounds; it++) {
      let moved = false;
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
        const A = P[ids[i]], B = P[ids[j]], sa = S[ids[i]], sb = S[ids[j]];
        let dx = B.x - A.x, dy = B.y - A.y;
        const g = gap(ids[i], ids[j]);
        const ox = sa.rx + sb.rx + g - Math.abs(dx), oy = sa.ry + sb.ry + g * .6 - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        const fa = fixed(ids[i]), fb = fixed(ids[j]); if (fa && fb) continue;
        if (!dx && !dy) dx = 1;
        const k = fa || fb ? 1 : .5; moved = true;
        if (ox / (sa.rx + sb.rx) < oy / (sa.ry + sb.ry)) { const m = Math.sign(dx || 1) * ox; if (!fb) B.x += m * k; if (!fa) A.x -= m * k; }
        else { const m = Math.sign(dy || 1) * oy; if (!fb) B.y += m * k; if (!fa) A.y -= m * k; }
      }
      if (!moved) break;
    }
  }

  /* ---------- diagramme de contexte ---------- */
  /* ---------- bulles de légende ---------- */
  // « M=#b7791f, E=#c0392b » -> { M: '#b7791f', E: '#c0392b' }
  function legendMap(Sys) {
    const L = {};
    String(Sys.leg || '').split(/[,;]/).forEach(p => { const m = p.match(/^\s*(.+?)\s*[=:]\s*(#[0-9a-fA-F]{3,8})\s*$/); if (m) L[norm(m[1])] = m[2]; });
    return L;
  }
  // bulle arrondie posée à cheval sur le bord haut, à droite du bloc (xr = bord droit, yt = bord haut)
  function bubble(Sys, n, xr, yt) {
    if (!n.tag) return '';
    const L = legendMap(Sys), first = n.tag.split(/[\s\/,;+]+/)[0];
    const c = n.tagC || L[norm(n.tag)] || L[norm(first)] || PAL.acc;
    const px = 12, w = Math.max(22, MEASURE(n.tag, px, PAL.font, true) + 14), h = 20, x = xr - w - 8, y = yt - h / 2;
    return `<g class="bulle"><rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${h}" rx="${h / 2}" fill="${esc(c)}" stroke="#fff" stroke-width="1.5"/>` +
      `<text x="${f1(x + w / 2)}" y="${f1(y + h / 2 + .5)}" font-size="${px}" font-weight="bold" fill="#fff" text-anchor="middle" dominant-baseline="middle">${esc(n.tag)}</text></g>`;
  }

  function drawCtx(Sys, opts) {
    const items = Sys.ctx.items, S = {}, P = {};
    const mSys = wrap(Sys.title, 210, 22, true), st = wrap('«système»', 300, 14);
    S.SYS = { rx: Math.max(mSys.w / 2 + 32, 105), ry: (mSys.h + st.h + 6) / 2 + 22, m: mSys };
    items.forEach(n => {
      if (n.k === 'actor') S[n.id] = actorSize(n.t);
      else { const m = wrap(n.t, 160, 17, true); S[n.id] = { rx: m.w / 2 + 20, ry: m.h / 2 + 15, m }; }
    });
    P.SYS = { x: 0, y: 0 };
    const N = items.length, k = Math.max(1, N / 7);
    const R = { x: S.SYS.rx + 250 * Math.sqrt(k), y: S.SYS.ry + 170 * Math.sqrt(k) };
    items.forEach((n, i) => {
      const a = -Math.PI / 2 + (i + .5) * 2 * Math.PI / Math.max(N, 1) - Math.PI / Math.max(N, 1) * (N % 2 ? 1 : .5);
      P[n.id] = n.x != null ? { x: n.x, y: n.y } : { x: Math.cos(a) * R.x, y: Math.sin(a) * R.y };
    });
    const byId = Object.fromEntries(items.map(n => [n.id, n]));
    relax(['SYS', ...items.map(n => n.id)], P, S, id => id === 'SYS' || (byId[id] && byId[id].x != null), (a, b) => a === 'SYS' || b === 'SYS' ? 90 : 26);
    let links = '', labs = '', shapes = '';
    items.forEach(n => {
      const p = P[n.id], s = S[n.id];
      const a = edgePt(P.SYS, S.SYS, p.x, p.y), b = edgePt(p, s, 0, 0);
      links += D.line(a, b, PAL.line);
      if (n.lab) { const m = wrap(n.lab, 150, 14); labs += label(m, (a.x + b.x) / 2, (a.y + b.y) / 2, PAL.ink); n._lab = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, m }; }
    });
    const sp = P.SYS, ss = S.SYS;
    shapes += D.rect(sp.x - ss.rx, sp.y - ss.ry, 2 * ss.rx, 2 * ss.ry, { fill: PAL.sys, c: PAL.ink, w: PAL.hand ? 4.5 : 2.4, seed: hash(Sys.title) }) +
      textEl(st, sp.x, sp.y - ss.ry + 18, PAL.ink, ' font-style="italic"') + textEl(mSys, sp.x, sp.y + st.h / 2 + 4, PAL.ink);
    items.forEach(n => {
      const p = P[n.id], s = S[n.id];
      let g = grp(n.id, opts);
      if (n.k === 'actor') g += actorShape(p, s, n.t);
      else g += D.rect(p.x - s.rx, p.y - s.ry, 2 * s.rx, 2 * s.ry, { r: n.k === 'env' ? 14 : 0, dash: n.k === 'env', seed: hash(n.t) }) + textEl(s.m, p.x, p.y, PAL.ink);
      g += bubble(Sys, n, p.x + s.rx, p.y - s.ry);
      shapes += g + '</g>';
    });
    const box = boxes(P, S);
    items.forEach(n => { if (n._lab) { box.push([n._lab.x - n._lab.m.w / 2, n._lab.y - n._lab.m.h / 2, n._lab.x + n._lab.m.w / 2, n._lab.y + n._lab.m.h / 2]); delete n._lab; } });
    return { body: `<g>${links}</g>${shapes}<g>${labs}</g>`, box, P };
  }
  const grp = (id, opts) => `<g class="nd"${opts.interactive ? ` data-id="${esc(id)}" style="cursor:grab"` : ''}>`;
  function actorShape(p, s, t) {
    const y0 = p.y - s.ry;
    return `<rect x="${f1(p.x - s.rx)}" y="${f1(y0)}" width="${f1(2 * s.rx)}" height="${f1(2 * s.ry)}" fill="#fff" fill-opacity="0"/>` +
      D.stick(p.x, y0, PAL.ink) + textEl(s.m, p.x, y0 + ACTOR_FIG + 6 + s.m.h / 2, PAL.ink);
  }
  const boxes = (P, S) => Object.keys(P).filter(id => S[id]).map(id => [P[id].x - S[id].rx, P[id].y - S[id].ry, P[id].x + S[id].rx, P[id].y + S[id].ry]);

  /* ---------- diagramme des cas d'utilisation ---------- */
  function drawUc(Sys, opts) {
    const U = Sys.uc, S = {}, P = {};
    const cases = U.cases, kids = childrenMap(cases);
    cases.forEach(n => { const m = wrap(n.t, 150, 16); S[n.id] = { rx: Math.max(m.w / 2 * 1.25 + 22, 70), ry: m.h / 2 * 1.3 + 16, m, shape: 'ellipse' }; });
    U.actors.forEach(a => { S[a.id] = actorSize(a.t); });
    // colonnes par profondeur : cas principaux à gauche, cas inclus / étendus à droite
    const depth = {}, colW = [];
    const setD = (p, d) => (kids[p] || []).forEach(n => { depth[n.id] = d; colW[d] = Math.max(colW[d] || 0, 2 * S[n.id].rx); setD(n.id, d + 1); });
    setD('', 0);
    const colX = []; let cx = 0;
    colW.forEach((w, d) => { colX[d] = cx + w / 2; cx += w + 90; });
    let y = 0; const GAP = 26;
    const place = n => {
      const kk = kids[n.id] || [], top = y;
      if (!kk.length) { P[n.id] = { x: colX[depth[n.id]], y: y + S[n.id].ry }; y += 2 * S[n.id].ry + GAP; return; }
      kk.forEach(place);
      const bottom = y - GAP, own = 2 * S[n.id].ry;
      if (bottom - top < own) y = top + own + GAP;
      P[n.id] = { x: colX[depth[n.id]], y: (top + Math.max(bottom, top + own)) / 2 };
    };
    (kids[''] || []).forEach(n => { place(n); y += 10; });
    cases.forEach(n => { if (n.x != null) P[n.id] = { x: n.x, y: n.y }; });
    // limite du système
    const bx = cases.length ? boxes(Object.fromEntries(cases.map(n => [n.id, P[n.id]])), S) : [[-120, 0, 120, 120]];
    const B = { x0: Math.min(...bx.map(b => b[0])) - 40, y0: Math.min(...bx.map(b => b[1])) - 62, x1: Math.max(...bx.map(b => b[2])) + 40, y1: Math.max(...bx.map(b => b[3])) + 30 };
    const mT = wrap(Sys.title, Math.max(160, B.x1 - B.x0 - 30), 19, true);
    B.y0 = Math.min(B.y0, Math.min(...bx.map(b => b[1])) - mT.h - 34);
    // acteurs : à gauche puis à droite, en face de leurs cas d'utilisation
    const ofA = a => cases.filter(c => c.act.some(x => norm(x) === norm(a.t)));
    const side = { L: [], R: [] };
    // acteur principal (le premier) à gauche, acteurs secondaires à droite ; au-delà de 4, on alterne
    U.actors.forEach((a, i) => (i === 0 || (U.actors.length > 4 && i % 2 === 0) ? side.L : side.R).push(a));
    Object.entries(side).forEach(([k, list]) => {
      const ys = list.map(a => { const cs = ofA(a); return cs.length ? cs.reduce((s, c) => s + P[c.id].y, 0) / cs.length : (B.y0 + B.y1) / 2; });
      const order = list.map((a, i) => i).sort((i, j) => ys[i] - ys[j]);
      let floor = -Infinity;
      order.forEach(i => { const a = list[i], s = S[a.id]; const yy = Math.max(ys[i], floor + s.ry + 24); floor = yy + s.ry;
        P[a.id] = { x: k === 'L' ? B.x0 - 70 - s.rx : B.x1 + 70 + s.rx, y: yy }; });
    });
    U.actors.forEach(a => { if (a.x != null) P[a.id] = { x: a.x, y: a.y }; });
    let links = '', shapes = '', labs = '';
    const frameUc = D.rect(B.x0, B.y0, B.x1 - B.x0, B.y1 - B.y0, { fill: PAL.hand ? '#fff' : '#fcfbf9', w: PAL.hand ? 3.6 : 1.8, seed: hash(Sys.title + 'uc') }) +
      textEl(mT, (B.x0 + B.x1) / 2, B.y0 + 16 + mT.h / 2, PAL.ink);
    // associations acteur — cas
    cases.forEach(c => c.act.forEach(name => {
      const a = U.actors.find(x => norm(x.t) === norm(name)); if (!a) return;
      const pa = P[a.id], pc = P[c.id];
      links += D.line(edgePt(pa, S[a.id], pc.x, pc.y), edgePt(pc, S[c.id], pa.x, pa.y), PAL.ink);
    }));
    // inclusions et extensions
    const byId = Object.fromEntries(cases.map(n => [n.id, n]));
    cases.forEach(c => {
      if (!c.p || !byId[c.p]) return;
      const [from, to] = c.rel === 'extend' ? [c, byId[c.p]] : [byId[c.p], c];
      const pf = P[from.id], pt = P[to.id];
      const a = edgePt(pf, S[from.id], pt.x, pt.y), b = edgePt(pt, S[to.id], pf.x, pf.y);
      links += D.line(a, b, PAL.line, { dash: 1 }) + D.arrow(b, Math.atan2(b.y - a.y, b.x - a.x), PAL.line);
      labs += label(wrap(c.rel === 'extend' ? '«extend»' : '«include»', 300, 13), (a.x + b.x) / 2, (a.y + b.y) / 2 - 2, PAL.line);
    });
    cases.forEach(c => { const p = P[c.id], s = S[c.id]; shapes += grp(c.id, opts) + D.ellipse(p.x, p.y, s.rx, s.ry, { c: PAL.hand ? PAL.acc : PAL.ink, seed: hash(c.t) }) + textEl(s.m, p.x, p.y, PAL.ink) + bubble(Sys, c, p.x + s.rx * .78, p.y - s.ry * .62) + '</g>'; });
    U.actors.forEach(a => { shapes += grp(a.id, opts) + actorShape(P[a.id], S[a.id], a.t) + '</g>'; });
    const box = boxes(P, S); box.push([B.x0, B.y0, B.x1, B.y1]);
    return { body: frameUc + `<g>${links}</g>${shapes}<g>${labs}</g>`, box, P };
  }

  /* ---------- diagramme des exigences ---------- */
  const REQ_W = 236;
  function drawReq(Sys, opts) {
    const items = Sys.req.items, S = {}, P = {}, code = reqCodes(Sys), kids = childrenMap(items);
    items.forEach(n => {
      const st = wrap('«requirement»', 400, 13), nm = wrap(n.t || code[n.id], REQ_W - 24, 16, true);
      const id = wrap('Id = "' + code[n.id] + '"', REQ_W - 24, 14), tx = wrap('Text = "' + n.txt + '"', REQ_W - 24, 14);
      const head = 10 + st.h + nm.h + 8;
      S[n.id] = { rx: REQ_W / 2, ry: (head + 10 + id.h + tx.h + 12) / 2, st, nm, id, tx, head };
    });
    // arbre de haut en bas : chaque exigence au-dessus de celles qu'elle contient
    const GX = 34, GY = 74, wid = {};
    const W = n => wid[n.id] ?? (wid[n.id] = Math.max(REQ_W, (kids[n.id] || []).reduce((s, c, i) => s + W(c) + (i ? GX : 0), 0)));
    const rowH = []; const dep = {};
    const setD = (p, d) => (kids[p] || []).forEach(n => { dep[n.id] = d; rowH[d] = Math.max(rowH[d] || 0, 2 * S[n.id].ry); setD(n.id, d + 1); });
    setD('', 0);
    const rowY = []; let yy = 0; rowH.forEach((h, d) => { rowY[d] = yy; yy += h + GY; });
    const put = (n, x0) => {
      P[n.id] = { x: x0 + W(n) / 2, y: rowY[dep[n.id]] + S[n.id].ry };
      let x = x0 + (W(n) - (kids[n.id] || []).reduce((s, c, i) => s + W(c) + (i ? GX : 0), 0)) / 2;
      (kids[n.id] || []).forEach(c => { put(c, x); x += W(c) + GX; });
    };
    let x = 0; (kids[''] || []).forEach(n => { put(n, x); x += W(n) + GX * 2; });
    items.forEach(n => { if (n.x != null) P[n.id] = { x: n.x, y: n.y }; });
    let links = '', shapes = '', labs = '';
    const byId = Object.fromEntries(items.map(n => [n.id, n]));
    // liens tracés à angle droit, en arbre : sous chaque exigence, un seul ⊕ au milieu du bord bas,
    // un tronc vertical, une barre horizontale, puis une descente vers chaque exigence contenue.
    // Les dérivations («deriveReqt») suivent le même principe, en pointillé, avec leur propre point d'arrivée.
    const top = id => P[id].y - S[id].ry, bot = id => P[id].y + S[id].ry;
    Object.entries(kids).forEach(([pid, list]) => {
      if (!pid || !byId[pid]) return;
      const pp = P[pid], pb = bot(pid);
      const below = list.filter(c => top(c.id) > pb + 24), other = list.filter(c => !below.includes(c));
      const busY = below.length ? pb + Math.max(14, (Math.min(...below.map(c => top(c.id))) - pb) / 2) : 0;
      const cont = below.filter(c => c.rel !== 'derive'), der = below.filter(c => c.rel === 'derive');
      if (cont.length) {
        const c0 = { x: pp.x, y: pb + 8 }, xs = cont.map(c => P[c.id].x);
        const lo = Math.min(pp.x, ...xs), hi = Math.max(pp.x, ...xs);
        links += D.poly([{ x: pp.x, y: pb + 15 }, { x: pp.x, y: busY }], PAL.ink);
        if (hi - lo > 1) links += D.poly([{ x: lo, y: busY }, { x: hi, y: busY }], PAL.ink);
        cont.forEach(c => { links += D.poly([{ x: P[c.id].x, y: busY }, { x: P[c.id].x, y: top(c.id) }], PAL.ink); });
        labs += D.contain(c0, PAL.ink);
      }
      // points d'arrivée des dérivations : à droite du ⊕ s'il y en a un, sinon centrés
      const span = Math.min(S[pid].rx - 16, 34);
      der.forEach((c, i) => {
        const ax = pp.x + (cont.length ? (i + 1) * span : (i - (der.length - 1) / 2) * span);
        const cx = P[c.id].x, ct = top(c.id), y2 = busY + (cont.length ? 10 : 0);
        const pts = [{ x: cx, y: ct }, { x: cx, y: y2 }, { x: ax, y: y2 }, { x: ax, y: pb }];
        links += D.poly(pts, PAL.line, { dash: 1 }) + D.arrow({ x: ax, y: pb }, -Math.PI / 2, PAL.line);
        const lm = wrap('«deriveReqt»', 300, 13);
        labs += label(lm, cx + (ax < cx ? -1 : 1) * (lm.w / 2 + 8), (y2 + ct) / 2 + 2, PAL.line);
      });
      // exigence placée à la main ailleurs que dessous : lien direct
      other.forEach(c => {
        const pc = P[c.id], a = edgePt(pc, S[c.id], pp.x, pp.y), b = edgePt(pp, S[pid], pc.x, pc.y);
        if (c.rel === 'derive') {
          links += D.line(a, b, PAL.line, { dash: 1 }) + D.arrow(b, Math.atan2(b.y - a.y, b.x - a.x), PAL.line);
          labs += label(wrap('«deriveReqt»', 300, 13), (a.x + b.x) / 2, (a.y + b.y) / 2, PAL.line);
        } else {
          const dx = a.x - b.x, dy = a.y - b.y, L = Math.hypot(dx, dy) || 1, k = { x: b.x + dx / L * 8, y: b.y + dy / L * 8 };
          links += D.line(a, k, PAL.ink); labs += D.contain(k, PAL.ink);
        }
      });
    });
    items.forEach(n => {
      const p = P[n.id], s = S[n.id], x0 = p.x - s.rx, y0 = p.y - s.ry;
      let g = grp(n.id, opts) + D.rect(x0, y0, 2 * s.rx, 2 * s.ry, { fill: PAL.req, seed: hash(n.txt) });
      if (!PAL.hand) g += `<rect x="${f1(x0 + .8)}" y="${f1(y0 + .8)}" width="${f1(2 * s.rx - 1.6)}" height="${f1(s.head - .8)}" fill="${PAL.sys}"/>`;
      g += D.line({ x: x0, y: y0 + s.head }, { x: x0 + 2 * s.rx, y: y0 + s.head }, PAL.ink, { w: PAL.hand ? 2 : 1.2 });
      g += textEl(s.st, p.x, y0 + 10 + s.st.h / 2, PAL.ink, ' font-style="italic"') + textEl(s.nm, p.x, y0 + 10 + s.st.h + s.nm.h / 2, PAL.ink);
      g += leftText(s.id, x0 + 12, y0 + s.head + 10, PAL.acc) + leftText(s.tx, x0 + 12, y0 + s.head + 10 + s.id.h, PAL.ink);
      g += bubble(Sys, n, x0 + 2 * s.rx, y0);
      shapes += g + '</g>';
    });
    return { body: `<g>${links}</g>${shapes}<g>${labs}</g>`, box: boxes(P, S), P };
  }
  function leftText(m, x, yTop, fill) {
    if (!m.lines.length) return '';
    const lh = m.px * 1.18;
    return `<text x="${f1(x)}" y="${f1(yTop + lh / 2)}" font-size="${m.px}" fill="${fill}" dominant-baseline="middle">` +
      m.lines.map((l, i) => `<tspan x="${f1(x)}" dy="${i ? lh : 0}">${esc(l)}</tspan>`).join('') + '</text>';
  }

  /* ---------- rendu ---------- */

  /** Dessine un diagramme ('ctx', 'uc' ou 'req') du système ; renvoie le SVG, la boîte et les positions. */
  function render(Sys, kind, opts = {}) {
    PAL = STYLES[styleKey(opts.style || Sys.style)];
    MEASURE = opts.measure || approxMeasure;
    if (!Sys[kind]) Sys[kind] = kind === 'uc' ? { actors: [], cases: [] } : { items: [] };
    const r = kind === 'ctx' ? drawCtx(Sys, opts) : kind === 'uc' ? drawUc(Sys, opts) : drawReq(Sys, opts);
    const bx = r.box.length ? r.box : [[-100, -50, 100, 50]];
    // cadre SysML avec son onglet « uc [Système] Nom »
    const tab = wrap(TABS[kind] + ' ' + Sys.title, 1e4, 15), tabB = wrap(TABS[kind], 1e4, 15, true);
    const fx0 = Math.min(...bx.map(b => b[0])) - 34, fx1 = Math.max(Math.max(...bx.map(b => b[2])) + 34, fx0 + tab.w + 70);
    const fy0 = Math.min(...bx.map(b => b[1])) - 34 - 30, fy1 = Math.max(...bx.map(b => b[3])) + 30;
    const tw = tab.w + 26 + (tabB.w - MEASURE(TABS[kind], 15, PAL.font)), th = 28;
    const frame = (PAL.hand ? `<g fill="${PAL.ink}">${inkRect(fx0, fy0, fx1 - fx0, fy1 - fy0, 2.4, hash(Sys.title + kind))}${inkSeg({ x: fx0, y: fy0 + th }, { x: fx0 + tw - 10, y: fy0 + th }, 2.2, 3)}${inkSeg({ x: fx0 + tw - 10, y: fy0 + th }, { x: fx0 + tw, y: fy0 + th - 10 }, 2.2, 4)}${inkSeg({ x: fx0 + tw, y: fy0 + th - 10 }, { x: fx0 + tw, y: fy0 }, 2.2, 5)}</g>`
      : `<rect x="${f1(fx0)}" y="${f1(fy0)}" width="${f1(fx1 - fx0)}" height="${f1(fy1 - fy0)}" fill="none" stroke="${PAL.ink}" stroke-width="1.4"/><path d="M${f1(fx0)},${f1(fy0 + th)}H${f1(fx0 + tw - 10)}L${f1(fx0 + tw)},${f1(fy0 + th - 10)}V${f1(fy0)}" fill="#fff" stroke="${PAL.ink}" stroke-width="1.4"/>`) +
      `<text x="${f1(fx0 + 10)}" y="${f1(fy0 + th / 2 + 1)}" font-size="15" fill="${PAL.ink}" dominant-baseline="middle"><tspan font-weight="bold">${esc(TABS[kind])}</tspan> ${esc(Sys.title)}</text>`;
    // en-tête : thème à gauche, type de diagramme au centre, discipline à droite
    const x0 = fx0 - 24, x1 = fx1 + 24, y0 = fy0 - 50, y1 = fy1 + 24, W = x1 - x0, H = y1 - y0, hy = y0 + 22;
    const head = `<g font-family="${esc(PAL.hfont)}" font-size="14" fill="${PAL.head}" dominant-baseline="middle">` +
      (Sys.theme ? `<text x="${f1(x0 + 24)}" y="${f1(hy)}">${esc(Sys.theme)}</text>` : '') +
      `<text x="${f1(x0 + W / 2)}" y="${f1(hy)}" text-anchor="middle" font-weight="bold" font-size="15">Diagramme ${kind === 'ctx' ? 'de contexte' : kind === 'uc' ? "des cas d'utilisation" : 'des exigences'}</text>` +
      (Sys.disc ? `<text x="${f1(x1 - 24)}" y="${f1(hy)}" text-anchor="end">${esc(Sys.disc)}</text>` : '') +
      `<line x1="${f1(x0 + 24)}" x2="${f1(x1 - 24)}" y1="${f1(y0 + 36)}" y2="${f1(y0 + 36)}" stroke="${PAL.rule}"/></g>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f1(x0)} ${f1(y0)} ${f1(W)} ${f1(H)}" width="${Math.round(W)}" height="${Math.round(H)}" font-family="${esc(PAL.font)}">
<defs><style>${opts.fontCss || ''}</style></defs>
<rect x="${f1(x0)}" y="${f1(y0)}" width="${f1(W)}" height="${f1(H)}" fill="#fff"/>${head}${frame}${r.body}</svg>`;
    return { svg, vb: { x0, y0, W, H }, P: r.P };
  }

  /** Éléments déplaçables d'un diagramme (ceux qui portent x, y). */
  function movable(Sys, kind) {
    if (!Sys[kind]) return [];
    return kind === 'uc' ? [...Sys.uc.cases, ...Sys.uc.actors] : Sys[kind].items;
  }

  /** Avertissements de lecture (acteur sans cas, exigence sans texte…). */
  function check(Sys) {
    const w = [];
    if (!kinds(Sys).length) w.push('aucune section « ## Contexte », « ## Cas d\'utilisation » ou « ## Exigences »');
    if (Sys.uc) Sys.uc.actors.forEach(a => { if (!Sys.uc.cases.some(c => c.act.some(x => norm(x) === norm(a.t)))) w.push(`acteur « ${a.t} » relié à aucun cas d'utilisation`); });
    if (Sys.req) { const c = reqCodes(Sys), seen = {}; Sys.req.items.forEach(n => { if (!n.txt) w.push(`exigence ${c[n.id]} sans texte`); if (seen[c[n.id]]) w.push(`identifiant ${c[n.id]} en double`); seen[c[n.id]] = 1; }); }
    return w;
  }

  return { STYLES, KINDS, styleKey, legendMap, parseMarkdown, toMarkdown, kinds, reqCodes, render, movable, check, slug, nid, esc, approxMeasure, childrenMap };
});
