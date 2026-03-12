/* ========================================
   AI Traffic Management – Simulation Engine
   Computer Vision Vehicle Detection System
   ======================================== */

// ── Configuration ──
const CONFIG = {
    canvas: { width: 960, height: 540 },
    lanes: [
        { id: 1, name: 'North Bound', y: 80, height: 100, direction: 'right', color: 'rgba(0,255,242,0.6)', speed: 1.2 },
        { id: 2, name: 'East Bound', y: 190, height: 100, direction: 'left', color: 'rgba(0,255,136,0.6)', speed: 1.0 },
        { id: 3, name: 'South Bound', y: 310, height: 100, direction: 'right', color: 'rgba(255,204,0,0.6)', speed: 0.9 },
        { id: 4, name: 'West Bound', y: 420, height: 100, direction: 'left', color: 'rgba(136,85,255,0.6)', speed: 1.1 },
    ],
    vehicleTypes: {
        car: { icon: '🚗', w: 55, h: 30, prob: 0.50, color: '#00fff2', label: 'CAR' },
        bus: { icon: '🚌', w: 80, h: 35, prob: 0.15, color: '#ffcc00', label: 'BUS' },
        truck: { icon: '🚛', w: 72, h: 34, prob: 0.20, color: '#ff8800', label: 'TRUCK' },
        bike: { icon: '🏍️', w: 35, h: 22, prob: 0.15, color: '#00ff88', label: 'BIKE' },
    },
    scenarios: {
        normal: { spawnRate: 0.025, maxVehicles: 35, description: 'Normal city traffic flow' },
        rush_hour: { spawnRate: 0.055, maxVehicles: 60, description: 'Peak hour congestion' },
        emergency: { spawnRate: 0.01, maxVehicles: 15, description: 'Emergency vehicle priority' },
    },
    signal: {
        greenMin: 15,
        greenMax: 60,
        yellowDuration: 4,
        redMin: 10,
        redMax: 45,
        adaptiveWeight: 0.7,
    },
    detection: {
        confidence: { min: 0.72, max: 0.99 },
        jitter: 2,
    }
};

// ── State ──
const state = {
    isRunning: false,
    vehicles: [],
    vehicleIdCounter: 0,
    counts: { car: 0, bus: 0, truck: 0, bike: 0 },
    laneCounts: { 1: 0, 2: 0, 3: 0, 4: 0 },
    totalDetected: 0,
    fps: 0,
    frameCount: 0,
    lastFpsTime: 0,
    scenario: 'normal',
    signal: {
        state: 'green',     // 'green', 'yellow', 'red'
        timer: 30,
        totalDuration: 30,
        reason: 'Initializing adaptive signal control...',
        lastChange: Date.now(),
    },
    logs: [],
    density: { overall: 0, lane1: 0, lane2: 0, lane3: 0, lane4: 0 },
    animationId: null,
    lastTime: 0,
};

// ── Canvas Setup ──
let canvas, ctx;

function initCanvas() {
    canvas = document.getElementById('trafficCanvas');
    ctx = canvas.getContext('2d');
    canvas.width = CONFIG.canvas.width;
    canvas.height = CONFIG.canvas.height;
}

// ── Vehicle Class ──
class Vehicle {
    constructor(lane) {
        this.id = ++state.vehicleIdCounter;
        this.lane = lane;
        this.type = this.pickType();
        const spec = CONFIG.vehicleTypes[this.type];
        this.w = spec.w + (Math.random() * 10 - 5);
        this.h = spec.h + (Math.random() * 6 - 3);
        this.color = spec.color;
        this.label = spec.label;

        // Position
        const laneConfig = CONFIG.lanes[lane - 1];
        this.y = laneConfig.y + Math.random() * (laneConfig.height - this.h - 10) + 5;
        this.direction = laneConfig.direction;
        this.x = this.direction === 'right' ? -this.w - Math.random() * 100 : CONFIG.canvas.width + Math.random() * 100;

        // Speed with some variation
        const scenarioSpeed = state.scenario === 'rush_hour' ? 0.6 : state.scenario === 'emergency' ? 1.5 : 1;
        this.speed = (laneConfig.speed + Math.random() * 0.6 - 0.3) * scenarioSpeed;
        if (this.direction === 'left') this.speed = -this.speed;

        // Detection
        this.confidence = CONFIG.detection.confidence.min + Math.random() * (CONFIG.detection.confidence.max - CONFIG.detection.confidence.min);
        this.detected = false;
        this.detectionDelay = Math.random() * 30 + 10; // frames before detection
        this.frameAge = 0;

        // Bounding box jitter for realism
        this.jitterX = 0;
        this.jitterY = 0;

        // Trail effect
        this.trail = [];
    }

