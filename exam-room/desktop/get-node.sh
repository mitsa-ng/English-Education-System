#!/bin/sh
# 下載官方 Node，放成 Tauri 要的 sidecar 檔名。用法：sh get-node.sh <target>
# target：universal-apple-darwin、aarch64-apple-darwin、x86_64-apple-darwin、x86_64-pc-windows-msvc
# 版本在 https://nodejs.org/dist/index.json 查的（22 LTS），雜湊抄自同版的 SHASUMS256.txt
set -eu
V=v22.24.0
target=$1
cd "$(dirname "$0")"
mkdir -p src-tauri/binaries
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

fetch() { # 檔名 雜湊
  curl -fsSL --retry 3 -o "$tmp/$(basename "$1")" "https://nodejs.org/dist/$V/$1"
  # Windows 的 Git Bash 有 sha256sum，Mac 只有 shasum
  echo "$2  $tmp/$(basename "$1")" | if command -v sha256sum >/dev/null; then sha256sum -c -; else shasum -a 256 -c -; fi
}
mac() { # arm64 或 x64，解出 bin/node
  case $1 in
    arm64) sum=3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b ;;
    x64) sum=c31d8e8e0312aa534472f9bbc08745cc00df11ec32038a29a52c34a486478741 ;;
  esac
  fetch "node-$V-darwin-$1.tar.gz" "$sum"
  mkdir -p "$tmp/$1"
  tar -xzf "$tmp/node-$V-darwin-$1.tar.gz" -C "$tmp/$1" --strip-components=2 "node-$V-darwin-$1/bin/node"
}

out=src-tauri/binaries/node-$target
case $target in
  # universal 建置會先各別編兩種晶片，所以兩種晶片的 node 也要各放一份
  universal-apple-darwin) mac arm64; mac x64; lipo -create "$tmp/arm64/node" "$tmp/x64/node" -output "$out"
    cp "$tmp/arm64/node" src-tauri/binaries/node-aarch64-apple-darwin
    cp "$tmp/x64/node" src-tauri/binaries/node-x86_64-apple-darwin ;;
  aarch64-apple-darwin) mac arm64; cp "$tmp/arm64/node" "$out" ;;
  x86_64-apple-darwin) mac x64; cp "$tmp/x64/node" "$out" ;;
  x86_64-pc-windows-msvc)
    fetch win-x64/node.exe f691be7921d1e32d13307f3ed4ef16958d2ea36b69586c5a51043cbd220ca825
    cp "$tmp/node.exe" "$out.exe" ;;
  *) echo "不支援的 target：$target" >&2; exit 1 ;;
esac
echo "已放好 $out"
