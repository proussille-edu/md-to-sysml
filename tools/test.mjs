#!/usr/bin/env node
// Vérifications rapides du moteur (lecture, écriture, rendu) : node tools/test.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const Y = createRequire(import.meta.url)(join(root, 'sysml-core.js'));
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✓ ' + name); };

const md = `# Robot
theme: Robotique
style: feutre

## Contexte
- Élève (acteur) : programme le robot
- Sol (environnement) : supporte le robot [@10,200]
- Ordinateur : envoie le programme

## Cas d'utilisation
acteurs: Élève, Batterie [@400,0]
- Suivre une ligne [Élève]
  - Détecter la ligne (include)
  - Klaxonner (extend)
- Se recharger [Batterie]

## Exigences
prefixe: R
- Suivi : Le robot doit suivre une ligne noire.
  - Précision : L'écart doit rester inférieur à 1 cm.
  - Vitesse : Le robot doit rouler à 10 cm/s. (derive) [#V-01]
    - Moteurs : Deux moteurs à courant continu.
`;

t('lecture des trois sections', () => {
  const [S] = Y.parseMarkdown(md);
  assert.equal(S.title, 'Robot'); assert.equal(S.theme, 'Robotique'); assert.equal(Y.styleKey(S.style), 'feutre');
  assert.deepEqual(Y.kinds(S), ['ctx', 'uc', 'req']);
  assert.deepEqual(S.ctx.items.map(i => [i.t, i.k, i.lab]), [['Élève', 'actor', 'programme le robot'], ['Sol', 'env', 'supporte le robot'], ['Ordinateur', 'block', 'envoie le programme']]);
  assert.equal(S.ctx.items[1].x, 10);
  assert.deepEqual(S.uc.actors.map(a => a.t), ['Élève', 'Batterie']);
  assert.equal(S.uc.actors[1].x, 400);
  const [a, b, c] = S.uc.cases;
  assert.equal(b.p, a.id); assert.equal(b.rel, 'include'); assert.equal(c.rel, 'extend'); assert.deepEqual(a.act, ['Élève']);
});

t('numérotation des exigences', () => {
  const [S] = Y.parseMarkdown(md);
  const c = Y.reqCodes(S);
  assert.deepEqual(S.req.items.map(i => c[i.id]), ['R1', 'R1.1', 'V-01', 'V-01.1']);
  assert.equal(S.req.items[2].rel, 'derive');
  assert.equal(S.req.items[0].t, 'Suivi'); assert.equal(S.req.items[0].txt, 'Le robot doit suivre une ligne noire.');
});

t('aller-retour Markdown', () => {
  const [S] = Y.parseMarkdown(md);
  const again = Y.parseMarkdown(Y.toMarkdown(S))[0];
  const strip = o => JSON.parse(JSON.stringify(o, (k, v) => k === 'id' || k === 'p' ? undefined : v));
  assert.deepEqual(strip(again), strip(S));
  assert.equal(Y.toMarkdown(again), Y.toMarkdown(S));
});

t('acteurs cités mais non déclarés', () => {
  const [S] = Y.parseMarkdown("# X\n## Cas d'utilisation\n- A [Paul, Marie]\n- B [Marie]\nacteurs: Zoé\n");
  assert.deepEqual(S.uc.actors.map(a => a.t), ['Zoé', 'Paul', 'Marie']);
  assert.deepEqual(Y.check(S), ["acteur « Zoé » relié à aucun cas d'utilisation"]);
});

t('rendu SVG de chaque diagramme', () => {
  for (const f of readdirSync(join(root, 'systemes')).filter(f => f.endsWith('.md'))) {
    for (const S of Y.parseMarkdown(readFileSync(join(root, 'systemes', f), 'utf8'))) {
      for (const k of Y.kinds(S)) {
        const { svg, P } = Y.render(S, k, { interactive: true });
        assert.match(svg, /^<svg[^>]+viewBox="-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+"/);
        assert.doesNotMatch(svg, /NaN|undefined/);
        Y.movable(S, k).forEach(m => assert.ok(P[m.id], `${f} ${k} : position de ${m.t || m.txt}`));
      }
    }
  }
});

t('fichier sans section', () => {
  const [S] = Y.parseMarkdown('# Vide\n- rien\n');
  assert.deepEqual(Y.kinds(S), []);
  assert.equal(Y.check(S).length, 1);
});

t('bulles de légende', () => {
  const src = '# Carrousel\nlegende: M=#b7791f, E=#c0392b\n\n## Contexte\n- Plateau : entraîne {M}\n\n## Exigences\n- Masse : Moins de 1 kg {M} [#EX-1]\n  - Éclairage : Une LED. {I #2b6cb0}\n  - Sans bulle : Rien.\n';
  const [S] = Y.parseMarkdown(src);
  assert.equal(S.leg, 'M=#b7791f, E=#c0392b');
  assert.deepEqual(Y.legendMap(S), { m: '#b7791f', e: '#c0392b' });
  const [a, b, c] = S.req.items;
  assert.equal(a.tag, 'M'); assert.equal(a.txt, 'Moins de 1 kg'); assert.equal(a.rid, 'EX-1');
  assert.equal(b.tag, 'I'); assert.equal(b.tagC, '#2b6cb0'); assert.equal(b.txt, 'Une LED.');
  assert.equal(c.tag, undefined);
  assert.equal(S.ctx.items[0].tag, 'M'); assert.equal(S.ctx.items[0].lab, 'entraîne');
  const svg = Y.render(S, 'req').svg;
  assert.equal((svg.match(/class="bulle"/g) || []).length, 2);
  assert.ok(svg.includes('fill="#b7791f"') && svg.includes('fill="#2b6cb0"'));
  const [S2] = Y.parseMarkdown(Y.toMarkdown(S));
  assert.equal(S2.leg, S.leg); assert.equal(S2.req.items[1].tagC, '#2b6cb0'); assert.equal(S2.ctx.items[0].tag, 'M');
});

console.log(`${n} test(s) réussi(s).`);
