import { discoveryApi } from './discovery';
import type { DiscoveryInfo, ServerProfile } from '../types/api';

const STORAGE_SERVERS_KEY = 'eet_servers';
const UNNAMED = '目前的站';
const HASH_PREFIX = '#stations=';
const MAX_IMPORT = 30;

/** 目前開著的這個站。 */
const DEFAULT_SERVER: ServerProfile = {
  id: 'default',
  name: UNNAMED,
  url: '',
  isActive: true,
  createdAt: new Date().toISOString(),
};

type ServerChangeListener = (activeServer: ServerProfile) => void;

/** 只留來源（https://host:port）；不是 http/https 回 null。 */
function toOrigin(value: unknown): string | null {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * 學生的站點清單。每位老師一個站，網址不同，所以「切換」就是前往那個站：
 * 登入 cookie 留在各自的網域，不必讓站與站之間互相開放帶登入狀態的連線。
 * 清單存在瀏覽器，各網域看不到彼此的，因此切換時用網址 # 後面帶過去（不會送到伺服器）。
 */
class ServerManager {
  private listeners: Set<ServerChangeListener> = new Set();

  public getServers(): ServerProfile[] {
    try {
      const list = JSON.parse(localStorage.getItem(STORAGE_SERVERS_KEY) ?? '[]') as ServerProfile[];
      return list.some((s) => s.id === DEFAULT_SERVER.id) ? list : [DEFAULT_SERVER, ...list];
    } catch {
      return [DEFAULT_SERVER];
    }
  }

  /** 使用中的一定是目前開著的站。 */
  public getActiveServer(): ServerProfile {
    return this.getServers().find((s) => s.id === DEFAULT_SERVER.id) ?? DEFAULT_SERVER;
  }

  /** 前往另一個站，並帶上站點清單。 */
  public setActiveServer(id: string): ServerProfile {
    const servers = this.getServers();
    const target = servers.find((s) => s.id === id);
    if (!target) {
      throw new Error(`Server with id "${id}" not found.`);
    }
    if (target.url) {
      const others = servers.map((s) => s.url || window.location.origin).filter((url) => url !== target.url);
      window.location.assign(`${target.url}/${HASH_PREFIX}${encodeURIComponent(JSON.stringify(others))}`);
    }
    return target;
  }

  /** App 啟動時呼叫：接收別站帶來的清單，並更新目前站的名稱。 */
  public async initialize(): Promise<void> {
    const { hash, pathname, search } = window.location;
    let incoming: unknown = [];
    if (hash.startsWith(HASH_PREFIX)) {
      window.history.replaceState(null, '', pathname + search);
      try {
        incoming = JSON.parse(decodeURIComponent(hash.slice(HASH_PREFIX.length)));
      } catch {
        incoming = [];
      }
    }
    const info = await discoveryApi.getDiscoveryInfo().catch(() => null);
    // 後者是舊版存下來的預設名稱
    if (info && [UNNAMED, '本地/預設伺服器'].includes(this.getActiveServer().name)) {
      this.updateServer(DEFAULT_SERVER.id, {
        name: info.serverName,
        teacherName: info.teacherName,
        school: info.school,
      });
    }
    for (const value of Array.isArray(incoming) ? incoming.slice(0, MAX_IMPORT) : []) {
      const url = toOrigin(value);
      if (url && url !== window.location.origin && !this.getServers().some((s) => s.url === url)) {
        await this.addServer({ url });
      }
    }
    this.notifyListeners();
  }

  /** 新增站點；同網址的舊資料會被取代。 */
  public async addServer(data: {
    url: string;
    name?: string;
    teacherName?: string;
    school?: string;
    description?: string;
  }): Promise<ServerProfile> {
    const url = toOrigin(data.url) ?? data.url.replace(/\/+$/, '');
    if (url === window.location.origin) {
      return this.getActiveServer();
    }

    // 暫時連不上也能加入，名稱先用網址
    const discovery: DiscoveryInfo | null = await discoveryApi.getDiscoveryInfo(url).catch(() => null);

    const newServer: ServerProfile = {
      id: `server_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      name: data.name || discovery?.serverName || url,
      url,
      teacherName: data.teacherName || discovery?.teacherName,
      school: data.school || discovery?.school,
      description: data.description || discovery?.description,
      isActive: false,
      createdAt: new Date().toISOString(),
      lastConnectedAt: discovery ? new Date().toISOString() : undefined,
    };
    this.saveServers([...this.getServers().filter((s) => s.url !== url), newServer]);
    return newServer;
  }

  public updateServer(
    id: string,
    patch: Partial<Pick<ServerProfile, 'name' | 'url' | 'teacherName' | 'school' | 'description'>>,
  ): ServerProfile {
    const servers = this.getServers();
    const current = servers.find((s) => s.id === id);
    if (!current) {
      throw new Error(`Server with id "${id}" not found.`);
    }
    const updated: ServerProfile = {
      ...current,
      ...patch,
      url: patch.url === undefined ? current.url : (toOrigin(patch.url) ?? ''),
    };
    this.saveServers(servers.map((s) => (s.id === id ? updated : s)));
    this.notifyListeners();
    return updated;
  }

  public removeServer(id: string): void {
    if (id === DEFAULT_SERVER.id) return;
    this.saveServers(this.getServers().filter((s) => s.id !== id));
  }

  public async testDiscovery(url: string): Promise<DiscoveryInfo> {
    return discoveryApi.getDiscoveryInfo(url);
  }

  /** 清單或目前站的資料變動時通知畫面。 */
  public onActiveServerChange(listener: ServerChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(): void {
    const active = this.getActiveServer();
    this.listeners.forEach((listener) => listener(active));
  }

  private saveServers(servers: ServerProfile[]): void {
    localStorage.setItem(STORAGE_SERVERS_KEY, JSON.stringify(servers));
  }
}

export const serverManager = new ServerManager();
