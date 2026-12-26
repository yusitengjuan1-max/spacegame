import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// ==========================================
// SPACE ADVENTURE
// 選抜試験システム
// ==========================================

const CONFIG = {
  ringTime: 60,
  resourceTime: 180,
  laserTime: 30,
  passScore: 20,
  maxHits: 3,
  ringRange: 50,

    models: {
    robot: "./robot.glb",
    iron: "./steal.glb",
    copper: "./Copper.glb",
    gold: "./gold.glb",
    rock: "./models/rock.glb",
    planet: "./models/planet.glb"
  }

};

const RESOURCE = {
  iron: {
    name: "鉄",
    color: 0x8899aa
  },
  copper: {
    name: "銅",
    color: 0xcc7733
  },
  gold: {
    name: "金",
    color: 0xffdd33
  }
};

const loader = new GLTFLoader();
const modelCache = new Map();

let renderer;
let scene;
let camera;
let robot;
let clock;

let mixer = null;
let morphAction = null;
let isTransformed = false;

// Spaceキー2回押し用
let doubleSpeed = false;
let lastSpacePress = 0;

let stage = 0;
let remaining = 60;
let count = 0;
let hits = 0;

let scores = [0, 0, 0];

let active = false;
let waiting = false;
let started = false;
let disqualified = false;

let ring = null;
let items = [];
let lasers = [];

let target = null;
let collected = 0;
let laserTimer = 0;
let invincible = 0;

let hud;
let taskUI;
let message;
let result;

let stageObjects = [];

const keys = {};

const velocity = new THREE.Vector3();
const direction = new THREE.Vector3();
const offset = new THREE.Vector3();
const worldPosition = new THREE.Vector3();

const cameraTarget = new THREE.Vector3();

// ==========================================
// モデル読み込み
// ==========================================

function loadModel(type) {
  if (!modelCache.has(type)) {
    modelCache.set(
      type,
      loader.loadAsync(CONFIG.models[type])
        .then(gltf => gltf)
        .catch(error => {
          console.warn(
            `${type} のモデルがありません。仮モデルを使用します。`,
            error
          );
          return null;
        })
    );
  }

  return modelCache.get(type);
}

function addModel(group, type, geometry, color, size = 1) {
  const placeholder = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color,
      metalness: 0.35,
      roughness: 0.65
    })
  );

  group.add(placeholder);

  loadModel(type).then(gltf => {
    if (!gltf || !group.parent) return;

    const clone = gltf.scene.clone(true);

    const box = new THREE.Box3().setFromObject(clone);
    const dimensions = box.getSize(new THREE.Vector3());

    const max = Math.max(
      dimensions.x,
      dimensions.y,
      dimensions.z
    );

    if (max > 0) {
      clone.scale.setScalar(size / max);
    }

    group.remove(placeholder);
    group.add(clone);
  });

  return group;
}

// ==========================================
// ゲーム初期化
// ==========================================

export function startExamGame() {
  if (started) return;
  started = true;

  const container = document.getElementById("examScreen");

  container.innerHTML = "";
  container.style.position = "fixed";
  container.style.inset = "0";
  container.style.background = "#000";

  renderer = new THREE.WebGLRenderer({
    antialias: false
  });

  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio, 1.2)
  );

  renderer.setSize(innerWidth, innerHeight);

  container.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x01030b);

  camera = new THREE.PerspectiveCamera(
    70,
    innerWidth / innerHeight,
    0.1,
    8000
  );

  // 元の照明を復活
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
  createSpace();
  createUI();
  setupControls();

  clock = new THREE.Clock();

  startStage(1);

  renderer.setAnimationLoop(update);
}

// ==========================================
// ロボット読み込み
// ==========================================

