"""Generates the static landing pages (index.html in English, fr/index.html in French).

Edit the CONTENT dictionaries below, then run:  python scripts/make-landing.py
The pages are plain HTML (indexable without JavaScript) with Open Graph tags and JSON-LD
(SoftwareApplication, SoftwareSourceCode, FAQPage) for search and answer engines.
"""
import json
from html import escape

SITE = 'https://alexlexlexlexlexlex.github.io/lightkey-studio/'
REPO = 'https://github.com/alexlexlexlexlexlex/lightkey-studio'
VERSION = '0.17.5'
# desktop installers linked from the page: the latest PUBLISHED release (a draft's files are not public yet)
DESKTOP_VERSION = '0.17.4'

CONTENT = {
    'en': {
        'path': 'index.html', 'url': SITE, 'locale': 'en_US', 'rel': './',
        'title': 'Lightkey Studio – Free 3D product rendering & exploded views',
        'description': 'Free, open-source product visualization in your browser: import STEP, glTF or OBJ, apply PBR materials, '
                       'create exploded views, cross-sections, annotations, videos and PDF presentation boards.',
        'nav': ['Features', 'Formats', 'Install', 'FAQ', 'Français'],
        'eyebrow': 'Free & open source · runs in your browser',
        'h1': 'Product rendering, exploded views and cross-sections — in your browser',
        'lead': 'Lightkey Studio turns your CAD models into packshots, annotated technical views, turntable videos and '
                'presentation boards. Import STEP files from Fusion 360, SolidWorks or Onshape, apply realistic materials '
                'and export — no installation, no account, your files never leave your computer.',
        'cta_app': 'Open the app', 'cta_code': 'View on GitHub', 'cta_download': 'Download the desktop app:',
        'mobile_note': 'Designed for a computer: on a phone you can view the demo, editing needs a mouse and a wide screen.',
        'note': 'Works in Chrome, Edge, Firefox and Safari · desktop app for Windows, macOS and Linux · works offline once installed',
        'hero_alt': 'Exploded view of an insulated bottle with numbered callouts, rendered in Lightkey Studio',
        'gallery_title': 'What you can make',
        'gallery_sub': 'Every image below was rendered by Lightkey Studio from the built-in demo model.',
        'gallery': [
            ('media/hero.jpg', 'Exploded view with callouts that follow the parts.'),
            ('media/section.jpg', 'Cross-section with filled caps and real-world dimensions.'),
            ('media/technical.jpg', 'Line-drawing style with a numbered parts list.'),
        ],
        'features_title': 'Features',
        'features_sub': 'Everything a product designer needs to present a product, from the first STEP export to the client deck.',
        'features': [
            ('STEP & CAD import', 'Drop STEP/IGES files from Fusion 360, SolidWorks, Onshape or FreeCAD. The assembly tree, part names and colours are kept. glTF/GLB and OBJ are supported too.'),
            ('PBR material library', 'Galvanised steel, aluminium, powder coat, metallic paint with flakes, pearl, carbon fibre, translucent plastics, frosted glass, LED… with a RAL Classic colour picker and every physical parameter.'),
            ('Textures, labels & logos', 'Texture maps projected at their real size in millimetres, and PNG/SVG logos placed on parts that follow the exploded view and the section.'),
            ('Material library & revisions', 'Save tuned materials, assign them by part name, and re-import a new CAD revision without losing materials, annotations or views.'),
            ('Studio lighting & image', 'Studio, jewellery and interior presets or your own HDRI, soft boxes and click-to-place highlights, spot and area lights, backplate photos, reflective floor, depth of field and image styles.'),
            ('Exploded views', 'Vertical, radial or per-axis explosions, per part or per sub-assembly, with manual offsets and fixed parts.'),
            ('Cross-sections', 'Cut through the product along any axis; cut faces are filled with the part colour, hatching or a solid colour.'),
            ('Annotations & dimensions', 'Numbered callouts with a bill of materials, overall and point-to-point dimensions in real units, human scale figure.'),
            ('Technical styles', 'Realistic, clay, illustration (colours + outlines) and line-drawing styles, plus X-ray parts to show what is inside.'),
            ('Animated fluid flows', 'Draw a flow through pipes and ducts; it is animated in videos and stays readable on still images.'),
            ('Web configurator & 360° spin', 'Send clients a single .html where they choose options and colourways, switch views and cut the product — or embed an interactive 360° spin on your website.'),
            ('One-click premium packshots', 'Pure white, deep black or soft grey: studio light, seamless backdrop, soft shadow or floor reflection, 85 mm lens, straight verticals and final-quality settings in a single click.'),
            ('Final-quality rendering', 'Progressive path tracing for accurate glass, reflections and soft shadows, live preview, region renders, compositing passes and a render queue for every view, variant and studio.'),
            ('Product in a photo', 'Match the camera to any photo from its vanishing lines or EXIF focal length, set the product on its ground, aim the sun from a shadow in the picture and export a layered PSD for Photoshop.'),
            ('Animation timeline', 'Move, rotate and fade parts, explode, cut, fly the camera and switch studios on a timeline; one-click drop assembly, disassembly and reveal animations with motion blur.'),
            ('Video export', 'Turntable, explode / reassemble and section sweeps, rendered frame by frame to MP4, WebM or a PNG sequence.'),
            ('A3 PDF boards', 'One click builds a presentation board: overview, exploded view, section and a title block with parts list and finishes.'),
            ('Shareable 3D viewer', 'Export a single .html file your clients open in any browser to rotate the product, explode it and read the callouts.'),
            ('GLB export & variants', 'Save colourways and configurations, batch-export them, and send the current state in real metres to Twinmotion, Unreal or Blender.'),
            ('Pro workspace', 'Undo / redo, scene tree with search and isolate, move / rotate gizmo with snapping, duplicates and patterns, keyboard shortcuts, light theme.'),
        ],
        'formats_title': 'Supported formats',
        'formats_head': ['', 'Import', 'Export'],
        'formats': [
            ('CAD', 'STEP (.step, .stp), IGES (.iges, .igs)', '—'),
            ('Meshes', 'glTF / GLB, OBJ + MTL', 'GLB (metres)'),
            ('Environments', 'HDR, EXR', '—'),
            ('Images & video', '—', 'PNG up to 8K, MP4, WebM, PNG sequence'),
            ('Documents', '—', 'A3 PDF board, stand-alone HTML viewer'),
            ('Projects', '.lightkey', '.lightkey'),
        ],
        'install_title': 'Install it on your computer',
        'download_sub': 'The desktop app: its own window, works offline, opens .lightkey and .step files with a double-click.',
        'download_os': ['Windows', 'macOS', 'Linux'],
        'download_hint': ['Installer (.exe)', 'Intel & Apple silicon (.dmg)', 'AppImage'],
        'download_more': 'Other packages (.msi, .deb, .rpm) and all versions on the <a href="{releases}">releases page</a>. '
                         'The apps are not signed yet: see <a href="{first}">the first launch</a> (one extra click).',
        'browser_title': 'Or install it from your browser',
        'install_steps': [
            'Open <a href="./app/">the app</a> in <strong>Chrome</strong> or <strong>Edge</strong>.',
            'Click <strong>“Install the app”</strong> in the top bar (or the install icon in the address bar).',
            'Launch it from your desktop or Start menu. It works offline and opens .lightkey and .step files with a double-click.',
        ],
        'install_note': 'Prefer to run it yourself? Clone the repository and run <code>npm install</code> then <code>npm run dev</code>.',
        'faq_title': 'Frequently asked questions',
        'faq': [
            ('Is Lightkey Studio free?', 'Yes. It is free and open source under the MIT license. There is no account, subscription or watermark.'),
            ('Do I need to install anything?', 'No. It runs in a modern web browser. You can also download the desktop app for Windows, macOS or Linux, or install it from Chrome or Edge, to use it offline.'),
            ('Are my CAD files uploaded to a server?', 'No. Everything is processed locally in your browser, including the STEP conversion, which runs in WebAssembly on your machine.'),
            ('Which CAD software does it work with?', 'Any software that exports STEP or IGES — Fusion 360, SolidWorks, Onshape, Inventor, CATIA, Creo, FreeCAD — plus glTF/GLB and OBJ meshes from Blender or SketchUp.'),
            ('Can it make exploded views and cross-sections?', 'Yes. Exploded views can be animated and exported to video; sections have filled or hatched caps and can be swept in animations.'),
            ('Is it an alternative to commercial renderers such as KeyShot?', 'It covers a common subset for product presentation — materials, studio lighting, exploded views, sections, annotations, video and PDF output — for free and in the browser. It does not aim to replace a full offline path tracer for final photorealistic renders.'),
            ('Can I use it with Twinmotion, Unreal or Blender?', 'Yes. Export the current state (exploded view, variant, materials) as a GLB in real metres and import it there for context scenes and final renders.'),
            ('Is the interface available in English?', 'Yes. The interface is in English and French: it follows your browser language and can be switched at any time from the top bar. Exports such as the PDF board and parts list follow the chosen language.'),
            ('Can I contribute?', 'Yes — bug reports, translations and pull requests are welcome on GitHub. See the roadmap for planned features.'),
        ],
        'footer_made': 'Lightkey Studio is an independent open-source project (MIT license).',
        'footer_tm': 'KeyShot, Fusion 360, SolidWorks, Onshape, Twinmotion, Unreal Engine and Blender are trademarks of their respective owners. Lightkey Studio is not affiliated with them.',
        'links': [('Source code', REPO), ('Roadmap', REPO + '/blob/main/ROADMAP.md'), ('User guide', REPO + '/blob/main/docs/USER_GUIDE.md'), ('Report an issue', REPO + '/issues')],
    },
    'fr': {
        'path': 'fr/index.html', 'url': SITE + 'fr/', 'locale': 'fr_FR', 'rel': '../',
        'title': 'Lightkey Studio – Rendu 3D produit et vues éclatées gratuits',
        'description': 'Logiciel gratuit et open source de visualisation produit dans le navigateur : import STEP, glTF ou OBJ, matériaux PBR, '
                       'vues éclatées, coupes, annotations, vidéos et planches PDF.',
        'nav': ['Fonctionnalités', 'Formats', 'Installation', 'FAQ', 'English'],
        'eyebrow': 'Gratuit et open source · dans votre navigateur',
        'h1': 'Rendu produit, vues éclatées et coupes — directement dans le navigateur',
        'lead': 'Lightkey Studio transforme vos modèles CAO en packshots, vues techniques annotées, vidéos de présentation et '
                'planches PDF. Importez vos STEP depuis Fusion 360, SolidWorks ou Onshape, appliquez des matériaux réalistes et '
                'exportez — sans installation, sans compte, vos fichiers ne quittent jamais votre ordinateur.',
        'cta_app': "Ouvrir l'application", 'cta_code': 'Voir sur GitHub', 'cta_download': 'Télécharger l’application de bureau :',
        'mobile_note': 'Conçu pour un ordinateur : sur téléphone vous pouvez regarder la démo, l’édition demande une souris et un grand écran.',
        'note': 'Chrome, Edge, Firefox et Safari · appli de bureau Windows, macOS et Linux · fonctionne hors ligne une fois installé',
        'hero_alt': 'Vue éclatée annotée d’une gourde isotherme, rendue avec Lightkey Studio',
        'gallery_title': 'Ce que vous pouvez produire',
        'gallery_sub': 'Toutes ces images ont été rendues par Lightkey Studio à partir du modèle de démonstration.',
        'gallery': [
            ('media/hero.jpg', 'Vue éclatée avec bulles reliées aux pièces.'),
            ('media/section.jpg', 'Coupe avec tranches remplies et cotes réelles.'),
            ('media/technical.jpg', 'Style trait avec nomenclature numérotée.'),
        ],
        'features_title': 'Fonctionnalités',
        'features_sub': "Tout ce qu'il faut pour présenter un produit, de l'export STEP à la présentation client.",
        'features': [
            ('Import STEP et CAO', 'Glissez vos STEP/IGES depuis Fusion 360, SolidWorks, Onshape ou FreeCAD : arborescence, noms des pièces et couleurs conservés. glTF/GLB et OBJ aussi.'),
            ('Bibliothèque de matériaux PBR', 'Acier galvanisé, aluminium, thermolaqué, peinture métallisée à paillettes, nacre, carbone, plastiques translucides, verre dépoli, LED… nuancier RAL Classic et tous les paramètres physiques.'),
            ('Textures, étiquettes et logos', 'Textures projetées à leur taille réelle en millimètres, logos PNG/SVG posés sur les pièces qui suivent l’éclaté et la coupe.'),
            ('Matériaux du projet et révisions', 'Matériaux réglés réutilisables, attribution par nom de pièce, et réimport d’une nouvelle révision CAO sans perdre matériaux, annotations ni vues.'),
            ('Éclairage et image', 'Studios, bijouterie, intérieur ou votre HDRI, boîtes à lumière et reflets placés d’un clic, spots et surfaces, fond photo, sol réfléchissant, profondeur de champ et styles d’image.'),
            ('Vues éclatées', 'Éclatement vertical, radial ou par axe, par pièce ou par sous-ensemble, avec décalages manuels et pièces fixes.'),
            ('Coupes', 'Coupez le produit selon n’importe quel axe ; la tranche est remplie (couleur de la pièce, hachures ou couleur unie).'),
            ('Annotations et cotes', 'Bulles numérotées et nomenclature, cotes d’encombrement et cotes libres en unités réelles, silhouette humaine à l’échelle.'),
            ('Styles techniques', 'Réaliste, argile, illustration (couleurs + contours) et trait, plus des pièces en rayons X pour montrer l’intérieur.'),
            ('Flux de fluide animés', 'Tracez un flux dans les conduits : il est animé dans les vidéos et reste lisible sur une image fixe.'),
            ('Configurateur web et tour 360°', 'Envoyez à vos clients un seul fichier .html où ils choisissent options et coloris, changent de vue et coupent le produit — ou intégrez un tour 360° interactif à votre site.'),
            ('Packshot premium en un clic', 'Blanc pur, noir profond ou gris doux : lumière de studio, fond sans raccord, ombre douce ou reflet au sol, objectif 85 mm, verticales droites et réglages qualité finale en un seul clic.'),
            ('Rendu qualité finale', 'Tracé de chemins progressif pour un verre, des reflets et des ombres douces exacts, aperçu en direct, rendu de zone, passes de compositing et file de rendu pour chaque vue, variante et studio.'),
            ('Intégration dans une photo', 'Calez la caméra sur n’importe quelle photo grâce à ses lignes de fuite ou sa focale EXIF, posez le produit sur son sol, orientez le soleil d’après une ombre et exportez un PSD en calques pour Photoshop.'),
            ('Timeline d’animation', 'Déplacez, tournez et faites apparaître les pièces, éclatez, coupez, faites voler la caméra et changez de studio ; assemblages par chute, démontages et révélations en un clic, avec flou de mouvement.'),
            ('Export vidéo', 'Rotation, éclatement / réassemblage et balayage de coupe, rendus image par image en MP4, WebM ou séquence PNG.'),
            ('Planches A3 en PDF', 'Un clic génère une planche : vue d’ensemble, éclaté, coupe et cartouche avec nomenclature et finitions.'),
            ('Visionneuse 3D à partager', 'Un seul fichier .html que vos clients ouvrent dans n’importe quel navigateur pour tourner, éclater et lire les annotations.'),
            ('Export GLB et variantes', 'Enregistrez coloris et configurations, exportez-les en lot, et envoyez l’état affiché en mètres réels vers Twinmotion, Unreal ou Blender.'),
            ('Espace de travail pro', 'Annuler / rétablir, arborescence avec recherche et isolement, manipulateur avec magnétisme, copies et réseaux, raccourcis clavier, thème clair.'),
        ],
        'formats_title': 'Formats pris en charge',
        'formats_head': ['', 'Import', 'Export'],
        'formats': [
            ('CAO', 'STEP (.step, .stp), IGES (.iges, .igs)', '—'),
            ('Maillages', 'glTF / GLB, OBJ + MTL', 'GLB (mètres)'),
            ('Environnements', 'HDR, EXR', '—'),
            ('Images et vidéo', '—', 'PNG jusqu’en 8K, MP4, WebM, séquence PNG'),
            ('Documents', '—', 'Planche A3 PDF, visionneuse HTML autonome'),
            ('Projets', '.lightkey', '.lightkey'),
        ],
        'install_title': 'L’installer sur votre ordinateur',
        'download_sub': 'L’application de bureau : sa propre fenêtre, fonctionne hors ligne, ouvre les .lightkey et .step par double-clic.',
        'download_os': ['Windows', 'macOS', 'Linux'],
        'download_hint': ['Installateur (.exe)', 'Intel et Apple silicon (.dmg)', 'AppImage'],
        'download_more': 'Autres paquets (.msi, .deb, .rpm) et toutes les versions sur la <a href="{releases}">page des versions</a>. '
                         'Les applis ne sont pas encore signées : voir <a href="{first}">le premier lancement</a> (un clic de plus).',
        'browser_title': 'Ou l’installer depuis le navigateur',
        'install_steps': [
            'Ouvrez <a href="../app/">l’application</a> dans <strong>Chrome</strong> ou <strong>Edge</strong>.',
            'Cliquez <strong>« Installer l\'application »</strong> dans la barre du haut (ou l’icône d’installation de la barre d’adresse).',
            'Lancez-la depuis le bureau ou le menu Démarrer : elle fonctionne hors ligne et ouvre les .lightkey et .step par double-clic.',
        ],
        'install_note': 'Vous préférez l’héberger vous-même ? Clonez le dépôt puis lancez <code>npm install</code> et <code>npm run dev</code>.',
        'faq_title': 'Questions fréquentes',
        'faq': [
            ('Lightkey Studio est-il gratuit ?', 'Oui, gratuit et open source sous licence MIT, sans compte, sans abonnement et sans filigrane.'),
            ('Faut-il installer quelque chose ?', 'Non, il fonctionne dans un navigateur récent. Vous pouvez aussi télécharger l’application de bureau pour Windows, macOS ou Linux, ou l’installer depuis Chrome ou Edge, pour l’utiliser hors ligne.'),
            ('Mes fichiers CAO sont-ils envoyés sur un serveur ?', 'Non. Tout est traité localement dans le navigateur, y compris la conversion STEP, qui tourne en WebAssembly sur votre machine.'),
            ('Avec quels logiciels de CAO fonctionne-t-il ?', 'Tout logiciel qui exporte en STEP ou IGES — Fusion 360, SolidWorks, Onshape, Inventor, CATIA, Creo, FreeCAD — ainsi que les maillages glTF/GLB et OBJ de Blender ou SketchUp.'),
            ('Peut-il faire des vues éclatées et des coupes ?', 'Oui. Les vues éclatées s’animent et s’exportent en vidéo ; les coupes ont des tranches remplies ou hachurées et peuvent être balayées en animation.'),
            ('Est-ce une alternative aux logiciels de rendu commerciaux comme KeyShot ?', 'Il couvre gratuitement et dans le navigateur l’essentiel de la présentation produit — matériaux, studio, éclatés, coupes, annotations, vidéo et PDF. Il ne cherche pas à remplacer un moteur de rendu photoréaliste hors ligne pour les visuels finaux.'),
            ('Peut-on l’utiliser avec Twinmotion, Unreal ou Blender ?', 'Oui : exportez l’état affiché (éclaté, variante, matériaux) en GLB, en mètres réels, puis importez-le pour la mise en situation et le rendu final.'),
            ('L’interface est-elle en français ?', 'Oui. L’interface existe en français et en anglais : elle suit la langue du navigateur et se change à tout moment depuis la barre du haut. Les exports (planche PDF, nomenclature) suivent la langue choisie.'),
            ('Peut-on contribuer ?', 'Oui : signalements, traductions et pull requests sont les bienvenus sur GitHub. La feuille de route liste les prochaines fonctionnalités.'),
        ],
        'footer_made': 'Lightkey Studio est un projet open source indépendant (licence MIT).',
        'footer_tm': 'KeyShot, Fusion 360, SolidWorks, Onshape, Twinmotion, Unreal Engine et Blender sont des marques de leurs propriétaires respectifs. Lightkey Studio n’y est pas affilié.',
        'links': [('Code source', REPO), ('Feuille de route', REPO + '/blob/main/ROADMAP.md'), ("Guide d'utilisation", REPO + '/blob/main/docs/GUIDE_UTILISATEUR.md'), ('Signaler un problème', REPO + '/issues')],
    },
}


