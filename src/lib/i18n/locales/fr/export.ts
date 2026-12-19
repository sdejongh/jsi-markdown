export default {
  // Format names
  "format.html": "HTML (autonome)",
  "format.pdf": "PDF",
  "format.docx": "Word (DOCX)",
  "format.odt": "OpenDocument Texte (ODT)",
  "format.epub": "Livre numérique EPUB",
  "format.latex": "LaTeX",
  "format.typst": "Typst",
  "format.rst": "reStructuredText",
  "format.asciidoc": "AsciiDoc",
  "format.mediawiki": "MediaWiki",
  "format.org": "Org mode",
  "format.textile": "Textile",
  "format.rtf": "Rich Text Format (RTF)",
  "format.plain": "Texte brut",
  "format.ipynb": "Notebook Jupyter",

  // Commands
  "cmd.export.html": "Exporter en HTML…",
  "cmd.export.pdf": "Exporter en PDF…",
  "cmd.export.docx": "Exporter en Word (DOCX)…",
  "cmd.export.odt": "Exporter en OpenDocument (ODT)…",
  "cmd.export.epub": "Exporter en EPUB…",

  // Flow and toasts
  saveTitle: "Exporter en {format}",
  done: "{name} exporté",
  failed: "Échec de l'export {format}",

  // Errors (readable sentences)
  "error.unknown": "Une erreur inconnue s'est produite.",
  "error.noOutput": "Aucun fichier de sortie n'a été indiqué.",
  "error.noDocument": "Le document à exporter n'est plus ouvert.",
  "error.unknownFormat": "Le format d'export « {format} » n'est pas disponible.",
  "error.unavailable": "L'export {format} n'est pas disponible dans cette version.",
  "error.noPandoc": "Pandoc n'est pas installé. Installez Pandoc pour exporter vers ce format.",
  "error.write": "Impossible d'écrire {name} : {reason}",

  // EPUB generated text
  "epub.contents": "Sommaire",
  "epub.landmarks": "Repères",
  "epub.diagram": "Diagramme",
} satisfies Record<string, string>;
