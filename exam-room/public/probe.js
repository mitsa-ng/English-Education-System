// 外網偵測：兩個網址任何一個連得上，就當作這台電腦連得上外網。
// 不看 navigator.onLine：只接著教室內網時它也會說「在線」。
const PROBE_URLS = ['https://www.gstatic.com/generate_204', 'https://cp.cloudflare.com/generate_204'];

async function probeOnce(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function probeInternet() {
  const results = await Promise.all(PROBE_URLS.map(probeOnce));
  return results.some(Boolean) ? 'online' : 'offline';
}