function createRobot() {
  loader.load(
    CONFIG.models.robot,

    gltf => {
      const model = gltf.scene;

      const size = new THREE.Box3()
        .setFromObject(model)
        .getSize(new THREE.Vector3())
        .length();

      model.scale.setScalar(
        5.5 / (size || 1)
      );

      model.rotation.y = Math.PI;

      // 元の金属材質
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

      // Blenderのアニメーション
      if (gltf.animations.length > 0) {
        mixer = new THREE.AnimationMixer(model);

        morphAction = mixer.clipAction(
          gltf.animations[0]
        );

        morphAction.setLoop(
          THREE.LoopOnce,
          1
        );

        morphAction.clampWhenFinished = true;
        morphAction.enabled = true;
      }

      console.log("ロボット読み込み完了");
    },

    undefined,

    error => {
      console.error(
        "ロボットの読み込みに失敗しました",
        error
      );

      const body = new THREE.Mesh(
        new THREE.BoxGeometry(2, 3, 1),
        new THREE.MeshStandardMaterial({
          color: 0x88aaff,
          metalness: 0.6
        })
      );

      robot.add(body);
    }
  );
}

// ==========================================
// 変形アニメーション
// ==========================================

function updateTransformation() {
  if (!morphAction) return;

  const accelerating = doubleSpeed && !!keys.Space;
  const duration = morphAction.getClip().duration;

  if (accelerating && !isTransformed) {
    isTransformed = true;

    morphAction.enabled = true;
    morphAction.paused = false;

    if (morphAction.time >= duration - 0.001) {
      morphAction.time = 0;
    }

    morphAction.timeScale = 1.5;
    morphAction.play();
  }

  if (!accelerating && isTransformed) {
    isTransformed = false;

    morphAction.enabled = true;
    morphAction.paused = false;

    if (morphAction.time <= 0.001) {
      morphAction.time = duration;
    }

    morphAction.timeScale = -1.5;
    morphAction.play();
  }
}

// ==========================================
// エンジン噴射
// ==========================================

let flames = [];
let trails = [];

const engines = [
  new THREE.Vector3(-0.9, 0.3, 0.8),
  new THREE.Vector3(0.9, 0.3, 0.8)
];

const TRAIL_LENGTH = 28;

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
      new THREE.BufferAttribute(
        positions,
        3
      )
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

function resetTrails() {
  trails.forEach(trail => {
    trail.initialized = false;
    trail.line.visible = false;
  });
}

