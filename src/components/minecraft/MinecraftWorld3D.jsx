import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  createMinecraftTextures,
  disposeMinecraftTextures,
  applyTextureAnisotropy,
} from './minecraftTextures';
import {
  createPlayerCharacter,
  createVillagerCharacter,
  createCreeperMob,
  createSlimeMob,
  createEndermanMob,
  createAnimalMob,
  createIronGolemMob,
} from './minecraftCharacters';

function getRiverCenterX(z) {
  return Math.sin(z * 0.068) * 5.6 + Math.cos(z * 0.032) * 2.2 - 2.2;
}

function getWestStreamZ(x) {
  return -21 + Math.sin(x * 0.11) * 2.6;
}

function isInLake(x, z) {
  const dx = (x + 12) / 9.5;
  const dz = (z + 23) / 7.5;
  return dx * dx + dz * dz < 1.0;
}

function getTerrainHeight(x, z) {
  const riverX = getRiverCenterX(z);
  const distToRiver = Math.abs(x - riverX);

  // Scenic Alpine Lake widening in north-central valley
  if (isInLake(x, z)) {
    return 0;
  }

  // Primary & Twin Waterfall Cliff Terrace (NW crag)
  if (x >= -26 && x <= -15 && z >= -16 && z <= -6) {
    return 12;
  }
  if (x >= 25 && x <= 33 && z >= -26 && z <= -18) {
    return 11;
  }

  // Winding Main Riverbed
  if (distToRiver < 3.4) {
    return 0;
  }

  // Western Creek Tributary
  if (x >= -34 && x <= -15 && Math.abs(z - getWestStreamZ(x)) < 1.7) {
    return 0;
  }

  // Main Riverfront Village Plateau (East bank: x: 4..23, z: -8..13)
  if (x >= 4 && x <= 23 && z >= -8 && z <= 13) {
    return 3;
  }

  // Foreground Hero Steve & River Overlook Plateau
  if (x >= -10 && x <= -3 && z >= 9 && z <= 16) {
    return 3;
  }

  // Second Upland Western Village Plateau (x: -35..-19, z: 2..17)
  if (x >= -35 && x <= -19 && z >= 2 && z <= 17) {
    return 5;
  }

  const bankStep = Math.min(3, Math.floor(Math.max(0, distToRiver - 3.0) * 0.85));
  const rolling =
    Math.sin(x * 0.11 + 0.5) * Math.cos(z * 0.1 - 0.3) * 2.3 +
    Math.sin(x * 0.055 - z * 0.05) * 2.0 +
    Math.cos(x * 0.03 + z * 0.035) * 1.4;

  const backMountains = z < -22 ? Math.pow((-22 - z) * 0.23, 1.45) : 0;
  const sideMountains = Math.abs(x) > 32 ? Math.pow((Math.abs(x) - 32) * 0.24, 1.32) : 0;
  const southHills = z > 24 ? Math.pow((z - 24) * 0.2, 1.25) : 0;

  return Math.max(1, Math.min(24, Math.round(1.6 + bankStep * 0.55 + rolling + backMountains + sideMountains + southHills)));
}

const DEFAULT_HERO_CAM = {
  target: new THREE.Vector3(0.5, 5.6, 1.0),
  yaw: 0.16,
  pitch: 0.14,
  radius: 25.5,
};

const DEFAULT_AMBIENT_CAM = {
  target: new THREE.Vector3(1.5, 5.4, -1.5),
  yaw: 0.24,
  pitch: 0.26,
  radius: 30.0,
};

