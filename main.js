const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// UI 元素
const scoreEl = document.getElementById('score');
const speedEl = document.getElementById('speed-display');
const startScreen = document.getElementById('start-screen');
const waitingScreen = document.getElementById('waiting-screen');
const gameOverScreen = document.getElementById('game-over-screen');
const finalScoreEl = document.getElementById('final-score');
const restartBtn = document.getElementById('restart-btn');
const startBtn = document.getElementById('start-btn');
const multiplayerBtn = document.getElementById('multiplayer-btn');
const opponentScoreEl = document.getElementById('opponent-score');
const opponentScoreContainer = document.getElementById('opponent-score-container');
const rankContainer = document.getElementById('rank-container');
const rankDisplay = document.getElementById('rank-display');
const btnLeft = document.getElementById('btn-left');
const btnRight = document.getElementById('btn-right');

// 伪随机数生成器 (LCG)
class LCG {
    constructor(seed) {
        this.seed = seed;
    }
    next() {
        this.seed = (this.seed * 9301 + 49297) % 233280;
        return this.seed / 233280;
    }
}

let randomGenerator = new LCG(Date.now());

// 网络管理器
const NetworkManager = {
    ws: null,
    isConnected: false,
    playerId: null,
    opponentId: null,
    opponentState: null, // { x, y, lane, speed, score, isAlive }
    
    connect() {
        this.ws = new WebSocket('ws://' + window.location.hostname + ':3001');
        
        this.ws.onopen = () => {
            console.log('Connected to server');
            this.isConnected = true;
        };
        
        this.ws.onmessage = (event) => {
            const msg = JSON.parse(event.data);
            this.handleMessage(msg);
        };
        
        this.ws.onclose = () => {
            console.log('Disconnected from server');
            this.isConnected = false;
            if (state.isMultiplayer && state.status === 'PLAYING') {
                alert('连接断开');
                location.reload();
            }
        };
    },
    
    joinGame() {
        if (!this.isConnected) this.connect();
        // 等待连接建立
        const checkConnection = setInterval(() => {
            if (this.ws.readyState === WebSocket.OPEN) {
                clearInterval(checkConnection);
                this.ws.send(JSON.stringify({ type: 'join_game' }));
                startScreen.style.display = 'none';
                waitingScreen.style.display = 'flex';
            }
        }, 100);
    },
    
    sendUpdate(data) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'player_update',
                data: data
            }));
        }
    },
    
    sendGameOver(score) {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({
                type: 'game_over',
                score: score
            }));
        }
    },
    
    handleMessage(msg) {
        switch(msg.type) {
            case 'connected':
                this.playerId = msg.id;
                break;
            case 'game_start':
                waitingScreen.style.display = 'none';
                this.opponentId = msg.opponentId;
                // 使用服务器下发的种子
                randomGenerator = new LCG(msg.seed);
                startGame(true); // 开始多人游戏
                break;
            case 'opponent_update':
                this.opponentState = msg.data;
                // 如果是第一次收到，直接设置插值初始位置
                if (this.interpolatedState.x === 0 && this.opponentState.lane !== undefined) {
                     const targetX = this.opponentState.lane * state.laneWidth + (state.laneWidth - player.width) / 2;
                     this.interpolatedState.x = targetX;
                     this.interpolatedState.y = player.y; // 初始Y假设并排
                     this.interpolatedState.angle = 0;
                }
                break;
            case 'opponent_game_over':
                if (state.status === 'PLAYING') {
                    // 对手挂了，我赢了？或者只是显示
                    // 这里我们简单处理：只显示分数
                    // 也可以弹个提示 "对手已撞毁! 最终得分: " + msg.score
                }
                break;
            case 'opponent_disconnected':
                if (state.status === 'PLAYING') {
                    alert('对手断开连接');
                    state.status = 'GAMEOVER';
                    gameOverScreen.style.display = 'flex';
                }
                break;
        }
    }
};

// 初始化连接
NetworkManager.connect();


