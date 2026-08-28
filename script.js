/* Datos de muestra plausibles para Acapulco. Sustituye TIDE_DATA por mediciones mareográficas reales sin cambiar el motor visual. */
const SIMULATION_DURATION_MS = 120000; // 2 minutos; cambia a 180000 para una experiencia de 3 minutos.
const TOTAL_DAYS = 30;
const PHASES = ["LUNA NUEVA", "CRECIENTE CÓNVEXA", "CUARTO CRECIENTE", "GIBOSA CRECIENTE", "LUNA LLENA", "GIBOSA MENGUANTE", "CUARTO MENGUANTE", "MENGUANTE CÓNCAVA"];
const WAVE_PALETTES = [
  ["rgba(1, 24, 74, .78)", "rgba(0, 55, 150, .82)", "rgba(1, 16, 54, .78)"],
  ["rgba(0, 52, 170, .68)", "rgba(0, 101, 255, .76)", "rgba(0, 35, 124, .70)"],
  ["rgba(0, 109, 210, .58)", "rgba(0, 185, 255, .68)", "rgba(0, 76, 177, .60)"],
  ["rgba(20, 167, 232, .48)", "rgba(87, 213, 255, .60)", "rgba(0, 126, 206, .53)"],
  ["rgba(103, 208, 250, .34)", "rgba(201, 244, 255, .56)", "rgba(50, 175, 228, .42)"]
];

const TIDE_DATA = Array.from({ length: TOTAL_DAYS }, (_, index) => {
  const day = index + 1;
  const lunarAngle = (index / 29.5) * Math.PI * 2;
  const springFactor = (Math.cos(lunarAngle) + 1) / 2; // sicigias: nueva/llena, rango mayor
  const level = 0.72 + springFactor * 0.94 + Math.sin(index * 1.73) * 0.12;
  const state = Math.sin(index * 1.73) > 0 ? "SUBIENDO" : "BAJANDO";
  return { day, hour: "12:00", level: Number(level.toFixed(2)), state, phase: PHASES[Math.floor((index / TOTAL_DAYS) * PHASES.length) % PHASES.length], amplitude: 38 + springFactor * 82 };
});

const canvas = document.getElementById("tideCanvas");
const ctx = canvas.getContext("2d");
const readouts = { day: document.getElementById("dayReadout"), phase: document.getElementById("phaseReadout"), level: document.getElementById("levelReadout"), time: document.getElementById("timeReadout") };
const timeline = document.getElementById("timeline");
const message = document.getElementById("continuityMessage");
const video = document.getElementById("camera");
const cameraIndicator = document.getElementById("cameraIndicator");
const microtext = document.getElementById("tideMicrotext");
const MICROTEXTS = new Map([
  [1, { label: "OBSERVA", text: "El ciclo comienza. Observa cómo responde el agua.", position: "near-water" }],
  [6, { label: "OBSERVA", text: "La Luna cambia de posición. La marea también cambia con ella.", position: "near-moon" }],
  [9, { label: "OBSERVA", text: "No todos los días el mar se comporta igual.", position: "near-water" }],
  [15, { label: "OBSERVA", text: "En luna llena, la diferencia entre marea alta y baja puede ser mayor.", position: "near-moon" }],
  [22, { text: "Acercarse. Alejarse. Volver.", position: "central" }],
  [29, { text: "El ciclo termina, pero el movimiento vuelve a comenzar.", position: "central" }]
]);

let width, height, startTime = performance.now(), lastFrame = performance.now(), lastInteraction = -Infinity;
let currentDay = -1, audioContext, bodyDetector, cameraStarted = false, cameraStarting = false, experienceEnding = false;
const force = { x: 0, y: 0, targetX: 0, targetY: 0, energy: 0 };
let previousBody = null;
let neutralPose = null;
let filteredPose = null;
let bodyIsDetected = false;
let poseBusy = false;
const shownMicrotexts = new Set();
let microtextTimer;

