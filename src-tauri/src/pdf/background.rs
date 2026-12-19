//! Paints the theme background over the whole sheet of a finished PDF.
//!
//! The print engines only paint inside the printable area: with page margins, a theme
//! with a coloured background would come out as a coloured block on white paper, and
//! the block stops where the text ends on the last page. No CSS can paint outside the
//! printable area (measured on WebKitGTK: `@page` margins rescale the content, table
//! headers and fixed elements are not repeated per page).
//!
//! So the PDF is patched after printing with an incremental update (the original
//! bytes are kept, new objects are appended): one content stream that fills a huge
//! rectangle, clipped by the page box, is put first in the `/Contents` of every page.
//!
//! Only classic cross-reference tables are understood, which is what the three print
//! engines write. Anything else (cross-reference streams, encryption, unexpected
//! syntax) makes `add_page_background` return `None` and the PDF is left untouched.

use std::collections::BTreeMap;

use regex::bytes::Regex;

/// Parse `#rrggbb`.
pub fn parse_color(value: &str) -> Option<(u8, u8, u8)> {
    let hex = value.trim().strip_prefix('#')?;
    if hex.len() != 6 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let part = |i: usize| u8::from_str_radix(&hex[i..i + 2], 16).ok();
    Some((part(0)?, part(2)?, part(4)?))
}

fn find_last(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).rposition(|w| w == needle)
}

fn find(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

struct Tokens<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> Tokens<'a> {
    fn next(&mut self) -> Option<&'a [u8]> {
        while self.pos < self.data.len() && self.data[self.pos].is_ascii_whitespace() {
            self.pos += 1;
        }
        let start = self.pos;
        while self.pos < self.data.len() && !self.data[self.pos].is_ascii_whitespace() {
            self.pos += 1;
        }
        (self.pos > start).then(|| &self.data[start..self.pos])
    }

    fn number(&mut self) -> Option<usize> {
        std::str::from_utf8(self.next()?).ok()?.parse().ok()
    }
}

struct Trailer {
    size: usize,
    root: String,
    extra: String,
}

/// Object number -> (generation, byte offset).
type Objects = BTreeMap<usize, (usize, usize)>;

/// Every in-use object (newest table first), the newest trailer and its table offset.
fn read_xref(pdf: &[u8]) -> Option<(Objects, Trailer, usize)> {
    let marker = find_last(pdf, b"startxref")?;
    let start = Tokens { data: pdf, pos: marker + 9 }.number()?;

    let root_re = Regex::new(r"/Root\s+(\d+)\s+(\d+)\s+R").ok()?;
    let info_re = Regex::new(r"/Info\s+(\d+)\s+(\d+)\s+R").ok()?;
    let size_re = Regex::new(r"/Size\s+(\d+)").ok()?;
    let id_re = Regex::new(r"/ID\s*\[[^\]]*\]").ok()?;
    let prev_re = Regex::new(r"/Prev\s+(\d+)").ok()?;
    let reference = |re: &Regex, dict: &[u8]| -> Option<String> {
        let m = re.captures(dict)?;
        Some(format!(
            "{} {} R",
            std::str::from_utf8(&m[1]).ok()?,
            std::str::from_utf8(&m[2]).ok()?
        ))
    };

    let mut objects = BTreeMap::new();
    let mut trailer: Option<Trailer> = None;
    let mut offset = Some(start);
    for _ in 0..64 {
        let Some(at) = offset else { break };
        let mut tokens = Tokens { data: pdf, pos: at };
        if tokens.next()? != b"xref" {
            return None; // cross-reference stream or damaged file
        }
        loop {
            let token = tokens.next()?;
            if token == b"trailer" {
                break;
            }
            let first: usize = std::str::from_utf8(token).ok()?.parse().ok()?;
            let count = tokens.number()?;
            for index in 0..count {
                let position = tokens.number()?;
                let generation = tokens.number()?;
                if tokens.next()? == b"n" {
                    objects.entry(first + index).or_insert((generation, position));
                }
            }
        }
        let end = tokens.pos + find(&pdf[tokens.pos..], b"startxref")?;
        let dict = &pdf[tokens.pos..end];
        if find(dict, b"/Encrypt").is_some() {
            return None;
        }
        if trailer.is_none() {
            let size = size_re.captures(dict)?;
            let mut extra = String::new();
            if let Some(info) = reference(&info_re, dict) {
                extra.push_str(&format!(" /Info {info}"));
            }
            if let Some(id) = id_re.find(dict) {
                extra.push(' ');
                extra.push_str(std::str::from_utf8(id.as_bytes()).ok()?);
            }
            trailer = Some(Trailer {
                size: std::str::from_utf8(&size[1]).ok()?.parse().ok()?,
                root: reference(&root_re, dict)?,
                extra,
            });
        }
        offset = match prev_re.captures(dict) {
            Some(m) => Some(std::str::from_utf8(&m[1]).ok()?.parse().ok()?),
            None => None,
        };
    }
    Some((objects, trailer?, start))
}

