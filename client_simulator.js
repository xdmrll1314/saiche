const WebSocket = require('ws');
const ws = new WebSocket('ws://localhost:3001');

ws.on('open', () => {
    console.log('Simulator connected');
    ws.send(JSON.stringify({ type: 'join_game' }));
});

ws.on('message', (data) => {
    const msg = JSON.parse(data);
    console.log('Simulator received:', msg.type);
    if (msg.type === 'game_start') {
        console.log('Game started with:', msg.opponentId);
        // Start sending updates
        let score = 0;
        setInterval(() => {
            score += 1;
            ws.send(JSON.stringify({
                type: 'player_update',
                data: {
                    x: 100, // Fixed X
                    y: 600, // Fixed Y
                    angle: 0, 
                    score: score, 
                    isAlive: true, 
                    lane: 0
                }
            }));
        }, 100);
    }
});
