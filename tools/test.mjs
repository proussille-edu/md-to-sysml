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

console.log(`${n} test(s) réussi(s).`);