    pickType() {
        const r = Math.random();
        let cumulative = 0;
        for (const [type, spec] of Object.entries(CONFIG.vehicleTypes)) {
            cumulative += spec.prob;
            if (r <= cumulative) return type;
        }
        return 'car';
    }

    update() {
        // Signal affects movement
        const signalState = state.signal.state;
        let speedMod = 1;
        if (signalState === 'red') {
            // Vehicles slow down near center
            const center = CONFIG.canvas.width / 2;
            const dist = Math.abs(this.x + this.w / 2 - center);
            if (dist < 200) {
                speedMod = Math.max(0.1, dist / 200);
            }
        } else if (signalState === 'yellow') {
            speedMod = 0.7;
        }

        this.x += this.speed * speedMod;
        this.frameAge++;

        // Detection trigger
        if (!this.detected && this.frameAge > this.detectionDelay) {
            const inView = this.x > -10 && this.x < CONFIG.canvas.width + 10;
            if (inView) {
                this.detected = true;
                state.counts[this.type]++;
                state.laneCounts[this.lane]++;
                state.totalDetected++;
            }
        }

        // Bounding box jitter
        this.jitterX = (Math.random() - 0.5) * CONFIG.detection.jitter;
        this.jitterY = (Math.random() - 0.5) * CONFIG.detection.jitter;

        // Confidence fluctuation
        this.confidence = Math.min(0.99, Math.max(0.65, this.confidence + (Math.random() - 0.5) * 0.02));

        // Trail
        if (this.detected && this.frameAge % 3 === 0) {
            this.trail.push({ x: this.x + this.w / 2, y: this.y + this.h / 2, alpha: 0.5 });
            if (this.trail.length > 8) this.trail.shift();
        }
        this.trail.forEach(t => t.alpha *= 0.88);
    }

    isOffScreen() {
        return (this.direction === 'right' && this.x > CONFIG.canvas.width + 50) ||
            (this.direction === 'left' && this.x < -this.w - 50);
    }

