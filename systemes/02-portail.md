# Portail automatique
theme: Domotique
style: feutre
discipline: Technologie - Cycle 4

## Contexte
- Utilisateur (acteur) : commande l'ouverture
- Véhicule : passe le portail
- Réseau électrique : alimente le moteur
- Obstacle : est détecté
- Vent (environnement) : pousse les vantaux

## Cas d'utilisation
- Ouvrir le portail [Utilisateur]
  - S'identifier avec la télécommande (include)
  - Allumer le feu clignotant (include)
- Fermer le portail [Utilisateur]
  - Détecter un obstacle (include)
  - Arrêter le portail en urgence (extend)
- Alimenter le système [Réseau électrique]

## Exigences
prefixe: Ex
- Ouvrir et fermer : Le portail doit s'ouvrir et se fermer à distance.
  - Portée : La télécommande doit fonctionner jusqu'à 30 m.
  - Durée : L'ouverture doit durer moins de 20 s.
- Sécurité : Le portail ne doit blesser personne.
  - Obstacle : Le portail doit s'arrêter si un obstacle est détecté. (derive)
  - Signalisation : Un feu doit clignoter pendant le mouvement.
