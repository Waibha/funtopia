import * as THREE from 'three';

/**
 * Recognisable Minecraft Steve / Alex / Adventurer with 360-degree multi-face skinning!
 */
export function createPlayerCharacter(textures, variant = 'steve') {
  const group = new THREE.Group();

  const isAlex = variant === 'alex';
  const isKnight = variant === 'knight';

  const skinColor = isAlex ? 0xf5cba7 : 0xdda67d;
  const hairColor = isAlex ? 0xd96b22 : isKnight ? 0x2f3b4a : 0x362214;
  const shirtColor = isAlex ? 0x589c3c : isKnight ? 0x4aa3d8 : 0x149db0;
  const pantsColor = isAlex ? 0x4c3726 : isKnight ? 0x263342 : 0x443e8e; // Classic purple-indigo trousers for Steve!

  const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.78 });
  const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.85 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.75 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.85 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x4f4b47, roughness: 0.9 });

  // 6-sided Head Materials (+x, -x, +y, -y, +z front, -z back)
  let headMats;
  if (variant === 'steve') {
    const sideMat = new THREE.MeshStandardMaterial({ map: textures.steveSideHead, roughness: 0.75 });
    const backMat = new THREE.MeshStandardMaterial({ map: textures.steveBackHead, roughness: 0.8 });
    headMats = [
      sideMat,
      sideMat,
      hairMat,
      skinMat,
      new THREE.MeshStandardMaterial({ map: textures.steveFace, roughness: 0.7 }),
      backMat,
    ];
  } else if (isAlex) {
    const backMat = new THREE.MeshStandardMaterial({ map: textures.alexBackHead, roughness: 0.8 });
    headMats = [
      hairMat,
      hairMat,
      hairMat,
      skinMat,
      new THREE.MeshStandardMaterial({ map: textures.alexFace, roughness: 0.7 }),
      backMat,
    ];
  } else {
    headMats = [
      skinMat,
      skinMat,
      hairMat,
      skinMat,
      new THREE.MeshStandardMaterial({ map: textures.steveFace, roughness: 0.7 }),
      hairMat,
    ];
  }

  // Head (authentic 8:8:8 Minecraft proportion = 0.56)
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.56, 0.56), headMats);
  head.position.y = 1.66;
  head.castShadow = true;

  // Torso (8:12:4 proportion = 0.56 x 0.78 x 0.28)
  let torsoMats = shirtMat;
  if (variant === 'steve') {
    const frontShirt = new THREE.MeshStandardMaterial({ map: textures.steveShirtFront, roughness: 0.72 });
    torsoMats = [shirtMat, shirtMat, shirtMat, shirtMat, frontShirt, shirtMat];
  } else if (isAlex) {
    const frontTunic = new THREE.MeshStandardMaterial({ map: textures.alexTunic, roughness: 0.75 });
    torsoMats = [shirtMat, shirtMat, shirtMat, shirtMat, frontTunic, frontTunic];
  }

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.76, 0.28), torsoMats);
  torso.position.y = 1.02;
  torso.castShadow = true;

  // Arms (sleeve + forearm skin!)
  const armWidth = isAlex ? 0.19 : 0.24;
  const makeArm = (xPos) => {
    const armPivot = new THREE.Group();
    armPivot.position.set(xPos, 1.34, 0);

    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(armWidth, 0.28, 0.24), shirtMat);
    sleeve.position.y = -0.14;
    sleeve.castShadow = true;

    const forearm = new THREE.Mesh(new THREE.BoxGeometry(armWidth, 0.48, 0.24), skinMat);
    forearm.position.y = -0.52;
    forearm.castShadow = true;

    armPivot.add(sleeve, forearm);
    return armPivot;
  };

  const armL = makeArm(isAlex ? -0.38 : -0.4);
  const armR = makeArm(isAlex ? 0.38 : 0.4);

  // Give Steve the iconic pixel-stepped gleaming 3D Diamond Sword held in right hand!
  if (variant === 'steve') {
    const hiltMat = new THREE.MeshStandardMaterial({ color: 0x4b2e16, roughness: 0.78 });
    const guardMat = new THREE.MeshStandardMaterial({
      color: 0x16808c,
      emissive: 0x063840,
      emissiveIntensity: 0.25,
      roughness: 0.35,
      metalness: 0.35,
    });
    const coreDiamondMat = new THREE.MeshStandardMaterial({
      color: 0x30d8e6,
      emissive: 0x107a8a,
      emissiveIntensity: 0.38,
      roughness: 0.18,
      metalness: 0.45,
    });
    const edgeDiamondMat = new THREE.MeshStandardMaterial({
      color: 0x9cfcff,
      emissive: 0x35d6ea,
      emissiveIntensity: 0.5,
      roughness: 0.12,
      metalness: 0.55,
    });

    const sword = new THREE.Group();
    const px = 0.082; // Single crisp voxel unit in the stepped pixel blade
    const voxelGeo = new THREE.BoxGeometry(px, px, px * 1.15);
    const addVoxel = (gx, gy, mat) => {
      const m = new THREE.Mesh(voxelGeo, mat);
      m.position.set(gx * px, gy * px, 0);
      m.castShadow = true;
      sword.add(m);
    };

    // Pommel + Leather Grip (stair-stepped pixel pattern)
    addVoxel(0, 0, guardMat);
    addVoxel(1, 0, edgeDiamondMat);
    addVoxel(1, 1, hiltMat);
    addVoxel(2, 2, hiltMat);
    // Crossguard
    addVoxel(1, 3, guardMat);
    addVoxel(2, 3, guardMat);
    addVoxel(3, 3, guardMat);
    addVoxel(3, 2, guardMat);
    addVoxel(3, 1, guardMat);
    // Gleaming Diagonal Pixel-Stepped Diamond Blade (10 voxel steps!)
    for (let s = 4; s <= 12; s++) {
      addVoxel(s, s, coreDiamondMat);
      addVoxel(s - 1, s, edgeDiamondMat);
      addVoxel(s, s - 1, guardMat);
    }
    addVoxel(13, 13, edgeDiamondMat);

    sword.position.set(0.02, -0.58, 0.14);
    sword.rotation.set(0.32, Math.PI * 0.48, 0.42);
    armR.add(sword);
    armR.rotation.x = -0.68;
    armR.rotation.z = -0.18;
    armL.rotation.x = 0.24;
    armL.rotation.z = 0.08;
  }

  // Legs (with Steve's textured purple trousers!)
  const legMat =
    variant === 'steve'
      ? new THREE.MeshStandardMaterial({ map: textures.stevePants, roughness: 0.85 })
      : pantsMat;

  const makeLeg = (xPos) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(xPos, 0.64, 0);

    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.52, 0.28), legMat);
    leg.position.y = -0.26;
    leg.castShadow = true;

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.3), shoeMat);
    shoe.position.y = -0.57;
    shoe.castShadow = true;

    legPivot.add(leg, shoe);
    return legPivot;
  };

  const legL = makeLeg(-0.14);
  const legR = makeLeg(0.14);

  group.add(head, torso, armL, armR, legL, legR);
  group.userData = { head, armL, armR, legL, legR };
  return group;
}