    draw(ctx) {
        // Draw trail
        this.trail.forEach(t => {
            ctx.beginPath();
            ctx.arc(t.x, t.y, 3, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(0,255,242,${t.alpha * 0.3})`;
            ctx.fill();
        });

        if (!this.detected) return;

        const bx = this.x + this.jitterX;
        const by = this.y + this.jitterY;

        // Glow effect
        ctx.shadowColor = this.color;
        ctx.shadowBlur = 8;

        // Bounding box
        ctx.strokeStyle = this.color;
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        ctx.strokeRect(bx, by, this.w, this.h);
        ctx.shadowBlur = 0;

        // Corner brackets
        const corner = 8;
        ctx.lineWidth = 3;
        // Top-left
        ctx.beginPath();
        ctx.moveTo(bx, by + corner); ctx.lineTo(bx, by); ctx.lineTo(bx + corner, by);
        ctx.stroke();
        // Top-right
        ctx.beginPath();
        ctx.moveTo(bx + this.w - corner, by); ctx.lineTo(bx + this.w, by); ctx.lineTo(bx + this.w, by + corner);
        ctx.stroke();
        // Bottom-left
        ctx.beginPath();
        ctx.moveTo(bx, by + this.h - corner); ctx.lineTo(bx, by + this.h); ctx.lineTo(bx + corner, by + this.h);
        ctx.stroke();
        // Bottom-right
        ctx.beginPath();
        ctx.moveTo(bx + this.w - corner, by + this.h); ctx.lineTo(bx + this.w, by + this.h); ctx.lineTo(bx + this.w, by + this.h - corner);
        ctx.stroke();

        // Label background
        const labelText = `${this.label} ${(this.confidence * 100).toFixed(0)}%`;
        ctx.font = '600 11px "Share Tech Mono", monospace';
        const textW = ctx.measureText(labelText).width + 10;
        const labelY = by - 18;

        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(bx, labelY, textW, 16);
        ctx.fillStyle = this.color;
        ctx.fillRect(bx, labelY, 3, 16);

        // Label text
        ctx.fillStyle = '#fff';
        ctx.fillText(labelText, bx + 8, labelY + 12);

        // ID tag
        ctx.font = '500 9px "Share Tech Mono", monospace';
        ctx.fillStyle = 'rgba(255,255,255,0.4)';
        ctx.fillText(`#${this.id}`, bx + this.w - 30, by + this.h + 12);

        ctx.lineWidth = 1;
    }
}

// ── Scene Drawing ──
function drawScene() {
    // Background
    const grad = ctx.createLinearGradient(0, 0, 0, CONFIG.canvas.height);
    grad.addColorStop(0, '#0c1020');
    grad.addColorStop(0.5, '#0e1428');
    grad.addColorStop(1, '#0a0e1a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, CONFIG.canvas.width, CONFIG.canvas.height);

    // Road surface per lane
    CONFIG.lanes.forEach((lane, i) => {
        // Road background
        ctx.fillStyle = `rgba(30, 35, 50, ${0.6 + i * 0.05})`;
        ctx.fillRect(0, lane.y - 5, CONFIG.canvas.width, lane.height + 10);

        // Lane markings
        ctx.setLineDash([30, 20]);
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, lane.y + lane.height / 2);
        ctx.lineTo(CONFIG.canvas.width, lane.y + lane.height / 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Lane edges
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, lane.y - 5);
        ctx.lineTo(CONFIG.canvas.width, lane.y - 5);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, lane.y + lane.height + 5);
        ctx.lineTo(CONFIG.canvas.width, lane.y + lane.height + 5);
        ctx.stroke();

        // Lane label
        ctx.font = '600 10px "Share Tech Mono", monospace';
        ctx.fillStyle = lane.color;
        ctx.fillText(`LANE ${lane.id}  ▸  ${lane.name.toUpperCase()}`, 12, lane.y + 14);

        // Direction arrow
        const arrowX = lane.direction === 'right' ? CONFIG.canvas.width - 60 : 60;
        ctx.font = '16px sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillText(lane.direction === 'right' ? '→' : '←', arrowX, lane.y + lane.height / 2 + 5);
    });

    // Grid overlay
    ctx.strokeStyle = 'rgba(0,255,242,0.02)';
    ctx.lineWidth = 1;
    for (let x = 0; x < CONFIG.canvas.width; x += 60) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, CONFIG.canvas.height);
        ctx.stroke();
    }
    for (let y = 0; y < CONFIG.canvas.height; y += 60) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(CONFIG.canvas.width, y);
        ctx.stroke();
    }
}

