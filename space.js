import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// ==========================================
// SPACE ADVENTURE
// 宇宙探索・惑星移動シーン
// ==========================================

const CONFIG = {
  planetName: "E-tfak24",

  planetRadius: 600000,
  planetDistance: 1000000,
  atmosphereHeight: 10000,

  normalAcceleration: 140,
  highAcceleration: 900,

  normalMaxSpeed: 5000,
  highMaxSpeed: 50000,

 robotModel: "./robot.glb",

  // Blenderで作った惑星モデルを使う場合は
  // "./models/etfak24.glb" に変更
  planetModel: null,

  // 惑星テクスチャを使う場合は
  // "./textures/etfak24.jpg" に変更
  planetTexture: null
};

let renderer;
let scene;
let camera;
let robot;
let planet;
let clock;

let mixer = null;
let morphAction = null;
let transformed = false;

let active = false;
let started = false;
let highSpeed = false;

// Spaceキー2回押し用
let doubleSpeed = false;
let lastSpacePress = 0;

let arriving = false;
const keys = {};

const velocity = new THREE.Vector3();
const forward = new THREE.Vector3();
const offset = new THREE.Vector3();
const temp = new THREE.Vector3();

const loader = new GLTFLoader();

let hud;
let radar;
let message;

let flames = [];
let trails = [];

const engines = [
  new THREE.Vector3(-0.9, 0.3, 0.8),
  new THREE.Vector3(0.9, 0.3, 0.8)
];

const TRAIL_LENGTH = 28;

// ==========================================
// 起動
// ==========================================

export function startSpaceGame() {
  if (started) return;

  started = true;
  active = true;

  const container = document.getElementById("examScreen");

  container.innerHTML = "";
  container.style.display = "block";
  container.style.position = "fixed";
  container.style.inset = "0";
  container.style.background = "#000";

  renderer = new THREE.WebGLRenderer({
    antialias: false
  });

  renderer.setPixelRatio(
    Math.min(devicePixelRatio, 1.2)
  );

  renderer.setSize(innerWidth, innerHeight);

  container.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x01030b);

  camera = new THREE.PerspectiveCamera(
    70,
    innerWidth / innerHeight,
    0.1,
    20000000  );

  scene.add(
    new THREE.HemisphereLight(
      0xaaccff,
      0x334466,
      2
    )
  );

  const sun = new THREE.DirectionalLight(
    0xffffff,
    2.5
  );

  sun.position.set(1, 2, 1);
  scene.add(sun);

  const rim = new THREE.DirectionalLight(
    0x44aaff,
    1.2
  );

  rim.position.set(-1, -1, -1);
  scene.add(rim);

  robot = new THREE.Group();
  robot.rotation.order = "YXZ";
  scene.add(robot);

  createRobot();
  createEngines();
  createStars();
  createWarp();
  createShells();
  createPlanet();
  createUI();
  setupControls();

  camera.position.set(0, 5, 14);
  camera.lookAt(0, 0, -10);

  clock = new THREE.Clock();

  renderer.setAnimationLoop(update);
}

// ==========================================
// ロボット
// ==========================================

function createRobot() {
  loader.load(
    CONFIG.robotModel,

    gltf => {
      const model = gltf.scene;

      const size = new THREE.Box3()
        .setFromObject(model)
        .getSize(new THREE.Vector3())
        .length();

      model.scale.setScalar(5.5 / (size || 1));
      model.rotation.y = Math.PI;

      model.traverse(child => {
        if (child.isMesh) {
          child.material = new THREE.MeshStandardMaterial({
            color: 0xd8e2ee,
            metalness: 0.65,
            roughness: 0.35
          });
        }
      });

      robot.add(model);

      if (gltf.animations.length) {
        mixer = new THREE.AnimationMixer(model);

        morphAction = mixer.clipAction(
          gltf.animations[0]
        );

        morphAction.setLoop(THREE.LoopOnce, 1);
        morphAction.clampWhenFinished = true;
      }
    },

    undefined,

    error => {
      console.error("ロボット読み込み失敗", error);

      const fallback = new THREE.Mesh(
        new THREE.BoxGeometry(2, 3, 1),
        new THREE.MeshStandardMaterial({
          color: 0x88aaff
        })
      );

      robot.add(fallback);
    }
  );
}

