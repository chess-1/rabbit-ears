#!/bin/bash
# Makes the video engine, FFmpeg, from source, for one kind of Mac. Each part is pinned to an exact commit, so what is built is what was tested.
#   bash mac/engine.sh arm64 folder      or x64
# To update: change the version and its commit, run the server's tests with it, then run the Mac app workflow.
set -euo pipefail
arch="$1"; mkdir -p "$2"; out="$(cd "$2" && pwd)"; src="$out/src"; pre="$out/parts"; mkdir -p "$src" "$pre"
cpu=arm64; [ "$arch" = x64 ] && cpu=x86_64; family=aarch64; [ "$arch" = x64 ] && family=x86_64
export MACOSX_DEPLOYMENT_TARGET=13.0; flags="-arch $cpu -mmacosx-version-min=13.0"; jobs="$(sysctl -n hw.ncpu)"
# the tools it is made with. Meson and Ninja come ready made, because Homebrew builds half the world for them on an Intel Mac
python3 -m venv "$out/tools"; "$out/tools/bin/pip" install -q meson==1.9.1 ninja==1.13.0; export PATH="$out/tools/bin:$PATH"
export HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_INSTALL_UPGRADE=1 HOMEBREW_NO_INSTALLED_DEPENDENTS_CHECK=1 HOMEBREW_NO_INSTALL_CLEANUP=1
command -v nasm >/dev/null || [ "$arch" = arm64 ] || brew install -q nasm; command -v pkg-config >/dev/null || brew install -q pkgconf; echo "tools are ready after $SECONDS s"

get() { # name, address, commit
  git init -q "$src/$1"; git -C "$src/$1" fetch -q --depth 1 "$2" "$3"; git -C "$src/$1" checkout -q FETCH_HEAD; [ "$(git -C "$src/$1" rev-parse HEAD)" = "$3" ] || { echo "$1 is not the one expected"; exit 1; }; }
get ffmpeg https://github.com/FFmpeg/FFmpeg b591b1fc0f69af869a2462963b96ef8aeeb456b6    # 8.1.4
get dav1d https://github.com/videolan/dav1d fea5342874fecce9020b0580073962b1e4999b15     # 1.6.0
get x264 https://github.com/mirror/x264 31e19f92f00c7003fa115047ce50978bc98c3a0d        # stable

echo "-- x264"; cd "$src/x264"; as=(); [ "$cpu" = arm64 ] && as=(AS="$src/x264/tools/gas-preprocessor.pl -arch aarch64 -- clang $flags")
env CC=clang ${as[@]+"${as[@]}"} ./configure --host=$family-apple-darwin --prefix="$pre" --enable-static --enable-pic --disable-cli --disable-opencl --extra-cflags="$flags" --extra-asflags="$([ $cpu = arm64 ] && echo "$flags" || true)" --extra-ldflags="$flags" > x264.txt || { tail -30 config.log; exit 1; }
make -j"$jobs" install > make.txt 2>&1 || { tail -30 make.txt; exit 1; }

echo "-- dav1d"; cd "$src/dav1d"
cat > mac.txt <<T
[binaries]
c = ['clang', '-arch', '$cpu']
objc = ['clang', '-arch', '$cpu']
ar = 'ar'
strip = 'strip'
nasm = 'nasm'
[built-in options]
c_args = ['-mmacosx-version-min=13.0']
c_link_args = ['-mmacosx-version-min=13.0']
[host_machine]
system = 'darwin'
cpu_family = '$family'
cpu = '$family'
endian = 'little'
T
meson setup b --cross-file mac.txt --prefix="$pre" --libdir=lib -Ddefault_library=static -Denable_tools=false -Denable_tests=false --buildtype=release > meson.txt || { tail -30 meson.txt; exit 1; }
ninja -C b install > ninja.txt || { tail -30 ninja.txt; exit 1; }

echo "-- FFmpeg"; cd "$src/ffmpeg"
# no encryption part: the server opens encrypted cameras and stations itself. No screens, microphones or other devices either
PKG_CONFIG_LIBDIR="$pre/lib/pkgconfig" ./configure --prefix="$pre" --cc=clang --arch=$family --target-os=darwin --enable-cross-compile --pkg-config=pkg-config --pkg-config-flags=--static \
  --extra-cflags="$flags" --extra-ldflags="$flags" --enable-gpl --enable-libx264 --enable-libdav1d --disable-autodetect --enable-zlib --enable-bzlib --enable-iconv --enable-videotoolbox --enable-audiotoolbox \
  --disable-doc --disable-ffplay --disable-ffprobe --disable-debug --disable-indevs --enable-indev=lavfi --disable-outdevs > configure.txt 2>&1 || { tail -5 configure.txt; tail -40 ffbuild/config.log; exit 1; }
make -j"$jobs" ffmpeg > make.txt 2>&1 || { tail -40 make.txt; exit 1; }
cp ffmpeg "$out/ffmpeg"; codesign --force --sign - "$out/ffmpeg"
{ echo "FFmpeg 8.1.4, https://github.com/FFmpeg/FFmpeg, with x264 and dav1d 1.6.0. How it was made: mac/engine.sh in https://github.com/chess-1/rabbit-ears"; echo; cat COPYING.GPLv2; echo; cat "$src/dav1d/COPYING"; } > "$out/license.txt"
grep -aq hevc_videotoolbox "$out/ffmpeg"; echo "FFmpeg for $cpu is ready"