// 音效管理器
const SoundManager = {
    ctx: null,
    engineOsc: null,
    
    init() {
        if (!this.ctx) {
            this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        }
    },
    
    playTone(freq, type, duration, vol = 0.1) {
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
        gain.gain.setValueAtTime(vol, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + duration);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + duration);
    },
    
    playCoin() {
        this.playTone(800, 'sine', 0.1, 0.1);
        setTimeout(() => this.playTone(1200, 'sine', 0.2, 0.1), 100);
    },

    playShield() {
        this.playTone(300, 'square', 0.1, 0.1);
        setTimeout(() => this.playTone(600, 'square', 0.3, 0.1), 100);
    },

    playShieldBreak() {
         this.playTone(200, 'sawtooth', 0.3, 0.2);
    },
    
    playCrash() {
        if (!this.ctx) return;
        const bufferSize = this.ctx.sampleRate * 0.5; // 0.5 sec noise
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = Math.random() * 2 - 1;
        }
        
        const noise = this.ctx.createBufferSource();
        noise.buffer = buffer;
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.2, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + 0.5);
        noise.connect(gain);
        gain.connect(this.ctx.destination);
        noise.start();
    },
    
    startEngine() {
        if (!this.ctx) this.init();
        if (this.engineOsc) return;
        
        this.engineOsc = this.ctx.createOscillator();
        this.engineGain = this.ctx.createGain();
        
        this.engineOsc.type = 'sawtooth';
        this.engineOsc.frequency.value = 50;
        this.engineGain.gain.value = 0.02;
        
        this.engineOsc.connect(this.engineGain);
        this.engineGain.connect(this.ctx.destination);
        this.engineOsc.start();
    },
    
    updateEngine(speed) {
        if (!this.engineOsc) return;
        // 速度越快，频率越高
        const freq = 50 + (speed / 10); 
        this.engineOsc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.1);
    },
    
    stopEngine() {
        if (this.engineOsc) {
            this.engineOsc.stop();
            this.engineOsc = null;
        }
    }
};

// 游戏配置
const CONFIG = {
    laneCount: 4, // 4车道
    laneColor: '#333333', // 深色沥青
    lineColor: 'rgba(255, 255, 255, 0.6)',
    grassColor: '#1e3c1e', // 深绿色草地
    kerbColor1: '#cc0000', // 路肩红
    kerbColor2: '#eeeeee', // 路肩白
    playerColor: '#ff3333',
    obstacleColors: ['#3498db', '#f1c40f', '#8e44ad', '#e67e22', '#2ecc71'],
    baseSpeed: 300, // 像素/秒
    speedIncrease: 10, // 每秒增加的速度
    playerWidthRatio: 0.15, // 玩家宽度占车道宽度的比例
    playerLengthRatio: 0.26, // 玩家长度占车道宽度的比例
    laneMarkerSpeed: 1, // 虚线移动速度倍率
    lerpSpeed: 8 // 左右移动平滑度
};

// 游戏状态
let state = {
    status: 'START', // START, PLAYING, GAMEOVER
    score: 0,
    highScore: parseInt(localStorage.getItem('racing_high_score') || '0'),
    speed: CONFIG.baseSpeed,
    laneWidth: 0,
    roadLeft: 0,
    roadRight: 0,
    offsetY: 0, // 用于绘制滚动的车道线
    lastTime: 0,
    timeOfDay: 0, // 0~1 循环，模拟日夜
};

// 玩家对象
let player = {
    lane: 1, // 当前目标车道 (0 ~ laneCount-1)
    x: 0,    // 实际 x 坐标 (用于插值)
    y: 0,
    width: 0,
    height: 0,
    tiltAngle: 0, // 左右倾斜角度
    hasShield: false // 是否有护盾
};

// 游戏实体数组
let obstacles = [];
let particles = [];
let coins = [];
let shields = []; // 护盾道具
let decorations = [];

// 粒子类
class Particle {
    constructor(x, y, color, speed, size, life) {
        this.x = x;
        this.y = y;
        this.color = color;
        this.vx = (Math.random() - 0.5) * speed;
        this.vy = (Math.random() - 0.5) * speed + speed; // 默认向下（或者相对运动向上）
        this.size = size;
        this.life = life;
        this.maxLife = life;
    }

    update(dt) {
        this.x += this.vx * dt;
        this.y += this.vy * dt;
        this.life -= dt;
        this.size *= 0.95; // 逐渐变小
    }

    draw(ctx) {
        ctx.globalAlpha = this.life / this.maxLife;
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1.0;
    }
}

// 初始化/调整大小
function resize() {
    const aspectRatio = 9 / 16;
    let width = window.innerWidth;
    let height = window.innerHeight;
    
    // 在大屏幕上限制最大宽度
    if (width / height > aspectRatio) {
        width = height * aspectRatio;
    }
    
    canvas.width = width;
    canvas.height = height;

    // 计算道路参数
    state.laneWidth = canvas.width / CONFIG.laneCount;
    state.roadLeft = 0;
    
    // 更新玩家尺寸
    player.width = state.laneWidth * 0.6;
    player.height = player.width * 1.5;
    player.y = canvas.height - player.height - 50;
    
    // 重新计算玩家位置 (瞬间归位)
    const laneCenter = state.laneWidth * player.lane + state.laneWidth / 2;
    player.x = laneCenter - player.width / 2;
}

