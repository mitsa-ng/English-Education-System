// 桌面版的進入點。桌面程式結束（連當掉）時 stdin 會關掉，考場跟著停，不留下沒人管的 node。
process.stdin.on('end', () => process.exit()).resume();
await import('./server.mjs');
