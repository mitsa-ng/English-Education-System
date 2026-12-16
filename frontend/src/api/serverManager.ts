import { apiClient } from './client';
import { discoveryApi } from './discovery';
import type { DiscoveryInfo, ServerProfile } from '../types/api';

const STORAGE_SERVERS_KEY = 'eet_servers';
const STORAGE_ACTIVE_SERVER_KEY = 'eet_active_server_id';

const DEFAULT_SERVER: ServerProfile = {
  id: 'default',
  name: '本地/預設伺服器',
  url: '',
  description: '系統預設連線伺服器',
  isActive: true,
  createdAt: new Date().toISOString(),
};

type ServerChangeListener = (activeServer: ServerProfile) => void;

class ServerManager {
  private listeners: Set<ServerChangeListener> = new Set();

  constructor() {
    this.syncClientBaseUrl();
  }

  /**
   * List all configured servers.
   */
  public getServers(): ServerProfile[] {
    if (typeof window === 'undefined') {
      return [DEFAULT_SERVER];
    }
    try {
      const raw = localStorage.getItem(STORAGE_SERVERS_KEY);
      if (!raw) {
        return [DEFAULT_SERVER];
      }
      const list = JSON.parse(raw) as ServerProfile[];
      return list.length > 0 ? list : [DEFAULT_SERVER];
    } catch {
      return [DEFAULT_SERVER];
    }
  }

  /**
   * Get the current active server.
   */
  public getActiveServer(): ServerProfile {
    const servers = this.getServers();
    if (typeof window === 'undefined') {
      return servers[0];
    }
    const activeId = localStorage.getItem(STORAGE_ACTIVE_SERVER_KEY);
    const found = servers.find((s) => s.id === activeId);
    return found ?? servers[0];
  }

  /**
   * Set active server by ID and update the API client base URL.
   */
  public setActiveServer(id: string): ServerProfile {
    const servers = this.getServers();
    const target = servers.find((s) => s.id === id);
    if (!target) {
      throw new Error(`Server with id "${id}" not found.`);
    }

    const updated = servers.map((s) => ({
      ...s,
      isActive: s.id === id,
    }));

    this.saveServers(updated);
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_ACTIVE_SERVER_KEY, id);
    }

    // Isolate auth state per server before switching base URL
    apiClient.clearTokens();
    this.syncClientBaseUrl();
    this.notifyListeners(target);
    return target;
  }

  /**
   * Add a new server configuration after probing its discovery endpoint.
   */
  public async addServer(data: {
    url: string;
    name?: string;
    teacherName?: string;
    school?: string;
    description?: string;
  }): Promise<ServerProfile> {
    const cleanUrl = data.url.replace(/\/+$/, '');

    // Probe discovery info from the target server
    let discovery: DiscoveryInfo | null = null;
    try {
      discovery = await discoveryApi.getDiscoveryInfo(cleanUrl);
    } catch {
      // Allow adding even if temporarily offline
    }

    const newServer: ServerProfile = {
      id: `server_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      name: data.name || discovery?.serverName || cleanUrl,
      url: cleanUrl,
      teacherName: data.teacherName || discovery?.teacherName,
      school: data.school || discovery?.school,
      description: data.description || discovery?.description,
      isActive: false,
      createdAt: new Date().toISOString(),
      lastConnectedAt: discovery ? new Date().toISOString() : undefined,
    };

    const servers = this.getServers();
    // Prevent duplicate URLs
    const filtered = servers.filter((s) => s.url !== cleanUrl);
    filtered.push(newServer);
    this.saveServers(filtered);

    return newServer;
  }

  /**
   * Update an existing server profile by ID.
   */
  public updateServer(
    id: string,
    patch: Partial<Pick<ServerProfile, 'name' | 'url' | 'teacherName' | 'school' | 'description'>>,
  ): ServerProfile {
    const servers = this.getServers();
    const index = servers.findIndex((s) => s.id === id);
    if (index === -1) {
      throw new Error(`Server with id "${id}" not found.`);
    }

    const current = servers[index];
    const nextUrl =
      patch.url !== undefined ? patch.url.replace(/\/+$/, '') : current.url;
    const updatedServer: ServerProfile = {
      ...current,
      ...patch,
      url: nextUrl,
    };

    const nextServers = servers.map((s, idx) => (idx === index ? updatedServer : s));
    this.saveServers(nextServers);

    const active = this.getActiveServer();
    if (active.id === id) {
      if (patch.url !== undefined && nextUrl !== current.url) {
        apiClient.clearTokens();
      }
      this.syncClientBaseUrl();
      this.notifyListeners(updatedServer);
    }

    return updatedServer;
  }

  /**
   * Remove a server configuration by ID.
   */
  public removeServer(id: string): void {
    if (id === 'default') {
      return; // Do not delete system default
    }

    const servers = this.getServers();
    const remaining = servers.filter((s) => s.id !== id);
    this.saveServers(remaining);

    const active = this.getActiveServer();
    if (active.id === id) {
      this.setActiveServer(remaining[0]?.id ?? 'default');
    }
  }

  /**
   * Test server reachability and return its discovery payload.
   */
  public async testDiscovery(url: string): Promise<DiscoveryInfo> {
    return discoveryApi.getDiscoveryInfo(url);
  }

  /**
   * Subscribe to active server changes.
   */
  public onActiveServerChange(listener: ServerChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(activeServer: ServerProfile): void {
    for (const listener of this.listeners) {
      try {
        listener(activeServer);
      } catch {
        // Prevent listener failures from halting execution
      }
    }
  }

  private saveServers(servers: ServerProfile[]): void {
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_SERVERS_KEY, JSON.stringify(servers));
    }
  }

  /**
   * Synchronize the apiClient base URL based on the active server.
   */
  public syncClientBaseUrl(): void {
    const active = this.getActiveServer();
    if (active && active.url) {
      const trimmed = active.url.replace(/\/+$/, '');
      const baseUrl = trimmed.endsWith('/v1') ? trimmed : `${trimmed}/v1`;
      apiClient.setBaseUrl(baseUrl);
    } else {
      apiClient.setBaseUrl('/v1');
    }
  }
}

export const serverManager = new ServerManager();
