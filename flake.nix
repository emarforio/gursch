{
  description = "Gursch: development shell with Node, Java for the Firebase emulators, and the Firebase CLI";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { nixpkgs, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAll = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      devShells = forAll (pkgs: {
        default = pkgs.mkShell {
          packages = [
            # Node 22 matches the Cloud Functions runtime in functions/package.json.
            pkgs.nodejs_22
            # The Firestore and Auth emulators need Java 21 or newer.
            pkgs.jdk21_headless
          ];

          # The Firebase CLI is the project's own (firebase-tools in package.json), so it is the same
          # version as in CI and the `npm run emulators` script. It is on the PATH after `npm ci`.
          shellHook = ''
            export PATH="$PWD/node_modules/.bin:$PATH"
            if [ ! -d node_modules ] || [ ! -d functions/node_modules ]; then
              echo "Run 'npm ci && npm ci --prefix functions' to install the dependencies and the Firebase CLI."
            fi
          '';
        };
      });
    };
}