def page(lang: str) -> str:
    c = CONTENT[lang]
    other = 'fr' if lang == 'en' else 'en'
    rel = c['rel']
    ids = ['features', 'formats', 'install', 'faq']
    nav = ''.join(
        f'<a class="hide-sm" href="#{i}">{escape(t)}</a>' for i, t in zip(ids, c['nav'][:4])
    ) + f'<a href="{rel}{"fr/" if lang == "en" else ""}" hreflang="{other}">{escape(c["nav"][4])}</a>'
    nav += f'<a href="{REPO}">GitHub</a>'

    jsonld = {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'SoftwareApplication',
                '@id': SITE + '#app',
                'name': 'Lightkey Studio',
                'url': SITE,
                'description': CONTENT['en']['description'],
                'applicationCategory': 'DesignApplication',
                'applicationSubCategory': '3D product rendering and technical illustration',
                'operatingSystem': 'Web browser, Windows, macOS, Linux',
                'softwareVersion': VERSION,
                'isAccessibleForFree': True,
                'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'EUR'},
                'license': 'https://opensource.org/licenses/MIT',
                'installUrl': SITE + 'app/',
                'downloadUrl': REPO + '/releases/latest',
                'screenshot': [SITE + g[0] for g in CONTENT['en']['gallery']],
                'image': SITE + 'media/og-image.jpg',
                'featureList': [f[0] for f in CONTENT['en']['features']],
                'inLanguage': ['fr', 'en'],
                'softwareHelp': [REPO + '/blob/main/docs/USER_GUIDE.md', REPO + '/blob/main/docs/GUIDE_UTILISATEUR.md'],
                'sameAs': [REPO],
            },
            {
                '@type': 'SoftwareSourceCode',
                'name': 'Lightkey Studio',
                'codeRepository': REPO,
                'programmingLanguage': ['TypeScript', 'GLSL'],
                'runtimePlatform': 'Web browser',
                'license': 'https://opensource.org/licenses/MIT',
                'targetProduct': {'@id': SITE + '#app'},
            },
            {
                '@type': 'FAQPage',
                'inLanguage': lang,
                'mainEntity': [
                    {'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in c['faq']
                ],
            },
        ],
    }

    gallery = ''.join(
        f'<figure><img src="/{src}" alt="{escape(cap)}" loading="lazy" width="1600" height="1200" /><figcaption>{escape(cap)}</figcaption></figure>'
        for src, cap in c['gallery']
    )
    features = ''.join(f'<article class="card"><h3>{escape(t)}</h3><p>{escape(d)}</p></article>' for t, d in c['features'])
    rows = ''.join(f'<tr><th scope="row">{escape(a)}</th><td>{escape(b)}</td><td>{escape(d)}</td></tr>' for a, b, d in c['formats'])
    head = ''.join(f'<th scope="col">{escape(h)}</th>' for h in c['formats_head'])
    steps = ''.join(f'<li>{s}</li>' for s in c['install_steps'])
    # desktop installers of this version (built by .github/workflows/desktop.yml for each v* tag)
    dl = f'{REPO}/releases/download/v{DESKTOP_VERSION}/Lightkey.Studio_{DESKTOP_VERSION}'
    files = [f'{dl}_x64-setup.exe', f'{dl}_universal.dmg', f'{dl}_amd64.AppImage']
    downloads = ''.join(
        f'<a class="btn dl" href="{u}" download><span>{escape(os_)}</span><small>{escape(h)}</small></a>'
        for u, os_, h in zip(files, c['download_os'], c['download_hint'])
    )
    hero_dl = ''.join(f'<a class="btn small" href="{u}" download>⬇ {escape(os_)}</a>' for u, os_ in zip(files, c['download_os']))
    more = c['download_more'].format(releases=f'{REPO}/releases/latest', first=f'{REPO}/blob/main/docs/DESKTOP.md#first-launch-the-apps-are-not-signed-yet')
    faq = ''.join(f'<details><summary>{escape(q)}</summary><p>{escape(a)}</p></details>' for q, a in c['faq'])
    links = ' · '.join(f'<a href="{u}">{escape(t)}</a>' for t, u in c['links'])

    return f'''<!doctype html>
<html lang="{lang}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>{escape(c["title"])}</title>
<meta name="description" content="{escape(c["description"])}" />
<link rel="canonical" href="{c["url"]}" />
<link rel="alternate" hreflang="en" href="{SITE}" />
<link rel="alternate" hreflang="fr" href="{SITE}fr/" />
<link rel="alternate" hreflang="x-default" href="{SITE}" />
<meta property="og:type" content="website" />
<meta property="og:site_name" content="Lightkey Studio" />
<meta property="og:title" content="{escape(c["title"])}" />
<meta property="og:description" content="{escape(c["description"])}" />
<meta property="og:url" content="{c["url"]}" />
<meta property="og:image" content="{SITE}media/og-image.jpg" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:locale" content="{c["locale"]}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="{escape(c["title"])}" />
<meta name="twitter:description" content="{escape(c["description"])}" />
<meta name="twitter:image" content="{SITE}media/og-image.jpg" />
<link rel="stylesheet" href="/src/landing.css" />
<script type="application/ld+json">{json.dumps(jsonld, ensure_ascii=False)}</script>
</head>
<body>
<header class="top"><div class="wrap">
  <a class="brand" href="{rel}{"fr/" if lang == "fr" else ""}"><img src="/icons/icon-192.png" alt="" width="28" height="28" />Lightkey Studio</a>
  <nav>{nav}</nav>
</div></header>
<main>
  <div class="hero wrap">
    <div class="eyebrow">{escape(c["eyebrow"])}</div>
    <h1>{escape(c["h1"])}</h1>
    <p class="lead">{escape(c["lead"])}</p>
    <div class="cta"><a class="btn primary" href="{rel}app/">{escape(c["cta_app"])} →</a><a class="btn" href="{REPO}">{escape(c["cta_code"])}</a></div>
    <div class="cta-dl"><span>{escape(c["cta_download"])}</span>{hero_dl}</div>
    <p class="note">{escape(c["note"])}</p>
    <p class="note mobile-only">{escape(c["mobile_note"])}</p>
    <figure><img src="/media/hero.jpg" alt="{escape(c["hero_alt"])}" width="1920" height="1080" fetchpriority="high" /></figure>
  </div>
  <section><div class="wrap">
    <h2>{escape(c["gallery_title"])}</h2><p class="sub">{escape(c["gallery_sub"])}</p>
    <div class="gallery">{gallery}</div>
  </div></section>
  <section id="features"><div class="wrap">
    <h2>{escape(c["features_title"])}</h2><p class="sub">{escape(c["features_sub"])}</p>
    <div class="grid">{features}</div>
  </div></section>
  <section id="formats"><div class="wrap">
    <h2>{escape(c["formats_title"])}</h2>
    <table><thead><tr>{head}</tr></thead><tbody>{rows}</tbody></table>
  </div></section>
  <section id="install"><div class="wrap">
    <h2>{escape(c["install_title"])}</h2>
    <p class="sub">{escape(c["download_sub"])}</p>
    <div class="downloads">{downloads}</div>
    <p class="more">{more} · v{DESKTOP_VERSION}</p>
    <h3>{escape(c["browser_title"])}</h3>
    <ol class="steps">{steps}</ol>
    <p class="sub">{c["install_note"]}</p>
  </div></section>
  <section id="faq"><div class="wrap">
    <h2>{escape(c["faq_title"])}</h2>
    {faq}
  </div></section>
</main>
<footer><div class="wrap">
  <div>{links}</div>
  <div>{escape(c["footer_made"])}</div>
  <div>{escape(c["footer_tm"])}</div>
</div></footer>
</body>
</html>
'''


if __name__ == '__main__':
    import os
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for lang, c in CONTENT.items():
        path = os.path.join(root, c['path'])
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8', newline='\n') as f:
            f.write(page(lang))
        print('wrote', c['path'])
