# Guide d'utilisation

Ce guide parcourt l'interface de gauche à droite : bibliothèque, vue 3D, puis les six onglets du
panneau de droite.

## 0. Installer l'application

Ouvrez <https://alexlexlexlexlexlex.github.io/lightkey-studio/app/> dans Chrome ou Edge, puis **« Installer l'application »** (barre du haut). L'application
s'ouvre ensuite depuis son icône, fonctionne hors ligne et ouvre les fichiers `.lightkey` et `.step`
par double-clic (clic droit → Ouvrir avec → Lightkey Studio la première fois si Windows le demande).

Pour reprendre un projet commencé ailleurs (par exemple sur `localhost`), enregistrez-le en
`.lightkey` puis ouvrez ce fichier dans l'application installée.

## 1. Importer un modèle

Glissez un fichier dans la vue 3D ou utilisez **Ouvrir / importer…**.

| Logiciel | Export conseillé |
|----------|------------------|
| Fusion 360 | Fichier → Exporter → **STEP** |
| SolidWorks | Enregistrer sous → **STEP AP214** (garde les couleurs) |
| Onshape, Inventor, FreeCAD… | STEP |
| Blender, SketchUp… | glTF binaire (**.glb**) |

Le STEP conserve l'arborescence de l'assemblage et les noms des composants : c'est ce qui permet
l'éclaté par sous-ensemble et des annotations bien nommées.

Dans **Scène → Modèle**, vérifiez une fois :
- **Unité du fichier** : les dimensions affichées doivent correspondre à la réalité.
- **Axe vertical** : si le modèle arrive couché, choisissez « Z vers le haut ».

Vous pouvez aussi déposer une HDRI (`.hdr`, `.exr`) ou un projet `.lightkey`.

## 1 bis. Espace de travail

- **Arborescence** (onglet Scène) : recherche, pastille ● pour masquer une pièce ou un groupe entier,
  double-clic sur un nom pour le renommer, **Isoler** / **Tout voir**.
- **Sélection** : clic sur une pièce ; Ctrl+clic ou Maj+clic pour en ajouter ; double-clic dans la vue
  pour remonter à l'assemblage parent. Les matériaux et réglages s'appliquent à toute la sélection.
- **Manipulateur** : W pour déplacer, E pour tourner, Q pour revenir à la sélection simple ; L bascule
  repère global / local ; S active le magnétisme (pas en mm et en degrés). Il n'apparaît qu'avec
  l'éclatement à 0 %.
