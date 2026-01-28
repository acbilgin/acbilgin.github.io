const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}
window.addEventListener('resize', resize);
resize();

// --- Constants ---
const WORLD_SIZE = 2000;
const PLAYER_SIZE = 40;
const KILL_DISTANCE = 80;
const REPORT_DISTANCE = 150;
const SPEED = 5;

const COLORS = ['#FF4136', '#0074D9', '#2ECC40', '#FFDC00', '#B10DC9', '#FF851B', '#7FDBFF', '#F012BE', '#AAAAAA', '#FFFFFF'];
const COLOR_NAMES = ['Kırmızı', 'Mavi', 'Yeşil', 'Sarı', 'Mor', 'Turuncu', 'Açık Mavi', 'Pembe', 'Gri', 'Beyaz'];

const ROOM_RECTS = {
    'Cafeteria': { x: 800, y: 200, w: 400, h: 300 },
    'Medbay': { x: 300, y: 400, w: 300, h: 500 },
    'Admin': { x: 1400, y: 500, w: 400, h: 400 },
    'Storage': { x: 850, y: 1000, w: 350, h: 450 },
    'Navigasyon': { x: 1600, y: 1400, w: 300, h: 400 }
};

const walls = [
    { x: 0, y: 0, w: WORLD_SIZE, h: 20 }, { x: 0, y: 0, w: 20, h: WORLD_SIZE },
    { x: 0, y: WORLD_SIZE - 20, w: WORLD_SIZE, h: 20 }, { x: WORLD_SIZE - 20, y: 0, w: 20, h: WORLD_SIZE },
    // Skeld style walls
    { x: 800, y: 200, w: 400, h: 20 }, { x: 800, y: 500, w: 150, h: 20 }, { x: 1050, y: 500, w: 150, h: 20 },
    { x: 300, y: 400, w: 300, h: 20 }, { x: 300, y: 900, w: 300, h: 20 }, { x: 600, y: 400, w: 20, h: 250 }, { x: 600, y: 750, w: 20, h: 150 },
    { x: 1400, y: 500, w: 400, h: 20 }, { x: 1400, y: 900, w: 400, h: 20 }, { x: 1400, y: 500, w: 20, h: 150 }, { x: 1780, y: 500, w: 20, h: 400 }
];

// --- State ---
let players = [];
let corpses = [];
let localPlayerId = 0;
let gameState = 'starting';
let killerId = -1;
let camera = { x: 0, y: 0 };
let zoom = 1.3;

let votes = {};
let playerSuspicion = {};
let localVoted = false;

// --- Player Class ---
class Player {
    constructor(id, x, y, color, role, name) {
        this.id = id;
        this.x = x;
        this.y = y;
        this.color = color;
        this.role = role;
        this.name = name;
        this.status = 'living'; // living, ghost
        this.vx = 0;
        this.vy = 0;
        this.targetX = x;
        this.targetY = y;
        this.currentRoom = 'Koridor';
        this.seenPlayers = new Set();
    }

    draw() {
        const local = players[localPlayerId];
        if (this.status === 'ghost' && local.status !== 'ghost' && this.id !== localPlayerId) return;

        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.globalAlpha = (this.status === 'ghost') ? 0.4 : 1.0;

        // Body
        ctx.fillStyle = this.color;
        ctx.fillRect(-PLAYER_SIZE * 0.7, -PLAYER_SIZE * 0.3, PLAYER_SIZE * 0.4, PLAYER_SIZE * 0.6);
        ctx.beginPath();
        ctx.arc(0, 0, PLAYER_SIZE / 2, 0, Math.PI * 2);
        ctx.fill();
        // Visor
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(-PLAYER_SIZE / 4, -PLAYER_SIZE / 4, PLAYER_SIZE / 2, PLAYER_SIZE / 4);

        ctx.restore();
        ctx.globalAlpha = 1.0;

        // Name
        ctx.fillStyle = 'white';
        ctx.font = 'bold 12px Outfit';
        ctx.textAlign = 'center';
        ctx.fillText(this.id === localPlayerId ? `SEN` : this.name, this.x, this.y - PLAYER_SIZE);
    }