function updateEngines(thrust) {
  const scale =
    keys.Space ? (doubleSpeed ? 1.8 : 1.3) :
    keys.KeyW ? 1.0 : 0.2;

  flames.forEach(flame => {
    flame.visible = thrust > 0;

    if (thrust > 0) {
      flame.scale.set(
        1,
        1,
        scale * (
          0.85 + Math.random() * 0.3
        )
      );
    }
  });

  robot.updateMatrixWorld();

  const moving = velocity.length() > 3;

  trails.forEach(trail => {
    worldPosition.copy(trail.offset)
      .applyMatrix4(robot.matrixWorld);

    if (!trail.initialized) {
      for (let i = 0; i < TRAIL_LENGTH; i++) {
        trail.positions.set(
          worldPosition.toArray(),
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
        worldPosition.toArray(),
        0
      );
    }

    trail.line.geometry.attributes.position.needsUpdate = true;
    trail.line.visible = moving;
  });
}

// ==========================================
// 宇宙空間
// ==========================================

function randomDirection() {
  return new THREE.Vector3()
    .randomDirection();
}

function createSpace() {
  const starPositions = [];

  for (let i = 0; i < 4000; i++) {
    starPositions.push(
      ...randomDirection()
        .multiplyScalar(4000)
        .toArray()
    );
  }

  const starGeometry = new THREE.BufferGeometry();

  starGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      starPositions,
      3
    )
  );

  const stars = new THREE.Points(
    starGeometry,
    new THREE.PointsMaterial({
      color: 0xffffff,
      size: 2,
      sizeAttenuation: false
    })
  );

  scene.add(stars);

  // 浮遊岩
  for (let i = 0; i < 100; i++) {
    const rock = new THREE.Group();

    const size = 2 + Math.random() * 10;

    addModel(
      rock,
      "rock",
      new THREE.DodecahedronGeometry(1),
      0x777066,
      1
    );

    rock.scale.setScalar(size);

    rock.position.set(
      (Math.random() - 0.5) * 2400,
      (Math.random() - 0.5) * 1000,
      (Math.random() - 0.5) * 2400
    );

    if (rock.position.length() < 120) {
      rock.position.x += 150;
    }

    rock.rotation.set(
      Math.random() * 3,
      Math.random() * 3,
      Math.random() * 3
    );

    scene.add(rock);
  }

  // 惑星
  const planets = [
    [600, -100, -900, 160, 0xcc7744],
    [-1100, 300, -200, 230, 0x3377cc],
    [300, 500, 1200, 120, 0x66aa66],
    [-500, -600, 900, 90, 0xaa66cc]
  ];

  planets.forEach(([x, y, z, radius, color]) => {
    const planet = new THREE.Group();

    addModel(
      planet,
      "planet",
      new THREE.SphereGeometry(1, 32, 24),
      color,
      2
    );

    planet.position.set(x, y, z);
    planet.scale.setScalar(radius);

    scene.add(planet);
  });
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
    #examHUD {
      position:absolute;
      top:15px;
      left:15px;
      color:white;
      font:18px sans-serif;
      line-height:1.6;
      white-space:pre-line;
      text-shadow:0 0 8px black;
      pointer-events:none;
    }

    #examTask {
      position:absolute;
      top:15px;
      right:15px;
      color:#00ffff;
      font:18px sans-serif;
      line-height:1.6;
      text-align:right;
      white-space:pre-line;
      text-shadow:0 0 10px #0088ff;
      pointer-events:none;
    }

    #examMessage {
      position:absolute;
      top:45%;
      left:50%;
      transform:translate(-50%,-50%);
      color:white;
      font:bold 30px sans-serif;
      text-align:center;
      text-shadow:0 0 20px #00aaff;
      pointer-events:none;
    }

    #examResult {
      position:absolute;
      inset:0;
      display:none;
      flex-direction:column;
      justify-content:center;
      align-items:center;
      background:#000d;
      color:white;
      font:22px sans-serif;
      text-align:center;
      padding:20px;
      z-index:10;
    }

    #examResult button {
      padding:15px 35px;
      margin:10px;
      background:#003355;
      border:2px solid #00ccff;
      border-radius:10px;
      color:white;
      font-size:20px;
      cursor:pointer;
    }
  `;

  container.appendChild(style);

  hud = document.createElement("div");
  hud.id = "examHUD";
  container.appendChild(hud);

  taskUI = document.createElement("div");
  taskUI.id = "examTask";
  container.appendChild(taskUI);

  message = document.createElement("div");
  message.id = "examMessage";
  container.appendChild(message);

  result = document.createElement("div");
  result.id = "examResult";
  container.appendChild(result);
}

// ==========================================
// キーボード操作
// ==========================================

function setupControls() {
  addEventListener("keydown", event => {
    // Spaceを素早く2回押すと変形して加速
    if (event.code === "Space" && !event.repeat) {
      const now = performance.now();
      doubleSpeed = now - lastSpacePress < 350;
      lastSpacePress = now;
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
    if (event.code === "Space") doubleSpeed = false;
  });

  addEventListener("blur", () => {
    for (const key in keys) {
      keys[key] = false;
    }
  });

  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();

    renderer.setSize(
      innerWidth,
      innerHeight
    );
  });
}

// ==========================================
// ステージ管理
// ==========================================

function clearStage() {
  stageObjects.forEach(object => {
    scene.remove(object);
  });

  stageObjects = [];

  ring = null;
  items = [];
  lasers = [];
  target = null;

  taskUI.textContent = "";
}

function startStage(number) {
  clearStage();

  stage = number;

  remaining =
    stage === 1 ? CONFIG.ringTime :
    stage === 2 ? CONFIG.resourceTime :
    CONFIG.laserTime;

  count = 0;
  hits = 0;
  collected = 0;
  laserTimer = 0;
  invincible = 0;

  active = true;
  waiting = false;

  velocity.set(0, 0, 0);

  robot.position.set(0, 0, 0);
  robot.rotation.set(0, 0, 0);

  for (const key in keys) {
    keys[key] = false;
  }

  resetTrails();

  if (stage === 1) {
    message.textContent =
      "第1試験：飛行技術";

    spawnRing();
  }

  if (stage === 2) {
    message.textContent =
      "第2試験：資源回収";

    createResources();
    newTask();
  }

  if (stage === 3) {
    message.textContent =
      "第3試験：レーザー回避";
  }

  setTimeout(() => {
    if (stage === number && active) {
      message.textContent = "";
    }
  }, 2000);
}

// ==========================================
// 第1試験：輪くぐり
// ==========================================

function spawnRing() {
  if (ring) {
    scene.remove(ring);

    stageObjects = stageObjects.filter(
      object => object !== ring
    );
  }

  ring = new THREE.Mesh(
    new THREE.TorusGeometry(
      8,
      0.8,
      12,
      48
    ),

    new THREE.MeshBasicMaterial({
      color: 0x3399ff
    })
  );

  // 全方向ランダム
  const distance = 18 + Math.random() * 32;

  const random = randomDirection()
    .multiplyScalar(distance);

  ring.position.copy(robot.position)
    .add(random);

  // ロボットの方を向く
  ring.lookAt(robot.position);

  scene.add(ring);
  stageObjects.push(ring);
}

function updateRings(dt) {
  if (!ring) return;

  ring.rotation.z += dt * 0.5;

  const distance = robot.position.distanceTo(
    ring.position
  );

  if (distance < 7) {
    count++;
    spawnRing();
  }

  taskUI.textContent =
    `輪の通過：${count}回`;
}

// ==========================================
// 第2試験：資源回収
// ==========================================

function createResources() {
  const types = [
    "iron",
    "copper",
    "gold"
  ];

  // 資源は合計90個
  for (let i = 0; i < 90; i++) {
    const type = types[i % 3];

    const item = new THREE.Group();

    addModel(
      item,
      type,
      new THREE.OctahedronGeometry(1),
      RESOURCE[type].color,
      3
    );

    item.userData.type = type;

    // 半径30～110mに分散
    const distance =
      30 + Math.random() * 80;

    const position = randomDirection()
      .multiplyScalar(distance);

    item.position.copy(robot.position)
      .add(position);

    item.scale.setScalar(2);

    scene.add(item);
    stageObjects.push(item);
    items.push(item);
  }
}

function newTask() {
  const types = [
    "iron",
    "copper",
    "gold"
  ];

  const type = types[
    Math.floor(Math.random() * 3)
  ];

  target = {
    type,
    amount: 3 + Math.floor(Math.random() * 4)
  };

  collected = 0;
}

function updateResources(dt) {
  for (const item of items) {
    if (!item.visible) continue;

    item.rotation.y += dt;

    const distance =
      robot.position.distanceTo(item.position);

    if (distance < 5) {
      if (item.userData.type === target.type) {
        collected++;
      }

      item.visible = false;
    }
  }

  if (collected >= target.amount) {
    count++;
    newTask();

    // 次のタスク用に資源を再配置
    items.forEach(item => {
      item.visible = true;

      const distance =
        30 + Math.random() * 80;

      const position = randomDirection()
        .multiplyScalar(distance);

      item.position.copy(robot.position)
        .add(position);
    });
  }

  taskUI.textContent =
    `タスク：${RESOURCE[target.type].name} ×${target.amount}\n` +
    `回収：${collected}/${target.amount}\n` +
    `達成：${count}回`;
}

// ==========================================
// 第3試験：3Dレーザー回避
// ==========================================

function spawnLaser() {
  // ロボット周囲からレーザーを発射
  const spawnDirection = randomDirection();

  const startPosition = robot.position.clone()
    .addScaledVector(
      spawnDirection,
      60 + Math.random() * 30
    );

  // 発射時のロボット位置を狙う
  const aim = robot.position.clone();

  aim.add(new THREE.Vector3(
    (Math.random() - 0.5) * 5,
    (Math.random() - 0.5) * 5,
    (Math.random() - 0.5) * 5
  ));

  const laserDirection = aim.sub(startPosition)
    .normalize();

  const laser = new THREE.Mesh(
    new THREE.CylinderGeometry(
      0.35,
      0.35,
      10,
      8
    ),

    new THREE.MeshBasicMaterial({
      color: 0xff2222
    })
  );

  // レーザーを進行方向へ向ける
  laser.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    laserDirection
  );

  laser.position.copy(startPosition);

  laser.userData.direction = laserDirection;
  laser.userData.life = 3;

  scene.add(laser);

  stageObjects.push(laser);
  lasers.push(laser);
}

function updateLasers(dt) {
  laserTimer += dt;
  invincible -= dt;

  // 0.6秒ごとに発射
  if (laserTimer >= 0.6) {
    laserTimer = 0;
    spawnLaser();
  }

  for (const laser of lasers) {
    if (!laser.visible) continue;

    const previous = laser.position.clone();

    laser.position.addScaledVector(
      laser.userData.direction,
      85 * dt
    );

    laser.userData.life -= dt;

    // 移動区間とロボットの距離で命中判定
    const segment = new THREE.Line3(
      previous,
      laser.position
    );

    const closest = new THREE.Vector3();

    segment.closestPointToPoint(
      robot.position,
      true,
      closest
    );

    const distance = closest.distanceTo(
      robot.position
    );

    if (
      invincible <= 0 &&
      distance < 3
    ) {
      hits++;
      invincible = 1.5;

      laser.visible = false;

      if (hits >= CONFIG.maxHits) {
        failExam();
        return;
      }
    }

    if (laser.userData.life <= 0) {
      laser.visible = false;
    }
  }

  taskUI.textContent =
    `レーザー回避\n被弾：${hits}/3`;
}

// ==========================================
// 得点計算
// ==========================================

function calculateScore() {
  if (stage === 1) {
    if (count >= 20) return 10;
    if (count >= 10) return 5;
    if (count >= 5) return 3;
  }

  if (stage === 2) {
    if (count >= 3) return 10;
    if (count >= 2) return 5;
    if (count >= 1) return 3;
  }

  if (stage === 3) {
    const survived =
      CONFIG.laserTime - remaining;

    if (survived >= 29.9) return 10;
    if (survived >= 20) return 5;
    if (survived >= 10) return 3;
  }

  return 0;
}

// ==========================================
// 試験終了
// ==========================================

function finishStage() {
  if (waiting) return;

  active = false;
  waiting = true;

  scores[stage - 1] = calculateScore();

  message.textContent =
    `第${stage}試験終了！ ${scores[stage - 1]}点`;

  if (stage < 3) {
    const nextStage = stage + 1;

    setTimeout(() => {
      startStage(nextStage);
    }, 2500);
  } else {
    setTimeout(showResult, 2500);
  }
}

// ==========================================
// 撃墜・失格
// ==========================================

function failExam() {
  active = false;
  waiting = true;
  disqualified = true;

  scores = [0, 0, 0];

  message.textContent =
    "機体撃墜！ 試験失格";

  setTimeout(showResult, 2000);
}

// ==========================================
// 結果発表
// ==========================================

function showResult() {
  const total = scores.reduce(
    (a, b) => a + b,
    0
  );

  const passed =
    !disqualified &&
    total >= CONFIG.passScore;

  message.textContent = "";

  result.style.display = "flex";

  result.innerHTML = `
    <h1>
      ${
        disqualified
          ? "機体撃墜・失格"
          : passed
            ? "選抜試験 合格！"
            : "選抜試験 不合格"
      }
    </h1>

    <p>
      飛行試験：${scores[0]}点<br>
      資源回収：${scores[1]}点<br>
      回避試験：${scores[2]}点
    </p>

    <h2>合計 ${total} / 30点</h2>

    <button id="retryExam">
      もう一度受験
    </button>

    ${
      passed
        ? '<button id="nextStory">次へ進む</button>'
        : ""
    }
  `;

  document.getElementById(
    "retryExam"
  ).onclick = () => {
    scores = [0, 0, 0];
    disqualified = false;

    result.style.display = "none";

    startStage(1);
  };

 if (passed) {
  document.getElementById("nextStory").onclick = async () => {

    // 試験の描画を停止
    renderer.setAnimationLoop(null);

    active = false;

    // 宇宙探索シーンを読み込み
    const space = await import("./space.js");

    space.startSpaceGame();
  };
}
}
// ==========================================
// ロボット飛行操作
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

  direction.set(0, 0, -1)
    .applyQuaternion(robot.quaternion);

  const thrust =
    keys.Space ? 140 :
    keys.KeyW ? 60 :
    keys.KeyS ? -30 : 0;

  const before = velocity.length();

  velocity.addScaledVector(
    direction,
    thrust * (doubleSpeed && keys.Space ? 2 : 1) * dt
  );

  velocity.multiplyScalar(
    Math.pow(
      keys.KeyX ? 0.05 : 0.6,
      dt
    )
  );

  // Space 1回押し：最高150m/s ／ 2回押し：最高270m/s
  const limit = doubleSpeed && keys.Space ? 270 : 150;
  velocity.clampLength(0, Math.max(limit, before * Math.pow(0.4, dt)));

  robot.position.addScaledVector(
    velocity,
    dt
  );

  robot.position.clampLength(
    0,
    2500
  );

  updateTransformation();
  updateEngines(thrust);
}

// ==========================================
// カメラ追従
// ==========================================

function updateCamera(dt) {
  offset.set(0, 5, 14)
    .applyQuaternion(robot.quaternion)
    .add(robot.position);

  camera.position.lerp(
    offset,
    1 - Math.pow(0.001, dt)
  );

  direction.set(0, 0, -1)
    .applyQuaternion(robot.quaternion);

  cameraTarget.copy(robot.position)
    .addScaledVector(direction, 10);

  camera.lookAt(cameraTarget);
}

// ==========================================
// 目標方向案内
// ==========================================

function getTargetGuide(position) {
  const local = robot.worldToLocal(
    position.clone()
  );

  const distance = Math.round(
    robot.position.distanceTo(position)
  );

  const forward =
    local.z > 0 ? "後ろ" : "前";

  const horizontal =
    local.x > 5 ? "右" :
    local.x < -5 ? "左" : "";

  const vertical =
    local.y > 5 ? "上" :
    local.y < -5 ? "下" : "";

  return (
    `${forward}${horizontal}${vertical} ` +
    `${distance}m`
  );
}

function updateGuide() {
  if (stage === 1 && ring) {
    taskUI.textContent =
      `輪の通過：${count}回\n` +
      `目標：${getTargetGuide(ring.position)}`;
  }

  if (stage === 2 && target) {
    let nearest = null;
    let nearestDistance = Infinity;

    for (const item of items) {
      if (!item.visible) continue;
      if (item.userData.type !== target.type) continue;

      const distance = robot.position.distanceTo(
        item.position
      );

      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = item;
      }
    }

    if (nearest) {
      taskUI.textContent +=
        `\n目標：${getTargetGuide(nearest.position)}`;
    }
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
    remaining -= dt;

    if (remaining <= 0) {
      remaining = 0;
      finishStage();
    }

    if (active) {
      updateMovement(dt);

      if (stage === 1) {
        updateRings(dt);
      }

      if (stage === 2) {
        updateResources(dt);
      }

      if (stage === 3) {
        updateLasers(dt);
      }

      updateGuide();
    }
  } else {
    flames.forEach(flame => {
      flame.visible = false;
    });

    trails.forEach(trail => {
      trail.line.visible = false;
    });
  }

  updateCamera(dt);

  hud.textContent =
    `第${stage}試験\n` +
    `残り時間：${Math.ceil(remaining)}秒\n` +
    `速度：${Math.round(velocity.length())}`;

  renderer.render(
    scene,
    camera
  );
}
// ==========================================
// 開発者モード
// F8で試験をスキップ
// ==========================================

const DEVELOPER_MODE = true;

// F8キーで試験をスキップ
window.addEventListener("keydown", async (event) => {

  if (!DEVELOPER_MODE) return;
  if (event.code !== "KeyP") return;
  if (event.repeat) return;

  event.preventDefault();

  console.log("開発者モード：試験をスキップ");

  // 試験を停止
  active = false;
  waiting = true;

  // 描画ループ停止
  if (renderer) {
    renderer.setAnimationLoop(null);
  }

  // 宇宙探索シーンへ
  try {
    const space = await import("./space.js");
    space.startSpaceGame();
  } catch (error) {
    console.error("宇宙探索シーンの読み込み失敗", error);
  }
});