window.addEventListener('resize', resize);
resize();

// 游戏控制
function startGame(isMultiplayer) {
    SoundManager.init();
    SoundManager.startEngine();

    if (isMultiplayer) {
        state.isMultiplayer = true;
        opponentScoreContainer.style.display = 'block';
        rankContainer.style.display = 'block';
    } else {
        state.isMultiplayer = false;
        opponentScoreContainer.style.display = 'none';
        rankContainer.style.display = 'none';
    }

    state.status = 'PLAYING';
    state.score = 0;
    state.speed = CONFIG.baseSpeed;
    state.offsetY = 0;
    state.timeOfDay = 0;
    scoreEl.innerText = '得分: 0';
    
    player.lane = 1;
    // 瞬间归位
    const laneCenter = state.laneWidth * player.lane + state.laneWidth / 2;
    player.x = laneCenter - player.width / 2;
    player.tiltAngle = 0;
    player.hasShield = false;
    
    obstacles = [];
    particles = [];
    coins = [];
    shields = [];
    
    // 初始化装饰物
    initDecorations();

    startScreen.style.display = 'none';
    gameOverScreen.style.display = 'none';
    
    state.lastTime = performance.now();
    requestAnimationFrame(gameLoop);
}

function gameOver() {
    state.status = 'GAMEOVER';
    SoundManager.stopEngine();
    SoundManager.playCrash();

    // 更新最高分
    if (state.score > state.highScore) {
        state.highScore = Math.floor(state.score);
        localStorage.setItem('racing_high_score', state.highScore);
    }

    finalScoreEl.innerText = '得分: ' + Math.floor(state.score) + '\n最高分: ' + state.highScore;
    gameOverScreen.style.display = 'flex';
    
    // 爆炸特效
    createExplosion(player.x + player.width/2, player.y + player.height/2, '#ff0000', 50);
}

function createExplosion(x, y, color, count) {
    for(let i=0; i<count; i++) {
        particles.push(new Particle(
            x, y, 
            ['#ff0000', '#ff9900', '#ffff00'][Math.floor(Math.random()*3)], 
            300, 
            Math.random() * 5 + 2, 
            1.0
        ));
    }
}

// 玩家控制
function moveLeft() {
    if (state.status !== 'PLAYING') return;
    if (player.lane > 0) {
        player.lane--;
        vibrate(10); // 短震动反馈
    } else {
        vibrate(5); // 边界反馈
    }
}

function moveRight() {
    if (state.status !== 'PLAYING') return;
    if (player.lane < CONFIG.laneCount - 1) {
        player.lane++;
        vibrate(10); // 短震动反馈
    } else {
        vibrate(5); // 边界反馈
    }
}

function vibrate(ms) {
    if (navigator.vibrate) {
        navigator.vibrate(ms);
    }
}

// 输入监听
document.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a') moveLeft();
    if (e.key === 'ArrowRight' || e.key === 'd') moveRight();
});

// --- 优化后的交互逻辑 (拖拽 + 虚拟按键) ---

// 1. 拖拽控制
let isDragging = false;
let lastLane = 1;
let dragStartX = 0;
// 防误触与冷却
let lastMoveTime = 0;
const MOVE_COOLDOWN = 120; // ms

function handlePointerDown(e) {
    if (state.status !== 'PLAYING') return;
    
    // 如果点击的是虚拟按键，不触发拖拽逻辑
    if (e.target.classList.contains('control-btn')) return;

    isDragging = true;
    dragStartX = e.clientX;
    lastLane = player.lane;
}

function handlePointerMove(e) {
    if (!isDragging || state.status !== 'PLAYING') return;
    
    e.preventDefault(); // 防止滚动
    
    const now = Date.now();
    if (now - lastMoveTime < MOVE_COOLDOWN) return;

    // 计算当前触摸点所在的理论车道
    // 简单的映射：将屏幕宽度分为 laneCount 份
    // 但为了体验更好，我们使用相对位移 + 滞回
    
    const currentX = e.clientX;
    const diffX = currentX - dragStartX;
    
    // 阈值：拖动超过车道宽度的 50% 触发换道
    const threshold = state.laneWidth * 0.5;
    
    if (Math.abs(diffX) > threshold) {
        if (diffX > 0) {
            moveRight();
        } else {
            moveLeft();
        }
        // 重置基准点，支持连续拖动
        dragStartX = currentX;
        lastMoveTime = now;
    }
}

function handlePointerUp(e) {
    isDragging = false;
}

