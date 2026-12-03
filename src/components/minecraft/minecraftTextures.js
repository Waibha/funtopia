import * as THREE from 'three';

function hash2d(x, y, seed = 1) {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function makePixelCanvas(size, painter, repeat = false) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  painter(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

export function applyTextureAnisotropy(textures, renderer) {
  if (!textures || !renderer?.capabilities?.getMaxAnisotropy) return;
  const maxAniso = Math.min(8, Math.max(1, renderer.capabilities.getMaxAnisotropy()));
  Object.values(textures).forEach((tex) => {
    if (tex && tex.isTexture) {
      tex.anisotropy = maxAniso;
      tex.needsUpdate = true;
    }
  });
}

function px(ctx, x, y, r, g, b, a = 1) {
  ctx.fillStyle = `rgba(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)}, ${a})`;
  ctx.fillRect(x, y, 1, 1);
}

function hex(ctx, x, y, color, w = 1, h = 1) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

/**
 * Generates crisp nearest-neighbor Minecraft block textures, multi-angle character skins, and celestial discs.
 */
export function createMinecraftTextures() {
  const t = {};

  // 1. Grass Top (64x64 HD vibrant sub-voxel turf & grass blades)
  t.grassTop = makePixelCanvas(64, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const macro = hash2d(Math.floor(x / 4), Math.floor(y / 4), 11);
        const tuft = hash2d(Math.floor(x / 2), Math.floor(y / 2), 23);
        const fine = hash2d(x, y, 27);
        const blade = fine > 0.8 ? 22 : fine < 0.14 ? -14 : 0;
        px(ctx, x, y, 68 + macro * 26 + tuft * 12 + blade, 162 + macro * 42 + tuft * 18 + blade, 42 + macro * 20);
      }
    }
  }, true);

  // 2. Dirt (32x32 HD soil grain)
  t.dirt = makePixelCanvas(32, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const n = hash2d(Math.floor(x / 2), Math.floor(y / 2), 19);
        const speck = hash2d(x, y, 43);
        const shift = speck > 0.86 ? -24 : speck < 0.14 ? 20 : 0;
        px(ctx, x, y, 122 + n * 24 + shift, 82 + n * 18 + shift, 48 + n * 14 + shift);
      }
    }
  }, true);

  // 3. Grass Side (32x32 crisp overhang + shaded ridge)
  t.grassSide = makePixelCanvas(32, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const overhang = 6 + Math.floor(hash2d(Math.floor(x / 2), 0, 5) * 6);
        if (y < overhang) {
          const n = hash2d(x, y, 13);
          px(ctx, x, y, 72 + n * 30, 164 + n * 38, 42 + n * 18);
        } else if (y === overhang || y === overhang + 1) {
          px(ctx, x, y, 46, 94, 26);
        } else {
          const n = hash2d(Math.floor(x / 2), Math.floor(y / 2), 19);
          const speck = hash2d(x, y, 31) > 0.85 ? -20 : 0;
          px(ctx, x, y, 122 + n * 24 + speck, 82 + n * 18 + speck, 48 + n * 14 + speck);
        }
      }
    }
  }, true);

  // 4. Crisp Pebbled Sandstone/Gravel Village Path (64x64)
  t.dirtPath = makePixelCanvas(64, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const px2 = Math.floor(x / 2);
        const py2 = Math.floor(y / 2);
        const n = hash2d(px2, py2, 37);
        const pebble = hash2d(Math.floor(x / 3), Math.floor(y / 3), 41);
        const rim = hash2d(x, y, 47);
        if (pebble > 0.78) {
          const v = rim > 0.5 ? 206 : 162;
          px(ctx, x, y, v, v - 22, v - 64);
        } else if (pebble < 0.14) {
          px(ctx, x, y, 134 + n * 18, 108 + n * 14, 70 + n * 10);
        } else {
          px(ctx, x, y, 190 + n * 26, 156 + n * 22, 98 + n * 16);
        }
      }
    }
  }, true);

  // 5. Farmland Wet Soil
  t.farmland = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const furrow = y % 4 === 0 ? -18 : 0;
        const n = hash2d(x, y, 63);
        px(ctx, x, y, 82 + n * 18 + furrow, 52 + n * 12 + furrow, 28 + n * 8 + furrow);
      }
    }
  }, true);

  // 6. Stone (32x32 crisp mineral shading)
  t.stone = makePixelCanvas(32, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const n = hash2d(Math.floor(x / 3), Math.floor(y / 2), 71);
        const fine = hash2d(x, y, 73);
        const v = 112 + n * 30 + (fine - 0.5) * 18;
        px(ctx, x, y, v, v + 2, v + 5);
      }
    }
  }, true);

  // 7. Cobblestone (32x32 sharp mortar joints)
  t.cobble = makePixelCanvas(32, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const bx = Math.floor(x / 2);
        const by = Math.floor(y / 2);
        const mortar =
          by % 4 === 0 ||
          ((bx + (Math.floor(by / 4) % 2) * 4) % 8 === 0) ||
          hash2d(x, y, 91) > 0.94;
        if (mortar) px(ctx, x, y, 52, 52, 56);
        else {
          const n = hash2d(Math.floor(bx / 3), Math.floor(by / 3), 89);
          const fine = hash2d(x, y, 97) * 10 - 5;
          const v = 104 + n * 48 + fine;
          px(ctx, x, y, v, v, v + 4);
        }
      }
    }
  }, true);

  // 8. Terracotta Bricks (32x32 crisp brickwork)
  t.bricks = makePixelCanvas(32, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const bx = Math.floor(x / 2);
        const by = Math.floor(y / 2);
        const mortar = y % 8 === 0 || ((bx + (Math.floor(by / 4) % 2) * 4) % 8 === 0 && x % 2 === 0);
        if (mortar) px(ctx, x, y, 186, 178, 166);
        else {
          const n = hash2d(Math.floor(bx / 3), Math.floor(by / 4), 147);
          const grain = (hash2d(x, y, 149) - 0.5) * 10;
          px(ctx, x, y, 168 + n * 32 + grain, 74 + n * 22 + grain * 0.5, 54 + n * 16);
        }
      }
    }
  }, true);

  // 9. Snow
  t.snow = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const n = hash2d(x, y, 101);
        px(ctx, x, y, 236 + n * 18, 244 + n * 10, 252);
      }
    }
  }, true);

  // 10. Golden Sand
  t.sand = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const n = hash2d(x, y, 55);
        px(ctx, x, y, 226 + n * 22, 208 + n * 18, 152 + n * 16);
      }
    }
  }, true);

  // 11. Oak Log Bark (64x64 deeply furrowed sub-voxel bark)
  t.oakLog = makePixelCanvas(64, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const strip = hash2d(Math.floor(x / 2), Math.floor(y / 4), 113);
        const micro = hash2d(x, y, 117);
        const groove = (x % 8 === 0 || (x % 8 === 4 && strip < 0.45)) ? -22 : 0;
        const highlight = x % 8 === 2 && micro > 0.55 ? 14 : 0;
        px(ctx, x, y, 96 + strip * 28 + groove + highlight, 68 + strip * 20 + groove + highlight, 36 + strip * 14 + groove);
      }
    }
  }, true);

  // 11b. Oak Log Top (64x64 concentric heartwood growth rings!)
  t.oakLogTop = makePixelCanvas(64, (ctx, s) => {
    const half = (s - 1) / 2;
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const dx = x - half;
        const dy = y - half;
        const cheb = Math.max(Math.abs(dx), Math.abs(dy));
        const radial = Math.hypot(dx, dy) * 0.72 + cheb * 0.28;
        const wobble = (hash2d(Math.floor(x / 3), Math.floor(y / 3), 121) - 0.5) * 1.4;
        if (cheb > half - 4.2) {
          // Outer dark bark frame
          const bark = hash2d(x, y, 123);
          px(ctx, x, y, 76 + bark * 22, 52 + bark * 16, 28 + bark * 10);
        } else {
          // Concentric sapwood & amber heartwood rings
          const ringVal = Math.sin((radial + wobble) * 1.45);
          const heart = Math.max(0, 1 - radial / 26);
          const tone = ringVal > 0.25 ? -18 : ringVal < -0.5 ? 12 : 0;
          px(
            ctx,
            x,
            y,
            192 - heart * 28 + tone,
            148 - heart * 30 + tone,
            90 - heart * 22 + tone * 0.6
          );
        }
      }
    }
  }, true);

  // 12. Birch Log
  t.birchLog = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const n = hash2d(x, y, 119);
        const notch = (y === 3 && x > 2 && x < 9) || (y === 9 && x > 7 && x < 14) || (y === 13 && x > 1 && x < 6);
        if (notch) px(ctx, x, y, 42, 42, 44);
        else px(ctx, x, y, 228 + n * 20, 224 + n * 18, 214 + n * 18);
      }
    }
  }, true);

  // 13. Oak Planks
  t.oakPlank = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const isH = y % 4 === 0;
        const row = Math.floor(y / 4);
        const isV = (x + row * 6) % 16 === 0;
        if (isH || isV) px(ctx, x, y, 108, 76, 40);
        else {
          const grain = hash2d(Math.floor(x / 2), y, 131);
          px(ctx, x, y, 178 + grain * 26, 136 + grain * 20, 76 + grain * 14);
        }
      }
    }
  }, true);

  // 14. Spruce Planks
  t.sprucePlank = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const isH = y % 4 === 0;
        const row = Math.floor(y / 4);
        const isV = (x + row * 5) % 16 === 0;
        if (isH || isV) px(ctx, x, y, 56, 36, 18);
        else {
          const grain = hash2d(Math.floor(x / 2), y, 139);
          px(ctx, x, y, 110 + grain * 20, 74 + grain * 14, 40 + grain * 10);
        }
      }
    }
  }, true);

  // 15. Oak Leaves
  t.oakLeaves = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const n = hash2d(x, y, 151);
        const dark = hash2d(x + 1, y - 1, 157) < 0.22;
        if (dark) px(ctx, x, y, 36, 86, 24);
        else px(ctx, x, y, 62 + n * 34, 140 + n * 44, 42 + n * 24);
      }
    }
  }, true);

  // 16. Spruce Leaves
  t.spruceLeaves = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const n = hash2d(x, y, 173);
        const dark = hash2d(x, y, 181) < 0.25;
        if (dark) px(ctx, x, y, 22, 54, 36);
        else px(ctx, x, y, 38 + n * 22, 92 + n * 34, 58 + n * 20);
      }
    }
  }, true);

  // 17. Cherry Blossom Leaves
  t.cherryLeaves = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const n = hash2d(x, y, 193);
        const highlight = hash2d(x + 2, y, 197) > 0.72;
        if (highlight) px(ctx, x, y, 255, 212, 228);
        else px(ctx, x, y, 234 + n * 20, 134 + n * 42, 176 + n * 34);
      }
    }
  }, true);

  // 18. Hay Bale
  t.hay = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        if (y === 4 || y === 11) px(ctx, x, y, 174, 54, 38);
        else {
          const n = hash2d(x, Math.floor(y / 2), 205);
          px(ctx, x, y, 214 + n * 28, 176 + n * 26, 62 + n * 18);
        }
      }
    }
  }, true);

  // 19. Pumpkin
  t.pumpkin = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const rib = x % 4 === 0 ? -24 : 0;
        const n = hash2d(x, y, 215);
        px(ctx, x, y, 220 + n * 20 + rib, 120 + n * 18 + rib, 24);
      }
    }
  }, true);

  // 20. Market Wool
  t.marketRed = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const n = hash2d(x, y, 221);
        px(ctx, x, y, 204 + n * 22, 44 + n * 14, 40 + n * 14);
      }
    }
  }, true);

  t.marketWhite = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const n = hash2d(x, y, 223);
        px(ctx, x, y, 238 + n * 16, 236 + n * 16, 230 + n * 16);
      }
    }
  }, true);

  // 21. Glowing Cottage Window (bright warm interior glow)
  t.windowGlow = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const frame = x === 0 || y === 0 || x === s - 1 || y === s - 1 || x === 7 || y === 7;
        if (frame) px(ctx, x, y, 76, 50, 26);
        else {
          const glow = hash2d(x, y, 211);
          px(ctx, x, y, 255, 214 + glow * 30, 120 + glow * 42);
        }
      }
    }
  });

  // 22. Oak Cottage Door
  t.door = makePixelCanvas(16, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const border = x === 0 || x === s - 1 || y === 0;
        const pane = y >= 2 && y <= 6 && x >= 3 && x <= 12 && x !== 7 && x !== 8 && y !== 4;
        const handle = x === 12 && y >= 8 && y <= 9;
        if (border) px(ctx, x, y, 82, 54, 28);
        else if (pane) px(ctx, x, y, 245, 198, 98);
        else if (handle) px(ctx, x, y, 235, 202, 72);
        else px(ctx, x, y, 138, 96, 52);
      }
    }
  });

  // 23. Warm Glowing Forge Lantern (32x32)
  t.lantern = makePixelCanvas(32, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const edge = x < 4 || x > 27 || y < 4 || y > 27 || ((x === 15 || x === 16) && (y < 7 || y > 24));
        if (edge) px(ctx, x, y, 36, 40, 48);
        else {
          const d = Math.abs(x - 15.5) + Math.abs(y - 15.5);
          if (d < 7) px(ctx, x, y, 255, 250, 204);
          else if (d < 13) px(ctx, x, y, 255, 198, 72);
          else px(ctx, x, y, 245, 134, 34);
        }
      }
    }
  });

  // 24. Sparkling Stream Water (32x32)
  t.water = makePixelCanvas(32, (ctx, s) => {
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const wave = Math.sin((x + y * 0.6) * 0.45) * 0.5 + 0.5;
        const sparkle = hash2d(x, y, 233) > 0.91 ? 36 : 0;
        const n = hash2d(Math.floor(x / 2), Math.floor(y / 2), 237);
        px(ctx, x, y, 38 + wave * 36 + n * 14 + sparkle, 162 + wave * 48 + n * 16 + sparkle, 230 + wave * 24 + sparkle * 0.5);
      }
    }
  }, true);

  // 25. Minecraft Blocky Moon with Craters
  t.moon = makePixelCanvas(16, (ctx) => {
    hex(ctx, 0, 0, '#EDEFF7', 16, 16);
    hex(ctx, 0, 0, '#FFFFFF', 14, 3);
    hex(ctx, 2, 3, '#D2D6E6', 4, 4);
    hex(ctx, 9, 2, '#C7CCE0', 4, 3);
    hex(ctx, 4, 9, '#C3C9DE', 5, 4);
    hex(ctx, 11, 10, '#D2D6E6', 3, 3);
    hex(ctx, 0, 14, '#B9C0D9', 16, 2);
  });

  // =========================================================================
  // AUTHENTIC MULTI-ANGLE MINECRAFT CHARACTER SKINS (Steve, Alex, Mobs!)
  // =========================================================================

  // Steve Face Front (16x16 crisp high-definition Minecraft hero face)
  t.steveFace = makePixelCanvas(16, (ctx) => {
    hex(ctx, 0, 0, '#DDA67D', 16, 16);
    hex(ctx, 2, 4, '#E7B58F', 12, 4); // Warm brow highlight
    hex(ctx, 0, 0, '#362214', 16, 4); // Brown hair crown
    hex(ctx, 0, 0, '#462C1B', 6, 2); // Sunlit hair lock
    hex(ctx, 0, 4, '#362214', 2, 3); // Left sideburn
    hex(ctx, 14, 4, '#362214', 2, 3); // Right sideburn
    // Iconic vibrant Steve eyes with crisp catchlight
    hex(ctx, 2, 8, '#FFFFFF', 2, 2);
    hex(ctx, 4, 8, '#3B56E6', 2, 2);
    hex(ctx, 4, 8, '#6688FF', 1, 1);
    hex(ctx, 10, 8, '#3B56E6', 2, 2);
    hex(ctx, 11, 8, '#6688FF', 1, 1);
    hex(ctx, 12, 8, '#FFFFFF', 2, 2);
    // Nose + beard shadow
    hex(ctx, 6, 10, '#BF8260', 4, 2);
    hex(ctx, 4, 12, '#5A321C', 2, 4);
    hex(ctx, 10, 12, '#5A321C', 2, 4);
    hex(ctx, 6, 14, '#5A321C', 4, 2);
    hex(ctx, 6, 12, '#9B5844', 4, 2);
  });

  // Steve Side Hair (8x8)
  t.steveSideHead = makePixelCanvas(8, (ctx) => {
    hex(ctx, 0, 0, '#DDA67D', 8, 8);
    hex(ctx, 0, 0, '#362214', 8, 3);
    hex(ctx, 0, 3, '#362214', 4, 2);
    hex(ctx, 0, 5, '#2E1C10', 2, 2);
  });

  // Steve Back Hair (8x8)
  t.steveBackHead = makePixelCanvas(8, (ctx) => {
    hex(ctx, 0, 0, '#362214', 8, 7);
    hex(ctx, 0, 7, '#DDA67D', 8, 1);
    hex(ctx, 1, 2, '#2C1B0F', 2, 2);
    hex(ctx, 5, 4, '#462C1A', 2, 2);
  });

  // Steve Shirt Front (16x16 Classic Cyan/Teal tucked tunic with shading)
  t.steveShirtFront = makePixelCanvas(16, (ctx) => {
    hex(ctx, 0, 0, '#12A6BA', 16, 16);
    hex(ctx, 4, 0, '#DDA67D', 8, 2);
    hex(ctx, 6, 2, '#DDA67D', 4, 2);
    hex(ctx, 0, 0, '#0C7D8E', 2, 16);
    hex(ctx, 14, 0, '#0C7D8E', 2, 16);
    hex(ctx, 3, 4, '#24C7DB', 10, 8);
    hex(ctx, 5, 5, '#48E1F0', 3, 4);
    hex(ctx, 10, 14, '#2A3378', 6, 2);
  });

  // Steve Purple-Indigo Trousers (16x16 Front/Side)
  t.stevePants = makePixelCanvas(16, (ctx) => {
    hex(ctx, 0, 0, '#443E8E', 16, 16);
    hex(ctx, 0, 0, '#342E73', 4, 16);
    hex(ctx, 7, 4, '#564FB0', 6, 8);
    hex(ctx, 0, 14, '#4F4B47', 16, 2);
  });

  // Alex Face (8x8)
  t.alexFace = makePixelCanvas(8, (ctx) => {
    hex(ctx, 0, 0, '#F5CBA7', 8, 8);
    hex(ctx, 0, 0, '#D96B22', 8, 2);
    hex(ctx, 0, 2, '#D96B22', 2, 2);
    hex(ctx, 6, 2, '#D96B22', 2, 2);
    hex(ctx, 1, 4, '#FFFFFF', 1, 1);
    hex(ctx, 2, 4, '#3A8B30', 1, 1);
    hex(ctx, 5, 4, '#3A8B30', 1, 1);
    hex(ctx, 6, 4, '#FFFFFF', 1, 1);
    hex(ctx, 3, 5, '#DE9D76', 2, 1);
    hex(ctx, 3, 6, '#C46F5A', 2, 1);
  });

  t.alexBackHead = makePixelCanvas(8, (ctx) => {
    hex(ctx, 0, 0, '#D96B22', 8, 8);
    hex(ctx, 2, 3, '#BF5A17', 4, 5);
  });

  t.alexTunic = makePixelCanvas(8, (ctx) => {
    hex(ctx, 0, 0, '#589C3C', 8, 8);
    hex(ctx, 2, 0, '#F5CBA7', 4, 1);
    hex(ctx, 0, 6, '#5A3A20', 8, 1); // Brown belt
    hex(ctx, 3, 6, '#D9B64C', 2, 1); // Belt buckle
  });

  // Villager Face (8x8)
  t.villagerFace = makePixelCanvas(8, (ctx) => {
    hex(ctx, 0, 0, '#C78F6B', 8, 8);
    hex(ctx, 1, 3, '#5C3A21', 6, 1);
    hex(ctx, 1, 4, '#FFFFFF', 1, 1);
    hex(ctx, 2, 4, '#347A38', 1, 1);
    hex(ctx, 5, 4, '#347A38', 1, 1);
    hex(ctx, 6, 4, '#FFFFFF', 1, 1);
    hex(ctx, 3, 7, '#75462B', 2, 1);
  });

  // Creeper Face (8x8)
  t.creeperFace = makePixelCanvas(8, (ctx) => {
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const n = hash2d(x, y, 301);
        px(ctx, x, y, 48 + n * 48, 152 + n * 58, 46 + n * 38);
      }
    }
    hex(ctx, 1, 2, '#111111', 2, 2);
    hex(ctx, 5, 2, '#111111', 2, 2);
    hex(ctx, 3, 4, '#111111', 2, 2);
    hex(ctx, 2, 5, '#111111', 4, 2);
    hex(ctx, 2, 7, '#111111', 1, 1);
    hex(ctx, 5, 7, '#111111', 1, 1);
  });

  // Slime Face (8x8)
  t.slimeFace = makePixelCanvas(8, (ctx) => {
    hex(ctx, 0, 0, '#5CB83C', 8, 8);
    hex(ctx, 1, 1, '#79D656', 6, 6);
    hex(ctx, 1, 2, '#1F4B14', 2, 2);
    hex(ctx, 5, 2, '#1F4B14', 2, 2);
    hex(ctx, 3, 5, '#1F4B14', 2, 1);
  });

  // Enderman Face (8x8)
  t.endermanFace = makePixelCanvas(8, (ctx) => {
    hex(ctx, 0, 0, '#141216', 8, 8);
    hex(ctx, 0, 4, '#E079FA', 3, 1);
    hex(ctx, 1, 4, '#F5B8FF', 1, 1);
    hex(ctx, 5, 4, '#E079FA', 3, 1);
    hex(ctx, 6, 4, '#F5B8FF', 1, 1);
  });

  // Cow Face
  t.cowFace = makePixelCanvas(8, (ctx) => {
    hex(ctx, 0, 0, '#4F3A2B', 8, 8);
    hex(ctx, 2, 0, '#E8E3DA', 3, 3);
    hex(ctx, 0, 2, '#111111', 1, 1);
    hex(ctx, 1, 2, '#FFFFFF', 1, 1);
    hex(ctx, 6, 2, '#FFFFFF', 1, 1);
    hex(ctx, 7, 2, '#111111', 1, 1);
    hex(ctx, 1, 5, '#D4B2A7', 6, 3);
    hex(ctx, 2, 6, '#3B2C27', 1, 1);
    hex(ctx, 5, 6, '#3B2C27', 1, 1);
  });

  // Pig Face
  t.pigFace = makePixelCanvas(8, (ctx) => {
    hex(ctx, 0, 0, '#F0A2A6', 8, 8);
    hex(ctx, 0, 3, '#111111', 1, 1);
    hex(ctx, 1, 3, '#FFFFFF', 1, 1);
    hex(ctx, 6, 3, '#FFFFFF', 1, 1);
    hex(ctx, 7, 3, '#111111', 1, 1);
  });

  return t;
}

export function disposeMinecraftTextures(textures) {
  if (!textures) return;
  Object.values(textures).forEach((tex) => {
    try {
      tex.dispose();
    } catch (e) {}
  });
}