// ── Vehicle (simulation rectangle) Drawing ──
function drawVehicleBody(vehicle) {
    const { x, y, w, h, type } = vehicle;

    // Vehicle body colors per type
    const bodyColors = {
        car: ['#1a3a4a', '#2a5a6a', '#1a4a5a'],
        bus: ['#4a3a1a', '#6a5a2a', '#5a4a1a'],
        truck: ['#3a2a1a', '#5a4a2a', '#4a3a1a'],
        bike: ['#1a3a2a', '#2a5a4a', '#1a4a3a'],
    };

    const colors = bodyColors[type] || bodyColors.car;

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(x + 3, y + 3, w, h);

    // Body
    const bodyGrad = ctx.createLinearGradient(x, y, x, y + h);
    bodyGrad.addColorStop(0, colors[1]);
    bodyGrad.addColorStop(0.5, colors[0]);
    bodyGrad.addColorStop(1, colors[2]);
    ctx.fillStyle = bodyGrad;

    if (type === 'bike') {
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
    } else {
        // Rounded rectangle
        const r = 4;
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
        ctx.fill();

        // Windshield
        if (type === 'car' || type === 'bus') {
            ctx.fillStyle = 'rgba(100, 180, 255, 0.25)';
            const ww = type === 'bus' ? w * 0.15 : w * 0.25;
            const facing = vehicle.direction === 'right';
            const wx = facing ? x + w - ww - 4 : x + 4;
            ctx.fillRect(wx, y + 4, ww, h - 8);
        }

        // Headlights
        ctx.fillStyle = 'rgba(255, 255, 200, 0.7)';
        const facing = vehicle.direction === 'right';
        if (facing) {
            ctx.fillRect(x + w - 3, y + 5, 3, 5);
            ctx.fillRect(x + w - 3, y + h - 10, 3, 5);
        } else {
            ctx.fillRect(x, y + 5, 3, 5);
            ctx.fillRect(x, y + h - 10, 3, 5);
        }
    }
}

// ── Spawn Vehicles ──
function spawnVehicle() {
    const scenarioConfig = CONFIG.scenarios[state.scenario];
    if (state.vehicles.length >= scenarioConfig.maxVehicles) return;
    if (Math.random() > scenarioConfig.spawnRate) return;

    const laneIndex = Math.floor(Math.random() * CONFIG.lanes.length);
    const lane = CONFIG.lanes[laneIndex];
    const vehicle = new Vehicle(lane.id);
    state.vehicles.push(vehicle);
}

// ── Signal Management ──
function updateSignal(dt) {
    state.signal.timer -= dt;

    if (state.signal.timer <= 0) {
        const prevState = state.signal.state;

        if (prevState === 'green') {
            state.signal.state = 'yellow';
            state.signal.timer = CONFIG.signal.yellowDuration;
            state.signal.totalDuration = CONFIG.signal.yellowDuration;
            state.signal.reason = 'Transitioning to stop phase';
            addLog('🟡', `Signal → <span class="warning">YELLOW</span> (caution phase)`);
        } else if (prevState === 'yellow') {
            state.signal.state = 'red';
            // Adaptive red duration based on density
            const density = state.density.overall;
            const adaptiveDuration = CONFIG.signal.redMin + (CONFIG.signal.redMax - CONFIG.signal.redMin) * (1 - density / 100);
            state.signal.timer = Math.round(adaptiveDuration);
            state.signal.totalDuration = state.signal.timer;
            state.signal.reason = `AI-adjusted: density ${density.toFixed(0)}% → red ${state.signal.timer}s`;
            addLog('🔴', `Signal → <span class="alert">RED</span> for ${state.signal.timer}s (adaptive)`);
        } else {
            state.signal.state = 'green';
            // Adaptive green duration based on congestion
            const congestion = state.density.overall;
            const greenDuration = CONFIG.signal.greenMin + (CONFIG.signal.greenMax - CONFIG.signal.greenMin) * (congestion / 100);
            state.signal.timer = Math.round(greenDuration);
            state.signal.totalDuration = state.signal.timer;
            state.signal.reason = `AI-adjusted: congestion ${congestion.toFixed(0)}% → green ${state.signal.timer}s`;
            addLog('🟢', `Signal → <span class="success">GREEN</span> for ${state.signal.timer}s (adaptive)`);
        }

        state.signal.lastChange = Date.now();
    }
}

// ── Density Calculation ──
function updateDensity() {
    const maxPerLane = CONFIG.scenarios[state.scenario].maxVehicles / 4;

    CONFIG.lanes.forEach((lane, i) => {
        const vehiclesInLane = state.vehicles.filter(v => v.lane === lane.id && v.detected).length;
        const density = Math.min(100, (vehiclesInLane / maxPerLane) * 100);
        state.density[`lane${lane.id}`] = density;
    });

    // Overall density
    const totalActive = state.vehicles.filter(v => v.detected).length;
    const maxTotal = CONFIG.scenarios[state.scenario].maxVehicles;
    state.density.overall = Math.min(100, (totalActive / maxTotal) * 100);
}

