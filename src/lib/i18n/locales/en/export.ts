export default {
  // Format names
  "format.html": "HTML (standalone)",
  "format.pdf": "PDF",
  "format.docx": "Word (DOCX)",
  "format.odt": "OpenDocument Text (ODT)",
  "format.epub": "EPUB e-book",
  "format.latex": "LaTeX",
  "format.typst": "Typst",
  "format.rst": "reStructuredText",
  "format.asciidoc": "AsciiDoc",
  "format.mediawiki": "MediaWiki",
  "format.org": "Org mode",
  "format.textile": "Textile",
  "format.rtf": "Rich Text Format (RTF)",
  "format.plain": "Plain text",
  "format.ipynb": "Jupyter notebook",

  // Commands
  "cmd.export.html": "Export as HTML…",
  "cmd.export.pdf": "Export as PDF…",
  "cmd.export.docx": "Export as Word (DOCX)…",
  "cmd.export.odt": "Export as OpenDocument (ODT)…",
  "cmd.export.epub": "Export as EPUB…",

  // Flow and toasts
  saveTitle: "Export as {format}",
  done: "Exported {name}",
  failed: "{format} export failed",

  // Errors (readable sentences)
  "error.unknown": "An unknown error occurred.",
  "error.noOutput": "No output file was given.",
  "error.noDocument": "The document to export is no longer open.",
  "error.unknownFormat": "The export format \"{format}\" is not available.",
  "error.unavailable": "{format} export is not available in this build.",
  "error.noPandoc": "Pandoc is not installed. Install Pandoc to export to this format.",
  "error.write": "Cannot write {name}: {reason}",

  // EPUB generated text
  "epub.contents": "Contents",
  "epub.landmarks": "Landmarks",
  "epub.diagram": "Diagram",
} satisfies Record<string, string>;