// ==========================================
// 変形アニメーション
// ==========================================

function updateTransformation() {
  if (!morphAction) return;

  // 高速モードで加速している間だけ変形
  const accelerating = highSpeed && !!(keys.Space || keys.KeyW);

  if (accelerating === transformed) return;

  transformed = accelerating;

  morphAction.enabled = true;
  morphAction.paused = false;

  morphAction.timeScale = accelerating ? 1.5 : -1.5;

  morphAction.play();
}

// ==========================================
// エンジン
// ==========================================

function createEngines() {
  flames = engines.map(position => {
    const geometry = new THREE.ConeGeometry(
      0.28,
      2.4,
      8
    );

    geometry.rotateX(Math.PI / 2);
    geometry.translate(0, 0, 1.2);

    const flame = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color: 0x00ffff,
        transparent: true,
        opacity: 0.85
      })
    );

    flame.position.copy(position);
    robot.add(flame);

    return flame;
  });

  trails = engines.map(position => {
    const positions = new Float32Array(
      TRAIL_LENGTH * 3
    );

    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(positions, 3)
    );

    const line = new THREE.Line(
      geometry,
      new THREE.LineBasicMaterial({
        color: 0x33ddff,
        transparent: true,
        opacity: 0.75
      })
    );

    line.frustumCulled = false;
    scene.add(line);

    return {
      line,
      positions,
      offset: position,
      initialized: false
    };
  });
}

function updateEngines(thrust) {
  const scale = highSpeed ? 3 :
                keys.Space ? 1.8 : 1;

  flames.forEach(flame => {
    flame.visible = thrust > 0;

    if (thrust > 0) {
      flame.scale.set(
        1,
        1,
        scale * (0.85 + Math.random() * 0.3)
      );
    }
  });

  robot.updateMatrixWorld();

  const moving = velocity.length() > 3;

  trails.forEach(trail => {
    temp.copy(trail.offset)
      .applyMatrix4(robot.matrixWorld);

    if (!trail.initialized) {
      for (let i = 0; i < TRAIL_LENGTH; i++) {
        trail.positions.set(
          temp.toArray(),
          i * 3
        );
      }

      trail.initialized = true;
    } else {
      trail.positions.copyWithin(
        3,
        0,
        (TRAIL_LENGTH - 1) * 3
      );

      trail.positions.set(
        temp.toArray(),
        0
      );
    }

    trail.line.geometry.attributes.position.needsUpdate = true;
    trail.line.visible = moving;
  });
}

// ==========================================
// 星空
// ==========================================

const SHOW_EARTH = true;        // 地球を消すときは false
const EARTH_Z = 20000;          // 地球の位置（スタートの後ろ）
const SKY_RADIUS = 2000000;     // 夜空の球の大きさ

function createStars() {
  const positions = [];

  for (let i = 0; i < 6000; i++) {
    positions.push(
      ...new THREE.Vector3()
        .randomDirection()
        .multiplyScalar(SKY_RADIUS)
        .toArray()
    );
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );

  const sky = new THREE.Points(geometry, new THREE.PointsMaterial({
    color: 0xffffff,
    size: 2,
    sizeAttenuation: false
  }));
  sky.name = "sky";               // ずっと消えない星
  sky.position.z = EARTH_Z;       // 地球が中心
  scene.add(sky);

  if (SHOW_EARTH) {
    const earth = new THREE.Mesh(
      new THREE.SphereGeometry(6000, 64, 48),
      new THREE.MeshStandardMaterial({ color: 0x2266cc, roughness: 0.8 })
    );
    earth.position.z = EARTH_Z;
    scene.add(earth);
  }
}

