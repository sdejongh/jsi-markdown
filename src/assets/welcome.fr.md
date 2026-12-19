# Bienvenue dans JSI Markdown

JSI Markdown est un éditeur Markdown rapide et léger. Ce court parcours présente ses principales fonctionnalités. Vous pouvez le fermer à tout moment et le rouvrir depuis le menu **⋯** en haut à droite.

## Quatre façons d'afficher un document

| Affichage | Ce que vous voyez | Idéal pour |
|-----------|-------------------|------------|
| Source | Le Markdown brut, avec coloration syntaxique | Écrire des textes riches en code |
| Côte à côte | La source et le rendu côte à côte | Apprendre la syntaxe |
| Direct | Le rendu mis à jour au fil de la frappe | La rédaction au quotidien |
| Lecture | Le document final, sans outils d'édition | La relecture et la révision |

Changez d'affichage avec le sélecteur en haut de la fenêtre ou depuis la palette de commandes.

## Gagner du temps

- [x] Ouvrir ce document de bienvenue
- [x] Lire le parcours rapide
- [ ] Ouvrir un dossier de vos propres notes
- [ ] Exporter un document dans le format de votre choix

Utilisez la **palette de commandes** pour retrouver une action par son nom. Ouvrez-la depuis le menu **⋯**, tapez quelques lettres puis validez avec Entrée.

> [!TIP]
> Vous n'avez pas besoin de mémoriser les raccourcis. La palette de commandes affiche le raccourci de chaque commande à côté de son nom.

## Travailler avec des dossiers et des onglets

Choisissez **Ouvrir un dossier** dans le menu **⋯** pour parcourir un projet complet. Chaque fichier s'ouvre dans son propre onglet, et l'arborescence reste à gauche pour passer rapidement d'un document à l'autre.

## Choisir un style de rendu

L'affichage rendu suit les standards du web. Dans les paramètres, rubrique **Aperçu et style**, vous pouvez choisir un style de rendu pour les titres, le code, les tableaux et les citations, et voir le résultat immédiatement.

## Exporter votre travail

Utilisez le bouton **Exporter** en haut de la fenêtre pour produire :

- **HTML**, une page unique et autonome
- **PDF**, prête à être imprimée ou partagée
- **DOCX**, pour Microsoft Word
- **ODT**, pour LibreOffice et les lecteurs OpenDocument
- **EPUB**, pour les liseuses

Les formules, les diagrammes et les encadrés sont inclus dans chaque export.

## Raccourcis clavier

Choisissez un jeu de raccourcis dans les paramètres, rubrique **Raccourcis clavier** : **VS Code** est le jeu par défaut, et **Sublime Text**, **JetBrains**, **Emacs** et **Vim** sont également disponibles. Vous pouvez modifier chaque raccourci individuellement dans le même panneau.

## Une formule et un diagramme

Les formules s'écrivent en LaTeX entre signes dollar, par exemple $E = mc^2$, ou en bloc :

$$
\hat{\sigma} = \frac{1}{n}\sum_{i=1}^{n} x_i
$$

Les diagrammes s'écrivent sous forme de blocs de code Mermaid :

```mermaid
flowchart LR
    E[Écrire] --> A[Aperçu]
    A --> X[Exporter]
```

Voici un petit bloc de code avec coloration syntaxique :

```python
def saluer(nom: str) -> str:
    return f"Bonjour, {nom} !"
```

## Laisser un agent IA vous aider

JSI Markdown inclut un serveur MCP facultatif qui permet à un agent IA d'ouvrir, de lire et de modifier les documents de l'éditeur. Il est **désactivé par défaut**. Pour l'activer, ouvrez les paramètres, rendez-vous dans la rubrique **Agents IA (MCP)** et activez-le. Vous pouvez le désactiver à tout moment.

## Pour la suite

Commencez à écrire dans ce document, ou créez un nouveau fichier depuis le menu **⋯**. Bonne rédaction !