for (let day = 1; day <= TOTAL_DAYS; day++) { const li = document.createElement("li"); li.dataset.day = String(day).padStart(2, "0"); timeline.append(li); }
const ticks = [...timeline.children];

function resize() { const ratio = Math.min(window.devicePixelRatio, 2); width = canvas.clientWidth; height = canvas.clientHeight; canvas.width = width * ratio; canvas.height = height * ratio; ctx.setTransform(ratio, 0, 0, ratio, 0, 0); }
window.addEventListener("resize", resize); resize();

function updateReadout(dayIndex, elapsed) {
  if (dayIndex !== currentDay) {
    currentDay = dayIndex; const item = TIDE_DATA[dayIndex];
    readouts.day.textContent = `DÍA ${String(item.day).padStart(2, "0")} / 30`;
    readouts.phase.textContent = item.phase; readouts.level.textContent = `${item.level.toFixed(2)} m · ${item.state}`;
    ticks.forEach((tick, index) => tick.className = index < dayIndex ? "passed" : index === dayIndex ? "active" : "");
  }
  const seconds = Math.min(elapsed / 1000, SIMULATION_DURATION_MS / 1000);
  const duration = SIMULATION_DURATION_MS / 1000;
  readouts.time.textContent = `OBSERVACIÓN ${formatTime(seconds)} / ${formatTime(duration)}`;
}
function formatTime(seconds) { return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`; }

function drawWave(time, data, layer) {
  const naturalAmplitude = 16 + layer * 7 + (data.amplitude - 38) * .06;
  const amp = naturalAmplitude + Math.abs(force.y) * .20;
  const baseline = height * (.30 + layer * .115);
  const offset = force.x * (.48 - layer * .03) + Math.sin(time * .00012 + layer) * 10;
  const speed = .000055 + layer * .00002;
  const frequency = .0043 + layer * .00055;
  const gradient = ctx.createLinearGradient(0, baseline - amp * 2, width, baseline + amp * 2);
  const colors = WAVE_PALETTES[layer];
  gradient.addColorStop(0, colors[0]);
  gradient.addColorStop(.48, colors[1]);
  gradient.addColorStop(1, colors[2]);
  ctx.beginPath();
  for (let x = -50; x <= width + 50; x += 6) {
    const ripple = Math.sin(x * frequency * 3.1 - time * speed * 1.2 + layer) * (force.y * .62);
    const wave = Math.sin(x * frequency + time * speed + layer * 1.6 + offset * .012) * amp + Math.sin(x * frequency * 2.2 - time * speed * 1.7) * amp * .22 + ripple;
    x === -50 ? ctx.moveTo(x, baseline + wave) : ctx.lineTo(x, baseline + wave);
  }
  ctx.lineTo(width + 50, baseline + 72 + layer * 13); ctx.lineTo(-50, baseline + 72 + layer * 13); ctx.closePath();
  ctx.globalCompositeOperation = "screen"; ctx.globalAlpha = .88 - layer * .06; ctx.fillStyle = gradient; ctx.shadowBlur = 24 + force.energy * .12; ctx.shadowColor = "rgba(53, 184, 255, .42)"; ctx.fill(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  ctx.beginPath();
  for (let x = -50; x <= width + 50; x += 6) { const ripple = Math.sin(x * frequency * 3.1 - time * speed * 1.2 + layer) * (force.y * .62);
    const wave = Math.sin(x * frequency + time * speed + layer * 1.6 + offset * .012) * amp + Math.sin(x * frequency * 2.2 - time * speed * 1.7) * amp * .22 + ripple; x === -50 ? ctx.moveTo(x, baseline + wave) : ctx.lineTo(x, baseline + wave); }
  ctx.strokeStyle = `rgba(177, 239, 255, ${.28 + layer * .035})`; ctx.lineWidth = 1.3; ctx.shadowBlur = 18; ctx.stroke(); ctx.shadowBlur = 0;
}

function showMicrotext(day) {
  const entry = MICROTEXTS.get(day);
  if (!entry || shownMicrotexts.has(day)) return;
  shownMicrotexts.add(day);
  window.clearTimeout(microtextTimer);
  microtext.replaceChildren();
  if (entry.label) {
    const label = document.createElement("span");
    label.textContent = entry.label;
    microtext.append(label);
  }
  const copy = document.createElement("p");
  copy.textContent = entry.text;
  microtext.append(copy);
  microtext.className = "tide-microtext " + entry.position + " " + (entry.label ? "is-informative" : "is-narrative") + " is-visible";
  microtextTimer = window.setTimeout(() => { microtext.classList.remove("is-visible"); }, 4600);
}

function animate(now) {
  const totalElapsed = now - startTime;
  if (totalElapsed >= SIMULATION_DURATION_MS && !experienceEnding) {
    experienceEnding = true;
    document.body.classList.add("experience-ending");
    window.setTimeout(() => { window.location.href = "reflexion.html"; }, 1100);
  }
  const elapsed = totalElapsed % SIMULATION_DURATION_MS;
  const progress = elapsed / SIMULATION_DURATION_MS;
  const dayPosition = progress * TOTAL_DAYS;
  const dayIndex = Math.min(TOTAL_DAYS - 1, Math.floor(dayPosition));
  const next = TIDE_DATA[(dayIndex + 1) % TOTAL_DAYS]; const nowData = TIDE_DATA[dayIndex]; const mix = dayPosition % 1;
  const data = { ...nowData, amplitude: nowData.amplitude + (next.amplitude - nowData.amplitude) * mix };
  updateReadout(dayIndex, elapsed);
  showMicrotext(dayIndex + 1);
  // Respuesta inmediata a la posición detectada; al terminar el gesto vuelve al ciclo natural.
  force.x += (force.targetX - force.x) * .24;
  force.y += (force.targetY - force.y) * .24;
  force.energy *= .86;
  ctx.clearRect(0, 0, width, height);
  const haze = ctx.createRadialGradient(width * .62, height * .43, 20, width * .62, height * .43, width * .7); haze.addColorStop(0, "rgba(35, 154, 222, .17)"); haze.addColorStop(1, "rgba(4, 21, 38, 0)"); ctx.fillStyle = haze; ctx.fillRect(0, 0, width, height);
  for (let layer = 4; layer >= 0; layer--) drawWave(now, data, layer);
  message.classList.toggle("show", now - lastInteraction > 8000 && now - startTime > 12000);
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

function activateAudio() { if (audioContext) return; audioContext = new (window.AudioContext || window.webkitAudioContext)(); }
function waterSound(intensity) { if (!audioContext || intensity < 10) return; const oscillator = audioContext.createOscillator(); const gain = audioContext.createGain(); oscillator.type = "sine"; oscillator.frequency.setValueAtTime(90 + Math.min(intensity, 90), audioContext.currentTime); oscillator.frequency.exponentialRampToValueAtTime(48, audioContext.currentTime + .45); gain.gain.setValueAtTime(0.0001, audioContext.currentTime); gain.gain.exponentialRampToValueAtTime(Math.min(.035, intensity / 2800), audioContext.currentTime + .05); gain.gain.exponentialRampToValueAtTime(.0001, audioContext.currentTime + .65); oscillator.connect(gain).connect(audioContext.destination); oscillator.start(); oscillator.stop(audioContext.currentTime + .68); }

async function startCamera() {
  if (cameraStarted || cameraStarting) return;
  if (!navigator.mediaDevices?.getUserMedia) { cameraIndicator.textContent = "CÁMARA · USA HTTPS O LOCALHOST"; return; }
  cameraStarting = true; activateAudio();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 640, height: 480 }, audio: false });
    video.srcObject = stream; await video.play(); cameraStarted = true; cameraStarting = false; video.classList.add("visible"); cameraIndicator.textContent = "CÁMARA · BUSCANDO CUERPO"; await setupBodyDetector(); detectBody();
  } catch (error) { cameraStarting = false; cameraIndicator.textContent = "CÁMARA · " + (error.name || "ACCESO BLOQUEADO"); }
}

async function setupBodyDetector() {
  if (!window.Pose) throw new Error("MEDIAPIPE_NO_CARGADO");
  bodyDetector = new Pose({ locateFile: (file) => "https://cdn.jsdelivr.net/npm/@mediapipe/pose/" + file });
  bodyDetector.setOptions({ modelComplexity: 0, smoothLandmarks: true, enableSegmentation: false, minDetectionConfidence: .5, minTrackingConfidence: .5 });
  bodyDetector.onResults(updatePose);
}

function updatePose(result) {
  const points = result.poseLandmarks;
  if (points) {
    if (!bodyIsDetected) { bodyIsDetected = true; cameraIndicator.textContent = "CÁMARA · CUERPO DETECTADO"; }
    const shoulders = points[11] && points[12] ? { x: (points[11].x + points[12].x) / 2, y: (points[11].y + points[12].y) / 2 } : null;
    const torso = shoulders && points[0] ? { x: shoulders.x * .85 + points[0].x * .15, y: shoulders.y } : shoulders;
    const wrists = [points[15], points[16]].filter(Boolean);
    const wristY = wrists.length ? wrists.reduce((sum, point) => sum + point.y, 0) / wrists.length : torso?.y;
    const armHeight = shoulders && Number.isFinite(wristY) ? wristY - shoulders.y : null;
    if (torso && Number.isFinite(armHeight)) {
      if (!filteredPose) {
        filteredPose = { x: torso.x, armHeight };
        neutralPose = { x: torso.x, armHeight };
      } else {
        filteredPose.x += (torso.x - filteredPose.x) * .22;
        filteredPose.armHeight += (armHeight - filteredPose.armHeight) * .22;
      }
      const dx = previousBody ? filteredPose.x - previousBody.x : 0;
      const armDelta = previousBody ? filteredPose.armHeight - previousBody.armHeight : 0;
      const horizontalOffset = filteredPose.x - neutralPose.x;
      const verticalOffset = filteredPose.armHeight - neutralPose.armHeight;
      const stableHorizontal = Math.abs(horizontalOffset) < .008 ? 0 : horizontalOffset;
      const stableVertical = Math.abs(verticalOffset) < .025 ? 0 : verticalOffset;
      // Movimiento suave y directo: torso a la derecha lleva el agua a la izquierda; brazos arriba la elevan.
      force.targetX = Math.max(-60, Math.min(60, -stableHorizontal * 360));
      force.targetY = Math.max(-70, Math.min(70, stableVertical * 520));
      const velocity = Math.min(45, (Math.abs(dx) + Math.abs(armDelta)) * 1100);
      if (velocity > 2) { lastInteraction = performance.now(); waterSound(velocity); }
      previousBody = { x: filteredPose.x, armHeight: filteredPose.armHeight };
    }
  } else if (bodyIsDetected) {
    bodyIsDetected = false; neutralPose = null; filteredPose = null; previousBody = null; force.targetX = 0; force.targetY = 0; cameraIndicator.textContent = "CÁMARA · BUSCANDO CUERPO";
  }
}

function detectBody() {
  if (!bodyDetector || video.readyState < 2) return requestAnimationFrame(detectBody);
  if (!poseBusy) {
    poseBusy = true;
    bodyDetector.send({ image: video }).catch(() => { cameraIndicator.textContent = "CÁMARA · ERROR DE DETECCIÓN"; }).finally(() => { poseBusy = false; });
  }
  requestAnimationFrame(detectBody);
}

window.addEventListener("pointerdown", startCamera);
window.addEventListener("keydown", (event) => { activateAudio(); const push = 32; if (event.key === "ArrowUp") force.targetY -= push; if (event.key === "ArrowDown") force.targetY += push; if (event.key === "ArrowLeft") force.targetX += push; if (event.key === "ArrowRight") force.targetX -= push; lastInteraction = performance.now(); waterSound(30); });