// ==========================================
// 巨大惑星 E-tfak24
// ==========================================

function createPlanet() {
  planet = new THREE.Group();

  planet.position.set(
    0,
    0,
    -CONFIG.planetDistance
  );

  scene.add(planet);

  const material = new THREE.MeshStandardMaterial({
    color: 0x668866,
    roughness: 0.9,
    metalness: 0
  });

  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(
      CONFIG.planetRadius,
      96,
      64
    ),
    material
  );

  planet.add(sphere);

  // 惑星テクスチャ
  if (CONFIG.planetTexture) {
    new THREE.TextureLoader().load(
      CONFIG.planetTexture,

      texture => {
        texture.colorSpace = THREE.SRGBColorSpace;
        material.map = texture;
        material.color.set(0xffffff);
        material.needsUpdate = true;
      }
    );
  }

  // Blender製の惑星モデル
  if (CONFIG.planetModel) {
    loader.load(
      CONFIG.planetModel,

      gltf => {
        const model = gltf.scene;

        const box = new THREE.Box3()
          .setFromObject(model);

        const size = box.getSize(
          new THREE.Vector3()
        );

        const max = Math.max(
          size.x,
          size.y,
          size.z
        );

        if (max > 0) {
          model.scale.setScalar(
            CONFIG.planetRadius * 2 / max
          );
        }

        planet.remove(sphere);
        planet.add(model);
      },

      undefined,

      error => {
        console.warn(
          "惑星モデルを読み込めませんでした",
          error
        );
      }
    );
  }
}

// ==========================================
// UI
// ==========================================

function createUI() {
  const container = document.getElementById(
    "examScreen"
  );

  const style = document.createElement("style");

  style.textContent = `
    #spaceHUD {
      position:absolute;
      top:15px;
      left:15px;
      color:white;
      font:18px sans-serif;
      line-height:1.7;
      white-space:pre-line;
      text-shadow:0 0 8px black;
      pointer-events:none;
    }

    #spaceRadar {
      position:absolute;
      top:15px;
      right:15px;
      color:#00ffff;
      font:18px sans-serif;
      line-height:1.7;
      text-align:right;
      white-space:pre-line;
      text-shadow:0 0 10px #0088ff;
      pointer-events:none;
    }

    #spaceMessage {
      position:absolute;
      left:50%;
      top:45%;
      transform:translate(-50%,-50%);
      color:white;
      font:bold 32px sans-serif;
      text-align:center;
      text-shadow:0 0 20px #00aaff;
      pointer-events:none;
    }
  `;

  container.appendChild(style);

  hud = document.createElement("div");
  hud.id = "spaceHUD";
  container.appendChild(hud);

  radar = document.createElement("div");
  radar.id = "spaceRadar";
  container.appendChild(radar);

  message = document.createElement("div");
  message.id = "spaceMessage";
  container.appendChild(message);

  message.textContent =
    "任務開始：E-tfak24へ向かえ";

  setTimeout(() => {
    if (active) message.textContent = "";
  }, 3000);
}

// ==========================================
// 操作
// ==========================================

function setupControls() {
  addEventListener("keydown", event => {
    if (!active) return;
// Spaceキー2回押しで速度2倍モード切り替え
if (event.code === "Space" && !event.repeat) {
  const now = performance.now();

  if (now - lastSpacePress < 350) {
    doubleSpeed = !doubleSpeed;
    console.log("速度2倍モード:", doubleSpeed);
  }

  lastSpacePress = now;
}

    if (
      event.code === "ShiftLeft" ||
      event.code === "ShiftRight"
    ) {
      if (!event.repeat) {
        highSpeed = !highSpeed;
      }
    }

    keys[event.code] = true;

    if (
      event.code === "Space" ||
      event.code.startsWith("Arrow")
    ) {
      event.preventDefault();
    }
  });

  addEventListener("keyup", event => {
    keys[event.code] = false;
  });

  addEventListener("blur", () => {
    for (const key in keys) {
      keys[key] = false;
    }
  });

  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();

    renderer.setSize(innerWidth, innerHeight);
  });
}

