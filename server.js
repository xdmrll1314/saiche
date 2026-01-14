const WebSocket = require('ws');

const wss = new WebSocket.Server({ port: 3001 });

// 简单的房间管理
// { roomId: [client1, client2], seed: number }
const rooms = new Map();
const waitingPlayers = [];

function generateSeed() {
    return Math.floor(Math.random() * 1000000);
}

console.log('WebSocket server started on port 3001');

wss.on('connection', (ws) => {
    ws.id = Math.random().toString(36).substr(2, 9);
    console.log(`Player connected: ${ws.id}`);

    // 发送欢迎消息
    send(ws, { type: 'connected', id: ws.id });

    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);
            handleMessage(ws, data);
        } catch (e) {
            console.error('Invalid JSON:', e);
        }
    });

    ws.on('close', () => {
        console.log(`Player disconnected: ${ws.id}`);
        handleDisconnect(ws);
    });
});

function handleMessage(ws, data) {
    switch (data.type) {
        case 'join_game':
            handleJoinGame(ws);
            break;
        case 'player_update':
            handlePlayerUpdate(ws, data);
            break;
        case 'game_over':
            handleGameOver(ws, data);
            break;
    }
}

function handleJoinGame(ws) {
    // 如果已经在房间里，忽略
    if (ws.roomId) return;

    if (waitingPlayers.length > 0) {
        // 匹配成功
        const opponent = waitingPlayers.shift();
        
        // 确保对手还在线
        if (opponent.readyState !== WebSocket.OPEN) {
            handleJoinGame(ws); // 递归重试
            return;
        }

        const roomId = `room_${opponent.id}_${ws.id}`;
        const seed = generateSeed();

        ws.roomId = roomId;
        opponent.roomId = roomId;

        rooms.set(roomId, {
            players: [opponent, ws],
            seed: seed
        });

        console.log(`Match found! Room: ${roomId}`);

        // 通知双方开始游戏
        send(opponent, { 
            type: 'game_start', 
            seed: seed,
            opponentId: ws.id,
            isHost: true // 主机先手（或者用于决定跑道偏移等，这里暂时没用）
        });
        
        send(ws, { 
            type: 'game_start', 
            seed: seed,
            opponentId: opponent.id,
            isHost: false 
        });

    } else {
        // 加入等待队列
        waitingPlayers.push(ws);
        console.log(`Player ${ws.id} waiting for match...`);
        send(ws, { type: 'waiting' });
    }
}

function handlePlayerUpdate(ws, data) {
    if (!ws.roomId) return;
    const room = rooms.get(ws.roomId);
    if (!room) return;

    // 转发给对手
    const opponent = room.players.find(p => p.id !== ws.id);
    if (opponent && opponent.readyState === WebSocket.OPEN) {
        send(opponent, {
            type: 'opponent_update',
            data: data.data
        });
    }
}

function handleGameOver(ws, data) {
    if (!ws.roomId) return;
    const room = rooms.get(ws.roomId);
    if (!room) return;
    
    // 转发给对手
    const opponent = room.players.find(p => p.id !== ws.id);
    if (opponent && opponent.readyState === WebSocket.OPEN) {
        send(opponent, {
            type: 'opponent_game_over',
            score: data.score
        });
    }
}

function handleDisconnect(ws) {
    // 1. 从等待队列移除
    const index = waitingPlayers.indexOf(ws);
    if (index !== -1) {
        waitingPlayers.splice(index, 1);
    }

    // 2. 如果在房间里，通知对手并销毁房间
    if (ws.roomId) {
        const room = rooms.get(ws.roomId);
        if (room) {
            const opponent = room.players.find(p => p.id !== ws.id);
            if (opponent && opponent.readyState === WebSocket.OPEN) {
                send(opponent, { type: 'opponent_disconnected' });
                opponent.roomId = null; // 重置对手状态
            }
            rooms.delete(ws.roomId);
        }
    }
}

function send(ws, data) {
    if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(data));
    }
}
