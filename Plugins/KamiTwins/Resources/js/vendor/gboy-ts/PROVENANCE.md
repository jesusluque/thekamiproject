# gboy.ts — vendored Game Boy (DMG) emulator core

- Source: https://github.com/maxleiter/gboy.ts (git clone, branch main)
- Commit: d0864ecb6877026f07ec2282590cf577f41901c1 (2026-04-08), package version 1.0.0
- Fetched: 2026-12-06
- Licence: MIT (LICENSE, "Copyright (c) 2026 Max Leiter")
- Used files: src/{emulator,cpu,mmu,ppu,timer,apu,input,cartridge}.ts (pure TypeScript, no imports outside src/, no DOM).
  Not used: src/png.ts (node:zlib), src/browser/* (needs the npm package bidc), examples/, scripts/ (they download test ROMs).
- No npm install was run; nothing in node_modules.

## Local patch (applied to the working tree)

PATCHES/0001-ei-halt-return-address.patch (sha256 beaa72085cfa0cbee3dff3563928edc434cd72766e48930d82411d39bfaaee02)
Fixes "EI; HALT" with an interrupt already pending: upstream serviced the interrupt with the halt-bug flag
still set, so the first opcode of the interrupt vector ran twice (a doubled PUSH corrupted the stack).
Tobu Tobu Girl crashed into WRAM at ~frame 230 on the Tangram logo. Now the interrupt returns to the HALT
opcode (Pan Docs). dmg-acid2 still matches its reference pixel for pixel.

- src/cpu.ts upstream sha256: 4966d7b8fc4bfd0ea449cc86604bed51b5b9517e9d688cacde1d1c83652401af
- src/cpu.ts patched sha256:  8baaf1d62e9b31d538997b8814ec43a1e46c89205edd6c2750b9b5cdaff4fc75

## ROMs bundled upstream in examples/
dmg-acid2.gb and 2048.gb are identical to vendor/roms-dmg-acid2 and vendor/roms-2048gb.
examples/roms/pocket.gb has no stated licence: do not use or redistribute it.

## flexo build and tests (2026-12-06)
- Bundle: `deno bundle --unstable-sloppy-imports --platform=browser flexo_tests/entry.ts -o dist/gboy.bundle.mjs`
  (deno 2.9.5; entry re-exports Emulator and Button from src/emulator.ts). Loaded by tools/twin_emu.mjs.
- flexo_tests/: node_smoke.mjs (node, the bundle), smoke.ts (deno, the sources), cmp.py (compares a shade dump with
  a reference PNG), golden_smoke.json (frame hashes after 600 frames + Start x 5 + 120 frames, all four ROMs).