/**
 * Recognisable Minecraft Villager
 */
export function createVillagerCharacter(textures, robeColor = 0x6f4328, hasStrawHat = false) {
  const group = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc78f6b, roughness: 0.8 });
  const robeMat = new THREE.MeshStandardMaterial({ color: robeColor, roughness: 0.85 });
  const apronMat = new THREE.MeshStandardMaterial({ color: 0xd9cbb8, roughness: 0.88 });

  const headMats = [
    skinMat,
    skinMat,
    skinMat,
    skinMat,
    new THREE.MeshStandardMaterial({ map: textures.villagerFace, roughness: 0.75 }),
    skinMat,
  ];

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.64, 0.5), headMats);
  head.position.y = 1.72;
  head.castShadow = true;

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.16), skinMat);
  nose.position.set(0, 1.58, 0.3);
  nose.castShadow = true;

  if (hasStrawHat) {
    const hatMat = new THREE.MeshStandardMaterial({ color: 0xe3be68, roughness: 0.88 });
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.08, 0.84), hatMat);
    brim.position.y = 1.98;
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.18, 0.54), hatMat);
    crown.position.y = 2.08;
    group.add(brim, crown);
  }

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.96, 0.36), robeMat);
  body.position.y = 0.92;
  body.castShadow = true;

  if (hasStrawHat) {
    const apron = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.04), apronMat);
    apron.position.set(0, 0.8, 0.19);
    group.add(apron);
  }

  const foldedArms = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.22, 0.24), robeMat);
  foldedArms.position.set(0, 1.12, 0.14);
  foldedArms.castShadow = true;

  const baseLegs = new THREE.Mesh(
    new THREE.BoxGeometry(0.48, 0.44, 0.32),
    new THREE.MeshStandardMaterial({ color: 0x3b2618, roughness: 0.9 })
  );
  baseLegs.position.y = 0.22;

  group.add(head, nose, body, foldedArms, baseLegs);
  group.userData = { head };
  return group;
}

