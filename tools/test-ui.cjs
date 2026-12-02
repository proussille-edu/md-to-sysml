// Test rapide de l'interface (Playwright) : node tools/test-ui.cjs [dossier des captures]
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const out = process.argv[2] || path.join(__dirname, '..');
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + path.join(__dirname, '..', 'index.html')); await p.waitForTimeout(1200);
  for (const k of ['ctx', 'uc', 'req']) {
    await p.click(`#kinds [data-k=${k}]`); await p.waitForTimeout(200);
    console.log(k, 'éléments :', await p.$$eval('#sheet .nd', e => e.length));
    await p.screenshot({ path: path.join(out, `ui-${k}.png`) });
  }
  // déplacement d'une exigence : la position arrive dans le Markdown
  const box = await (await p.$('#sheet .nd')).boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + 20); await p.mouse.down();
  await p.mouse.move(box.x + box.width / 2 + 60, box.y + 60, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(200);
  console.log('position gardée :', /\[@-?\d+,-?\d+\]/.test(await p.inputValue('#md')));
  await p.fill('#md', "# Lampe\n## Cas d'utilisation\n- Allumer [Enfant]\n"); await p.waitForTimeout(500);
  await p.click('#kinds [data-k=uc]'); await p.waitForTimeout(200);
  console.log('état :', await p.textContent('#mdState'));
  await p.click('#kinds [data-k=ctx]'); await p.waitForTimeout(200);
  console.log('section absente :', await p.textContent('#sheet'));
  console.log(errs.join('\n') || 'aucune erreur'); await b.close();
})();
