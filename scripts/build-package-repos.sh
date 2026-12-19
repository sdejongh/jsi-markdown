#!/usr/bin/env bash
# Build signed apt and dnf repositories as a static site (served by GitHub Pages).
#
# Usage: build-package-repos.sh <packages-dir> <output-dir>
#
#   <packages-dir>  searched recursively for *.deb and *.rpm (several versions are fine)
#   <output-dir>    created or emptied; becomes the site root:
#                     apt/                 dists/stable + pool/main
#                     rpm/                 signed packages + repodata/
#                     jsi-markdown.asc     public signing key (armored, for dnf)
#                     jsi-markdown.gpg     public signing key (binary keyring, for apt)
#                     jsi-markdown.sources apt source (deb822), jsi-markdown.repo dnf source
#                     index.html           installation instructions
#
# Environment:
#   REPO_BASE_URL  public URL of <output-dir>, without trailing slash (required)
#   GPG_KEY_ID     fingerprint of the signing key; defaults to the first secret key
#
# The signing key must already be in the GnuPG keyring and have no passphrase.
# Needs: gpg, dpkg-deb, apt-ftparchive (apt-utils), rpm, rpmsign, createrepo_c.
set -euo pipefail

die() {
  echo "error: $*" >&2
  exit 1
}

[ $# -eq 2 ] || die "usage: $0 <packages-dir> <output-dir>"
packages=$1
out=$2
base=${REPO_BASE_URL:?REPO_BASE_URL is required}
base=${base%/}
name=jsi-markdown

for tool in gpg dpkg-deb apt-ftparchive rpm rpmsign createrepo_c; do
  command -v "$tool" >/dev/null || die "missing tool: $tool"
done

key=${GPG_KEY_ID:-$(gpg --batch --list-secret-keys --with-colons | awk -F: '$1 == "fpr" { print $10; exit }')}
[ -n "$key" ] || die "no secret key in the GnuPG keyring"

sign() {
  gpg --batch --yes --pinentry-mode loopback --passphrase '' --local-user "$key" "$@"
}

mapfile -d '' debs < <(find "$packages" -type f -name '*.deb' -print0 | sort -z)
mapfile -d '' rpms < <(find "$packages" -type f -name '*.rpm' -print0 | sort -z)
[ ${#debs[@]} -gt 0 ] || die "no .deb file under $packages"
[ ${#rpms[@]} -gt 0 ] || die "no .rpm file under $packages"

rm -rf "$out"
mkdir -p "$out"
out=$(cd "$out" && pwd)

# --- apt ------------------------------------------------------------------------------
apt=$out/apt
dist=$apt/dists/stable
mkdir -p "$apt/pool/main"
archs=()
for deb in "${debs[@]}"; do
  package=$(dpkg-deb -f "$deb" Package)
  version=$(dpkg-deb -f "$deb" Version)
  arch=$(dpkg-deb -f "$deb" Architecture)
  # File names come from the control fields: release assets are renamed by GitHub.
  cp "$deb" "$apt/pool/main/${package}_${version}_${arch}.deb"
  [[ " ${archs[*]} " == *" $arch "* ]] || archs+=("$arch")
done
for arch in "${archs[@]}"; do
  mkdir -p "$dist/main/binary-$arch"
  (cd "$apt" && apt-ftparchive --arch "$arch" packages pool/main) >"$dist/main/binary-$arch/Packages"
  gzip -9 --no-name --keep "$dist/main/binary-$arch/Packages"
done
apt-ftparchive \
  -o "APT::FTPArchive::Release::Origin=JSI Markdown" \
  -o "APT::FTPArchive::Release::Label=JSI Markdown" \
  -o "APT::FTPArchive::Release::Suite=stable" \
  -o "APT::FTPArchive::Release::Codename=stable" \
  -o "APT::FTPArchive::Release::Components=main" \
  -o "APT::FTPArchive::Release::Architectures=${archs[*]}" \
  release "$dist" >"$out/Release.tmp"
mv "$out/Release.tmp" "$dist/Release"
sign --clearsign --output "$dist/InRelease" "$dist/Release"
sign --armor --detach-sign --output "$dist/Release.gpg" "$dist/Release"

# --- dnf ------------------------------------------------------------------------------
rpmrepo=$out/rpm
mkdir -p "$rpmrepo"
for rpm in "${rpms[@]}"; do
  cp "$rpm" "$rpmrepo/$(rpm -qp --nosignature --qf '%{NAME}-%{VERSION}-%{RELEASE}.%{ARCH}.rpm' "$rpm")"
done
# The packages themselves are signed too, so `gpgcheck=1` works in the .repo file.
# `__gpg` is set explicitly: some distributions point it at a `gpg2` that does not exist.
rpmsign --addsign --define "_gpg_name $key" --define "__gpg $(command -v gpg)" "$rpmrepo"/*.rpm
createrepo_c --quiet "$rpmrepo"
sign --armor --detach-sign --output "$rpmrepo/repodata/repomd.xml.asc" "$rpmrepo/repodata/repomd.xml"

# --- public key and client configuration ----------------------------------------------
gpg --batch --armor --export "$key" >"$out/$name.asc"
gpg --batch --export "$key" >"$out/$name.gpg"

cat >"$out/$name.sources" <<EOF
Types: deb
URIs: $base/apt
Suites: stable
Components: main
Architectures: ${archs[*]}
Signed-By: /usr/share/keyrings/$name.gpg
EOF

cat >"$out/$name.repo" <<EOF
[$name]
name=JSI Markdown
baseurl=$base/rpm
enabled=1
gpgcheck=1
repo_gpgcheck=1
gpgkey=$base/$name.asc
# dnf keeps repository metadata for 48 hours by default: a new release would go unnoticed.
metadata_expire=1h
EOF

fingerprint=$(gpg --batch --with-colons --fingerprint "$key" | awk -F: '$1 == "fpr" { print $10; exit }')
cat >"$out/index.html" <<EOF
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>JSI Markdown package repositories</title>
<style>
body { font: 16px/1.5 system-ui, sans-serif; max-width: 46rem; margin: 3rem auto; padding: 0 1rem; color: #1f2328; }
pre { background: #f6f8fa; padding: 0.8rem 1rem; border-radius: 6px; overflow-x: auto; }
code { font: 0.875rem/1.5 ui-monospace, monospace; }
</style>
</head>
<body>
<h1>JSI Markdown package repositories</h1>
<p>Signed apt and dnf repositories for JSI Markdown (${archs[*]}).</p>
<h2>Debian, Ubuntu and derivatives</h2>
<pre><code>curl -fsSL $base/$name.gpg | sudo tee /usr/share/keyrings/$name.gpg &gt;/dev/null
curl -fsSL $base/$name.sources | sudo tee /etc/apt/sources.list.d/$name.sources &gt;/dev/null
sudo apt update
sudo apt install $name</code></pre>
<h2>Fedora, RHEL and derivatives</h2>
<pre><code>curl -fsSL $base/$name.repo | sudo tee /etc/yum.repos.d/$name.repo &gt;/dev/null
sudo dnf install $name</code></pre>
<h2>Signing key</h2>
<p>Fingerprint: <code>$fingerprint</code> (<a href="$name.asc">$name.asc</a>)</p>
</body>
</html>
EOF

echo "Package repositories written to $out (key $fingerprint)"