    update() {
        if (gameState !== 'playing') return;

        let nextX = this.x;
        let nextY = this.y;

        if (this.id === localPlayerId) {
            nextX += this.vx;
            nextY += this.vy;
        } else if (this.status === 'living') {
            // Bot AI
            if (this.role === 'killer') {
                let victim = null;
                players.forEach(p => {
                    if (p.id !== this.id && p.status === 'living') {
                        const d = Math.hypot(this.x - p.x, this.y - p.y);
                        if (d < 500) victim = p;
                    }
                });
                if (victim) {
                    this.targetX = victim.x; this.targetY = victim.y;
                    if (Math.hypot(this.x - victim.x, this.y - victim.y) < KILL_DISTANCE * 0.8) this.kill(victim);
                } else if (this.arrived()) this.setRandomTarget();
            } else {
                corpses.forEach(c => {
                    if (Math.hypot(this.x - c.x, this.y - c.y) < REPORT_DISTANCE) startMeeting(`${this.name} bir ceset buldu!`);
                });
                const distToBtn = Math.hypot(this.x - 1000, this.y - 350);
                if (distToBtn < 100 && Math.random() < 0.002 && corpses.length === 0) startMeeting(`${this.name} acil toplantı başlattı!`);
                if (this.arrived()) this.setRandomTarget();
            }

            const dx = this.targetX - this.x, dy = this.targetY - this.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 0) {
                const moveX = (dx / dist) * (SPEED * 0.7), moveY = (dy / dist) * (SPEED * 0.7);
                if (this.checkCollision(this.x + moveX, this.y + moveY)) this.setRandomTarget();
                else { nextX += moveX; nextY += moveY; }
            }
        } else {
            if (this.arrived()) this.setRandomTarget();
            const dx = this.targetX - this.x, dy = this.targetY - this.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 0) { nextX += (dx / dist) * 2; nextY += (dy / dist) * 2; }
        }

        if (this.status === 'ghost') { this.x = nextX; this.y = nextY; }
        else {
            if (!this.checkCollision(nextX, this.y)) this.x = nextX;
            if (!this.checkCollision(this.x, nextY)) this.y = nextY;
        }

        this.x = Math.max(30, Math.min(WORLD_SIZE - 30, this.x));
        this.y = Math.max(30, Math.min(WORLD_SIZE - 30, this.y));
        this.updatePosData();
    }

    updatePosData() {
        if (this.status !== 'living') return;
        this.currentRoom = 'Koridor';
        for (const r in ROOM_RECTS) {
            const rect = ROOM_RECTS[r];
            if (this.x > rect.x && this.x < rect.x + rect.w && this.y > rect.y && this.y < rect.y + rect.h) { this.currentRoom = r; break; }
        }
        players.forEach(p => {
            if (p.id !== this.id && p.status === 'living' && Math.hypot(this.x - p.x, this.y - p.y) < 300) this.seenPlayers.add(p.name);
        });
        if (this.seenPlayers.size > 5) {
            const arr = Array.from(this.seenPlayers);
            this.seenPlayers.clear();
            arr.slice(-3).forEach(n => this.seenPlayers.add(n));
        }
    }

    checkCollision(nx, ny) {
        for (const w of walls) {
            if (nx + 20 > w.x && nx - 20 < w.x + w.w && ny + 20 > w.y && ny - 20 < w.y + w.h) return true;
        }
        return false;
    }

    arrived() { return Math.hypot(this.x - this.targetX, this.y - this.targetY) < 20; }
    setRandomTarget() {
        this.targetX = Math.random() * (WORLD_SIZE - 300) + 150;
        this.targetY = Math.random() * (WORLD_SIZE - 300) + 150;
    }

    kill(v) {
        if (v.status === 'living') {
            corpses.push({ x: v.x, y: v.y, color: v.color });
            v.status = 'ghost';
            showNotification('Cinayet işlendi!');
            checkWinCondition();
        }
    }
}