// ==========================================
// 飛行
// ==========================================

function updateMovement(dt) {
  robot.rotation.y += (
    (keys.KeyA || keys.ArrowLeft ? 1 : 0) -
    (keys.KeyD || keys.ArrowRight ? 1 : 0)
  ) * 1.6 * dt;

  robot.rotation.x = THREE.MathUtils.clamp(
    robot.rotation.x + (
      (keys.ArrowUp ? 1 : 0) -
      (keys.ArrowDown ? 1 : 0)
    ) * 1.2 * dt,
    -1.3,
    1.3
  );

  forward.set(0, 0, -1)
    .applyQuaternion(robot.quaternion);

  let thrust = 0;

  if (keys.Space || keys.KeyW) {
    thrust = highSpeed
      ? CONFIG.highAcceleration
      : keys.Space
        ? CONFIG.normalAcceleration
        : 60;
  }

  if (keys.KeyS) {
    thrust = -30;
  }

 // 速度2倍モードでは加速度も2倍
velocity.addScaledVector(
  forward,
  thrust * (doubleSpeed ? 2 : 1) * dt
);

  velocity.multiplyScalar(
    Math.pow(
      keys.KeyX ? 0.05 :
      highSpeed ? 0.95 : 0.6,
      dt
    )
  );

  
 const maxSpeed = (
  highSpeed
    ? CONFIG.highMaxSpeed
    : CONFIG.normalMaxSpeed
) * (doubleSpeed ? 2 : 1);

velocity.clampLength(0, maxSpeed);

  robot.position.addScaledVector(
    velocity,
    dt
  );

  updateTransformation();
  updateEngines(thrust);
}

// ==========================================
// カメラ
// ==========================================

let boost = 0; // 加速の度合い（0〜1）

function updateCamera(dt) {
  camera.position.addScaledVector(velocity, dt); // 速くても置いていかれない

  // 加速中はじわっと離れる（15m〜45m）
  const accelerating = active && (keys.Space || keys.KeyW) ? 1 : 0;
  boost += (accelerating - boost) * (1 - Math.pow(0.3, dt));
  const distance = 15 + 30 * boost;

  offset.set(0, distance * 0.34, distance * 0.94)
    .applyQuaternion(robot.quaternion)
    .add(robot.position);

  camera.position.lerp(
    offset,
    1 - Math.pow(0.02, dt) // 大きいほどゆったり追う
  );

  forward.set(0, 0, -1)
    .applyQuaternion(robot.quaternion);

  const target = robot.position.clone()
    .addScaledVector(forward, 10);

  camera.lookAt(target);
}

// ==========================================
// レーダー
// ==========================================

function updateRadar() {
  const toPlanet = planet.position.clone()
    .sub(robot.position);

  const centerDistance = toPlanet.length();

  const surfaceDistance = Math.max(
    0,
    centerDistance - CONFIG.planetRadius
  );

  // ロボットの向きを基準にした方向
  const local = toPlanet.clone()
    .applyQuaternion(
      robot.quaternion.clone().invert()
    );

  const horizontal =
    local.x > 100 ? "右" :
    local.x < -100 ? "左" : "中央";

  const vertical =
    local.y > 100 ? "上" :
    local.y < -100 ? "下" : "";

  const depth =
    local.z > 0 ? "後方" : "前方";

  radar.textContent =
    `目的地：${CONFIG.planetName}\n` +
    `方向：${depth} ${horizontal}${vertical}\n` +
    `表面まで：${Math.round(surfaceDistance).toLocaleString()}m\n` +
    `高速飛行：${highSpeed ? "ON" : "OFF"}`;
}

// ==========================================
// 大気圏突入
// ==========================================