// ── Log System ──
function addLog(icon, message) {
    const now = new Date();
    const time = now.toLocaleTimeString('en-US', { hour12: false });
    state.logs.unshift({ icon, message, time });
    if (state.logs.length > 50) state.logs.pop();
}

// ── Update UI ──
function updateUI() {
    // Vehicle counts
    document.getElementById('countCar').textContent = state.counts.car;
    document.getElementById('countBus').textContent = state.counts.bus;
    document.getElementById('countTruck').textContent = state.counts.truck;
    document.getElementById('countBike').textContent = state.counts.bike;

    // Total
    document.getElementById('totalDetected').textContent = state.totalDetected;

    // Active vehicles on screen
    const activeCount = state.vehicles.filter(v => v.detected).length;
    document.getElementById('activeVehicles').textContent = activeCount;

    // FPS
    document.getElementById('fpsValue').textContent = state.fps;

    // Signal
    const signalState = state.signal.state;

    ['red', 'yellow', 'green'].forEach(color => {
        const el = document.getElementById(`light-${color}`);
        el.className = `light ${signalState === color ? `${color}-on` : ''}`;
    });

    const signalStateEl = document.getElementById('signalState');
    signalStateEl.textContent = signalState.toUpperCase();
    signalStateEl.className = `signal-state state-${signalState}`;

    document.getElementById('signalTimer').innerHTML = `${Math.ceil(state.signal.timer)}<span>s</span>`;
    document.getElementById('signalReason').textContent = state.signal.reason;

    // Timer bar
    const progress = (state.signal.timer / state.signal.totalDuration) * 100;
    const timerBar = document.getElementById('timerBarFill');
    timerBar.style.width = `${progress}%`;
    timerBar.className = `timer-bar-fill fill-${signalState}`;

    // Lane counts & bars
    CONFIG.lanes.forEach((lane, i) => {
        const vehiclesInLane = state.vehicles.filter(v => v.lane === lane.id && v.detected).length;
        document.getElementById(`laneCount${lane.id}`).textContent = vehiclesInLane;

        const maxPerLane = CONFIG.scenarios[state.scenario].maxVehicles / 4;
        const pct = Math.min(100, (vehiclesInLane / maxPerLane) * 100);
        document.getElementById(`laneBar${lane.id}`).style.width = `${pct}%`;
    });

    // Density
    updateDensityUI();

    // Logs
    updateLogUI();

    // Datetime
    updateDateTime();

    // Scenario
    document.getElementById('scenarioDesc').textContent = CONFIG.scenarios[state.scenario].description;
}

function updateDensityUI() {
    const densityCards = [
        { id: 'densityOverall', value: state.density.overall, label: 'Overall' },
        { id: 'densityLane1', value: state.density.lane1, label: 'Lane 1' },
        { id: 'densityLane2', value: state.density.lane2, label: 'Lane 2' },
        { id: 'densityLane3', value: state.density.lane3, label: 'Lane 3' },
    ];

    densityCards.forEach(d => {
        const el = document.getElementById(d.id);
        if (!el) return;

        const valueEl = el.querySelector('.density-value');
        const barEl = el.querySelector('.density-bar-fill');
        const levelEl = el.querySelector('.density-level');

        if (valueEl) valueEl.textContent = `${d.value.toFixed(0)}%`;
        if (barEl) {
            barEl.style.width = `${d.value}%`;
            let barColor;
            if (d.value < 30) barColor = '#00ff88';
            else if (d.value < 60) barColor = '#ffcc00';
            else if (d.value < 80) barColor = '#ff8800';
            else barColor = '#ff3366';
            barEl.style.background = barColor;
        }

        if (levelEl) {
            let level, cls;
            if (d.value < 30) { level = 'LOW'; cls = 'level-low'; }
            else if (d.value < 60) { level = 'MODERATE'; cls = 'level-moderate'; }
            else if (d.value < 80) { level = 'HIGH'; cls = 'level-high'; }
            else { level = 'CRITICAL'; cls = 'level-critical'; }
            levelEl.textContent = level;
            levelEl.className = `density-level ${cls}`;
        }
    });
}