// --- Logic ---
function initGame() {
    players = []; corpses = [];
    killerId = Math.floor(Math.random() * 10);
    for (let i = 0; i < 10; i++) {
        let rx, ry;
        do { rx = Math.random() * 1600 + 200; ry = Math.random() * 1600 + 200; } while (walls.some(w => rx + 30 > w.x && rx - 30 < w.x + w.w && ry + 30 > w.y && ry - 30 < w.y + w.h));
        players.push(new Player(i, rx, ry, COLORS[i], (i === killerId ? 'killer' : 'innocent'), COLOR_NAMES[i]));
    }
    showRoleReveal();
    requestAnimationFrame(gameLoop);
}

function showRoleReveal() {
    gameState = 'playing';
    const local = players[localPlayerId];
    const overlay = document.getElementById('role-reveal');
    const nameTxt = document.getElementById('reveal-role-name');
    const statusTxt = document.getElementById('status-text');
    overlay.classList.remove('hidden');
    if (local.role === 'killer') {
        nameTxt.innerText = 'KATİL'; nameTxt.className = 'killer';
        statusTxt.innerText = 'ROL: KATİL'; statusTxt.style.color = '#ff4757';
    } else {
        nameTxt.innerText = 'MASUM'; nameTxt.className = 'innocent';
        statusTxt.innerText = 'ROL: MASUM'; statusTxt.style.color = '#2ed573';
    }
    setTimeout(() => overlay.classList.add('hidden'), 3000);
}

function gameLoop() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const local = players[localPlayerId];
    camera.x = local.x - (canvas.width / 2) / zoom;
    camera.y = local.y - (canvas.height / 2) / zoom;

    ctx.save();
    ctx.scale(zoom, zoom);
    ctx.translate(-camera.x, -camera.y);

    // Render Map
    ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0, 0, WORLD_SIZE, WORLD_SIZE);
    ctx.strokeStyle = '#222'; ctx.lineWidth = 1;
    for (let i = 0; i <= WORLD_SIZE; i += 100) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, WORLD_SIZE); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(WORLD_SIZE, i); ctx.stroke();
    }

    // Button
    ctx.fillStyle = '#ff4757'; ctx.beginPath(); ctx.arc(1000, 350, 45, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'white'; ctx.font = 'bold 11px Outfit'; ctx.textAlign = 'center'; ctx.fillText('ACİL', 1000, 354);

    // Walls
    ctx.fillStyle = '#2d3436'; ctx.strokeStyle = '#636e72';
    walls.forEach(w => { ctx.fillRect(w.x, w.y, w.w, w.h); ctx.strokeRect(w.x, w.y, w.w, w.h); });

    // Entities
    corpses.forEach(c => {
        ctx.save(); ctx.translate(c.x, c.y); ctx.fillStyle = c.color;
        ctx.fillRect(-20, 10, 40, 10); ctx.fillStyle = '#900'; ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    });

    players.forEach(p => { p.update(); p.draw(); });

    ctx.restore();
    updateButtons();
    if (gameState === 'playing') requestAnimationFrame(gameLoop);
}

function updateButtons() {
    const local = players[localPlayerId];
    if (local.status === 'ghost') {
        document.getElementById('ui-overlay').classList.add('hidden');
        return;
    }
    document.getElementById('ui-overlay').classList.remove('hidden');
    let canKill = false;
    if (local.role === 'killer') {
        players.forEach(p => { if (p.id !== local.id && p.status === 'living' && Math.hypot(local.x - p.x, local.y - p.y) < KILL_DISTANCE) canKill = true; });
    }
    const canReport = corpses.some(c => Math.hypot(local.x - c.x, local.y - c.y) < REPORT_DISTANCE);
    const canUse = Math.hypot(local.x - 1000, local.y - 350) < 80;

    document.getElementById('kill-btn').classList.toggle('hidden', local.role !== 'killer' || !canKill);
    document.getElementById('report-btn').classList.toggle('hidden', !canReport);
    document.getElementById('use-btn').classList.toggle('hidden', !canUse);
}