export function createCreeperMob(textures) {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x4ba83d, roughness: 0.86 });

  const headMats = [
    bodyMat,
    bodyMat,
    bodyMat,
    bodyMat,
    new THREE.MeshStandardMaterial({ map: textures.creeperFace, roughness: 0.78 }),
    bodyMat,
  ];

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.54, 0.54), headMats);
  head.position.y = 1.48;
  head.castShadow = true;

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.76, 0.32), bodyMat);
  torso.position.y = 0.84;
  torso.castShadow = true;

  const footGeo = new THREE.BoxGeometry(0.24, 0.44, 0.26);
  [
    [-0.14, 0.22, 0.22],
    [0.14, 0.22, 0.22],
    [-0.14, 0.22, -0.22],
    [0.14, 0.22, -0.22],
  ].forEach(([x, y, z]) => {
    const leg = new THREE.Mesh(footGeo, bodyMat);
    leg.position.set(x, y, z);
    leg.castShadow = true;
    group.add(leg);
  });

  group.add(head, torso);
  group.userData = { head };
  return group;
}

export function createSlimeMob(textures) {
  const group = new THREE.Group();

  const innerMat = new THREE.MeshStandardMaterial({ map: textures.slimeFace, roughness: 0.4 });
  const inner = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.58, 0.58), innerMat);
  inner.position.y = 0.4;

  const outerMat = new THREE.MeshStandardMaterial({
    color: 0x6dd648,
    transparent: true,
    opacity: 0.58,
    roughness: 0.18,
  });
  const outer = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.84, 0.84), outerMat);
  outer.position.y = 0.42;
  outer.castShadow = true;

  group.add(inner, outer);
  return group;
}

export function createEndermanMob(textures) {
  const group = new THREE.Group();
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x161418, roughness: 0.85 });

  const headMats = [
    darkMat,
    darkMat,
    darkMat,
    darkMat,
    new THREE.MeshStandardMaterial({
      map: textures.endermanFace,
      emissive: 0xb948e8,
      emissiveIntensity: 0.55,
      roughness: 0.6,
    }),
    darkMat,
  ];

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), headMats);
  head.position.y = 2.48;
  head.castShadow = true;

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.72, 0.26), darkMat);
  torso.position.y = 1.88;
  torso.castShadow = true;

  const limbGeo = new THREE.BoxGeometry(0.14, 1.5, 0.14);
  const legL = new THREE.Mesh(limbGeo, darkMat);
  legL.position.set(-0.14, 0.76, 0);
  const legR = new THREE.Mesh(limbGeo, darkMat);
  legR.position.set(0.14, 0.76, 0);
  const armL = new THREE.Mesh(limbGeo, darkMat);
  armL.position.set(-0.32, 1.48, 0);
  const armR = new THREE.Mesh(limbGeo, darkMat);
  armR.position.set(0.32, 1.48, 0);

  group.add(head, torso, legL, legR, armL, armR);
  group.userData = { head };
  return group;
}