function updateLogUI() {
    const container = document.getElementById('logContainer');
    if (!container) return;

    container.innerHTML = state.logs.slice(0, 20).map(log => `
    <div class="log-entry">
      <span class="log-time">${log.time}</span>
      <span class="log-icon">${log.icon}</span>
      <span class="log-msg">${log.message}</span>
    </div>
  `).join('');
}

function updateDateTime() {
    const now = new Date();
    const dateEl = document.getElementById('headerDate');
    const timeEl = document.getElementById('headerTime');
    if (dateEl) dateEl.textContent = now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
    if (timeEl) timeEl.textContent = now.toLocaleTimeString('en-US', { hour12: false });
}

// ── Main Loop ──
function gameLoop(timestamp) {
    if (!state.isRunning) return;

    // Delta time in seconds
    const dt = state.lastTime > 0 ? Math.min((timestamp - state.lastTime) / 1000, 0.1) : 1 / 60;
    state.lastTime = timestamp;

    // FPS calculation
    state.frameCount++;
    if (timestamp - state.lastFpsTime > 1000) {
        state.fps = state.frameCount;
        state.frameCount = 0;
        state.lastFpsTime = timestamp;
    }

    // Spawn
    for (let i = 0; i < 3; i++) spawnVehicle();

    // Update vehicles
    state.vehicles.forEach(v => v.update());

    // Remove off-screen vehicles
    state.vehicles = state.vehicles.filter(v => !v.isOffScreen());

    // Update signal
    updateSignal(dt);

    // Update density
    updateDensity();

    // Periodic log events
    if (Math.random() < 0.003) {
        const events = [
            () => addLog('🔍', `CV model processed frame <span class="highlight">#${state.frameCount + Math.floor(Math.random() * 1000)}</span>`),
            () => addLog('📊', `Traffic density updated: <span class="highlight">${state.density.overall.toFixed(1)}%</span>`),
            () => addLog('🧠', `Neural network inference: <span class="highlight">${(Math.random() * 5 + 12).toFixed(1)}ms</span>`),
            () => addLog('📡', `Sensor data synced across <span class="highlight">${Math.floor(Math.random() * 4 + 2)}</span> intersections`),
            () => addLog('⚡', `Adaptive algorithm optimizing <span class="success">signal timing</span>`),
            () => addLog('🎯', `Detection accuracy: <span class="highlight">${(Math.random() * 3 + 96).toFixed(1)}%</span>`),
        ];
        events[Math.floor(Math.random() * events.length)]();
    }

    // Draw
    drawScene();
    state.vehicles.forEach(v => {
        drawVehicleBody(v);
        v.draw(ctx);
    });
    drawHUD();

    // Update UI (throttled to every 4 frames)
    if (state.frameCount % 4 === 0) updateUI();

    state.animationId = requestAnimationFrame(gameLoop);
}

// ── HUD Overlay ──
function drawHUD() {
    // Top-right info
    ctx.font = '600 11px "Share Tech Mono", monospace';
    ctx.fillStyle = 'rgba(0,255,242,0.7)';
    ctx.fillText(`VEHICLES: ${state.vehicles.filter(v => v.detected).length}`, CONFIG.canvas.width - 140, 20);
    ctx.fillText(`FPS: ${state.fps}`, CONFIG.canvas.width - 140, 35);

    // Model info
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillText('YOLOv8-Traffic v2.1', CONFIG.canvas.width - 160, CONFIG.canvas.height - 15);
    ctx.fillText(`Inference: ${(Math.random() * 5 + 12).toFixed(1)}ms`, CONFIG.canvas.width - 160, CONFIG.canvas.height - 30);

    // Crosshair center
    const cx = CONFIG.canvas.width / 2;
    const cy = CONFIG.canvas.height / 2;
    ctx.strokeStyle = 'rgba(0,255,242,0.08)';
    ctx.lineWidth = 1;
    ctx.setLineDash([10, 5]);
    ctx.beginPath();
    ctx.moveTo(cx - 40, cy); ctx.lineTo(cx + 40, cy);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy - 40); ctx.lineTo(cx, cy + 40);
    ctx.stroke();
    ctx.setLineDash([]);
}