// --- Meeting ---
function startMeeting(reason) {
    if (gameState === 'meeting') return;
    gameState = 'meeting'; corpses = []; votes = {}; playerSuspicion = {}; localVoted = false;
    players.forEach(p => { votes[p.id] = 0; playerSuspicion[p.name] = 0; });

    const modal = document.getElementById('meeting-modal');
    const grid = document.getElementById('players-vote-grid');
    const chat = document.getElementById('meeting-chat');
    modal.classList.remove('hidden');
    grid.innerHTML = ''; chat.innerHTML = '';

    addChatMessage("SİSTEM", reason, false);

    const isGhost = players[localPlayerId].status === 'ghost';
    const chatInput = document.getElementById('chat-input');
    const sendBtn = document.getElementById('send-chat-btn');

    chatInput.disabled = isGhost;
    sendBtn.disabled = isGhost;
    chatInput.placeholder = isGhost ? "Ölüler konuşamaz..." : "Bir şey söyle...";

    players.forEach(p => {
        const card = document.createElement('div');
        const isTargetLiving = p.status === 'living';
        const isSelfAlive = players[localPlayerId].status === 'living';

        card.id = `vc-${p.id}`;
        card.className = 'vote-card';
        if (p.status === 'ghost') card.classList.add('dead');

        // Sadece hayattaysan ve hedef de hayattaysa tıklayabilirsin
        if (isSelfAlive && isTargetLiving) {
            card.classList.add('clickable');
            card.onclick = () => castLocalVote(p.id);
        }

        card.style.borderLeft = `8px solid ${p.color}`;
        card.innerHTML = `<span class="name">${p.name}</span> <span class="dots" id="dots-${p.id}"></span>`;
        grid.appendChild(card);
    });

    simulateChatCycle();
}

function castLocalVote(id) {
    if (localVoted || players[localPlayerId].status === 'ghost') return;
    localVoted = true; registerVote(id);
    document.querySelectorAll('.vote-card').forEach(c => c.classList.add('voted-disabled'));
    document.getElementById(`vc-${id}`).classList.add('voted');
}

function registerVote(tid) {
    votes[tid] = (votes[tid] || 0) + 1;
    const dots = document.getElementById(`dots-${tid}`);
    if (dots) dots.innerText = "• ".repeat(votes[tid]);
}

function addChatMessage(sender, text, self) {
    const box = document.getElementById('meeting-chat');
    const div = document.createElement('div');
    div.className = `chat-msg ${self ? 'self' : 'bot'}`;
    div.innerHTML = `<span class="name">${sender}</span>${text}`;
    box.appendChild(div); box.scrollTop = box.scrollHeight;

    // Yorum işleme (Şüphe puanı)
    if (!self) processMsg(sender, text);

    // İnteraktif Cevaplar (Sadece oyuncu sorduysa)
    if (self && text.includes('?')) {
        handlePlayerQuestion(text);
    }
}

async function handlePlayerQuestion(text) {
    const low = text.toLowerCase();

    // Hangi botun cevap vereceğini belirle (rastgele yaşayan bir bot)
    const candidates = players.filter(p => p.status === 'living' && p.id !== localPlayerId);
    if (candidates.length === 0) return;
    const responder = candidates[Math.floor(Math.random() * candidates.length)];

    await new Promise(r => setTimeout(r, 1500)); // Düşünme payı
    if (gameState !== 'meeting') return;

    let response = "";

    // Örnek soru: "Mavi nerede?"
    for (const p of players) {
        if (low.includes(p.name.toLowerCase()) && low.includes('nerede')) {
            if (responder.id === p.id) {
                response = `Ben ${p.currentRoom} odasındayım.`;
            } else if (responder.seenPlayers.has(p.name)) {
                response = `${p.name} kişisini en son koridorda görmüştüm.`;
            } else {
                response = `${p.name} nerede bilmiyorum, görmedim.`;
            }
            break;
        }
    }

    if (!response && (low.includes("katil") || low.includes("kim") || low.includes("şüpheli"))) {
        const susList = Object.keys(playerSuspicion).filter(name => playerSuspicion[name] > 0);
        if (susList.length > 0) {
            const mostSus = susList.sort((a, b) => playerSuspicion[b] - playerSuspicion[a])[0];
            response = `Bence ${mostSus} çok şüpheli davranıyor.`;
        } else {
            response = "Henüz kimseden emin değilim.";
        }
    }

    if (response) {
        addChatMessage(responder.name, response, false);
    }
}