export default function MinecraftWorld3D({
  variant = 'hero', // 'hero' | 'ambient'
  worldMode = 'day', // 'day' | 'night'
  warpActive = false,
  resetSignal = 0,
  moveVectorRef = null,
  className = '',
}) {
  const containerRef = useRef(null);
  const variantRef = useRef(variant);
  const worldModeRef = useRef(worldMode);
  const warpRef = useRef(warpActive);
  const resetCamFlagRef = useRef(false);
  const [webglSupported, setWebglSupported] = useState(true);

  useEffect(() => {
    variantRef.current = variant;
  }, [variant]);

  useEffect(() => {
    worldModeRef.current = worldMode;
  }, [worldMode]);

  useEffect(() => {
    warpRef.current = warpActive;
  }, [warpActive]);

  useEffect(() => {
    if (resetSignal > 0) {
      resetCamFlagRef.current = true;
    }
  }, [resetSignal]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch (err) {
      setWebglSupported(false);
      return;
    }

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const maxDpr = isMobile ? 1.5 : 2.0;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const fogColorDay = new THREE.Color('#BCE4FA');
    const fogColorNight = new THREE.Color('#0B1433');
    const currentFogColor = fogColorDay.clone();
    scene.fog = new THREE.FogExp2(currentFogColor, 0.0052);

    const camera = new THREE.PerspectiveCamera(52, width / height, 0.65, 290);

    const camState = {
      target: DEFAULT_HERO_CAM.target.clone(),
      desiredTarget: DEFAULT_HERO_CAM.target.clone(),
      yaw: DEFAULT_HERO_CAM.yaw,
      desiredYaw: DEFAULT_HERO_CAM.yaw,
      pitch: DEFAULT_HERO_CAM.pitch,
      desiredPitch: DEFAULT_HERO_CAM.pitch,
      radius: DEFAULT_HERO_CAM.radius,
      desiredRadius: DEFAULT_HERO_CAM.radius,
      userExplored: false,
    };

    // =========================================================================
    // 1. DYNAMIC DAY <-> NIGHT SKY DOME, PROMINENT SUN, MOON & RICH STARFIELD
    // =========================================================================
    const sunDir = new THREE.Vector3(-0.18, 0.21, -0.96).normalize();
    const moonDir = new THREE.Vector3(0.24, 0.22, -0.95).normalize();

    const dayZenith = new THREE.Color('#196CE0');
    const dayMid = new THREE.Color('#5EB9FF');
    const dayHorizon = new THREE.Color('#D4F2FF');

    const nightZenith = new THREE.Color('#04071A');
    const nightMid = new THREE.Color('#1B1646');
    const nightHorizon = new THREE.Color('#471F56');

    const skyGeo = new THREE.SphereGeometry(250, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uNight: { value: worldModeRef.current === 'night' ? 1.0 : 0.0 },
        uSunDir: { value: sunDir.clone() },
        uMoonDir: { value: moonDir.clone() },
        uDayZenith: { value: dayZenith },
        uDayMid: { value: dayMid },
        uDayHorizon: { value: dayHorizon },
        uNightZenith: { value: nightZenith },
        uNightMid: { value: nightMid },
        uNightHorizon: { value: nightHorizon },
      },
      vertexShader: `
        varying vec3 vWorldPosition;
        void main() {
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vWorldPosition = worldPosition.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPosition;
        }
      `,
      fragmentShader: `
        uniform float uNight;
        uniform vec3 uSunDir;
        uniform vec3 uMoonDir;
        uniform vec3 uDayZenith;
        uniform vec3 uDayMid;
        uniform vec3 uDayHorizon;
        uniform vec3 uNightZenith;
        uniform vec3 uNightMid;
        uniform vec3 uNightHorizon;
        varying vec3 vWorldPosition;
        void main() {
          vec3 dir = normalize(vWorldPosition);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 dayCol = mix(uDayHorizon, uDayMid, smoothstep(0.0, 0.26, h));
          dayCol = mix(dayCol, uDayZenith, smoothstep(0.22, 0.85, h));

          vec3 nightCol = mix(uNightHorizon, uNightMid, smoothstep(0.0, 0.28, h));
          nightCol = mix(nightCol, uNightZenith, smoothstep(0.22, 0.86, h));

          // Subtle indigo-violet galactic band + warm crimson dusk rim at night
          float band = smoothstep(0.18, 0.65, 1.0 - abs(dir.x * 0.55 - dir.y * 0.82 + 0.12));
          nightCol += vec3(0.08, 0.09, 0.24) * band;
          float duskRim = exp(-h * 8.5) * uNight;
          nightCol += vec3(0.62, 0.20, 0.34) * duskRim * 0.55;

          vec3 sky = mix(dayCol, nightCol, uNight);

          float twilight = sin(uNight * 3.14159) * (1.0 - smoothstep(0.0, 0.38, h));
          sky += vec3(0.95, 0.44, 0.18) * twilight * 0.62;

          float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
          sky += vec3(1.0, 0.9, 0.52) * pow(sunAmt, 14.0) * 0.55 * (1.0 - uNight);

          float moonAmt = max(dot(dir, normalize(uMoonDir)), 0.0);
          sky += vec3(0.55, 0.74, 1.0) * pow(moonAmt, 20.0) * 0.42 * uNight;

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));

    const textures = createMinecraftTextures();
    applyTextureAnisotropy(textures, renderer);

    // Clearly Visible Blocky Minecraft Sun (never hidden behind opening clouds!)
    const sunGroup = new THREE.Group();
    const sunCore = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfff8be, fog: false, transparent: true, opacity: 1 })
    );
    const sunRim = new THREE.Mesh(
      new THREE.PlaneGeometry(21, 21),
      new THREE.MeshBasicMaterial({ color: 0xffdc64, fog: false, transparent: true, opacity: 0.88 })
    );
    sunRim.position.z = -0.1;
    const sunHalo = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 34),
      new THREE.MeshBasicMaterial({ color: 0xffc63d, fog: false, transparent: true, opacity: 0.32 })
    );
    sunHalo.position.z = -0.25;
    sunGroup.add(sunCore, sunRim, sunHalo);
    scene.add(sunGroup);

    // Clearly Visible Cratered Minecraft Moon
    const moonGroup = new THREE.Group();
    const moonDisc = new THREE.Mesh(
      new THREE.PlaneGeometry(15.5, 15.5),
      new THREE.MeshBasicMaterial({ map: textures.moon, fog: false, transparent: true, opacity: 0 })
    );
    const moonHalo = new THREE.Mesh(
      new THREE.PlaneGeometry(28, 28),
      new THREE.MeshBasicMaterial({ color: 0x9ec5ff, fog: false, transparent: true, opacity: 0 })
    );
    moonHalo.position.z = -0.2;
    moonGroup.add(moonDisc, moonHalo);
    scene.add(moonGroup);

    // Rich Varied Twinkling Starfield (1,600+ stars on desktop, 900 mobile!)
    const starCount = isMobile ? 900 : 1650;
    const starPos = new Float32Array(starCount * 3);
    const starColor = new Float32Array(starCount * 3);
    const starSize = new Float32Array(starCount);
    const starPhase = new Float32Array(starCount);
    const palette = [
      new THREE.Color('#FFFFFF'),
      new THREE.Color('#DCEBFF'),
      new THREE.Color('#FFF4D2'),
      new THREE.Color('#B8D6FF'),
    ];
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(1 - Math.random() * 0.94); // spread evenly from zenith down to horizon
      const r = 195 + Math.random() * 20;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = Math.max(8, r * Math.cos(phi));
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const c = palette[Math.floor(Math.random() * palette.length)];
      const brightness = i % 11 === 0 ? 1.0 : 0.55 + Math.random() * 0.45;
      starColor[i * 3] = c.r * brightness;
      starColor[i * 3 + 1] = c.g * brightness;
      starColor[i * 3 + 2] = c.b * brightness;

      starSize[i] = i % 14 === 0 ? 3.8 + Math.random() * 2.2 : 1.4 + Math.random() * 1.9;
      starPhase[i] = Math.random() * Math.PI * 2;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('aColor', new THREE.BufferAttribute(starColor, 3));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));

    const starMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uOpacity: { value: 0.0 },
        uTime: { value: 0.0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, maxDpr) },
      },
      vertexShader: `
        attribute float aSize;
        attribute float aPhase;
        attribute vec3 aColor;
        uniform float uTime;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          vColor = aColor;
          vTwinkle = 0.62 + 0.38 * sin(uTime * 1.9 + aPhase);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio * (260.0 / max(1.0, -mvPosition.z));
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vTwinkle;
        void main() {
          vec2 d = abs(gl_PointCoord - vec2(0.5));
          float squareCore = smoothstep(0.45, 0.08, max(d.x, d.y));
          float glow = smoothstep(0.5, 0.0, length(gl_PointCoord - vec2(0.5)));
          float alpha = (squareCore * 0.78 + glow * 0.32) * uOpacity * vTwinkle;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(vColor, alpha);
        }
      `,
    });
    const starField = new THREE.Points(starGeo, starMat);
    scene.add(starField);

    // =========================================================================
    // 2. DAYLIGHT-BALANCED SUNLIGHT, FILL LIGHT & NIGHT MOONLIGHT
    // =========================================================================
    const hemiLight = new THREE.HemisphereLight(0xe8f7ff, 0x7bb554, 1.52);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff9e6, 1.95);
    sunLight.position.set(-18, 46, 28);
    sunLight.castShadow = true;
    const shadowRes = isMobile ? 1024 : 2048;
    sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    sunLight.shadow.camera.near = 6;
    sunLight.shadow.camera.far = 210;
    const shadowExtent = 64;
    sunLight.shadow.camera.left = -shadowExtent;
    sunLight.shadow.camera.right = shadowExtent;
    sunLight.shadow.camera.top = shadowExtent;
    sunLight.shadow.camera.bottom = -shadowExtent;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.025;
    scene.add(sunLight);

    const fillLight = new THREE.DirectionalLight(0xfff6dc, 0.98);
    fillLight.position.set(26, 28, 32);
    scene.add(fillLight);

    // =========================================================================
    // 3. EXPANDED MULTI-BIOME TERRAIN WITH FAST HEIGHT CACHE & LOD HORIZON
    // =========================================================================
    const grassMaterials = [
      new THREE.MeshStandardMaterial({ map: textures.grassSide, roughness: 0.88 }),
      new THREE.MeshStandardMaterial({ map: textures.grassSide, roughness: 0.88 }),
      new THREE.MeshStandardMaterial({ map: textures.grassTop, roughness: 0.86 }),
      new THREE.MeshStandardMaterial({ map: textures.dirt, roughness: 0.94 }),
      new THREE.MeshStandardMaterial({ map: textures.grassSide, roughness: 0.88 }),
      new THREE.MeshStandardMaterial({ map: textures.grassSide, roughness: 0.88 }),
    ];

    const oakLogSideMat = new THREE.MeshStandardMaterial({ map: textures.oakLog, roughness: 0.9 });
    const oakLogTopMat = new THREE.MeshStandardMaterial({ map: textures.oakLogTop, roughness: 0.86 });
    const oakLogMaterials = [
      oakLogSideMat,
      oakLogSideMat,
      oakLogTopMat,
      oakLogTopMat,
      oakLogSideMat,
      oakLogSideMat,
    ];

    const mats = {
      dirt: new THREE.MeshStandardMaterial({ map: textures.dirt, roughness: 0.94 }),
      dirtPath: new THREE.MeshStandardMaterial({ map: textures.dirtPath, roughness: 0.9 }),
      farmland: new THREE.MeshStandardMaterial({ map: textures.farmland, roughness: 0.92 }),
      stone: new THREE.MeshStandardMaterial({ map: textures.stone, roughness: 0.9 }),
      cobble: new THREE.MeshStandardMaterial({ map: textures.cobble, roughness: 0.88 }),
      bricks: new THREE.MeshStandardMaterial({ map: textures.bricks, roughness: 0.86 }),
      snow: new THREE.MeshStandardMaterial({ map: textures.snow, roughness: 0.72 }),
      sand: new THREE.MeshStandardMaterial({ map: textures.sand, roughness: 0.88 }),
      oakLog: oakLogSideMat,
      birchLog: new THREE.MeshStandardMaterial({ map: textures.birchLog, roughness: 0.88 }),
      oakPlank: new THREE.MeshStandardMaterial({ map: textures.oakPlank, roughness: 0.84 }),
      sprucePlank: new THREE.MeshStandardMaterial({ map: textures.sprucePlank, roughness: 0.84 }),
      oakLeaves: new THREE.MeshStandardMaterial({ map: textures.oakLeaves, roughness: 0.84 }),
      spruceLeaves: new THREE.MeshStandardMaterial({ map: textures.spruceLeaves, roughness: 0.86 }),
      cherryLeaves: new THREE.MeshStandardMaterial({ map: textures.cherryLeaves, roughness: 0.82 }),
      hay: new THREE.MeshStandardMaterial({ map: textures.hay, roughness: 0.9 }),
      pumpkin: new THREE.MeshStandardMaterial({ map: textures.pumpkin, roughness: 0.82 }),
      marketRed: new THREE.MeshStandardMaterial({ map: textures.marketRed, roughness: 0.88 }),
      marketWhite: new THREE.MeshStandardMaterial({ map: textures.marketWhite, roughness: 0.88 }),
      door: new THREE.MeshStandardMaterial({ map: textures.door, roughness: 0.84 }),
      window: new THREE.MeshStandardMaterial({
        map: textures.windowGlow,
        emissive: new THREE.Color(0xffb444),
        emissiveIntensity: 0.55,
        roughness: 0.28,
      }),
      lantern: new THREE.MeshStandardMaterial({
        map: textures.lantern,
        emissive: new THREE.Color(0xffa030),
        emissiveIntensity: 0.9,
        roughness: 0.25,
      }),
    };

    const buckets = {
      grass: [], dirt: [], dirtPath: [], farmland: [], stone: [], cobble: [], bricks: [],
      snow: [], sand: [], oakLog: [], birchLog: [], oakPlank: [], sprucePlank: [],
      oakLeaves: [], spruceLeaves: [], cherryLeaves: [], hay: [], pumpkin: [],
      marketRed: [], marketWhite: [], door: [], window: [], lantern: [],
      stem: [], petalRed: [], petalYellow: [], petalBlue: [], petalWhite: [], petalPink: [],
      fern: [], mushroomRed: [], wheat: [], fence: [], lilypad: [], campfire: [],
    };

    const minX = isMobile ? -38 : -52;
    const maxX = isMobile ? 38 : 52;
    const minZ = isMobile ? -40 : -56;
    const maxZ = isMobile ? 28 : 36;

    // Cached height lookup grid for O(1) neighbor lookups
    const spanX = maxX - minX + 3;
    const spanZ = maxZ - minZ + 3;
    const heightCache = new Int16Array(spanX * spanZ);
    for (let x = minX - 1; x <= maxX + 1; x++) {
      for (let z = minZ - 1; z <= maxZ + 1; z++) {
        heightCache[(x - (minX - 1)) * spanZ + (z - (minZ - 1))] = getTerrainHeight(x, z);
      }
    }
    const fastHeight = (x, z) => {
      const ix = x - (minX - 1);
      const iz = z - (minZ - 1);
      if (ix < 0 || ix >= spanX || iz < 0 || iz >= spanZ) return getTerrainHeight(x, z);
      return heightCache[ix * spanZ + iz];
    };

    const treeSpots = [];
    const flowerCandidates = [];

    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        const h = fastHeight(x, z);
        const riverDist = Math.abs(x - getRiverCenterX(z));
        const inLake = isInLake(x, z);

        if (h === 0) {
          buckets.sand.push([x, 0, z]);
          if (inLake && ((x * 7 + z * 13) & 15) === 3 && Math.abs(x) % 3 === 0) {
            buckets.lilypad.push([x, 1.42, z]);
          }
          continue;
        }

        if (h >= 12) {
          buckets.snow.push([x, h, z]);
        } else if (h >= 8) {
          buckets.stone.push([x, h, z]);
        } else if (riverDist < 4.8 && h <= 2) {
          buckets.sand.push([x, h, z]);
        } else {
          buckets.grass.push([x, h, z]);
        }

        // Exposed cliff walls + solid perimeter skirt down to y=0 (zero hollow edge gaps on 360 orbit!)
        const isPerimeter = x === minX || x === maxX || z === minZ || z === maxZ;
        const minNeighbor = isPerimeter
          ? 0
          : Math.min(
              fastHeight(x + 1, z),
              fastHeight(x - 1, z),
              fastHeight(x, z + 1),
              fastHeight(x, z - 1)
            );
        for (let y = h - 1; y >= Math.max(0, minNeighbor); y--) {
          if (h >= 8 || y <= h - 2) buckets.stone.push([x, y, z]);
          else buckets.dirt.push([x, y, z]);
        }

        const inVillageMain = x >= 3 && x <= 24 && z >= -9 && z <= 14;
        const inVillageWest = x >= -36 && x <= -18 && z >= 1 && z <= 18;
        const inLookout = x >= -10 && x <= -3 && z >= 9 && z <= 16;
        const inWaterfall = x >= -26 && x <= -14 && z >= -16 && z <= -4;
        const inEastWaterfall = x >= 24 && x <= 34 && z >= -26 && z <= -17;
        const hash = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;

        const isClear = !inVillageMain && !inVillageWest && !inLookout && !inWaterfall && !inEastWaterfall && !inLake && riverDist > 5.0;
        if (isClear && h >= 2 && h <= 10) {
          const isCherryGrove = (x < -16 && z > 18) || (x > 24 && z > -16 && z < 4);
          const isEastForest = x > 24 && z <= -16;
          const isTaiga = z < -16 && h >= 5;

          const treeThresh = isEastForest ? 0.915 : isCherryGrove ? 0.935 : 0.955;
          if (hash > treeThresh && Math.abs(x % 3) === 1 && Math.abs(z % 3) === 1) {
            let treeType = 'oak';
            if (isTaiga || h >= 6) treeType = 'spruce';
            else if (isCherryGrove || hash > 0.985) treeType = 'cherry';
            else if (isEastForest || hash > 0.968) treeType = 'birch';
            treeSpots.push({ x, y: h, z, treeType });
          } else if (hash < 0.19 && h <= 6) {
            flowerCandidates.push({ x, y: h, z, hash, isCherryGrove });
          }
        }
      }
    }

    // Distant Layered Mountain Horizon Ring (strictly deduplicated 4x4 grid, zero overlapping Z-fighting!)
    const distantBuckets = { grass: [], stone: [], snow: [] };
    const seenDistCols = new Set();
    for (let angleDeg = 0; angleDeg < 360; angleDeg += 8) {
      const rad = (angleDeg * Math.PI) / 180;
      const dist = 68 + (angleDeg % 16);
      const px = Math.round((Math.cos(rad) * dist) / 4) * 4;
      const pz = Math.round(((Math.sin(rad) * dist) - 10) / 4) * 4;
      const peakH = 11 + Math.round(Math.abs(Math.sin(angleDeg * 0.27) * 12 + Math.cos(angleDeg * 0.13) * 6));
      for (let rx = -1; rx <= 1; rx++) {
        for (let rz = -1; rz <= 1; rz++) {
          const bx = px + rx * 4;
          const bz = pz + rz * 4;
          const colKey = `${bx},${bz}`;
          if (seenDistCols.has(colKey)) continue;
          seenDistCols.add(colKey);
          const hDrop = (Math.abs(rx) + Math.abs(rz)) * 3;
          const colH = Math.max(4, peakH - hDrop);
          if (colH >= 15) distantBuckets.snow.push([bx, colH, bz]);
          else if (colH >= 9) distantBuckets.stone.push([bx, colH, bz]);
          else distantBuckets.grass.push([bx, colH, bz]);
        }
      }
    }

    // Curated landmark trees
    [
      { x: -12, z: 9, treeType: 'cherry' },
      { x: -13, z: 0, treeType: 'birch' },
      { x: 19, z: 10, treeType: 'cherry' },
      { x: -24, z: 19, treeType: 'cherry' },
      { x: 24, z: 9, treeType: 'birch' },
      { x: -32, z: -14, treeType: 'spruce' },
      { x: 18, z: -18, treeType: 'spruce' },
    ].forEach(({ x, z, treeType }) => {
      if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
        treeSpots.push({ x, y: fastHeight(x, z), z, treeType });
      }
    });

    treeSpots.forEach(({ x, y, z, treeType }) => {
      const trunkH = treeType === 'spruce' ? 4 : treeType === 'birch' ? 4 : 3;
      const trunkBucket = treeType === 'birch' ? buckets.birchLog : buckets.oakLog;
      for (let ty = 1; ty <= trunkH; ty++) trunkBucket.push([x, y + ty, z]);

      const leafBucket =
        treeType === 'spruce' ? buckets.spruceLeaves : treeType === 'cherry' ? buckets.cherryLeaves : buckets.oakLeaves;

      if (treeType === 'spruce') {
        for (let lx = -2; lx <= 2; lx++) {
          for (let lz = -2; lz <= 2; lz++) {
            if (Math.abs(lx) + Math.abs(lz) <= 2) leafBucket.push([x + lx, y + trunkH, z + lz]);
          }
        }
        for (let lx = -1; lx <= 1; lx++) {
          for (let lz = -1; lz <= 1; lz++) leafBucket.push([x + lx, y + trunkH + 1, z + lz]);
        }
        leafBucket.push([x, y + trunkH + 2, z]);
      } else {
        for (let ly = trunkH; ly <= trunkH + 1; ly++) {
          for (let lx = -2; lx <= 2; lx++) {
            for (let lz = -2; lz <= 2; lz++) {
              if (Math.abs(lx) === 2 && Math.abs(lz) === 2) continue;
              if (lx === 0 && lz === 0 && ly === trunkH) continue;
              leafBucket.push([x + lx, y + ly, z + lz]);
            }
          }
        }
        for (let lx = -1; lx <= 1; lx++) {
          for (let lz = -1; lz <= 1; lz++) {
            if (Math.abs(lx) + Math.abs(lz) <= 1) leafBucket.push([x + lx, y + trunkH + 2, z + lz]);
          }
        }
      }
    });

    // Multi-part flowers, ferns & mushrooms
    const addFlowerAt = (x, y, z, colorKind) => {
      buckets.stem.push([x, y + 0.72, z]);
      if (colorKind === 'red') buckets.petalRed.push([x, y + 0.96, z]);
      else if (colorKind === 'yellow') buckets.petalYellow.push([x, y + 0.96, z]);
      else if (colorKind === 'blue') buckets.petalBlue.push([x, y + 0.96, z]);
      else if (colorKind === 'white') buckets.petalWhite.push([x, y + 0.96, z]);
      else buckets.petalPink.push([x, y + 0.96, z]);
    };

    const flowerPalette = ['red', 'yellow', 'blue', 'white', 'pink'];
    flowerCandidates.forEach(({ x, y, z, hash, isCherryGrove }) => {
      if (hash < 0.04) buckets.fern.push([x, y + 0.74, z]);
      else if (hash < 0.056) buckets.mushroomRed.push([x, y + 0.68, z]);
      else {
        const col = isCherryGrove ? (hash > 0.12 ? 'pink' : 'white') : flowerPalette[Math.floor((hash * 100) % flowerPalette.length)];
        addFlowerAt(x, y, z, col);
      }
    });

    // Foreground flowerbeds around Steve & both villages
    [
      [-9, 3, 12, 'red'], [-9, 3, 13, 'yellow'], [-8, 3, 11, 'pink'], [-5, 3, 14, 'blue'],
      [-4, 3, 13, 'white'], [-4, 3, 11, 'yellow'], [-9, 3, 15, 'blue'], [-6, 3, 15, 'red'],
      [4, 3, 6, 'red'], [4, 3, 7, 'yellow'], [8, 3, 9, 'pink'], [9, 3, 9, 'white'],
      [12, 3, 6, 'blue'], [12, 3, 7, 'yellow'],
      [-23, 5, 13, 'pink'], [-24, 5, 14, 'yellow'], [-29, 5, 11, 'blue'], [-28, 5, 12, 'red'],
    ].forEach(([fx, fy, fz, col]) => addFlowerAt(fx, fy, fz, col));

    // =========================================================================
    // 4. TWO VILLAGES, WINDMILL, WATCHTOWER, FARMS, GARDENS & TWO BRIDGES
    // =========================================================================
    const buildDetailedHouse = ({ cx, cy, cz, w, d, wallHeight = 3, wallType = 'plank', roofType = 'spruce', hasChimney = false }) => {
      const wallBucket = wallType === 'bricks' ? buckets.bricks : wallType === 'cobble' ? buckets.cobble : buckets.oakPlank;
      const roofBucket = roofType === 'oak' ? buckets.oakPlank : roofType === 'bricks' ? buckets.bricks : buckets.sprucePlank;

      for (let x = cx; x < cx + w; x++) {
        for (let z = cz; z < cz + d; z++) {
          buckets.cobble.push([x, cy, z]);
          const isEdge = x === cx || x === cx + w - 1 || z === cz || z === cz + d - 1;
          const isCorner = (x === cx || x === cx + w - 1) && (z === cz || z === cz + d - 1);
          if (!isEdge) continue;

          const doorX = cx + Math.floor(w / 2);
          for (let wy = 1; wy <= wallHeight; wy++) {
            if (isCorner) {
              buckets.oakLog.push([x, cy + wy, z]);
            } else if (z === cz + d - 1 && x === doorX && (wy === 1 || wy === 2)) {
              if (wy === 1) buckets.door.push([x, cy + wy, z]);
            } else if (wy === 2 && (x === cx + 1 || x === cx + w - 2 || z === cz + Math.floor(d / 2))) {
              buckets.window.push([x, cy + wy, z]);
            } else {
              wallBucket.push([x, cy + wy, z]);
            }
          }
        }
      }

      const roofLevels = Math.ceil(w / 2);
      for (let step = 0; step < Math.min(3, roofLevels + 1); step++) {
        for (let x = cx - 1 + step; x <= cx + w - step; x++) {
          for (let z = cz - 1; z <= cz + d; z++) {
            roofBucket.push([x, cy + wallHeight + 1 + step, z]);
          }
        }
      }

      if (hasChimney) {
        const chX = cx + w - 2;
        const chZ = cz + 1;
        for (let h = 1; h <= wallHeight + 4; h++) buckets.bricks.push([chX, cy + h, chZ]);
      }

      buckets.lantern.push([cx + Math.floor(w / 2) - 1, cy + 2, cz + d]);
      buckets.lantern.push([cx + Math.floor(w / 2) + 1, cy + 2, cz + d]);
    };

    // Main Riverfront Village (East bank)
    buildDetailedHouse({ cx: 5, cy: 3, cz: -4, w: 6, d: 5, wallHeight: 4, wallType: 'plank', roofType: 'spruce', hasChimney: true });
    buildDetailedHouse({ cx: 13, cy: 3, cz: -5, w: 5, d: 5, wallHeight: 3, wallType: 'bricks', roofType: 'spruce', hasChimney: true });
    buildDetailedHouse({ cx: 13, cy: 3, cz: 3, w: 5, d: 4, wallHeight: 3, wallType: 'plank', roofType: 'oak', hasChimney: false });
    buildDetailedHouse({ cx: 5, cy: 3, cz: 7, w: 4, d: 4, wallHeight: 3, wallType: 'cobble', roofType: 'spruce', hasChimney: false });
    buildDetailedHouse({ cx: 18, cy: 3, cz: -4, w: 4, d: 4, wallHeight: 3, wallType: 'cobble', roofType: 'bricks', hasChimney: true });

    // Western Upland Settlement (Upland Farm Village across West Bridge)
    if (minX <= -36) {
      buildDetailedHouse({ cx: -32, cy: 5, cz: 4, w: 5, d: 5, wallHeight: 4, wallType: 'plank', roofType: 'spruce', hasChimney: true });
      buildDetailedHouse({ cx: -25, cy: 5, cz: 3, w: 4, d: 4, wallHeight: 3, wallType: 'bricks', roofType: 'oak', hasChimney: false });

      // Tall Windmill Watchtower on western edge (-33, 5, 12)
      for (let wy = 1; wy <= 7; wy++) {
        for (let wx = -34; wx <= -32; wx++) {
          for (let wz = 11; wz <= 13; wz++) {
            const isCorner = (wx === -34 || wx === -32) && (wz === 11 || wz === 13);
            if (isCorner || wy === 1 || wy === 7) buckets.cobble.push([wx, 5 + wy, wz]);
            else if (wy === 4 && wx === -33 && wz === 13) buckets.window.push([wx, 5 + wy, wz]);
            else buckets.oakPlank.push([wx, 5 + wy, wz]);
          }
        }
      }
      buckets.sprucePlank.push([-33, 13, 12]);
      buckets.lantern.push([-33, 14, 12], [-27, 8, 10]);

      // Windmill sail cross
      for (let s = -2; s <= 2; s++) {
        if (s !== 0) {
          buckets.marketWhite.push([-33 + s, 11, 14]);
          buckets.marketWhite.push([-33, 11 + s, 14]);
        }
      }

      // Western Pumpkin & Crop Garden + Campfire Plaza
      for (let px = -26; px <= -21; px++) {
        for (let pz = 11; pz <= 14; pz++) {
          buckets.farmland.push([px, 5, pz]);
          buckets.wheat.push([px, 5.85, pz]);
        }
        buckets.fence.push([px, 5.85, 10], [px, 5.85, 15]);
      }
      buckets.campfire.push([-28, 5.7, 10]);
      buckets.dirtPath.push([-28, 5, 11], [-27, 5, 11], [-26, 5, 9], [-27, 5, 9], [-28, 5, 9]);
    }

    // Golden Village Dirt Paths & Lantern Posts
    for (let px = 4; px <= 21; px++) buckets.dirtPath.push([px, 3, 2], [px, 3, 1]);
    for (let pz = -1; pz <= 11; pz++) buckets.dirtPath.push([10, 3, pz], [11, 3, pz]);
    [[4, 3, 0], [12, 3, 0], [9, 3, 6], [-4, 3, 11], [19, 3, 6], [-21, 5, 8]].forEach(([lx, ly, lz]) => {
      if (lx >= minX && lx <= maxX) {
        buckets.oakLog.push([lx, ly + 1, lz], [lx, ly + 2, lz]);
        buckets.lantern.push([lx, ly + 3, lz]);
      }
    });

    // Carved Foreground & Stream-bank Cut Oak Tree Stumps showcasing heartwood growth rings
    [
      [-10, 4, 13],
      [-12, 4, 11],
      [3, 4, 7],
      [13, 4, 1],
      [-19, 6, 9],
    ].forEach(([sx, sy, sz]) => {
      if (sx >= minX + 2 && sx <= maxX - 2) {
        buckets.oakLog.push([sx, sy, sz]);
      }
    });

    // Red-and-White Market Stall
    for (let mx = 6; mx <= 8; mx++) {
      for (let mz = 2; mz <= 4; mz++) {
        if ((mx === 6 || mx === 8) && (mz === 2 || mz === 4)) buckets.oakLog.push([mx, 4, mz], [mx, 5, mz]);
        (mx % 2 === 0 ? buckets.marketRed : buckets.marketWhite).push([mx, 6, mz]);
      }
    }
    buckets.hay.push([10, 4, -2], [11, 4, -2], [10, 5, -2], [-29, 6, 4]);
    buckets.pumpkin.push([12, 4, 8], [13, 4, 8], [12, 4, 9], [-22, 6, 10]);

    // Fenced Village Wheat Farm (Main Village)
    for (let fx = 14; fx <= 19; fx++) {
      for (let fz = 8; fz <= 11; fz++) {
        buckets.farmland.push([fx, 3, fz]);
        buckets.wheat.push([fx, 3.85, fz]);
      }
      buckets.fence.push([fx, 3.85, 7], [fx, 3.85, 12]);
    }
    for (let fz = 7; fz <= 12; fz++) buckets.fence.push([20, 3.85, fz]);

    // Bridge #1 (Foreground Hero Bridge spanning main river at z=10)
    const bridgeZ = 10;
    const bridgeCenterX = Math.round(getRiverCenterX(bridgeZ));
    for (let bx = bridgeCenterX - 4; bx <= bridgeCenterX + 5; bx++) {
      const archLift = Math.abs(bx - bridgeCenterX) <= 1 ? 3 : 2;
      buckets.oakPlank.push([bx, archLift, bridgeZ], [bx, archLift, bridgeZ + 1]);
      if (bx === bridgeCenterX - 4 || bx === bridgeCenterX + 5 || bx === bridgeCenterX) {
        buckets.oakLog.push([bx, archLift + 1, bridgeZ]);
        buckets.lantern.push([bx, archLift + 2, bridgeZ]);
      }
    }

    // Bridge #2 (North River Crossing near lake outlet at z=-10)
    const northBridgeZ = -10;
    const northBridgeX = Math.round(getRiverCenterX(northBridgeZ));
    for (let bx = northBridgeX - 4; bx <= northBridgeX + 5; bx++) {
      const archLift = Math.abs(bx - northBridgeX) <= 1 ? 3 : 2;
      buckets.cobble.push([bx, archLift, northBridgeZ], [bx, archLift, northBridgeZ + 1]);
      if (bx === northBridgeX - 4 || bx === northBridgeX + 5) {
        buckets.oakLog.push([bx, archLift + 1, northBridgeZ]);
        buckets.lantern.push([bx, archLift + 2, northBridgeZ]);
      }
    }

    for (let x = -9; x <= -4; x++) {
      for (let z = 10; z <= 13; z++) buckets.cobble.push([x, 3, z]);
    }
    for (let x = -4; x <= 10; x++) buckets.dirtPath.push([x, 3, bridgeZ], [x, 3, bridgeZ + 1]);

    // Instantiate Batched World Meshes
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const dummy = new THREE.Object3D();
    const createInstanced = (positions, geo, mat, castShadow = true, receiveShadow = true) => {
      if (!positions.length) return null;
      const mesh = new THREE.InstancedMesh(geo, mat, positions.length);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      positions.forEach(([x, y, z], i) => {
        dummy.position.set(x, y, z);
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      scene.add(mesh);
      return mesh;
    };

    createInstanced(buckets.grass, boxGeo, grassMaterials);
    createInstanced(buckets.dirt, boxGeo, mats.dirt);
    createInstanced(buckets.dirtPath, boxGeo, mats.dirtPath);
    createInstanced(buckets.farmland, boxGeo, mats.farmland);
    createInstanced(buckets.stone, boxGeo, mats.stone);
    createInstanced(buckets.cobble, boxGeo, mats.cobble);
    createInstanced(buckets.bricks, boxGeo, mats.bricks);
    createInstanced(buckets.snow, boxGeo, mats.snow);
    createInstanced(buckets.sand, boxGeo, mats.sand);
    createInstanced(buckets.oakLog, boxGeo, oakLogMaterials);
    createInstanced(buckets.birchLog, boxGeo, mats.birchLog);
    createInstanced(buckets.oakPlank, boxGeo, mats.oakPlank);
    createInstanced(buckets.sprucePlank, boxGeo, mats.sprucePlank);
    createInstanced(buckets.oakLeaves, boxGeo, mats.oakLeaves);
    createInstanced(buckets.spruceLeaves, boxGeo, mats.spruceLeaves);
    createInstanced(buckets.cherryLeaves, boxGeo, mats.cherryLeaves);
    createInstanced(buckets.hay, boxGeo, mats.hay);
    createInstanced(buckets.pumpkin, boxGeo, mats.pumpkin);
    createInstanced(buckets.marketRed, boxGeo, mats.marketRed);
    createInstanced(buckets.marketWhite, boxGeo, mats.marketWhite);
    createInstanced(buckets.door, boxGeo, mats.door);
    createInstanced(buckets.window, boxGeo, mats.window, false, false);
    createInstanced(buckets.lantern, new THREE.BoxGeometry(0.45, 0.56, 0.45), mats.lantern, false, false);
    createInstanced(buckets.fence, new THREE.BoxGeometry(0.24, 0.9, 0.24), mats.oakLog, true, true);
    createInstanced(buckets.wheat, new THREE.BoxGeometry(0.74, 0.78, 0.74), new THREE.MeshStandardMaterial({ color: 0xeac568, roughness: 0.85 }), false);
    createInstanced(buckets.lilypad, new THREE.BoxGeometry(0.78, 0.08, 0.78), new THREE.MeshStandardMaterial({ color: 0x3b9630, roughness: 0.7 }), false);
    createInstanced(buckets.campfire, new THREE.BoxGeometry(0.76, 0.35, 0.76), new THREE.MeshStandardMaterial({ color: 0xff8022, emissive: 0xff5a12, emissiveIntensity: 1.4 }), false, false);

    // Solid Continuous Outer Horizon Terrain Floor (eliminates boundary voids when orbiting 360 deg)
    const groundApronMat = new THREE.MeshStandardMaterial({ color: 0x457c2d, roughness: 0.94 });
    const groundApron = new THREE.Mesh(new THREE.PlaneGeometry(340, 340), groundApronMat);
    groundApron.rotation.x = -Math.PI / 2;
    groundApron.position.set(0, -0.55, -10);
    groundApron.receiveShadow = true;
    scene.add(groundApron);

    // Distant Layered Mountain Silhouettes (Non-overlapping 4x4x18 columns)
    const lodBox = new THREE.BoxGeometry(4.0, 18, 4.0);
    const createDistLod = (positions, mat) => {
      if (!positions.length) return;
      const mesh = new THREE.InstancedMesh(lodBox, mat, positions.length);
      positions.forEach(([x, y, z], i) => {
        dummy.position.set(x, y - 7, z);
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      scene.add(mesh);
    };
    createDistLod(distantBuckets.grass, mats.oakLeaves);
    createDistLod(distantBuckets.stone, mats.stone);
    createDistLod(distantBuckets.snow, mats.snow);

    // Vibrant Flowers, Ferns & Mushrooms
    createInstanced(buckets.stem, new THREE.BoxGeometry(0.14, 0.48, 0.14), new THREE.MeshStandardMaterial({ color: 0x3b8c2a, roughness: 0.85 }), false);
    const petalGeo = new THREE.BoxGeometry(0.46, 0.34, 0.46);
    createInstanced(buckets.petalRed, petalGeo, new THREE.MeshStandardMaterial({ color: 0xe63946, roughness: 0.65 }), false);
    createInstanced(buckets.petalYellow, petalGeo, new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.65 }), false);
    createInstanced(buckets.petalBlue, petalGeo, new THREE.MeshStandardMaterial({ color: 0x3b9eff, roughness: 0.65 }), false);
    createInstanced(buckets.petalWhite, petalGeo, new THREE.MeshStandardMaterial({ color: 0xf7f9fc, roughness: 0.65 }), false);
    createInstanced(buckets.petalPink, petalGeo, new THREE.MeshStandardMaterial({ color: 0xff7eb6, roughness: 0.65 }), false);
    createInstanced(buckets.fern, new THREE.BoxGeometry(0.54, 0.56, 0.54), new THREE.MeshStandardMaterial({ color: 0x38762d, roughness: 0.85 }), false);
    createInstanced(buckets.mushroomRed, new THREE.BoxGeometry(0.38, 0.36, 0.38), new THREE.MeshStandardMaterial({ color: 0xc93b32, roughness: 0.7 }), false);

    // Warm Village & Campfire Lantern PointLights (bright at night!)
    const villageLights = [
      new THREE.PointLight(0xff9f38, 3, 26, 1.35),
      new THREE.PointLight(0xffaa44, 3, 24, 1.35),
      new THREE.PointLight(0xff7728, 3, 22, 1.4),
      new THREE.PointLight(0xffb352, 3, 22, 1.4),
      new THREE.PointLight(0xff9030, 3, 28, 1.35), // Western Village & Campfire light
    ];
    villageLights[0].position.set(8, 6.2, 1.5);
    villageLights[1].position.set(14, 5.8, 4.5);
    villageLights[2].position.set(15, 5.2, -1.0);
    villageLights[3].position.set(-4, 6.5, 11.5);
    villageLights[4].position.set(-28, 8.2, 9.5);
    villageLights.forEach((l) => scene.add(l));

    // Volumetric Golden Canopy Sunbeams (Day Realm — diagonal translucent light shafts)
    const sunBeamMat = new THREE.MeshBasicMaterial({
      color: 0xffe48c,
      transparent: true,
      opacity: 0.11,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const sunBeams = [];
    [
      [-15, 11, -3, 4.5, 22],
      [-8, 10, 3, 5.2, 20],
      [2, 11, 5, 4.2, 22],
      [-21, 12, 7, 4.8, 21],
    ].forEach(([bx, by, bz, bw, bh]) => {
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), sunBeamMat);
      beam.position.set(bx, by, bz);
      beam.rotation.set(0.18, 0.25, -0.44);
      scene.add(beam);
      sunBeams.push(beam);
    });

    // Emerald-Cyan Village Citadel Beacon Altar & Skyward Beam (Radiant in Dusk & Night!)
    const beaconBase = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 1.15, 1.15),
      new THREE.MeshStandardMaterial({
        color: 0x45f5de,
        emissive: 0x16c2b0,
        emissiveIntensity: 1.4,
        roughness: 0.18,
      })
    );
    beaconBase.position.set(10, 4.0, 2);
    scene.add(beaconBase);

    const beaconBeamMat = new THREE.MeshBasicMaterial({
      color: 0x48ffe8,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beaconBeam = new THREE.Mesh(new THREE.BoxGeometry(0.46, 56, 0.46), beaconBeamMat);
    beaconBeam.position.set(10, 32, 2);
    scene.add(beaconBeam);

    const beaconHalo = new THREE.Mesh(
      new THREE.BoxGeometry(1.05, 56, 1.05),
      new THREE.MeshBasicMaterial({
        color: 0x2088ff,
        transparent: true,
        opacity: 0.08,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    beaconHalo.position.set(10, 32, 2);
    scene.add(beaconHalo);

    // =========================================================================
    // 5. EXPANDED RIVER, LAKE WATER, TWIN WATERFALLS, CLOUDS & FIREFLIES
    // =========================================================================
    // Bounded River/Lake Water Sheet strictly inset within valley bounds with polygonOffset (zero Z-fighting!)
    textures.water.repeat.set(14, 28);
    const waterW = Math.min(48, maxX - minX - 10);
    const waterD = Math.min(82, maxZ - minZ - 4);
    const waterGeo = new THREE.PlaneGeometry(waterW, waterD, 16, 24);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshStandardMaterial({
      map: textures.water,
      color: 0x45b8f2,
      emissive: 0x0a2540,
      emissiveIntensity: 0.16,
      transparent: true,
      opacity: 0.84,
      roughness: 0.1,
      metalness: 0.48,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(-10, 1.36, -12);
    waterMesh.receiveShadow = true;
    scene.add(waterMesh);

    const wfMat = new THREE.MeshStandardMaterial({
      map: textures.water,
      color: 0x6fd4ff,
      transparent: true,
      opacity: 0.88,
      emissive: 0x1d6a96,
      emissiveIntensity: 0.25,
      roughness: 0.18,
    });
    const waterfallMesh = new THREE.Mesh(new THREE.BoxGeometry(2.6, 11.2, 2.4), wfMat);
    waterfallMesh.position.set(-14.2, 6.4, -7.2);
    scene.add(waterfallMesh);

    const eastWaterfall = new THREE.Mesh(new THREE.BoxGeometry(2.2, 10.2, 2.2), wfMat);
    eastWaterfall.position.set(25.2, 5.9, -18.5);
    scene.add(eastWaterfall);

    const mistPos = new Float32Array(48 * 3);
    for (let i = 0; i < 48; i++) {
      mistPos[i * 3] = -14.2 + (Math.random() - 0.5) * 3.8;
      mistPos[i * 3 + 1] = 1.4 + Math.random() * 2.4;
      mistPos[i * 3 + 2] = -6.8 + (Math.random() - 0.5) * 3.8;
    }
    const mistGeo = new THREE.BufferGeometry();
    mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));
    const mistPoints = new THREE.Points(
      mistGeo,
      new THREE.PointsMaterial({ color: 0xf4faff, size: 0.45, transparent: true, opacity: 0.72 })
    );
    scene.add(mistPoints);

    // Night Fireflies floating over meadows, river & villages
    const ffCount = isMobile ? 55 : 110;
    const ffPos = new Float32Array(ffCount * 3);
    for (let i = 0; i < ffCount; i++) {
      ffPos[i * 3] = (Math.random() - 0.5) * 76;
      ffPos[i * 3 + 1] = 3.2 + Math.random() * 6.0;
      ffPos[i * 3 + 2] = (Math.random() - 0.5) * 62;
    }
    const ffGeo = new THREE.BufferGeometry();
    ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
    const ffMat = new THREE.PointsMaterial({
      color: 0xd8ff66,
      size: 0.38,
      transparent: true,
      opacity: 0,
    });
    const fireflies = new THREE.Points(ffGeo, ffMat);
    scene.add(fireflies);

    // Layered Moving Clouds positioned high/sideways so opening Sun & Moon sit in open sky!
    const cloudsGroup = new THREE.Group();
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x304060,
      emissiveIntensity: 0.12,
      transparent: true,
      opacity: 0.94,
      roughness: 0.92,
    });
    [
      [-64, 27.0, -48, 13, 5.5],
      [-6, 26.5, -56, 13, 5.5],
      [42, 26.5, -46, 14, 6.0],
      [62, 24.5, -24, 12, 5.0],
      [-56, 24.5, -18, 11, 5.0],
    ].forEach(([cx, cy, cz, cw, cd]) => {
      const c = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(cw, 1.4, cd), cloudMat);
      const top = new THREE.Mesh(new THREE.BoxGeometry(cw * 0.62, 1.15, cd * 0.65), cloudMat);
      top.position.set(0.5, 1.0, 0);
      c.add(base, top);
      c.position.set(cx, cy, cz);
      cloudsGroup.add(c);
    });
    scene.add(cloudsGroup);

    // =========================================================================
    // 6. EXPANDED CAST OF RECOGNISABLE CHARACTERS, VILLAGERS, IRON GOLEM & ANIMALS
    // =========================================================================
    const steve = createPlayerCharacter(textures, 'steve');
    steve.scale.setScalar(1.48);
    steve.position.set(-6.4, 3.5, 11.4);
    steve.rotation.y = 0.42;
    scene.add(steve);

    const alex = createPlayerCharacter(textures, 'alex');
    alex.scale.setScalar(1.3);
    alex.position.set(5.4, 3.5, 11.8);
    alex.rotation.y = -0.48;
    scene.add(alex);

    const knight = createPlayerCharacter(textures, 'knight');
    knight.scale.setScalar(1.12);
    knight.position.set(11.8, 3.5, 0.8);
    knight.rotation.y = -0.35;
    scene.add(knight);

    const villager1 = createVillagerCharacter(textures, 0x6f4328, true);
    villager1.position.set(4.2, 3.5, 9.2);
    villager1.rotation.y = -0.35;
    scene.add(villager1);

    const villager2 = createVillagerCharacter(textures, 0x7b2d26, false);
    villager2.position.set(7.0, 3.5, 1.5);
    villager2.rotation.y = 0.25;
    scene.add(villager2);

    const villager3 = createVillagerCharacter(textures, 0x3b486e, false);
    villager3.position.set(10.5, 3.5, 2.2);
    villager3.rotation.y = -1.1;
    scene.add(villager3);

    const villager4 = createVillagerCharacter(textures, 0x5c3a21, true);
    villager4.position.set(-26.5, 5.5, 9.8);
    villager4.rotation.y = 0.72;
    scene.add(villager4);

    const ironGolem = createIronGolemMob();
    ironGolem.position.set(9.2, 3.5, 5.2);
    ironGolem.rotation.y = -0.3;
    scene.add(ironGolem);

    const slime1 = createSlimeMob(textures);
    slime1.position.set(-7.2, fastHeight(-7, 8) + 0.5, 7.5);
    slime1.rotation.y = 0.35;
    scene.add(slime1);

    const slime2 = createSlimeMob(textures);
    slime2.scale.setScalar(0.75);
    slime2.position.set(-8.6, fastHeight(-9, 6) + 0.5, 5.5);
    scene.add(slime2);

    const creeper1 = createCreeperMob(textures);
    creeper1.position.set(-10.5, fastHeight(-11, 2) + 0.5, 2.0);
    creeper1.rotation.y = 0.65;
    scene.add(creeper1);

    const creeper2 = createCreeperMob(textures);
    creeper2.position.set(19.0, 3.5, 2.0);
    creeper2.rotation.y = -1.2;
    scene.add(creeper2);

    const enderman = createEndermanMob(textures);
    enderman.position.set(-15.0, fastHeight(-15, -9) + 0.5, -9.0);
    enderman.rotation.y = 0.55;
    scene.add(enderman);

    const sheep1 = createAnimalMob(textures, 'sheep');
    sheep1.position.set(-9.5, fastHeight(-10, 14) + 0.5, 13.5);
    sheep1.rotation.y = 1.1;
    scene.add(sheep1);

    const sheep2 = createAnimalMob(textures, 'sheep');
    sheep2.position.set(-23.0, 5.5, 16.0);
    sheep2.rotation.y = -0.5;
    scene.add(sheep2);

    const pig1 = createAnimalMob(textures, 'pig');
    pig1.position.set(12.2, 3.5, 10.6);
    pig1.rotation.y = -0.85;
    scene.add(pig1);

    const cow1 = createAnimalMob(textures, 'cow');
    cow1.position.set(-12.2, fastHeight(-12, 14) + 0.5, 14.0);
    cow1.rotation.y = 0.85;
    scene.add(cow1);

    const fox1 = createAnimalMob(textures, 'fox');
    fox1.position.set(24.0, fastHeight(24, 5) + 0.5, 5.0);
    fox1.rotation.y = -0.9;
    scene.add(fox1);

    // =========================================================================
    // 7. EXPANDED 3D EXPLORATION CAMERA CONTROLS (DESKTOP + MOBILE)
    // =========================================================================
    const domEl = renderer.domElement;
    const keysPressed = new Set();
    let isDragging = false;
    let lastPointer = { x: 0, y: 0 };
    let lastPinchDist = null;

    const clampCamTarget = () => {
      camState.desiredTarget.x = Math.max(minX + 12, Math.min(maxX - 12, camState.desiredTarget.x));
      camState.desiredTarget.z = Math.max(minZ + 12, Math.min(maxZ - 10, camState.desiredTarget.z));
      const groundH = fastHeight(Math.round(camState.desiredTarget.x), Math.round(camState.desiredTarget.z));
      camState.desiredTarget.y = Math.max(groundH + 1.8, Math.min(26, camState.desiredTarget.y));
      camState.desiredPitch = Math.max(-0.36, Math.min(1.04, camState.desiredPitch));
      camState.desiredRadius = Math.max(6.5, Math.min(48.0, camState.desiredRadius));
    };

    const onPointerDown = (e) => {
      if (variantRef.current !== 'hero') return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      isDragging = true;
      lastPointer = { x: e.clientX, y: e.clientY };
      camState.userExplored = true;
    };

    const onPointerMove = (e) => {
      if (!isDragging || variantRef.current !== 'hero') return;
      const dx = e.clientX - lastPointer.x;
      const dy = e.clientY - lastPointer.y;
      lastPointer = { x: e.clientX, y: e.clientY };
      camState.desiredYaw -= dx * 0.0065;
      camState.desiredPitch += dy * 0.0055;
      clampCamTarget();
    };

    const onPointerUp = () => {
      isDragging = false;
    };

    const onWheel = (e) => {
      if (variantRef.current !== 'hero') return;
      camState.desiredRadius += e.deltaY * 0.016;
      camState.userExplored = true;
      clampCamTarget();
    };

    const onTouchStart = (e) => {
      if (variantRef.current !== 'hero') return;
      if (e.touches.length === 2) {
        isDragging = false;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        lastPinchDist = Math.hypot(dx, dy);
        camState.userExplored = true;
      } else if (e.touches.length === 1) {
        isDragging = true;
        lastPointer = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        camState.userExplored = true;
      }
    };

    const onTouchMove = (e) => {
      if (variantRef.current !== 'hero') return;
      if (e.touches.length === 2 && lastPinchDist !== null) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.hypot(dx, dy);
        const delta = lastPinchDist - dist;
        lastPinchDist = dist;
        camState.desiredRadius += delta * 0.075;
        clampCamTarget();
      } else if (e.touches.length === 1 && isDragging) {
        const dx = e.touches[0].clientX - lastPointer.x;
        const dy = e.touches[0].clientY - lastPointer.y;
        lastPointer = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        camState.desiredYaw -= dx * 0.008;
        camState.desiredPitch += dy * 0.0065;
        clampCamTarget();
      }
    };

    const onTouchEnd = () => {
      isDragging = false;
      lastPinchDist = null;
    };

    const onKeyDown = (e) => {
      if (variantRef.current !== 'hero') return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const code = e.code;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE'].includes(code)) {
        keysPressed.add(code);
        camState.userExplored = true;
      }
    };

    const onKeyUp = (e) => {
      keysPressed.delete(e.code);
    };

    domEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    domEl.addEventListener('wheel', onWheel, { passive: true });
    domEl.addEventListener('touchstart', onTouchStart, { passive: true });
    domEl.addEventListener('touchmove', onTouchMove, { passive: true });
    domEl.addEventListener('touchend', onTouchEnd);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    // =========================================================================
    // 8. RENDER LOOP (DAY/NIGHT SKY, SHADOWS, EXPLORATION, ANIMATION)
    // =========================================================================
    let rafId = 0;
    const startTime = performance.now();
    let prevTime = startTime;
    let warpProgress = 0;
    let nightFactor = worldModeRef.current === 'night' ? 1.0 : 0.0;

    const animate = (now) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - prevTime) * 0.001);
      prevTime = now;
      const t = prefersReducedMotion ? 0 : (now - startTime) * 0.001;

      const isHero = variantRef.current === 'hero';
      if (resetCamFlagRef.current) {
        resetCamFlagRef.current = false;
        camState.desiredTarget.copy(DEFAULT_HERO_CAM.target);
        camState.desiredYaw = DEFAULT_HERO_CAM.yaw;
        camState.desiredPitch = DEFAULT_HERO_CAM.pitch;
        camState.desiredRadius = DEFAULT_HERO_CAM.radius;
        camState.userExplored = false;
      } else if (!isHero) {
        camState.desiredTarget.lerp(DEFAULT_AMBIENT_CAM.target, 0.05);
        camState.desiredYaw += (DEFAULT_AMBIENT_CAM.yaw - camState.desiredYaw) * 0.05;
        camState.desiredPitch += (DEFAULT_AMBIENT_CAM.pitch - camState.desiredPitch) * 0.05;
        camState.desiredRadius += (DEFAULT_AMBIENT_CAM.radius - camState.desiredRadius) * 0.05;
        camState.userExplored = false;
      }

      if (isHero) {
        let moveFwd = 0;
        let moveRight = 0;
        let moveUp = 0;
        if (keysPressed.has('KeyW') || keysPressed.has('ArrowUp')) moveFwd += 1;
        if (keysPressed.has('KeyS') || keysPressed.has('ArrowDown')) moveFwd -= 1;
        if (keysPressed.has('KeyD') || keysPressed.has('ArrowRight')) moveRight += 1;
        if (keysPressed.has('KeyA') || keysPressed.has('ArrowLeft')) moveRight -= 1;
        if (keysPressed.has('KeyE')) moveUp += 1;
        if (keysPressed.has('KeyQ')) moveUp -= 1;

        if (moveVectorRef?.current) {
          moveFwd += moveVectorRef.current.forward || 0;
          moveRight += moveVectorRef.current.right || 0;
        }

        if (moveFwd !== 0 || moveRight !== 0 || moveUp !== 0) {
          const speed = 15.5 * dt;
          const sinY = Math.sin(camState.yaw);
          const cosY = Math.cos(camState.yaw);
          camState.desiredTarget.x += (-sinY * moveFwd + cosY * moveRight) * speed;
          camState.desiredTarget.z += (-cosY * moveFwd - sinY * moveRight) * speed;
          camState.desiredTarget.y += moveUp * speed * 0.7;
          clampCamTarget();
        }
      }

      if (warpRef.current) warpProgress = Math.min(1, warpProgress + 0.04);
      else warpProgress = Math.max(0, warpProgress - 0.05);

      camState.target.lerp(camState.desiredTarget, 0.14);
      camState.yaw += (camState.desiredYaw - camState.yaw) * 0.14;
      camState.pitch += (camState.desiredPitch - camState.pitch) * 0.14;
      camState.radius += (camState.desiredRadius - camState.radius) * 0.14;

      const gentleSway = !camState.userExplored && !prefersReducedMotion ? Math.sin(t * 0.16) * 0.035 : 0;
      const effYaw = camState.yaw + gentleSway;
      const effRadius = Math.max(4.5, camState.radius - warpProgress * 9.5);

      const camXRaw = camState.target.x + effRadius * Math.cos(camState.pitch) * Math.sin(effYaw);
      const camYRaw = camState.target.y + effRadius * Math.sin(camState.pitch);
      const camZRaw = camState.target.z + effRadius * Math.cos(camState.pitch) * Math.cos(effYaw);
      const camX = Math.max(minX + 4, Math.min(maxX - 4, camXRaw));
      const camZ = Math.max(minZ + 4, Math.min(maxZ - 4, camZRaw));
      const camGroundY = fastHeight(Math.round(camX), Math.round(camZ));
      const camY = Math.max(camGroundY + 2.2, camYRaw);

      camera.position.set(camX, camY, camZ);
      camera.lookAt(camState.target);

      // Day <-> Night World Smooth Transition
      const targetNight = worldModeRef.current === 'night' ? 1.0 : 0.0;
      nightFactor += (targetNight - nightFactor) * Math.min(1, dt * 2.4);

      renderer.toneMappingExposure = 1.32 - nightFactor * 0.17;
      skyMat.uniforms.uNight.value = nightFactor;
      currentFogColor.copy(fogColorDay).lerp(fogColorNight, nightFactor);
      scene.fog.color.copy(currentFogColor);
      scene.fog.density = 0.0042 + nightFactor * 0.0034;

      // Clearly unobstructed high Sun in upper-left open sky (above mountain peak, left of ARENA X 2.0 & HUD) + Moon in upper-right sky
      const activeSunDir = new THREE.Vector3(-0.54, 0.35 - nightFactor * 0.60, -0.77).normalize();
      skyMat.uniforms.uSunDir.value.copy(activeSunDir);
      sunGroup.position.copy(activeSunDir).multiplyScalar(152);
      sunGroup.lookAt(camera.position);
      sunCore.material.opacity = Math.max(0, 1 - nightFactor * 1.45);
      sunRim.material.opacity = Math.max(0, 0.9 - nightFactor * 1.45);
      sunHalo.material.opacity = Math.max(0, 0.34 - nightFactor * 0.48);

      const activeMoonDir = new THREE.Vector3(0.22, -0.16 + nightFactor * 0.42, -0.95).normalize();
      skyMat.uniforms.uMoonDir.value.copy(activeMoonDir);
      moonGroup.position.copy(activeMoonDir).multiplyScalar(152);
      moonGroup.lookAt(camera.position);
      moonDisc.material.opacity = Math.max(0, (nightFactor - 0.14) * 1.18);
      moonHalo.material.opacity = Math.max(0, (nightFactor - 0.24) * 0.46);

      // Bright three-quarter front Sunlight in Day (illuminates houses/characters warmly!) -> cool Moonlight in Night
      const dayLightPos = new THREE.Vector3(-18, 46, 28);
      const nightLightPos = activeMoonDir.clone().multiplyScalar(68);
      nightLightPos.y = Math.max(24, nightLightPos.y);
      sunLight.position.copy(dayLightPos).lerp(nightLightPos, nightFactor);
      sunLight.color.set('#FFF9E6').lerp(new THREE.Color('#7EA8FF'), nightFactor);
      sunLight.intensity = 1.95 - nightFactor * 0.92;

      // Rich Twinkling Starfield + Warm Village Lamps preserved
      starMat.uniforms.uTime.value = t;
      starMat.uniforms.uOpacity.value = Math.max(0, (nightFactor - 0.22) * 1.35);
      starField.rotation.y = t * 0.003;

      ffMat.opacity = Math.max(0, (nightFactor - 0.32) * 1.4) * (0.72 + 0.28 * Math.sin(t * 3.0));
      fireflies.position.y = Math.sin(t * 0.9) * 0.35;

      hemiLight.color.set('#E8F7FF').lerp(new THREE.Color('#2B4488'), nightFactor);
      hemiLight.groundColor.set('#7BB554').lerp(new THREE.Color('#13192B'), nightFactor);
      hemiLight.intensity = 1.52 - nightFactor * 1.0;
      fillLight.color.set('#FFF6DC').lerp(new THREE.Color('#4A68B8'), nightFactor);
      fillLight.intensity = 0.98 - nightFactor * 0.72;
      groundApronMat.color.set('#457C2D').lerp(new THREE.Color('#111820'), nightFactor);

      cloudMat.color.set('#FFFFFF').lerp(new THREE.Color('#7C5888'), nightFactor);
      cloudMat.emissive.set('#304060').lerp(new THREE.Color('#2E1A42'), nightFactor);

      sunBeamMat.opacity = Math.max(0, 1 - nightFactor * 1.55) * (0.095 + 0.02 * Math.sin(t * 0.9));
      beaconBeamMat.opacity = 0.14 + nightFactor * 0.42 + Math.sin(t * 2.5) * 0.04;
      beaconBeam.rotation.y = t * 0.85;
      beaconHalo.material.opacity = 0.06 + nightFactor * 0.18;
      beaconHalo.rotation.y = -t * 0.55;

      mats.window.emissiveIntensity = 0.55 + nightFactor * 2.25;
      mats.lantern.emissiveIntensity = 0.95 + nightFactor * 2.1;
      const villageLightPower = 3.2 + nightFactor * 28.0;
      villageLights.forEach((l, idx) => {
        l.intensity = villageLightPower + Math.sin(t * 7.5 + idx) * (0.4 + nightFactor * 1.5);
      });

      waterMat.color.set('#45B8F2').lerp(new THREE.Color('#235B9E'), nightFactor);
      waterMat.emissive.set('#0A2540').lerp(new THREE.Color('#1B3F7A'), nightFactor);
      waterMat.emissiveIntensity = 0.16 + nightFactor * 0.46;

      textures.water.offset.y = -t * 0.22;
      textures.water.offset.x = Math.sin(t * 0.5) * 0.04;
      mistPoints.position.y = (Math.sin(t * 3.2) + 1) * 0.28;

      cloudsGroup.children.forEach((cloud, idx) => {
        cloud.position.x += (0.007 + idx * 0.0012) * (prefersReducedMotion ? 0 : 1);
        if (cloud.position.x > 64) cloud.position.x = -64;
      });

      // Animate Characters & Animals (Hero Steve raises Diamond Sword proudly)
      steve.userData.armR.rotation.x = -0.72 + Math.sin(t * 1.8) * 0.12;
      steve.userData.armR.rotation.z = -0.18 + Math.sin(t * 1.4) * 0.08;
      steve.userData.armL.rotation.x = 0.22 + Math.sin(t * 1.6) * 0.08;
      steve.userData.head.rotation.y = Math.sin(t * 0.75) * 0.22;

      alex.userData.armL.rotation.x = Math.sin(t * 2.2) * 0.25;
      alex.userData.armR.rotation.x = -Math.sin(t * 2.2) * 0.25;
      alex.userData.legL.rotation.x = -Math.sin(t * 2.2) * 0.2;
      alex.userData.legR.rotation.x = Math.sin(t * 2.2) * 0.2;

      knight.userData.head.rotation.y = Math.cos(t * 0.9) * 0.28;
      villager1.userData.head.rotation.y = Math.sin(t * 0.7) * 0.28;
      villager2.userData.head.rotation.y = Math.cos(t * 0.65) * 0.25;
      villager3.userData.head.rotation.y = Math.sin(t * 0.55 + 1) * 0.3;
      villager4.userData.head.rotation.y = Math.cos(t * 0.6) * 0.28;

      ironGolem.userData.armL.rotation.x = Math.sin(t * 1.1) * 0.14;
      ironGolem.userData.armR.rotation.x = -Math.sin(t * 1.1) * 0.14;
      ironGolem.userData.head.rotation.y = Math.sin(t * 0.5) * 0.18;

      const s1Base = fastHeight(-7, 8) + 0.5;
      slime1.position.y = s1Base + Math.abs(Math.sin(t * 2.4)) * 0.65;
      const s2Base = fastHeight(-9, 6) + 0.5;
      slime2.position.y = s2Base + Math.abs(Math.cos(t * 2.8)) * 0.45;

      creeper1.userData.head.rotation.y = Math.sin(t * 1.2) * 0.35;
      creeper2.userData.head.rotation.y = Math.cos(t * 1.0) * 0.3;
      enderman.userData.head.rotation.y = Math.sin(t * 0.5) * 0.2;

      sheep1.userData.head.rotation.x = Math.max(0, Math.sin(t * 1.1)) * 0.35;
      sheep2.userData.head.rotation.x = Math.max(0, Math.cos(t * 0.95)) * 0.3;
      pig1.userData.head.rotation.x = Math.max(0, Math.cos(t * 1.3)) * 0.3;
      cow1.userData.head.rotation.y = Math.sin(t * 0.7) * 0.25;
      fox1.userData.head.rotation.y = Math.sin(t * 1.3) * 0.35;

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      domEl.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      domEl.removeEventListener('wheel', onWheel);
      domEl.removeEventListener('touchstart', onTouchStart);
      domEl.removeEventListener('touchmove', onTouchMove);
      domEl.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', handleResize);
      try {
        disposeMinecraftTextures(textures);
        scene.traverse((obj) => {
          if (obj.geometry) obj.geometry.dispose();
          if (obj.material) {
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
            else obj.material.dispose();
          }
        });
        renderer.dispose();
        if (domEl && domEl.parentNode) domEl.parentNode.removeChild(domEl);
      } catch (e) {}
    };
  }, [moveVectorRef]);

  if (!webglSupported) {
    return (
      <div
        className={`fixed inset-0 z-0 overflow-hidden transition-colors duration-700 ${className}`}
        style={{
          background:
            worldMode === 'night'
              ? 'linear-gradient(180deg, #060A22 0%, #101B46 42%, #1C2A5E 72%, #1C2E1B 100%)'
              : 'linear-gradient(180deg, #1B74E4 0%, #66BEFF 42%, #CFEFFF 72%, #4A8F32 100%)',
        }}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      className={`fixed inset-0 z-0 overflow-hidden ${
        variant === 'hero' ? 'pointer-events-auto cursor-grab active:cursor-grabbing touch-none' : 'pointer-events-none'
      } ${className}`}
      aria-label="Interactive 3D Minecraft World"
    />
  );
}