function checkArrival() {
  const distance = robot.position.distanceTo(
    planet.position
  );

  const surfaceDistance =
    distance - CONFIG.planetRadius;

  if (
    surfaceDistance <= CONFIG.atmosphereHeight &&
    !arriving
  ) {
    arriving = true;
    active = false;

    velocity.set(0, 0, 0);

    message.textContent =
      "E-tfak24 大気圏突入";

    // ムービーは後から接続
    setTimeout(() => {
      message.textContent =
        "E-tfak24 到着！\n大気圏突入ムービーは制作予定";
    }, 2000);
  }
}

// ==========================================
// メインループ
// ==========================================

function update() {
  const dt = Math.min(
    clock.getDelta(),
    0.05
  );

  if (mixer) {
    mixer.update(dt);
  }

  if (active) {
    updateMovement(dt);
    checkArrival();
  } else {
    flames.forEach(flame => {
      flame.visible = false;
    });

    trails.forEach(trail => {
      trail.line.visible = false;
    });
  }

  updateCamera(dt);
  updateWarp(dt);

  // 地表まで30万mから薄くなり、27万mで消える（夜空は残る）
  const surface =
    robot.position.distanceTo(planet.position) - CONFIG.planetRadius;
  const fade = THREE.MathUtils.clamp((surface - 270000) / 30000, 0, 1);
  scene.children.forEach(object => {
    if (object.isPoints && object.name !== "sky") {
      object.material.transparent = true;
      object.material.opacity = 0.8 * fade;
      object.visible = fade > 0;
    }
  });
  updateRadar();

  hud.textContent =
    `宇宙探索任務\n` +
    `速度：${Math.round(velocity.length())}m/s\n` +
    `飛行モード：${highSpeed ? "高速" : "通常"}\n` +
    `Shift：高速モード切替`;

  renderer.render(scene, camera);
}
// ==========================================
// 周りの小さい星（自分が動くと後ろへ流れる）
// ==========================================

const DUST_COUNT = 250;   // 星の数
const DUST_RANGE = 300;   // 星がある範囲
const dustStars = [];
let warp;

function createWarp() {
  for (let i = 0; i < DUST_COUNT; i++) {
    dustStars.push(new THREE.Vector3(
      Math.random() - 0.5,
      Math.random() - 0.5,
      Math.random() - 0.5
    ).multiplyScalar(DUST_RANGE * 2));
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(DUST_COUNT * 3), 3)
  );

  warp = new THREE.Points(geometry, new THREE.PointsMaterial({
    color: 0xcfe6ff,
    size: 0.9,              // 近いほど大きく見える
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.8
  }));
  warp.frustumCulled = false;
  scene.add(warp);
}

function updateWarp(dt) {
  const speed = velocity.length();
  // 見た目の流れる速さ（速すぎると見えないので上限あり）
  const scale = speed > 0 ? Math.min(speed, 150) / speed : 0;
  const size = DUST_RANGE * 2;
  const wrap = v => ((v + DUST_RANGE) % size + size) % size - DUST_RANGE;
  const array = warp.geometry.attributes.position.array;

  dustStars.forEach((p, i) => {
    p.addScaledVector(velocity, -scale * dt);
    p.set(wrap(p.x), wrap(p.y), wrap(p.z));
    p.toArray(array, i * 3);
  });

  warp.geometry.attributes.position.needsUpdate = true;
  warp.position.copy(robot.position);
}

// ==========================================
// 星の膜（突き抜ける）
// ==========================================

// スタート地点からの距離。数字を足すと膜が増える
const SHELLS = [8000, 30000, 80000, 160000, 280000];

function createShells() {
  SHELLS.forEach(radius => {
    const positions = [];
    for (let i = 0; i < 400; i++) { // 膜1枚の星の数
      positions.push(
        ...new THREE.Vector3().randomDirection().multiplyScalar(radius).toArray()
      );
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3)
    );
    scene.add(new THREE.Points(geometry, new THREE.PointsMaterial({
      color: 0xffffff,
      size: 2.5,
      sizeAttenuation: false
    })));
  });
}
