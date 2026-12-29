# Diagrammes SysML depuis Markdown

👉 **Générateur en ligne : https://proussille-edu.github.io/md-to-sysml/**

On décrit un système dans un fichier Markdown, en simples listes, et on obtient ses **trois diagrammes SysML** :

| Diagramme | Ce qu'il montre |
|---|---|
| **Contexte** | le système au centre, les acteurs et les éléments extérieurs autour, et ce qu'ils font avec lui |
| **Cas d'utilisation** | les services rendus par le système (ovales), dans sa limite, reliés à leurs acteurs ; `«include»` et `«extend»` |
| **Exigences** | les exigences `«requirement»` avec leur identifiant et leur texte, en arbre (contenance ⊕ et `«deriveReqt»`) |

Même fonctionnement que le générateur de [neurones descriptifs](https://github.com/proussille-edu/neurones-descriptifs) :

| Élément | Rôle |
|---|---|
| `systemes/*.md` | les systèmes, écrits en Markdown (la source à versionner) |
| `dist/*.svg` | les diagrammes générés, prêts à imprimer ou à insérer dans un document |
| `index.html` | l'éditeur visuel (ouvrir dans un navigateur) |
| `sysml-core.js` | le moteur commun : lecture du Markdown, disposition, dessin |
| `tools/build.mjs` | génère `dist/` à partir de `systemes/` |

## Écrire un système en Markdown

```markdown
# Trottinette électrique
theme: Mobilité
discipline: Technologie - Cycle 4

## Contexte
- Utilisateur (acteur) : conduit la trottinette
- Chargeur : recharge la batterie
- Pluie (environnement) : mouille la trottinette

## Cas d'utilisation
- Se déplacer [Utilisateur]
  - Démarrer la trottinette (include)
  - Allumer l'éclairage (extend)
- Recharger la batterie [Utilisateur, Chargeur]

## Exigences
- Se déplacer en ville : La trottinette doit transporter une personne en ville.
  - Autonomie : La trottinette doit parcourir au moins 20 km avec une charge.
    - Recharge : La batterie doit se recharger en moins de 5 h. (derive)
  - Masse : La trottinette doit peser moins de 15 kg.
```

### En-tête

| Syntaxe | Effet |
|---|---|
| `# Nom du système` | un système (trois diagrammes). Plusieurs `#` dans un fichier = plusieurs systèmes |
| `theme:` `discipline:` | métadonnées facultatives (plus affichées sur les diagrammes) |
| `style: feutre` | tracé à la main, orange, comme les neurones descriptifs. Par défaut : tracé net, proche des manuels |
| `legende: M=#b7791f, E=#c0392b, I=#2b6cb0` | couleur de chaque bulle de légende (voir ci-dessous) |

Un en-tête YAML facultatif (`---` … `---`) en début de fichier donne des valeurs par défaut à tous ses systèmes.
Une section absente (par exemple pas de `## Exigences`) ne produit simplement pas ce diagramme.

### `## Contexte`

| Syntaxe | Effet |
|---|---|
| `- Utilisateur (acteur) : conduit la trottinette` | un acteur (bonhomme) ; le texte après `:` est écrit sur le lien |
| `- Chargeur : recharge la batterie` | un élément extérieur (bloc) |
| `- Pluie (environnement) : …` | un élément du milieu extérieur (cadre pointillé) |

### `## Cas d'utilisation`

| Syntaxe | Effet |
|---|---|
| `- Se déplacer [Utilisateur]` | un cas d'utilisation ; ses acteurs entre crochets, séparés par des virgules |
| cas indenté sous un autre | il est inclus `«include»` (par défaut) |
| `- Allumer l'éclairage (extend)` | indenté : il étend le cas du dessus `«extend»` |
| `acteurs: Utilisateur, Chargeur` | facultatif : fixe l'ordre des acteurs (le premier, acteur principal, est à gauche ; les autres à droite) |

### `## Exigences`

| Syntaxe | Effet |
|---|---|
| `- Nom : texte de l'exigence` | une exigence, numérotée automatiquement E1, E2… |
| exigence indentée sous une autre | elle est contenue dans la précédente (⊕), numérotée E1.1, E1.2… |
| `(derive)` à la fin | indentée : elle dérive de l'exigence du dessus `«deriveReqt»` (flèche pointillée) |
| `prefixe: Ex` | change le préfixe des identifiants (Ex1, Ex1.1…) |
| `[#REQ-04]` | impose un identifiant (ses sous-exigences deviennent REQ-04.1…) |

### Bulles de légende

`{M}` à la fin d'une ligne (contexte, cas d'utilisation ou exigence) ajoute une bulle colorée en haut à droite du bloc, par exemple pour indiquer le champ Matière / Énergie / Information :

```markdown
legende: M=#b7791f, E=#c0392b, I=#2b6cb0

## Exigences
- Masse : La créature doit peser moins de 1 kg. {M}
- Éclairage : Une LED s'allume à l'approche. {I}
- Sécurité : Aucun câble dans les pièces mobiles. {M / E}
```

La couleur vient de la ligne `legende:` (pour `{M / E}`, celle de la première lettre). On peut aussi la donner directement : `{M #b7791f}`. Sans couleur connue, la bulle prend la couleur d'accent du style.

### Positions

`[@120,-40]` à la fin d'une ligne fixe la position de l'élément. L'éditeur l'ajoute tout seul quand on déplace un élément à la souris.

## Générer les diagrammes

```bash
node tools/build.mjs                    # tous les systèmes de systemes/
node tools/build.mjs mon-systeme.md     # seulement ce fichier
node tools/test.mjs                     # vérifie le moteur
```

Pour chaque système, `dist/` reçoit `<système>-contexte.svg`, `<système>-cas-utilisation.svg` et `<système>-exigences.svg`.
Aucune dépendance à installer : Node 18 ou plus suffit. Le script signale les acteurs reliés à aucun cas, les exigences sans texte et les identifiants en double.

À chaque `push` sur `main` qui modifie un fichier de `systemes/`, l'action GitHub **Générer les diagrammes** refait les SVG et les enregistre dans le dépôt.

## Utiliser l'éditeur visuel

En ligne : **https://proussille-edu.github.io/md-to-sysml/** (GitHub Pages, branche `main`, dossier racine).
Hors ligne : ouvrez `index.html` dans un navigateur (un double-clic suffit).

- On tape le Markdown à gauche, le diagramme se dessine en direct ; les onglets **Contexte**, **Cas d'utilisation** et **Exigences** passent d'un diagramme à l'autre.
- On peut **déplacer les éléments** à la souris ; la position est gardée dans le Markdown. **Réorganiser** revient à la disposition automatique.
- Export **.md**, **SVG** et **PNG** du diagramme affiché. Pour versionner un système fait dans l'éditeur, téléchargez le `.md` et ajoutez-le à `systemes/`.

## Non-référencement

Le site n'est pas destiné à apparaître dans les moteurs de recherche :
`index.html` porte une balise `<meta name="robots" content="noindex, nofollow, noarchive, noimageindex">`
et `robots.txt` interdit l'exploration (`Disallow: /`).
GitHub Pages ne permet pas d'ajouter un en-tête HTTP `X-Robots-Tag` ; c'est donc la balise meta qui fait foi.

## Licence

[MIT](LICENSE) : réutilisation, modification et partage libres, en conservant la mention de l'auteur.