// 绑定 Pointer 事件 (兼容鼠标和触摸)
canvas.addEventListener('pointerdown', handlePointerDown);
canvas.addEventListener('pointermove', handlePointerMove);
canvas.addEventListener('pointerup', handlePointerUp);
canvas.addEventListener('pointercancel', handlePointerUp);
canvas.addEventListener('pointerleave', handlePointerUp);

// 2. 虚拟按键控制 (支持长按连发)
let pressTimer = null;
let repeatTimer = null;

function handleBtnPress(direction) {
    if (direction === 'left') moveLeft();
    else moveRight();
    
    // 长按连发
    clearTimeout(pressTimer);
    clearInterval(repeatTimer);
    
    pressTimer = setTimeout(() => {
        repeatTimer = setInterval(() => {
            if (direction === 'left') moveLeft();
            else moveRight();
        }, 150);
    }, 300);
}

function handleBtnRelease() {
    clearTimeout(pressTimer);
    clearInterval(repeatTimer);
}

// 绑定虚拟按键事件
btnLeft.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    handleBtnPress('left');
    btnLeft.style.transform = 'scale(0.9)';
});
btnLeft.addEventListener('pointerup', (e) => {
    handleBtnRelease();
    btnLeft.style.transform = 'scale(1)';
});
btnLeft.addEventListener('pointerleave', handleBtnRelease);

btnRight.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    handleBtnPress('right');
    btnRight.style.transform = 'scale(0.9)';
});
btnRight.addEventListener('pointerup', (e) => {
    handleBtnRelease();
    btnRight.style.transform = 'scale(1)';
});
btnRight.addEventListener('pointerleave', handleBtnRelease);

// 移除旧的触摸监听 (如果存在)
// 之前是:
/*
let touchStartX = 0;
canvas.addEventListener('touchstart', ...);
canvas.addEventListener('touchend', ...);
*/
// 我们不需要它们了，因为 pointer 事件已经接管了。
// 为了避免冲突，我们确保没有旧代码残留。这里我们直接替换掉原来的代码块。

// 点击开始
startBtn.addEventListener('click', () => startGame(false));
multiplayerBtn.addEventListener('click', () => NetworkManager.joinGame());
restartBtn.addEventListener('click', () => {
    // 如果是多人模式重开，应该回到主菜单或者重新匹配
    // 这里简单处理：回到主菜单
    gameOverScreen.style.display = 'none';
    startScreen.style.display = 'flex';
    // 隐藏等待界面（如果还在显示）
    waitingScreen.style.display = 'none';
});

// 生成障碍物
function spawnObstacle() {
    const lane = Math.floor(randomGenerator.next() * CONFIG.laneCount);
    const width = state.laneWidth * 0.6;
    const height = width * 1.5;
    const x = lane * state.laneWidth + (state.laneWidth - width) / 2;
    const y = -height - 100; 
    const color = CONFIG.obstacleColors[Math.floor(randomGenerator.next() * CONFIG.obstacleColors.length)];
    
    obstacles.push({
        x, y, width, height, color, lane
    });
}

// 生成金币
function spawnCoin() {
    const lane = Math.floor(randomGenerator.next() * CONFIG.laneCount);
    const width = state.laneWidth * 0.3;
    const height = width;
    const x = lane * state.laneWidth + (state.laneWidth - width) / 2;
    const y = -height - 100;
    
    coins.push({
        x, y, width, height, collected: false
    });
}

// 生成护盾
function spawnShield() {
    const lane = Math.floor(randomGenerator.next() * CONFIG.laneCount);
    const width = state.laneWidth * 0.4;
    const height = width;
    const x = lane * state.laneWidth + (state.laneWidth - width) / 2;
    const y = -height - 100;
    
    shields.push({
        x, y, width, height
    });
}

// 初始化装饰物 (简单的树木)
function initDecorations() {
    decorations = [];
    // 左边
    for(let i=0; i<10; i++) {
        decorations.push({
            side: 'left',
            y: randomGenerator.next() * canvas.height,
            type: randomGenerator.next() > 0.5 ? 'tree' : 'bush'
        });
    }
    // 右边
    for(let i=0; i<10; i++) {
        decorations.push({
            side: 'right',
            y: randomGenerator.next() * canvas.height,
            type: randomGenerator.next() > 0.5 ? 'tree' : 'bush'
        });
    }
}