export function createAnimalMob(textures, species = 'sheep') {
  const group = new THREE.Group();

  if (species === 'pig') {
    const pinkMat = new THREE.MeshStandardMaterial({ color: 0xf0a2a6, roughness: 0.8 });
    const snoutMat = new THREE.MeshStandardMaterial({ color: 0xf7b9bc, roughness: 0.75 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.5, 0.88), pinkMat);
    body.position.y = 0.48;
    body.castShadow = true;

    const headMats = [
      pinkMat,
      pinkMat,
      pinkMat,
      pinkMat,
      new THREE.MeshStandardMaterial({ map: textures.pigFace, roughness: 0.75 }),
      pinkMat,
    ];
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), headMats);
    head.position.set(0, 0.64, 0.52);
    head.castShadow = true;

    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.08), snoutMat);
    snout.position.set(0, 0.56, 0.78);

    const legGeo = new THREE.BoxGeometry(0.18, 0.26, 0.18);
    [
      [-0.2, 0.13, 0.28],
      [0.2, 0.13, 0.28],
      [-0.2, 0.13, -0.28],
      [0.2, 0.13, -0.28],
    ].forEach(([x, y, z]) => {
      const leg = new THREE.Mesh(legGeo, pinkMat);
      leg.position.set(x, y, z);
      group.add(leg);
    });

    group.add(body, head, snout);
    group.userData = { head };
    return group;
  }

  if (species === 'cow') {
    const brownMat = new THREE.MeshStandardMaterial({ color: 0x4f3a2b, roughness: 0.85 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xe8e3da, roughness: 0.85 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.62, 1.05), brownMat);
    body.position.y = 0.62;
    body.castShadow = true;

    const patch = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.28, 0.42), whiteMat);
    patch.position.set(0, 0.68, 0.1);

    const headMats = [
      brownMat,
      brownMat,
      brownMat,
      brownMat,
      new THREE.MeshStandardMaterial({ map: textures.cowFace, roughness: 0.75 }),
      brownMat,
    ];
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.42), headMats);
    head.position.set(0, 0.84, 0.66);
    head.castShadow = true;

    const legGeo = new THREE.BoxGeometry(0.2, 0.34, 0.2);
    [
      [-0.24, 0.17, 0.34],
      [0.24, 0.17, 0.34],
      [-0.24, 0.17, -0.34],
      [0.24, 0.17, -0.34],
    ].forEach(([x, y, z]) => {
      const leg = new THREE.Mesh(legGeo, brownMat);
      leg.position.set(x, y, z);
      group.add(leg);
    });

    group.add(body, patch, head);
    group.userData = { head };
    return group;
  }

  // Sheep
  const woolMat = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.92 });
  const faceMat = new THREE.MeshStandardMaterial({ color: 0xd9b89c, roughness: 0.85 });
  const hoofMat = new THREE.MeshStandardMaterial({ color: 0x3b3531, roughness: 0.9 });

  if (species === 'fox') {
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xde6d26, roughness: 0.82 });
    const bellyMat = new THREE.MeshStandardMaterial({ color: 0xf6efe6, roughness: 0.88 });
    const tipMat = new THREE.MeshStandardMaterial({ color: 0x241d19, roughness: 0.9 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.72), orangeMat);
    body.position.y = 0.36;
    body.castShadow = true;

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.36), orangeMat);
    head.position.set(0, 0.44, 0.44);
    head.castShadow = true;

    const snout = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.18), bellyMat);
    snout.position.set(0, 0.35, 0.66);

    const earL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.08), tipMat);
    earL.position.set(-0.14, 0.65, 0.42);
    const earR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.08), tipMat);
    earR.position.set(0.14, 0.65, 0.42);

    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.48), orangeMat);
    tail.position.set(0, 0.36, -0.52);
    tail.rotation.x = 0.18;

    const tailTip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.16), bellyMat);
    tailTip.position.set(0, 0.38, -0.78);

    const legGeo = new THREE.BoxGeometry(0.13, 0.24, 0.13);
    [
      [-0.13, 0.12, 0.24],
      [0.13, 0.12, 0.24],
      [-0.13, 0.12, -0.24],
      [0.13, 0.12, -0.24],
    ].forEach(([x, y, z]) => {
      const leg = new THREE.Mesh(legGeo, tipMat);
      leg.position.set(x, y, z);
      group.add(leg);
    });

    group.add(body, head, snout, earL, earR, tail, tailTip);
    group.userData = { head };
    return group;
  }

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.56, 0.96), woolMat);
  body.position.y = 0.52;
  body.castShadow = true;

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.46), faceMat);
  head.position.set(0, 0.68, 0.58);
  head.castShadow = true;

  const woolCap = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.16, 0.4), woolMat);
  woolCap.position.set(0, 0.84, 0.55);

  const legGeo = new THREE.BoxGeometry(0.18, 0.3, 0.18);
  [
    [-0.21, 0.15, 0.3],
    [0.21, 0.15, 0.3],
    [-0.21, 0.15, -0.3],
    [0.21, 0.15, -0.3],
  ].forEach(([x, y, z]) => {
    const leg = new THREE.Mesh(legGeo, hoofMat);
    leg.position.set(x, y, z);
    group.add(leg);
  });

  group.add(body, head, woolCap);
  group.userData = { head };
  return group;
}

