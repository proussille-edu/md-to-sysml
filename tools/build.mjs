#!/usr/bin/env node
// Génère les diagrammes SVG à partir des fichiers Markdown.
//   node tools/build.mjs                  -> tous les fichiers de systemes/
//   node tools/build.mjs mon-systeme.md   -> seulement ces fichiers
// Sorties : dist/<système>-contexte.svg, -cas-utilisation.svg, -exigences.svg
//           et modeles.js (modèles chargés par index.html).
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const Y = createRequire(import.meta.url)(join(root, 'sysml-core.js'));

const srcDir = join(root, 'systemes');
const args = process.argv.slice(2);
const files = args.length ? args : readdirSync(srcDir).filter(f => f.endsWith('.md')).sort().map(f => join(srcDir, f));
const fontCss = "@import url('https://fonts.googleapis.com/css2?family=Patrick+Hand&amp;family=Atkinson+Hyperlegible&amp;family=Source+Sans+3:wght@400;700&amp;display=swap');";
const SUFFIX = { ctx: 'contexte', uc: 'cas-utilisation', req: 'exigences' };
const outDir = join(root, 'dist');
mkdirSync(outDir, { recursive: true });

let total = 0, problems = 0;
for (const f of files) {
  const list = Y.parseMarkdown(readFileSync(f, 'utf8'));
  if (!list.length) { console.warn(`⚠ ${basename(f)} : aucun titre « # » trouvé`); problems++; continue; }
  for (const S of list) {
    Y.check(S).forEach(w => console.warn(`⚠ ${basename(f)} › ${S.title} : ${w}`));
    for (const k of Y.kinds(S)) {
      const { svg } = Y.render(S, k, { fontCss });
      const out = join(outDir, `${Y.slug(S.title)}-${SUFFIX[k]}.svg`);
      writeFileSync(out, svg);
      console.log(`✓ ${basename(f)} › ${S.title} › ${Y.KINDS[k]} → dist/${basename(out)}`);
      total++;
    }
  }
}

// modèles intégrés à la page (seulement lors d'une construction complète)
if (!args.length) {
  const all = files.map(f => readFileSync(f, 'utf8').trim()).join('\n\n');
  writeFileSync(join(root, 'modeles.js'), '// Fichier généré par tools/build.mjs à partir de systemes/*.md — ne pas modifier à la main.\nwindow.SYSML_MODELES = ' + JSON.stringify(all).replace(/</g, '\\u003c') + ';\n');
  console.log('✓ modeles.js mis à jour');
  // numéro de version dans index.html pour que les navigateurs rechargent les scripts modifiés
  const { createHash } = await import('node:crypto');
  const ver = f => createHash('sha1').update(readFileSync(join(root, f))).digest('hex').slice(0, 8);
  const idx = join(root, 'index.html');
  if (existsSync(idx)) writeFileSync(idx, readFileSync(idx, 'utf8').replace(/src="(sysml-core\.js|modeles\.js)(\?v=[0-9a-f]+)?"/g, (m, f) => `src="${f}?v=${ver(f)}"`));
}
console.log(`${total} diagramme(s) généré(s).`);
process.exitCode = problems ? 1 : 0;