// 游戏主循环
function update(dt) {
    if (state.status !== 'PLAYING') return;
    
    const deltaTimeSec = dt / 1000;
    
    // 1. 增加速度
    state.speed += CONFIG.speedIncrease * deltaTimeSec;
    SoundManager.updateEngine(state.speed);
    
    // 2. 更新分数和速度
    state.score += state.speed * deltaTimeSec * 0.1;
    scoreEl.innerText = '得分: ' + Math.floor(state.score);
    speedEl.innerText = '速度: ' + Math.floor(state.speed / 10) + ' km/h';

    // 更新时间 (日夜交替) - 每 60秒 一循环
    state.timeOfDay += deltaTimeSec / 60;
    if (state.timeOfDay > 1) state.timeOfDay = 0;
    
    // 3. 玩家平滑移动 (Lerp)
    const targetX = (state.laneWidth * player.lane) + (state.laneWidth - player.width) / 2;
    const dx = targetX - player.x;
    player.x += dx * CONFIG.lerpSpeed * deltaTimeSec;
    
    // 计算倾斜角度 (根据当前移动速度)
    player.tiltAngle = (dx / state.laneWidth) * 0.5;

    // 4. 尾气粒子
    if (Math.random() < 0.3) {
        particles.push(new Particle(
            player.x + player.width/2 + (Math.random()-0.5)*10, 
            player.y + player.height, 
            'rgba(150,150,150,0.4)', 
            100, 
            Math.random()*3+2, 
            0.5
        ));
    }

    // 5. 滚动背景
    state.offsetY += state.speed * deltaTimeSec;
    if (state.offsetY > canvas.height) {
        state.offsetY = 0;
    }
    
    // 6. 生成逻辑
    if (Math.random() < 0.02) { 
        const lastObstacle = obstacles[obstacles.length - 1];
        if (!lastObstacle || lastObstacle.y > 150) { 
             spawnObstacle();
        }
    }
    
    // 生成金币 (概率低一些)
    if (Math.random() < 0.01) {
        spawnCoin();
    }

    // 生成护盾 (概率极低)
    if (Math.random() < 0.002 && !player.hasShield) {
        spawnShield();
    }
    
    // 7. 更新实体位置 & 碰撞检测
    
    // 障碍物
    for (let i = obstacles.length - 1; i >= 0; i--) {
        let obs = obstacles[i];
        obs.y += state.speed * deltaTimeSec;
        
        const hitPadding = 8;
        if (
            player.x + hitPadding < obs.x + obs.width - hitPadding &&
            player.x + player.width - hitPadding > obs.x + hitPadding &&
            player.y + hitPadding < obs.y + obs.height - hitPadding &&
            player.y + player.height - hitPadding > obs.y + hitPadding
        ) {
            if (player.hasShield) {
                // 护盾抵挡
                player.hasShield = false;
                SoundManager.playShieldBreak();
                createExplosion(obs.x + obs.width/2, obs.y + obs.height/2, '#00ffff', 20);
                obstacles.splice(i, 1); // 销毁障碍物
                continue;
            } else {
                gameOver();
            }
        }
        
        if (obs.y > canvas.height) {
            obstacles.splice(i, 1);
        }
    }
    
    // 金币
    for (let i = coins.length - 1; i >= 0; i--) {
        let coin = coins[i];
        coin.y += state.speed * deltaTimeSec;
        
        // 简单的矩形碰撞
        if (
            player.x < coin.x + coin.width &&
            player.x + player.width > coin.x &&
            player.y < coin.y + coin.height &&
            player.y + player.height > coin.y
        ) {
            // 吃到金币
            state.score += 500; 
            SoundManager.playCoin();
            createExplosion(coin.x + coin.width/2, coin.y + coin.height/2, '#ffff00', 10);
            coins.splice(i, 1);
            continue;
        }
        
        if (coin.y > canvas.height) {
            coins.splice(i, 1);
        }
    }

    // 护盾道具
    for (let i = shields.length - 1; i >= 0; i--) {
        let shield = shields[i];
        shield.y += state.speed * deltaTimeSec;
        
        if (
            player.x < shield.x + shield.width &&
            player.x + player.width > shield.x &&
            player.y < shield.y + shield.height &&
            player.y + player.height > shield.y
        ) {
            player.hasShield = true;
            SoundManager.playShield();
            createExplosion(shield.x + shield.width/2, shield.y + shield.height/2, '#00ffff', 15);
            shields.splice(i, 1);
            continue;
        }
        
        if (shield.y > canvas.height) {
            shields.splice(i, 1);
        }
    }
    
    // 粒子
    for (let i = particles.length - 1; i >= 0; i--) {
        let p = particles[i];
        p.update(deltaTimeSec);
        // 模拟相对运动：粒子向上跑
        p.y += state.speed * deltaTimeSec * 0.8; 
        
        if (p.life <= 0) {
            particles.splice(i, 1);
        }
    }
    
    // 装饰物
    decorations.forEach(d => {
        d.y += state.speed * deltaTimeSec;
        if (d.y > canvas.height) {
            d.y = -50;
            d.type = Math.random() > 0.5 ? 'tree' : 'bush';
        }
    });

    // 发送状态更新
    if (state.isMultiplayer && NetworkManager.isConnected) {
        NetworkManager.sendUpdate({
            x: player.x,
            y: player.y,
            angle: player.tiltAngle,
            score: Math.floor(state.score),
            isAlive: true,
            lane: player.lane
        });
        
        // 更新对手显示分数
        if (NetworkManager.opponentState) {
            opponentScoreEl.innerText = `OPP: ${NetworkManager.opponentState.score || 0}`;
            
            // 更新排名
            const myScore = Math.floor(state.score);
            const opScore = NetworkManager.opponentState.score || 0;
            if (myScore >= opScore) {
                rankDisplay.innerText = "1st";
                rankDisplay.style.color = "#ffd700"; // Gold
            } else {
                rankDisplay.innerText = "2nd";
                rankDisplay.style.color = "#c0c0c0"; // Silver
            }
        }
    }
}