/**
 * Recognisable Minecraft Iron Golem village guardian
 */
export function createIronGolemMob() {
  const group = new THREE.Group();
  const ironMat = new THREE.MeshStandardMaterial({ color: 0xd8d5cd, roughness: 0.72 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xa8a39a, roughness: 0.8 });
  const vineMat = new THREE.MeshStandardMaterial({ color: 0x4b8f38, roughness: 0.88 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x8f1916, emissive: 0x551010, emissiveIntensity: 0.3 });
  const noseMat = new THREE.MeshStandardMaterial({ color: 0xb0a79a, roughness: 0.8 });

  const chest = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.88, 0.62), ironMat);
  chest.position.y = 1.85;
  chest.castShadow = true;

  const waist = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.44, 0.42), trimMat);
  waist.position.y = 1.24;
  waist.castShadow = true;

  const vinePatch = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.44, 0.64), vineMat);
  vinePatch.position.set(0.24, 1.86, 0);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.66, 0.54), ironMat);
  head.position.set(0, 2.62, 0.06);
  head.castShadow = true;

  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.14), noseMat);
  nose.position.set(0, 2.48, 0.36);

  const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.05), eyeMat);
  eyeL.position.set(-0.14, 2.66, 0.33);
  const eyeR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.05), eyeMat);
  eyeR.position.set(0.14, 2.66, 0.33);

  const makeArm = (xPos) => {
    const pivot = new THREE.Group();
    pivot.position.set(xPos, 2.22, 0);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 1.62, 0.36), ironMat);
    mesh.position.y = -0.8;
    mesh.castShadow = true;
    pivot.add(mesh);
    return pivot;
  };
  const armL = makeArm(-0.74);
  const armR = makeArm(0.74);

  const legGeo = new THREE.BoxGeometry(0.36, 1.05, 0.36);
  const legL = new THREE.Mesh(legGeo, trimMat);
  legL.position.set(-0.24, 0.52, 0);
  legL.castShadow = true;
  const legR = new THREE.Mesh(legGeo, trimMat);
  legR.position.set(0.24, 0.52, 0);
  legR.castShadow = true;

  group.add(chest, waist, vinePatch, head, nose, eyeL, eyeR, armL, armR, legL, legR);
  group.userData = { head, armL, armR };
  return group;
}