/// Return a copy of `pdf` where every page is filled with `rgb` under its content,
/// or `None` when the file is not understood (it must then be left as it is).
pub fn add_page_background(pdf: &[u8], rgb: (u8, u8, u8)) -> Option<Vec<u8>> {
    let (objects, trailer, previous_xref) = read_xref(pdf)?;
    let header = Regex::new(r"^\s*(\d+)\s+(\d+)\s+obj\b").ok()?;
    let page_type = Regex::new(r"/Type\s*/Page([^A-Za-z]|$)").ok()?;
    let contents = Regex::new(r"/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)").ok()?;

    let background_id = trailer.size;
    let mut pages: Vec<(usize, usize, Vec<u8>)> = Vec::new();
    for (&number, &(generation, offset)) in &objects {
        let Some(rest) = pdf.get(offset..) else { continue };
        let rest = &rest[..rest.len().min(1 << 20)];
        let Some(head) = header.captures(rest) else { continue };
        if std::str::from_utf8(&head[1]).ok()?.parse::<usize>().ok()? != number {
            continue;
        }
        let start = head.get(0)?.end();
        let Some(length) = find(&rest[start..], b"endobj") else { continue };
        let body = &rest[start..start + length];
        if find(body, b"stream").is_some() || !page_type.is_match(body) {
            continue;
        }
        let reference = format!("{background_id} 0 R");
        let patched = match contents.captures(body) {
            Some(m) => {
                let whole = m.get(0)?;
                let old = &m[1];
                let inner = if old.starts_with(b"[") { &old[1..old.len() - 1] } else { old };
                let mut out = body[..whole.start()].to_vec();
                out.extend_from_slice(format!("/Contents [{reference} ").as_bytes());
                out.extend_from_slice(inner);
                out.push(b']');
                out.extend_from_slice(&body[whole.end()..]);
                out
            }
            None => {
                let close = find_last(body, b">>")?;
                let mut out = body[..close].to_vec();
                out.extend_from_slice(format!(" /Contents {reference} ").as_bytes());
                out.extend_from_slice(&body[close..]);
                out
            }
        };
        pages.push((number, generation, patched));
    }
    if pages.is_empty() {
        return None;
    }

    let mut out = pdf.to_vec();
    if !out.ends_with(b"\n") {
        out.push(b'\n');
    }
    let mut offsets: BTreeMap<usize, (usize, usize)> = BTreeMap::new();

    let (r, g, b) = rgb;
    let channel = |v: u8| format!("{:.4}", f64::from(v) / 255.0);
    let stream = format!(
        "q {} {} {} rg -20000 -20000 60000 60000 re f Q\n",
        channel(r),
        channel(g),
        channel(b)
    );
    offsets.insert(background_id, (0, out.len()));
    out.extend_from_slice(
        format!("{background_id} 0 obj\n<< /Length {} >>\nstream\n{stream}endstream\nendobj\n", stream.len())
            .as_bytes(),
    );
    for (number, generation, body) in &pages {
        offsets.insert(*number, (*generation, out.len()));
        out.extend_from_slice(format!("{number} {generation} obj").as_bytes());
        out.extend_from_slice(body);
        out.extend_from_slice(b"endobj\n");
    }

    let xref = out.len();
    out.extend_from_slice(b"xref\n");
    for (number, (generation, offset)) in &offsets {
        out.extend_from_slice(format!("{number} 1\n{offset:010} {generation:05} n \n").as_bytes());
    }
    out.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root {} /Prev {previous_xref}{} >>\nstartxref\n{xref}\n%%EOF\n",
            background_id + 1,
            trailer.root,
            trailer.extra
        )
        .as_bytes(),
    );
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A two-page PDF with a classic cross-reference table.
    fn sample() -> Vec<u8> {
        let objects = [
            "<< /Type /Catalog /Pages 2 0 R >>",
            "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 595 842] >>",
            "<< /Type /Page /Parent 2 0 R /Contents 5 0 R >>",
            "<</Type/Page/Parent 2 0 R/Contents[5 0 R 5 0 R]>>",
            "<< /Length 8 >>\nstream\n0 0 m S\n\nendstream",
        ];
        let mut out = b"%PDF-1.4\n".to_vec();
        let mut offsets = Vec::new();
        for (index, body) in objects.iter().enumerate() {
            offsets.push(out.len());
            out.extend_from_slice(format!("{} 0 obj\n{body}\nendobj\n", index + 1).as_bytes());
        }
        let xref = out.len();
        out.extend_from_slice(format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1).as_bytes());
        for offset in offsets {
            out.extend_from_slice(format!("{offset:010} 00000 n \n").as_bytes());
        }
        out.extend_from_slice(
            format!("trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n", objects.len() + 1).as_bytes(),
        );
        out
    }

    #[test]
    fn parses_colors() {
        assert_eq!(parse_color("#fbf7ee"), Some((0xfb, 0xf7, 0xee)));
        assert_eq!(parse_color(" #FFFFFF "), Some((255, 255, 255)));
        assert_eq!(parse_color("#fff"), None);
        assert_eq!(parse_color("red"), None);
        assert_eq!(parse_color("#gggggg"), None);
    }

    #[test]
    fn appends_an_incremental_update_that_patches_every_page() {
        let original = sample();
        let patched = add_page_background(&original, (0xfb, 0xf7, 0xee)).unwrap();
        assert!(patched.starts_with(&original));
        let tail = String::from_utf8_lossy(&patched[original.len()..]).to_string();
        assert!(tail.contains("6 0 obj"));
        assert!(tail.contains("0.9843 0.9686 0.9333 rg"));
        assert!(tail.contains("3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents [6 0 R 5 0 R] >>\nendobj"));
        assert!(tail.contains("4 0 obj\n<</Type/Page/Parent 2 0 R/Contents [6 0 R 5 0 R 5 0 R]>>\nendobj"));
        assert!(tail.contains("/Size 7 /Root 1 0 R /Prev"));
        // The new table points at the appended objects.
        let (objects, trailer, _) = read_xref(&patched).unwrap();
        assert_eq!(trailer.size, 7);
        for number in [3, 4, 6] {
            let (_, offset) = objects[&number];
            assert!(patched[offset..].starts_with(format!("{number} 0 obj").as_bytes()));
            assert!(offset >= original.len());
        }
        // Applying it twice still yields a readable file.
        assert!(add_page_background(&patched, (0, 0, 0)).is_some());
    }

    #[test]
    fn leaves_unknown_files_alone() {
        assert!(add_page_background(b"%PDF-1.7\nnot really a pdf", (0, 0, 0)).is_none());
        let mut encrypted = sample();
        let at = find_last(&encrypted, b"/Root").unwrap();
        encrypted.splice(at..at, b"/Encrypt 9 0 R ".iter().copied());
        assert!(add_page_background(&encrypted, (0, 0, 0)).is_none());
    }
}