function draw() {
    // 清空
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // --- 1. 绘制环境 (草地 & 道路) ---
    
    // 草地 (两边)
    ctx.fillStyle = CONFIG.grassColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    
    // 道路主体
    const roadX = 0;
    const roadWidth = canvas.width;
    ctx.fillStyle = CONFIG.laneColor;
    ctx.fillRect(roadX, 0, roadWidth, canvas.height);
    
    // 路肩 (红白相间，动态滚动)
    const kerbWidth = 15;
    const blockSize = 60;
    const totalBlocks = Math.ceil(canvas.height / blockSize) + 2;
    const offset = state.offsetY % (blockSize * 2);
    
    for (let i = -1; i < totalBlocks; i++) {
        const y = i * blockSize + offset - blockSize * 2;
        // 左侧路肩
        ctx.fillStyle = (i % 2 === 0) ? CONFIG.kerbColor1 : CONFIG.kerbColor2;
        ctx.fillRect(0, y, kerbWidth, blockSize);
        // 右侧路肩
        ctx.fillRect(canvas.width - kerbWidth, y, kerbWidth, blockSize);
    }
    
    // 车道线 (带光晕)
    ctx.strokeStyle = CONFIG.lineColor;
    ctx.lineWidth = 4;
    ctx.setLineDash([40, 50]);
    ctx.lineDashOffset = -state.offsetY; 
    ctx.shadowColor = 'rgba(255, 255, 255, 0.5)';
    ctx.shadowBlur = 5;
    
    for (let i = 1; i < CONFIG.laneCount; i++) {
        const x = i * state.laneWidth;
        ctx.beginPath();
        ctx.moveTo(x, -50);
        ctx.lineTo(x, canvas.height + 50);
        ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.setLineDash([]);
    
    // --- 2. 装饰物 (树木) ---
    // 简单透视：装饰物在两边
    decorations.forEach(d => {
        // 阴影
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.beginPath();
        const treeX = d.side === 'left' ? 25 : canvas.width - 25;
        ctx.arc(treeX + 5, d.y + 5, 22, 0, Math.PI*2);
        ctx.fill();
        
        // 树冠
        ctx.fillStyle = d.type === 'tree' ? '#27ae60' : '#2ecc71';
        ctx.beginPath();
        ctx.arc(treeX, d.y, 22, 0, Math.PI*2);
        ctx.fill();
        
        // 高光
        ctx.fillStyle = '#58d68d';
        ctx.beginPath();
        ctx.arc(treeX - 5, d.y - 5, 10, 0, Math.PI*2);
        ctx.fill();
    });

    // --- 3. 实体绘制 ---

    // 金币
    coins.forEach(c => {
        // 动画: 旋转缩放
        const time = Date.now() / 200;
        const scale = Math.abs(Math.sin(time));
        
        ctx.save();
        ctx.translate(c.x + c.width/2, c.y + c.height/2);
        
        // 光晕
        ctx.shadowColor = '#ffd700';
        ctx.shadowBlur = 15;
        
        // 外圈
        ctx.fillStyle = '#ffd700';
        ctx.beginPath();
        ctx.arc(0, 0, c.width/2, 0, Math.PI*2);
        ctx.fill();
        
        // 内圈 (闪烁)
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#ffec8b';
        ctx.scale(scale, 1);
        ctx.beginPath();
        ctx.arc(0, 0, c.width/3, 0, Math.PI*2);
        ctx.fill();
        
        ctx.restore();
    });

    // 护盾道具
    shields.forEach(s => {
        ctx.save();
        ctx.translate(s.x + s.width/2, s.y + s.height/2);
        
        // 脉冲效果
        const pulse = 1 + Math.sin(Date.now() / 150) * 0.1;
        ctx.scale(pulse, pulse);
        
        ctx.shadowColor = '#00ffff';
        ctx.shadowBlur = 20;
        ctx.fillStyle = 'rgba(0, 255, 255, 0.4)';
        ctx.beginPath();
        ctx.arc(0, 0, s.width/2, 0, Math.PI*2);
        ctx.fill();
        
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3;
        ctx.stroke();
        
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 20px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('S', 0, 0);
        
        ctx.restore();
    });
    
    // 障碍物
    obstacles.forEach(obs => {
        drawCar(obs.x, obs.y, obs.width, obs.height, obs.color, false, 0);
    });
    
    // 绘制对手（幽灵车）
    if (state.isMultiplayer && NetworkManager.opponentState && NetworkManager.opponentState.isAlive) {
        const op = NetworkManager.opponentState;
        const targetX = op.lane * state.laneWidth + (state.laneWidth - player.width) / 2;
        
        let ghostY = player.y; // 默认并排
        const scoreDiff = (op.score || 0) - state.score;
        if (scoreDiff > 0) {
            ghostY = player.y - 100; // 对手领先
        } else if (scoreDiff < 0) {
            ghostY = player.y + 100; // 对手落后
        }
        
        // 限制在屏幕内
        ghostY = Math.max(100, Math.min(canvas.height - 200, ghostY));

        drawCar(targetX, ghostY, player.width, player.height, '#ff4444', true, op.angle || 0, 0.5);
        
        // 绘制名字
        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.font = '12px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('OPPONENT', targetX + player.width/2, ghostY - 10);
    }

    // 玩家 (带倾斜)
    drawCar(player.x, player.y, player.width, player.height, CONFIG.playerColor, true, player.tiltAngle);
    
    // 玩家护盾覆盖层
    if (player.hasShield) {
        ctx.save();
        ctx.translate(player.x + player.width/2, player.y + player.height/2);
        ctx.rotate(Date.now() / 800);
        
        ctx.strokeStyle = '#00ffff';
        ctx.lineWidth = 2;
        ctx.shadowColor = '#00ffff';
        ctx.shadowBlur = 10;
        
        // 外圈
        ctx.beginPath();
        ctx.arc(0, 0, player.height * 0.75, 0, Math.PI*2);
        ctx.stroke();
        
        // 内圈虚线
        ctx.setLineDash([15, 10]);
        ctx.beginPath();
        ctx.arc(0, 0, player.height * 0.65, 0, Math.PI*2);
        ctx.stroke();
        
        ctx.restore();
    }
    
    // 粒子
    particles.forEach(p => p.draw(ctx));

    // --- 4. 日夜交替遮罩 ---
    // timeOfDay 0.0-0.5 白天, 0.5-0.75 黄昏, 0.75-1.0 夜晚
    let darkness = 0;
    if (state.timeOfDay > 0.6 && state.timeOfDay < 0.9) {
        // 夜晚过渡
        if (state.timeOfDay < 0.75) {
             // 黄昏变黑
             darkness = (state.timeOfDay - 0.6) / 0.15 * 0.75;
        } else {
             // 深夜
             darkness = 0.75;
        }
    } else if (state.timeOfDay >= 0.9) {
        // 天亮
        darkness = 0.75 - (state.timeOfDay - 0.9) / 0.1 * 0.75;
    }

    if (darkness > 0) {
        // 深蓝色夜幕
        ctx.fillStyle = `rgba(10, 15, 40, ${darkness})`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
}

function drawCar(x, y, width, height, color, isPlayer, angle, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    
    // 移动旋转中心
    const centerX = x + width / 2;
    const centerY = y + height / 2;
    ctx.translate(centerX, centerY);
    if (angle) ctx.rotate(angle);
    
    // 阴影
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(0, 0, width/2 + 4, height/2 + 4, 0, 0, Math.PI * 2);
    ctx.fill();

    // 轮胎
    ctx.fillStyle = '#111';
    const tireWidth = width * 0.25;
    const tireHeight = height * 0.2;
    const tireOffsetX = width * 0.35;
    const tireOffsetY = height * 0.3;
    
    // 绘制4个轮胎
    [-1, 1].forEach(sx => {
        [-1, 1].forEach(sy => {
            // 简单的圆角矩形轮胎
            ctx.beginPath();
            const tx = sx * tireOffsetX - tireWidth/2;
            const ty = sy * tireOffsetY - tireHeight/2;
            ctx.rect(tx, ty, tireWidth, tireHeight);
            ctx.fill();
        });
    });

    // 车身
    ctx.fillStyle = color;
    
    if (isPlayer) {
        // 跑车流线型
        ctx.beginPath();
        // 车头
        ctx.moveTo(-width*0.35, -height*0.48);
        ctx.lineTo(width*0.35, -height*0.48);
        // 车身中部略宽
        ctx.bezierCurveTo(width*0.5, -height*0.2, width*0.5, height*0.2, width*0.4, height*0.48);
        // 车尾
        ctx.lineTo(-width*0.4, height*0.48);
        // 左侧
        ctx.bezierCurveTo(-width*0.5, height*0.2, -width*0.5, -height*0.2, -width*0.35, -height*0.48);
        ctx.fill();

        // 驾驶舱 (黑色玻璃)
        ctx.fillStyle = '#2c3e50';
        ctx.beginPath();
        ctx.moveTo(-width*0.3, -height*0.1);
        ctx.lineTo(width*0.3, -height*0.1);
        ctx.lineTo(width*0.35, height*0.2);
        ctx.lineTo(-width*0.35, height*0.2);
        ctx.fill();
        
        // 挡风玻璃反光
        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        ctx.beginPath();
        ctx.moveTo(-width*0.2, -height*0.05);
        ctx.lineTo(width*0.2, -height*0.05);
        ctx.lineTo(width*0.25, 0);
        ctx.lineTo(-width*0.25, 0);
        ctx.fill();

        // 尾翼
        ctx.fillStyle = color; 
        // 稍微深一点
        ctx.filter = 'brightness(0.8)';
        ctx.fillRect(-width*0.4, height*0.38, width*0.8, height*0.08);
        ctx.filter = 'none';
        
        // 车灯
        ctx.fillStyle = '#fff';
        ctx.shadowColor = '#fff';
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(-width*0.25, -height*0.45, 4, 0, Math.PI*2);
        ctx.arc(width*0.25, -height*0.45, 4, 0, Math.PI*2);
        ctx.fill();
        ctx.shadowBlur = 0;
        
        // 尾灯
        ctx.fillStyle = '#ff0000';
        ctx.shadowColor = '#ff0000';
        ctx.shadowBlur = 5;
        ctx.fillRect(-width*0.3, height*0.46, 8, 4);
        ctx.fillRect(width*0.3 - 8, height*0.46, 8, 4);
        ctx.shadowBlur = 0;

        // 夜间车灯光束
        if (state.timeOfDay > 0.6 || state.timeOfDay < 0.2) {
            ctx.save();
            ctx.globalCompositeOperation = 'screen';
            const grad = ctx.createLinearGradient(0, -height*0.5, 0, -height*3);
            grad.addColorStop(0, 'rgba(255, 255, 200, 0.4)');
            grad.addColorStop(1, 'rgba(255, 255, 200, 0)');
            
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.moveTo(-width*0.25, -height*0.45);
            ctx.lineTo(-width*1.5, -height*3);
            ctx.lineTo(width*1.5, -height*3);
            ctx.lineTo(width*0.25, -height*0.45);
            ctx.fill();
            ctx.restore();
        }

    } else {
        // 敌车 (方正一些)
        ctx.beginPath();
        const r = 6;
        const rx = -width*0.4;
        const ry = -height*0.45;
        const rw = width*0.8;
        const rh = height*0.9;
        
        ctx.moveTo(rx + r, ry);
        ctx.lineTo(rx + rw - r, ry);
        ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + r);
        ctx.lineTo(rx + rw, ry + rh - r);
        ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - r, ry + rh);
        ctx.lineTo(rx + r, ry + rh);
        ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - r);
        ctx.lineTo(rx, ry + r);
        ctx.quadraticCurveTo(rx, ry, rx + r, ry);
        ctx.fill();

        // 驾驶舱
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(-width*0.35, -height*0.2, width*0.7, height*0.4);
        
        // 车灯
        ctx.fillStyle = '#ffffaa';
        ctx.fillRect(-width*0.3, -height*0.46, 6, 3);
        ctx.fillRect(width*0.3-6, -height*0.46, 6, 3);
        
        // 尾灯
        ctx.fillStyle = '#cc0000';
        ctx.fillRect(-width*0.3, height*0.43, 6, 3);
        ctx.fillRect(width*0.3-6, height*0.43, 6, 3);
    }

    ctx.restore();
}

function gameLoop(timestamp) {
    if (!state.lastTime) state.lastTime = timestamp;
    const deltaTime = timestamp - state.lastTime;
    state.lastTime = timestamp;
    
    update(deltaTime);
    draw();
    
    if (state.status === 'PLAYING' || particles.length > 0) {
        requestAnimationFrame(gameLoop);
    }
}
