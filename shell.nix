# Development shell: Node 26, Playwright's browsers and Electron from the nixos-unstable channel, and pnpm.
# `nix-shell --arg android true` adds the Android toolchain (JDK, SDK, emulator).
# See docs/design-decisions/nix-dev-shell.md.
{
  android ? false,
  pkgs ? import (fetchTarball "https://channels.nixos.org/nixos-unstable/nixexprs.tar.xz") {
    # Only the Android SDK is unfree; the licence is accepted here so it can be built.
    config = {
      allowUnfree = true;
      android_sdk.accept_license = true;
    };
  },
}:

let
  androidSdk =
    (pkgs.androidenv.composeAndroidPackages {
      platformVersions = [ "36" ];
      # 35.0.0 is the version the Android Gradle plugin in the generated project asks for.
      buildToolsVersions = [
        "35.0.0"
        "36.0.0"
      ];
      includeEmulator = true;
      includeSystemImages = true;
      systemImageTypes = [ "google_apis" ];
      abiVersions = [ "x86_64" ];
    }).androidsdk;

  # The pnpm of package.json's packageManager. nixos-unstable's (12.9.0) has GHSA-jg5c-8mvg-5wph, so this
  # is npm's own build, by checksum. PINS.md says how to verify and update it.
  pnpmVersion = "12.30.1";
  pnpmBuild =
    {
      x86_64-linux = {
        name = "exe.linux-x64-musl";
        hash = "sha512-LscuMHK2bXLBdDZFRmuNz6oNxFXtbdCxRZ4A5r0gEkhAhRa289H0addQWcWS55QrRA/scZ4sa/iFFfxqLmjwjw==";
      };
      aarch64-linux = {
        name = "exe.linux-arm64-musl";
        hash = "sha512-ekXoLYK9QA8SNjtjGbO88qP5o8foZOVIM/EvgaZZ2UwEKA83Ww9HWlJ4CP7fQgJnh77KoXD6T+z7xESlzmvbaQ==";
      };
      aarch64-darwin = {
        name = "exe.darwin-arm64";
        hash = "sha512-rnNTOxN6qZ+RfaJ6Dzz9DYBJ+RAL5vsnpOQMhUMZEreDoi1HRQrGKTQkPSFh9heSIOpsDEULIe0pejVuWx1kBA==";
      };
    }
    .${pkgs.stdenv.hostPlatform.system}
      or (throw "shell.nix has no pnpm build for ${pkgs.stdenv.hostPlatform.system}; see PINS.md");
  pnpm =
    pkgs.runCommand "pnpm-${pnpmVersion}"
      {
        src = pkgs.fetchurl {
          url = "https://registry.npmjs.org/@pnpm/${pnpmBuild.name}/-/${pnpmBuild.name}-${pnpmVersion}.tgz";
          inherit (pnpmBuild) hash;
        };
      }
      ''
        tar -xzf $src
        install -Dm755 package/pnpm $out/bin/pnpm
        ln -s pnpm $out/bin/pn
      '';
in
pkgs.mkShell {
  buildInputs = [
    pkgs.nodejs_26
    pnpm
    # Matches the pinned @playwright/test (see PINS.md).
    pkgs.playwright-driver.browsers
    # Electron's own download doesn't run on NixOS; see ELECTRON_OVERRIDE_DIST_PATH below.
    pkgs.electron
    # A virtual display, so the desktop app's tests open no windows on yours.
    pkgs.xvfb-run
  ]
  ++ pkgs.lib.optionals android [
    pkgs.jdk21
    androidSdk
  ];

  shellHook = ''
    export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
    export PATH="$PWD/node_modules/.bin:$PATH"
    # Playwright uses nixpkgs' browsers; its own downloads don't run on NixOS.
    export PLAYWRIGHT_BROWSERS_PATH=${pkgs.playwright-driver.browsers}
    export PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true
    # npm's electron package runs nixpkgs' Electron (its wrapper script) instead of downloading one
    # the first time it's required. This variable alone does that: the package has no install step.
    export ELECTRON_OVERRIDE_DIST_PATH=${pkgs.electron}/bin
  ''
  + pkgs.lib.optionalString android ''
    export ANDROID_HOME=${androidSdk}/libexec/android-sdk
    export ANDROID_SDK_ROOT=$ANDROID_HOME
    export JAVA_HOME=${pkgs.jdk21}
    export ANDROID_AVD_HOME=$PWD/.android/avd
    mkdir -p "$ANDROID_AVD_HOME"
    # The aapt2 that Gradle downloads from Maven doesn't run on NixOS; use the SDK's.
    export GRADLE_OPTS="-Dorg.gradle.project.android.aapt2FromMavenOverride=$ANDROID_HOME/build-tools/36.0.0/aapt2"
  ''
  + ''
    # stdenv's setup exports TZ=UTC (for reproducible builds). Drop it so the
    # shell, and Claude Code started from it, use the system time zone.
    unset TZ
    if [[ $- == *i* ]]; then
      exec zsh
    fi
  '';
}
