#!/usr/bin/env bash
# Real-application check of the DOCX/ODT exporters (headless, nothing visible).
#
#   src/lib/export/model/office-check.sh [OUT_DIR] [OOXML_SCHEMA_DIR]
#
# 1. Generates sample.docx / sample.odt with the real exporters (vitest + jsdom,
#    ImageMagick as rasteriser, real Mermaid).
# 2. Checks every XML part is well-formed (xmllint); validates the DOCX parts
#    against the ISO/IEC 29500 transitional schemas when OOXML_SCHEMA_DIR is given
#    (directory containing ISO-IEC29500-4_2016/wml.xsd).
# 3. Converts DOCX -> PDF, ODT -> PDF and DOCX -> ODT -> PDF with headless
#    LibreOffice; prints page counts and checks expected text with pdftotext.
# 4. Renders the pages to PNG (pdftoppm) for visual inspection.
# 5. Round-trips both files through pandoc to Markdown.
#
# JSI_OFFICE_MD=file.md exports that file instead of the sample (text checks are skipped).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
OUT="${1:-$(mktemp -d)}"
SCHEMAS="${2:-}"
mkdir -p "$OUT"
rm -rf "$OUT"/*

echo "== generating into $OUT"
(cd "$ROOT" && JSI_OFFICE_OUT="$OUT" bunx vitest run src/lib/export/model/office.integration.test.ts >/dev/null)

fail=0
for file in sample.docx sample.odt sample-letter.docx sample-letter.odt; do
  dir="$OUT/unzipped-${file%.*}-${file##*.}"
  mkdir -p "$dir"
  (cd "$dir" && unzip -q "$OUT/$file")
  while IFS= read -r -d '' part; do
    xmllint --noout "$part" || { echo "MALFORMED: $part"; fail=1; }
  done < <(find "$dir" \( -name '*.xml' -o -name '*.rels' \) -print0)
  echo "== $file: XML parts well-formed"
done

if [ -n "$SCHEMAS" ]; then
  dir="$OUT/unzipped-sample-docx"
  for part in document styles numbering settings footnotes footer1; do
    xmllint --noout --schema "$SCHEMAS/ISO-IEC29500-4_2016/wml.xsd" "$dir/word/$part.xml" 2>&1 | tail -1
  done
fi

docx_media=$(find "$OUT/unzipped-sample-docx/word/media" -type f 2>/dev/null | wc -l)
odt_media=$(find "$OUT/unzipped-sample-odt/Pictures" -type f 2>/dev/null | wc -l)
echo "== embedded images: docx=$docx_media odt=$odt_media"
if [ -z "${JSI_OFFICE_MD:-}" ] && { [ "$docx_media" != 3 ] || [ "$odt_media" != 3 ]; }; then
  echo "EXPECTED 3 embedded images (PNG, SVG, diagram) in each package"; fail=1
fi

echo "== first zip entry of sample.odt (must be 'mimetype', stored):"
unzip -v "$OUT/sample.odt" | sed -n '4p'

cd "$OUT"
timeout 180 soffice --headless --convert-to pdf --outdir pdf sample-letter.docx >/dev/null 2>&1
timeout 180 soffice --headless --convert-to pdf --outdir pdf-letter-odt sample-letter.odt >/dev/null 2>&1
timeout 180 soffice --headless --convert-to odt --outdir roundtrip sample.docx >/dev/null 2>&1
timeout 180 soffice --headless --convert-to pdf --outdir roundtrip roundtrip/sample.odt >/dev/null 2>&1
for pdf in pdf/sample-letter.pdf pdf-letter-odt/sample-letter.pdf roundtrip/sample.pdf; do
  echo "== $pdf: $(pdfinfo "$pdf" | grep -E 'Pages|Page size' | tr -s ' ' | tr '\n' ' ')"
done

expect=("Quarterly Report <Draft>" "Ada Lovelace" "Introduction" "inline code" "Nested bullet" "Fourth level" "Definition of term one"
  "A nested quote" "Notes carry useful information" "indentation kept" "longer text in the cell" "The first footnote" "Final paragraph"
  "Missing image" "Two point two")
# Separate PDFs per source (LibreOffice names both sample.pdf): convert into distinct dirs.
timeout 180 soffice --headless --convert-to pdf --outdir pdf-docx sample.docx >/dev/null 2>&1
timeout 180 soffice --headless --convert-to pdf --outdir pdf-odt sample.odt >/dev/null 2>&1
for pdf in pdf-docx/sample.pdf pdf-odt/sample.pdf; do
  text="$(pdftotext -layout "$pdf" -)"
  missing=0
  [ -n "${JSI_OFFICE_MD:-}" ] && { pdftoppm -r 70 -png "$pdf" "$(dirname "$pdf")/page"; continue; }
  for e in "${expect[@]}"; do
    grep -qF -- "$e" <<<"$text" || { echo "MISSING in $pdf: $e"; missing=1; fail=1; }
  done
  [ $missing = 0 ] && echo "== $pdf: all expected text present ($(pdfinfo "$pdf" | grep Pages | tr -s ' '))"
  base="$(dirname "$pdf")/page"
  pdftoppm -r 70 -png "$pdf" "$base"
done

pandoc -f docx -t markdown sample.docx -o pandoc-docx.md
pandoc -f odt -t markdown sample.odt -o pandoc-odt.md
echo "== pandoc round-trips written: $OUT/pandoc-docx.md $OUT/pandoc-odt.md"
exit $fail