function processMsg(sender, text) {
    const low = text.toLowerCase();
    players.forEach(p => {
        if (low.includes(p.name.toLowerCase())) {
            if (low.includes("şüphe") || low.includes("katil") || low.includes("at") || low.includes("bu")) {
                playerSuspicion[p.name] = (playerSuspicion[p.name] || 0) + 2;
            }
        }
    });
}

function simulateChatCycle() {
    let count = 0;
    const max = 5 + Math.floor(Math.random() * 3);

    async function runChat() {
        while (count < max && gameState === 'meeting') {
            await new Promise(resolve => setTimeout(resolve, 2000 + Math.random() * 2000));
            if (gameState !== 'meeting') break;

            const livingBots = players.filter(p => p.status === 'living' && p.id !== localPlayerId);
            if (livingBots.length > 0) {
                const bot = livingBots[Math.floor(Math.random() * livingBots.length)];
                let msg = "";
                const targets = players.filter(p => p.status === 'living' && p.id !== bot.id);
                const target = targets[Math.floor(Math.random() * targets.length)];

                if (bot.role === 'killer') {
                    const lies = [
                        `Ben ${bot.currentRoom} tarafındaydım.`,
                        `${target.name} bence çok şüpheli.`,
                        `Hiç temiz durmuyorsun ${target.name}.`,
                        "Hadi birini atalım artık."
                    ];
                    msg = lies[Math.floor(Math.random() * lies.length)];
                } else {
                    if (bot.seenPlayers.size > 0 && Math.random() < 0.6) {
                        const seen = Array.from(bot.seenPlayers)[0];
                        msg = `${seen} kişisini az önce koridorda gördüm.`;
                    } else {
                        const queries = [
                            `${target.name} neredeydin?`,
                            `Bence katil ${target.name} olabilir.`,
                            "Ben masumum, kimseyi görmedim.",
                            "Pas mı geçsek acaba?"
                        ];
                        msg = queries[Math.floor(Math.random() * queries.length)];
                    }
                }
                addChatMessage(bot.name, msg, false);
                count++;
            }
        }
        if (gameState === 'meeting') {
            await new Promise(resolve => setTimeout(resolve, 2000));
            botVotingPhase();
        }
    }
    runChat();
}

function botVotingPhase() {
    if (gameState !== 'meeting') return;
    document.getElementById('voting-status').innerText = "Oylar toplanıyor...";
    const livingBots = players.filter(p => p.status === 'living' && p.id !== localPlayerId);
    livingBots.forEach(bot => {
        let tid = -1, maxSus = -1;
        players.forEach(p => {
            if (p.status === 'living' && p.id !== bot.id) {
                const s = playerSuspicion[p.name] || 0;
                if (s > maxSus) { maxSus = s; tid = p.id; }
            }
        });
        if (maxSus <= 0 || Math.random() < 0.2) {
            if (Math.random() > 0.3) {
                const pool = players.filter(p => p.status === 'living' && p.id !== bot.id);
                if (pool.length > 0) tid = pool[Math.floor(Math.random() * pool.length)].id;
            } else tid = -1;
        }
        if (tid !== -1) registerVote(tid);
    });
    setTimeout(conclude, 3000);
}

function conclude() {
    if (gameState !== 'meeting') return;
    let vid = -1, max = 0, tie = false;
    for (const id in votes) {
        if (votes[id] > max) { max = votes[id]; vid = id; tie = false; }
        else if (votes[id] === max && max > 0) tie = true;
    }
    document.getElementById('meeting-modal').classList.add('hidden');
    if (vid !== -1 && !tie) {
        const v = players[vid]; showNotification(`${v.name} uzaya fırlatıldı!`); v.status = 'ghost';
    } else showNotification("Kimse atılamadı.");
    checkWinCondition();
    if (gameState !== 'ended') { gameState = 'playing'; requestAnimationFrame(gameLoop); }
}