- **Copies** : Ctrl+D (ou Maj+D) duplique la sélection (le manipulateur s'active pour la placer) ; clic droit →
  **Réseau** crée des copies en série, linéaires (pas en mm) ou circulaires (autour du centre du modèle).
  Suppr supprime les copies sélectionnées.
- **Clic droit** dans la vue : isoler, masquer, rayons X, recadrer, dupliquer, réseau, copier / coller le
  matériau, réinitialiser la position.
- **Annuler / rétablir** : Ctrl+Z / Ctrl+Y (ou les flèches de la barre du haut).
- **Panneaux** : faites glisser leur bord pour les redimensionner (double-clic = largeur par défaut),
  T et N pour les masquer ; ☀ / ☾ pour le thème clair ou sombre ; Maj+P affiche les performances. Les raccourcis à une touche se désactivent dans l'aide (**?**), qui indique aussi la version et les licences.
- **Langue** : l'interface suit la langue du navigateur ; le bouton **EN / FR** de la barre du haut la change
  (les exports — planche PDF, nomenclature, visionneuse — suivent la langue choisie).
- **?** affiche la liste complète des raccourcis clavier.

## 2. Matériaux

- Cliquez une pièce dans la vue (ou dans la liste **Scène → Pièces**), puis un matériau de la
  bibliothèque. Vous pouvez aussi **glisser** un matériau directement sur une pièce.
- Le bouton **Tout** (au survol d'un matériau) l'applique à toutes les pièces.
- Dans l'onglet **Matériau** (ou « Modifier le matériau de la sélection → » dans Scène) : couleur, rugosité, métallique et le champ **RAL** (ex. `7016`). Les groupes
  repliables donnent accès au reste : **Vernis et reflets** (vernis, anisotropie et sens du brossage,
  velours, irisation), **Paillettes** (peinture métallisée, taille en mm), **Transparence** (opacité,
  transmission, indice, épaisseur, teinte dans la masse) et **Émission** (pièces lumineuses, LED).
- **Textures** : choisissez une image (PNG, JPG, WebP, SVG) pour la couleur, la rugosité, le métallique,
  le relief (normales ou bosselage) ou un masque d'opacité. Le **placement** projette l'image à sa taille
  réelle (boîte, plan, cylindre, sphère — taille du motif en mm) ou suit les UV du fichier ; rotation et
  décalage se règlent en dessous.
- **Matériaux du projet** : « + Enregistrer dans les matériaux du projet » garde le matériau réglé ; il
  apparaît en haut de la bibliothèque (clic ou glisser pour l'appliquer, double-clic pour le renommer).
  Les pièces restent liées : « Mettre à jour » propage une retouche à toutes. **Exporter / Importer**
  (`.lkmat`) les réutilise dans un autre projet.
- **Règles d'attribution** (bas de la bibliothèque) : un nom ou motif (`vis*`, `joint`) → un matériau.
  « Appliquer » habille tout le modèle d'un coup ; les règles servent aussi aux nouvelles pièces d'une révision.
- **Réinitialiser** revient au matériau d'origine du fichier.
- La pastille ● devant chaque pièce la masque ou l'affiche.

### Étiquettes et logos

**Matériau → Étiquettes et logos → + Ajouter un logo**, puis cliquez sur la pièce à l'endroit voulu. Le logo
épouse la surface (cylindres compris) et suit la vue éclatée et la coupe. Réglez largeur (mm), rotation,
opacité et brillance ; « Déplacer » le repositionne d'un clic. Plusieurs étiquettes peuvent se superposer
(↑ / ↓ pour l'ordre des calques). Un SVG reste net dans les rendus 4K.

### Nouvelle révision du fichier

**Scène → Modèle → Importer une nouvelle révision…** remplace la géométrie par la nouvelle version
exportée de la CAO, en conservant matériaux, positions, copies, annotations, cotes, étiquettes, flux,
variantes et vues. Les pièces sont retrouvées par leur nom et leur place dans l'assemblage ; un message
indique combien ont été retrouvées, ajoutées (habillées par les règles) ou ont disparu.

## 3. Lumière et caméra

- **Environnements** : studio clair, sombre ou doux, bijouterie (fond noir, reflets fins pour les
  métaux), fenêtre (intérieur), extérieur, ou votre HDRI. Intensité et rotation.
- **Sources de l'environnement** : « + Source » ajoute une boîte à lumière (rectangle, disque ou anneau)
  dont on règle couleur, intensité, taille et direction. **Reflet…** puis un clic sur le produit place la
  source pour que son reflet tombe exactement à cet endroit.
- **Lumières** : spot (ouverture, bord doux, ombre portée), ponctuelle ou surface, placées autour du
  produit ; « Reflet… » fonctionne aussi pour elles.
- **Arrière-plan** : environnement flouté, couleur unie ou **photo** (cadrée sur le format d'export) ;
  **Sol** : ombre au sol et reflet (force, flou). Ombres et reflet restent sur fond transparent.
- **Caméra** : vues prédéfinies (3/4, face, profils, dessus…), focale de 15 mm à **Ortho**
  (lignes parallèles, idéal pour les élévations et les coupes), vues enregistrées et renommables.
- **Profondeur de champ** : « Choisir le point net… » puis un clic sur la pièce ; l'ouverture (f/1,4 à
  f/22) règle la force du flou.
- **Décentrement** : décale l'image sans incliner la caméra ; « Redresser les verticales » met la caméra
  à l'horizontale et compense, pour des produits hauts aux bords bien parallèles.
- **Style d'image** : exposition, contraste, saturation, température, teinte, vignettage, halo et
  aberration chromatique, avec des préréglages (Catalogue, Contrasté, Chaud…) et les vôtres. Un fond uni
  ou une photo ne sont pas retouchés. Chaque vue enregistrée retient son style, sa profondeur de champ
  et son décentrement.
- Raccourcis : **F** recadre, **Échap** désélectionne ou termine un mode de placement.

### Outils de maillage et qualité STEP

**Scène → Outils de maillage** agit sur les pièces sélectionnées : **Lisser les normales** (les arêtes
plus vives que l'angle restent nettes), **Simplifier** (garder un pourcentage des triangles, pour
alléger un gros assemblage), **Inverser les normales** (pièce noire ou transparente), **Boucher les
trous**, **Séparer en pièces** (chaque morceau d'un maillage devient une pièce) et **Déplier les UV**
(coordonnées de texture propres pour la projection « UV »). Ces opérations sont enregistrées dans le
projet et rejouées à chaque ouverture ; Ctrl+Z les annule et « Revenir à la géométrie d'origine » les
retire toutes. Pour un fichier STEP / IGES, **Scène → Modèle → Maillage** choisit la finesse du
maillage (Grossier à Très fin) : le modèle est recalculé en gardant tout le reste.

## 4. Technique : éclaté, coupe, styles

- **Vue éclatée** : curseur de 0 à 100 %, direction (verticale, radiale, axe X ou Z), écartement,
  et « Éclater par » pièce ou par sous-ensemble.
- **Pièce sélectionnée** : décalage supplémentaire X/Y/Z, pièce fixe, rayons X, masquer, et son
  comportement dans la coupe (tranche pleine, sans remplissage, ou non coupée).
- **Coupe** : plan X, Y ou Z, position, côté conservé, remplissage (couleur de la pièce, hachures,
  couleur unie).
- **Style de rendu** : Réaliste, Argile, Illustration (contours), Trait (dessin noir sur fond blanc).

## 5. Annoter

- **Annotations** : « + Placer » puis cliquez sur les pièces. Chaque clic crée une bulle numérotée,
  renommable et réordonnable. Mode « bulle + texte » ou « bulles numérotées » avec **nomenclature**.
- **Cotes** : encombrement (hauteur, largeur, profondeur) et cotes libres entre deux points. Les
  cotes sont masquées en vue éclatée.
- **Flux de fluide** : « + Nouveau flux », puis cliquez les points du parcours dans l'ordre
  (entrée → sortie). L'option « Placer les points au cœur des tuyaux » centre automatiquement chaque
  point dans le conduit cliqué. Réglez couleur, diamètre, vitesse, sens et goutte-à-goutte.
  Astuce : utilisez la coupe ou les rayons X pour atteindre les conduits internes.
- **Échelle humaine** : silhouette à taille réelle à côté du produit.

## 6. Variantes

Dans **Scène → Variantes**, « + Enregistrer l'état actuel » mémorise les matériaux et les pièces
visibles. ▶ applique une variante ; « Exporter les variantes » produit un PNG par variante dans un zip.

## 7. Exporter

Onglet **Export** :
- **Cadrage** : 16:9, 4:3, 1:1, 4:5, 9:16, A4 ou la vue entière ; le cadre s'affiche dans la vue.
- **Image PNG** jusqu'en 8K, fond transparent possible.
- **Vidéo** : rotation, décomposition (ouverture ou aller-retour), balayage de coupe ; MP4, WebM ou
  séquence PNG ; bouton **Aperçu** pour vérifier avant l'export.
- **Planche A3 (PDF)** : titre, sous-titre, auteur, vue principale ; éclaté et coupe en option.
- **Visionneuse web** : un fichier `.html` unique à envoyer à un client.
- **GLB** : l'état affiché, en mètres réels, pour Twinmotion, Unreal ou Blender.

Les annotations, cotes, flux et la silhouette apparaissent dans les images, vidéos et planches ; le
contour de sélection et l'interface n'y apparaissent jamais.

### Animation

**Animation** (barre du haut) ouvre la timeline sous la vue. « + Clip » ajoute un mouvement : pour
Déplacer, Tourner et Fondu, sélectionnez d'abord les pièces. Glissez une barre pour la décaler, son bord
droit pour l'allonger ; cliquez la règle pour vous placer dans le temps, Espace pour lire. Un clic sur un
clip ouvre ses réglages (début, durée, courbe — dont « Rebond » —, valeurs en mm ou en degrés).
L'**Assistant** crée une animation complète en un clic : rotation 360°, éclaté aller-retour, assemblage par
chute, démontage, approche, révélation en coupe. « Poser par gravité » fait descendre les pièces
sélectionnées jusqu'au sol ou à la pièce en dessous (calcul par boîtes englobantes : une pièce ne
s'emboîte pas dans une autre). Les clips ne modifient pas votre scène : fermer la timeline ou ⟲ la
remet exactement comme avant. Pour la vidéo : **Export → Vidéo → Timeline**, avec un flou de mouvement
optionnel.

### Pendant les exports longs

Après quelques secondes, la fenêtre de progression propose un mini-jeu : la danseuse saute les pianos
(Espace ou flèche haut) et se baisse sous les trompettes (flèche bas). Échap annule toujours l'export ;
le jeu se désactive dans l'aide (**?**). Gardez la fenêtre au premier plan : le navigateur ralentit les
onglets cachés.

### Palette de commandes, traitement par lot et script

**Ctrl+K** ouvre la palette : tapez quelques lettres pour trouver et lancer n'importe quelle action
(vue, export, environnement, matériau, variante, studio, projet récent…). **Export → Traitement par
lot** rend une image par modèle (fichiers ou dossier entier) avec le rendu actuel et les règles de
matériaux du projet, dans un .zip ; le projet ouvert revient à la fin. Pour aller plus loin, l'API
`lightkey` s'utilise dans la console du navigateur (F12) : voir [SCRIPTING.md](SCRIPTING.md).

### Options, studios et configurateur

- **Scène → Options et configurations** : sélectionnez les pièces d'une option puis « + Option de
  pièces » ; sélectionnez l'alternative puis « + Choix » (choisir l'une masque les autres). Pour des
  coloris : sélectionnez les pièces, « + Coloris », changez leur matériau, « + Choix ». Clic sur un choix
  pour l'appliquer, double-clic pour le renommer.
- **Caméra → Studios** : « + Enregistrer le studio » mémorise caméra, lumière, fond, style d'image et
  options choisies. ▶ rappelle un studio ; « Rendre les studios » produit un .zip.
- **Export → Visionneuse et configurateur web** : le fichier .html contient les options, coloris,
  variantes, vues des studios et une coupe réglable ; votre client choisit lui-même.
- **Export → Tour 360° interactif** : 24, 36 ou 72 images dans une page .html qui tourne à la souris ou
  au doigt ; le code `<iframe>` pour votre site est copié dans le presse-papiers.

### Intégration dans une photo

Onglet **Caméra → Intégration dans une photo → + Importer une photo** (JPEG, PNG ou WebP). La photo
devient le fond et fixe le format de l'export (ses proportions, sa taille).

1. **Perspective** : alignez les 2 lignes rouges sur deux arêtes parallèles du sol de la photo (bord de
   table, joints de carrelage, plinthe…) et les 2 bleues sur la direction perpendiculaire ; une
   ligne d'horizon jaune en pointillés se met à jour. Placez le point vert là où le produit doit être
   posé, puis **Caler la caméra**. Sans arêtes exploitables, **Focale de la photo** applique la focale
   lue dans les métadonnées EXIF en gardant la vue actuelle.
2. **Placement** : « Taille dans l'image » rapproche ou éloigne le produit, « Rotation du produit » le
   tourne sur le sol. Pour le déplacer, bougez le point vert puis recalez la caméra.
3. **Lumière** : **Tracer une ombre de la photo** — glissez du pied d'un objet vers le bout de son
   ombre ; un soleil est créé et orienté pareil. **Prendre la couleur** : cliquez une zone éclairée de
   la photo. Réglez hauteur et force du soleil. « La photo éclaire le produit » utilise la photo pour
   les reflets et la lumière ambiante.
4. **Ombres sur la photo** : opacité, douceur et teinte — prenez une teinte proche des ombres de la
   photo plutôt que du noir.
5. **Exporter pour Photoshop (.psd)** : un fichier en calques (photo, ombres en mode Produit / multiplication, reflet,
   produit détouré, masque du produit masqué) à retoucher dans Photoshop, Affinity Photo ou Photopea.
   En moteur « Qualité finale », le calque produit est rendu par tracé de chemins.

Le × à côté de la photo quitte l'intégration (la photo reste dans le projet).

### Packshot premium en un clic

**Export → Packshot premium** : choisissez **Blanc pur**, **Noir profond** ou **Gris doux**. L'application
règle d'un coup le studio (grandes boîtes douces, bandeaux latéraux, contre-jours, tourné avec la
caméra), le fond sans raccord, l'ombre ou le reflet au sol, l'objectif 85 mm, une vue 3/4 légèrement
plongeante aux verticales droites, le format (4:5, 1:1 ou 4:3 selon les proportions du produit), des
couleurs fidèles et les réglages du rendu qualité finale. Vérifiez le cadrage, puis **Rendre le
packshot**. En rendu final, le fond blanc est exposé automatiquement pour sortir en blanc pur. Tout reste
modifiable, et Ctrl+Z revient à l'état précédent.

Le résultat dépend aussi du modèle : des congés et chanfreins réels (les arêtes parfaitement vives ne
captent pas la lumière), des pièces séparées et des matériaux justes font l'essentiel de la qualité.

### Rendu qualité finale, passes et file de rendu

> **Matériaux translucides** (Plastique translucide, verre dépoli…) : la vue rapide les montre presque
> opaques, le rendu final les montre en partie transparents. Pour un boîtier, prenez un plastique opaque ;
> pour vérifier, activez l'**aperçu qualité finale** (l'app le propose avant le rendu).

- **Export → Image PNG → Moteur de rendu** : « Rapide » (instantané) ou « Qualité finale » (tracé de
  chemins : verre, reflets, ombres douces et lumière indirecte exacts). Réglez les **échantillons**
  (plus = moins de bruit), les **rebonds**, les **traversées du verre**, le compromis **caustiques ↔
  lissage**, le **débruitage** et un **temps maximum**. Le **fond studio** (« Cyclo ») reçoit ombres et
  reflets sur un fond uni.
- **Aperçu qualité finale dans la vue** : l'image s'affine en continu ; elle repart de zéro à chaque
  mouvement de caméra ou modification.
- **Zone de rendu → Tracer…** : tracez un rectangle dans la vue ; seul ce détail est rendu, à la même
  définition que l'image entière (idéal pour vérifier un reflet sans tout recalculer).
- **Passes de compositing** : un .zip avec beauté, alpha, ombres seules, profondeur, normales,
  occlusion ambiante et masques par pièce / par matériau (couleurs listées dans `id_colours.csv`).
- **File de rendu** : cochez des vues, des variantes et des environnements ; toutes les combinaisons
  sont rendues et nommées selon le modèle (`{model}_{view}_{variant}_{env}`), dans un .zip.
- Limites : la coupe et le style trait ne sont pas pris en charge par le moteur final ; les vidéos
  utilisent le moteur rapide.

## 8. Projets et sauvegarde

- **Enregistrer** crée un fichier `.lightkey` (modèle, matériaux, vues, annotations, réglages).
- **Projets** (barre du haut, ou le logo) ouvre l'**accueil** : vos projets récents avec une vignette,
  la date et la taille. Chaque modèle que vous ouvrez devient un projet **sauvegardé automatiquement**
  dans le navigateur ; ouvrir un autre modèle crée un nouveau projet, l'ancien reste dans la liste.
  Survolez une vignette pour **renommer**, **dupliquer** ou **supprimer** un projet. Le dernier projet
  est rouvert au démarrage ; au premier lancement, l'accueil propose d'ouvrir un fichier ou la démo
  (une démo n'est enregistrée qu'une fois modifiée).
- Le pied de l'accueil indique l'espace utilisé : le navigateur peut effacer ces données s'il manque de
  place, gardez vos projets importants en `.lightkey`.
- `/app/?demo` ouvre une session isolée avec le modèle de démonstration (rien n'y est sauvegardé, la
  barre d'état le rappelle).
- Après l'ouverture d'un nouveau modèle, le message propose **Annuler** pour revenir au projet précédent.
  Dans une session de démonstration (`?demo`), une confirmation est demandée avant de remplacer une scène
  modifiée, et **Scène → Modèle → ↶ Rétablir la scène précédente** reste disponible ensuite.
- Les fichiers ouverts sont vérifiés : un fichier illisible ou mal formé est refusé sans toucher à la
  scène. Si l'interface affiche malgré tout un écran d'erreur, **Recharger** suffit le plus souvent ;
  **Réinitialiser la session** évite de rouvrir le projet en cause au démarrage (l'accueil s'affiche ;
  aucun projet n'est effacé, supprimez-le depuis l'accueil s'il pose problème).
- Si la carte graphique se réinitialise (veille, changement d'écran), la vue 3D se met en pause puis
  reprend ; sinon, cliquez **Relancer l'affichage**. Votre travail reste intact.
- Sur tablette, les panneaux s'ouvrent par-dessus la vue ; sur téléphone, l'application permet surtout de
  regarder le modèle.

## Limites connues

- Avec un fond transparent, le verre peut paraître laiteux à l'export.
- Les très gros assemblages (plusieurs millions de triangles) ralentissent les styles à contours.