// ── Controls ──
function startSimulation() {
    if (state.isRunning) return;
    state.isRunning = true;
    state.lastTime = 0;
    state.lastFpsTime = 0;
    state.frameCount = 0;

    document.getElementById('btnStart').style.display = 'none';
    document.getElementById('btnStop').style.display = 'flex';

    addLog('🚀', `Simulation <span class="success">STARTED</span> — scenario: ${state.scenario}`);
    addLog('🧠', 'AI detection model <span class="highlight">YOLOv8-Traffic</span> loaded');
    addLog('📡', 'Connected to adaptive signal controller');

    state.animationId = requestAnimationFrame(gameLoop);
}

function stopSimulation() {
    state.isRunning = false;
    if (state.animationId) cancelAnimationFrame(state.animationId);

    document.getElementById('btnStart').style.display = 'flex';
    document.getElementById('btnStop').style.display = 'none';

    addLog('⏹️', `Simulation <span class="alert">STOPPED</span>`);
    updateUI();
}

function resetSimulation() {
    stopSimulation();
    state.vehicles = [];
    state.vehicleIdCounter = 0;
    state.counts = { car: 0, bus: 0, truck: 0, bike: 0 };
    state.laneCounts = { 1: 0, 2: 0, 3: 0, 4: 0 };
    state.totalDetected = 0;
    state.fps = 0;
    state.signal = {
        state: 'green',
        timer: 30,
        totalDuration: 30,
        reason: 'System reset — awaiting traffic data...',
        lastChange: Date.now(),
    };
    state.density = { overall: 0, lane1: 0, lane2: 0, lane3: 0, lane4: 0 };
    state.logs = [];

    addLog('🔄', 'System <span class="highlight">RESET</span> — all counters cleared');

    drawScene();
    drawHUD();
    updateUI();
}

function setScenario(scenario) {
    state.scenario = scenario;
    document.querySelectorAll('.scenario-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.scenario === scenario);
    });
    addLog('🔀', `Scenario changed to <span class="highlight">${scenario.toUpperCase()}</span>`);

    // Adjust signal for the scenario
    if (scenario === 'emergency') {
        state.signal.state = 'green';
        state.signal.timer = 60;
        state.signal.totalDuration = 60;
        state.signal.reason = 'Emergency mode — extended green signal';
        addLog('🚨', '<span class="alert">EMERGENCY MODE</span> — all signals prioritized');
    }
}

// ── Init ──
function init() {
    initCanvas();
    drawScene();
    drawHUD();
    updateUI();

    // Button handlers
    document.getElementById('btnStart').addEventListener('click', startSimulation);
    document.getElementById('btnStop').addEventListener('click', stopSimulation);
    document.getElementById('btnReset').addEventListener('click', resetSimulation);

    // Scenario buttons
    document.querySelectorAll('.scenario-btn').forEach(btn => {
        btn.addEventListener('click', () => setScenario(btn.dataset.scenario));
    });

    // Initial log
    addLog('🏙️', 'Smart Traffic Management System <span class="success">initialized</span>');
    addLog('🤖', 'AI model: <span class="highlight">YOLOv8-Traffic v2.1</span>');
    addLog('⚙️', 'Adaptive signal controller: <span class="success">online</span>');
    updateLogUI();

    // Auto-start
    setTimeout(() => startSimulation(), 800);
}

document.addEventListener('DOMContentLoaded', init);