const chatIn = document.getElementById('chat-input');
const sendB = document.getElementById('send-chat-btn');
function send() {
    const local = players[localPlayerId];
    if (local.status === 'ghost') return;

    const t = chatIn.value.trim();
    if (t && gameState === 'meeting') { addChatMessage(local.name, t, true); chatIn.value = ''; }
}
sendB.onclick = send; chatIn.onkeydown = (e) => { if (e.key === 'Enter') send(); };
document.getElementById('skip-vote-btn').onclick = () => { if (gameState === 'meeting' && !localVoted) { localVoted = true; showNotification("Pas geçtin."); } };

// --- Controls ---
window.addEventListener('keydown', e => {
    const p = players[localPlayerId];
    if (e.key === 'w' || e.key === 'ArrowUp') p.vy = -SPEED;
    if (e.key === 's' || e.key === 'ArrowDown') p.vy = SPEED;
    if (e.key === 'a' || e.key === 'ArrowLeft') p.vx = -SPEED;
    if (e.key === 'd' || e.key === 'ArrowRight') p.vx = SPEED;
    if (e.key === ' ' || e.code === 'Space') {
        const target = players.find(p2 => p2.id !== localPlayerId && p2.status === 'living' && Math.hypot(p.x - p2.x, p.y - p2.y) < KILL_DISTANCE);
        if (target && p.role === 'killer' && p.status === 'living') p.kill(target);
    }
    if (e.key === 'r') { const c = corpses.find(c2 => Math.hypot(p.x - c2.x, p.y - c2.y) < REPORT_DISTANCE); if (c) startMeeting('Bir ceset bulundu!'); }
    if (e.key === 'e' && Math.hypot(p.x - 1000, p.y - 350) < 80) startMeeting('Acil Toplantı!');
});
window.addEventListener('keyup', e => {
    const p = players[localPlayerId];
    if (['w', 's', 'ArrowUp', 'ArrowDown'].includes(e.key)) p.vy = 0;
    if (['a', 'd', 'ArrowLeft', 'ArrowRight'].includes(e.key)) p.vx = 0;
});

document.getElementById('kill-btn').onclick = () => {
    const p = players[localPlayerId];
    const target = players.find(p2 => p2.id !== localPlayerId && p2.status === 'living' && Math.hypot(p.x - p2.x, p.y - p2.y) < KILL_DISTANCE);
    if (target) p.kill(target);
};
document.getElementById('report-btn').onclick = () => { if (corpses.some(c => Math.hypot(players[localPlayerId].x - c.x, players[localPlayerId].y - c.y) < REPORT_DISTANCE)) startMeeting('Bir ceset rapor edildi!'); };
document.getElementById('use-btn').onclick = () => { if (Math.hypot(players[localPlayerId].x - 1000, players[localPlayerId].y - 350) < 80) startMeeting('Acil Toplantı!'); };

function checkWinCondition() {
    const innocents = players.filter(p => p.role === 'innocent' && p.status === 'living').length;
    const killer = players.filter(p => p.role === 'killer' && p.status === 'living').length;
    if (killer === 0) endGame('MASUMLAR KAZANDI', 'Katil başarıyla elendi!');
    else if (killer >= innocents) endGame('KATİL KAZANDI', 'Katil herkesi avladı!');
}
function showNotification(m) {
    const area = document.getElementById('notification-area');
    const d = document.createElement('div'); d.className = 'notif'; d.innerText = m;
    area.appendChild(d); setTimeout(() => d.remove(), 3000);
}
function endGame(w, det) {
    gameState = 'ended';
    document.getElementById('winner-text').innerText = w;
    document.getElementById('result-detail').innerText = det;
    document.getElementById('result-screen').classList.remove('hidden');
}

initGame();
