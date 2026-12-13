# PowerSaving firmware builds

Weekly builds of IoTThinks' **PowerSaving** MeshCore firmware, made by Mesh America from IoTThinks'
public source ([IoTThinks/MeshCore](https://github.com/IoTThinks/MeshCore), MIT license). These are
**not official IoTThinks releases**. Official downloads and support: <https://easyskymesh.com/>.

The files here feed the PowerSaving entries in the
[Mesh America Device Configurator](https://apps.meshamerica.com/).

## How it works

`.github/workflows/build.yml` runs every Monday (and on demand from the Actions tab):

1. It finds the newest `PowerSaving-vNN` branch upstream and its head commit.
2. If that commit already has a release here, it stops.
3. Otherwise it builds every target in `targets.txt` with upstream's own `build.sh`, one job per
   target, and publishes the files as a release tagged `PowerSaving<NN>-<date>-<commit>`.

The firmware version baked into each file is the same one easyskymesh.com's builder uses
(`PowerSaving18.1030` for a last commit on 30 October), so a board reports the same version whichever
site built it. Each release includes upstream's license as `LICENSE-MeshCore.txt`.

## Catalog

`catalog.json` is the provider catalog the Device Configurator reads. `.github/workflows/catalog.yml`
rebuilds it from the three newest releases after every build, and whenever `boards.json` or the
generator changes:

- `boards.json` maps each board to the official MeshCore device name, exactly as
  <https://flasher.meshcore.io/config.json> spells it, so its firmware appears on that device. The
  run fails if a name there is not in the official catalog.
- A board with no entry becomes its own device under its real manufacturer and is listed in the
  run's summary for review. The run fails if no manufacturer matches its name.
- `scripts/gen-catalog.test.mjs` tests the parser and these rules: `node --test scripts/gen-catalog.test.mjs`.

## Targets

`targets.txt` lists the PlatformIO envs to build, one per line. It started from the 138 targets
IoTThinks published in PowerSaving 17.1. Each run's summary lists upstream targets that are not in
the file and listed targets that no longer exist upstream. Add or remove a line to change what is
built.

## Cost

Nothing: standard GitHub-hosted runners are free for public repositories, and release files are
stored and served by GitHub.
