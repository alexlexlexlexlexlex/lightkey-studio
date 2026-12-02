# Lightkey Studio — rendu produit, vues éclatées et coupes, gratuit dans le navigateur

[![Ouvrir l'application](https://img.shields.io/badge/Ouvrir%20l'application-0ea5e9?style=for-the-badge)](https://alexlexlexlexlexlex.github.io/lightkey-studio/app/)
[![Site](https://img.shields.io/badge/Site-18181b?style=for-the-badge)](https://alexlexlexlexlexlex.github.io/lightkey-studio/fr/)
[![Licence MIT](https://img.shields.io/badge/Licence-MIT-22c55e?style=for-the-badge)](LICENSE)

![Vue éclatée annotée rendue avec Lightkey Studio](public/media/hero.jpg)

**Un studio de visualisation produit gratuit et open source qui tourne dans le navigateur.** Importez un modèle CAO ou un maillage, habillez-le de matériaux PBR, éclairez-le en studio ou avec une HDRI, puis produisez packshots, vues éclatées, coupes, planches techniques annotées, vidéos de présentation et visionneuses 3D à partager — sans rien installer.

**▶ Ouvrir l'application : <https://alexlexlexlexlexlex.github.io/lightkey-studio/app/>** · site : <https://alexlexlexlexlexlex.github.io/lightkey-studio/fr/> — ou l'installer comme un logiciel (voir ci-dessous).

Construit avec [three.js](https://threejs.org), [React Three Fiber](https://r3f.docs.pmnd.rs) et [Tailwind CSS](https://tailwindcss.com).

> 🇬🇧 English version: [README.md](README.md)

---

## Fonctionnalités

**Import**
- Glisser-déposer de fichiers **STEP / IGES** (Fusion 360, SolidWorks, Onshape…), convertis en arrière-plan par OpenCascade : arborescence d'assemblage, noms des composants et couleurs CAO conservés.
- **glTF / GLB**, **OBJ** (+ MTL et textures). L'unité réelle est détectée (ou réglable) pour des cotes justes.

**Matériaux et éclairage**
- Bibliothèque PBR : acier galvanisé (fleurage procédural), fibre de verre, aluminium, thermolaqué, métal brossé, chrome, or, aluminium anodisé, plastiques, caoutchouc, verre, verre fumé, bois, céramique.
- Réglages par pièce (couleur, rugosité, métallique, transmission, indice de réfraction, vernis) et saisie d'une teinte **RAL Classic**.
- Nouveaux types : peinture métallisée à paillettes, peinture nacrée, laque, plastique translucide, polycarbonate, verre dépoli, inox brossé, cuivre, laiton, fibre de carbone, tissu, lumineux (LED) ; réglages avancés (vernis, anisotropie, velours, irisation, transmission, teinte dans la masse, émission).
- **Textures** (couleur, rugosité, métallique, normales, bosselage, masque d'opacité) projetées **à taille réelle** en millimètres (boîte, plan, cylindre, sphère) ou selon les UV du fichier.
- **Étiquettes et logos** (PNG, SVG, JPG) projetés sur les pièces, sur plusieurs calques ; ils suivent la vue éclatée et la coupe.
- **Matériaux du projet** réutilisables et mis à jour d'un clic sur toutes les pièces liées, export / import `.lkmat`.
- **Règles d'attribution** par nom de pièce et **import de révision** : réimportez la nouvelle version du fichier CAO en gardant matériaux, positions, annotations, étiquettes, variantes et vues.
- **Éclairage** : studios clair, sombre et doux, bijouterie, fenêtre (intérieur), HDRI extérieure ou la vôtre ; **sources ajoutées dans l'environnement** (boîtes à lumière, bandeaux, anneaux) et **placement d'un reflet d'un clic** sur la pièce ; **lumières physiques** (spot avec ombre douce, ponctuelle, surface).
- **Fonds** : environnement flouté, couleur unie ou **photo** ; ombre au sol, ombres des lumières et **sol réfléchissant**, aussi sur fond transparent.
- **Styles d'image** (exposition, contraste, saturation, balance des blancs, vignettage, halo, aberration chromatique) avec préréglages ; chaque vue enregistrée garde le sien.
- **Caméra** : profondeur de champ avec choix du point net, **décentrement** et redressement des verticales en un clic.
- **Animation** : timeline de clips (déplacer, tourner, fondu, éclaté, coupe, caméra, vues, mise au point, lumière, studios), courbes d'accélération et rebond, assistant (rotation 360°, éclaté, assemblage par chute, démontage, approche, révélation en coupe), pose par gravité et flou de mouvement à l'export vidéo.
- **Options et coloris** (pièces interchangeables, finitions par pièce) créés depuis la sélection avec un assistant, **studios** (plans complets rappelés et rendus d'un clic), **configurateur web** à envoyer au client et **tour 360° interactif** à intégrer sur un site.
- **Intégration dans une photo** : importez une photo, alignez des lignes de fuite sur son sol et la caméra retrouve sa perspective (ou prend la focale de ses données EXIF) ; posez, dimensionnez et tournez le produit sur le sol de la photo, tracez une de ses ombres pour orienter le soleil, prenez la couleur de la lumière dans l'image, laissez la photo éclairer les reflets, réglez teinte et douceur des ombres — puis **export Photoshop en calques (.psd)** : photo, ombres (produit), reflet, produit détouré et son masque, pour Photoshop, Affinity Photo ou Photopea.
- **Outils de maillage et automatisation** : lisser / inverser les normales, simplifier, boucher les trous, séparer, déplier les UV (rejoués sur les fichiers d'origine), finesse du maillage STEP, palette de commandes (Ctrl+K), rendu par lot de tout un dossier et API de script.
- **Packshot premium en un clic** : blanc pur, noir profond ou gris doux — studio doux dédié, fond sans raccord avec ombre douce (ou sol brillant), objectif 85 mm, vue 3/4 aux verticales droites, couleurs fidèles et réglages qualité finale ; le fond blanc est exposé automatiquement en blanc pur.
- **Rendu qualité finale** par tracé de chemins (verre, reflets, ombres douces, lumière indirecte, profondeur de champ physique), avec **aperçu progressif dans la vue**, **rendu d'une zone**, **passes de compositing** (alpha, ombres, profondeur, normales, occlusion, masques) et **file de rendu** vues × variantes × environnements.
- Cliquez une pièce puis un matériau, ou glissez le matériau sur la pièce.
- Studio clair / studio sombre et HDRI extérieure, ou votre propre `.hdr` / `.exr` ; intensité, rotation, flou du fond, fond uni, ombre au sol, tone mapping AgX / ACES / neutre.

**Communication technique**
- **Vues éclatées** : verticale, radiale ou par axe, par pièce ou par sous-ensemble, avec décalages manuels et pièces fixes.
- **Coupes** avec tranche remplie (couleur de la pièce, hachures ou couleur unie), réglables pièce par pièce.
- **Styles de rendu** : réaliste, argile, illustration (couleurs + contours), trait ; pièces en **rayons X**.
- **Annotations** : bulles numérotées reliées aux pièces, qui suivent l'éclaté, et nomenclature en légende.
- **Cotes** : encombrement (largeur, hauteur, profondeur) et cotes libres entre deux points, en unités réelles ; **silhouette humaine** à l'échelle.
- **Flux de fluide animés** le long des conduits (points centrés automatiquement dans les tuyaux), avec goutte-à-goutte optionnel.
- **Variantes** : coloris et configurations enregistrés, appliqués en un clic ou exportés en lot.

**Sorties**
- PNG jusqu'en 8K avec cadres (16:9, 4:3, 1:1, 4:5, 9:16, A4), fond transparent possible.
- **Vidéo** : rotation, éclatement / réassemblage, balayage de coupe — rendu image par image en **MP4 (H.264)**, **WebM** ou **séquence PNG**.
- **Planche A3 en PDF** : vue d'ensemble, éclaté, coupe et cartouche (nomenclature, finitions, encombrement).
- **Visionneuse web autonome** : un seul fichier `.html` que vos clients ouvrent dans n'importe quel navigateur.
- **Export GLB** de l'état affiché, en mètres réels (Twinmotion, Unreal, Blender…).
- **Projets** : un accueil avec vos projets récents (vignettes, renommer, dupliquer, supprimer), chacun sauvegardé automatiquement dans le navigateur ; fichiers `.lightkey` (modèle, matériaux, vues et réglages réunis) pour les partager ou les archiver.

### Fiable et sûr

Rien ne quitte votre ordinateur. Les fichiers importés sont vérifiés avant d'être utilisés, un
modèle ne va jamais chercher de ressources sur Internet, votre travail non enregistré n'est jamais
remplacé sans confirmation (et peut être rétabli), et les visionneuses envoyées aux clients sont des
fichiers autonomes qui ne peuvent pas exécuter de code injecté.

## Installer comme une application

Ouvrez <https://alexlexlexlexlexlex.github.io/lightkey-studio/app/> dans **Chrome** ou **Edge** et cliquez **« Installer l'application »** dans la barre du
haut (ou l'icône d'installation dans la barre d'adresse). Vous obtenez :

- une icône sur le bureau / dans le menu Démarrer et une fenêtre dédiée,
- un fonctionnement **hors ligne** après le premier lancement (le convertisseur STEP compris),
- l'ouverture des fichiers `.lightkey`, `.step`, `.stp`, `.iges`, `.glb`, `.gltf` et `.obj` par double-clic,
- les mises à jour automatiques à chaque nouvelle version publiée.

Tout reste sur votre ordinateur : aucun fichier n'est envoyé en ligne. L'application installée a sa
propre sauvegarde automatique, distincte des autres sessions du navigateur : passez par
**Enregistrer** / les fichiers `.lightkey` pour transférer un projet.

### Application de bureau

Des installateurs Windows, macOS et Linux sont construits à partir du même code avec Tauri :
double-clic sur les fichiers `.lightkey` / `.step` et boîtes « Enregistrer sous » du système. Voir
[docs/DESKTOP.md](docs/DESKTOP.md) (téléchargement, premier lancement d'une app non signée, compilation).

## Lancer depuis le code source

Prérequis : [Node.js](https://nodejs.org) 20 ou plus récent.

```bash
git clone https://github.com/alexlexlexlexlexlex/lightkey-studio.git
cd lightkey-studio
npm install      # copie aussi le moteur OpenCascade dans public/occt
npm run dev      # http://localhost:5173
```

Version de production (fichiers statiques dans `dist/`, hébergeables n'importe où) :

```bash
npm run build
npm run preview
```

Ouvrez `/app/?demo` pour une session isolée, sans lecture ni écriture de la sauvegarde automatique.

## Documentation

- [Guide d'utilisation](docs/GUIDE_UTILISATEUR.md)
- [Architecture (en anglais)](docs/ARCHITECTURE.md)
- [Format de projet `.lightkey` (en anglais)](docs/PROJECT_FORMAT.md)
- [Feuille de route (en anglais)](ROADMAP.md)
- [Contribuer](CONTRIBUTING.md)

## Licence

[MIT](LICENSE). Les composants tiers conservent leur licence, notamment OpenCascade / occt-import-js (LGPL-2.1) et Mediabunny (MPL-2.0) — voir [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
