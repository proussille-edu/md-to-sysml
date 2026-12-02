# Trottinette électrique
theme: Mobilité
discipline: Technologie - Cycle 4

## Contexte
- Utilisateur (acteur) : conduit la trottinette
- Piéton (acteur) : est averti par le klaxon
- Chargeur : recharge la batterie
- Route (environnement) : supporte la trottinette
- Pluie (environnement) : mouille la trottinette

## Cas d'utilisation
- Se déplacer [Utilisateur]
  - Démarrer la trottinette (include)
  - Allumer l'éclairage (extend)
- Avertir un piéton [Utilisateur, Piéton]
- Recharger la batterie [Utilisateur, Chargeur]
- Plier la trottinette [Utilisateur]

## Exigences
- Se déplacer en ville : La trottinette doit transporter une personne en ville.
  - Vitesse : La vitesse ne doit pas dépasser 25 km/h.
  - Autonomie : La trottinette doit parcourir au moins 20 km avec une charge.
    - Recharge : La batterie doit se recharger en moins de 5 h. (derive)
  - Masse : La trottinette doit peser moins de 15 kg.
- Sécurité : La trottinette doit être visible de nuit.
  - Éclairage : Un feu avant et un feu arrière doivent éclairer la route.
