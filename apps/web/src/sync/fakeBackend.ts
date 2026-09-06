import { SyncError, type ChartSettingsRecord, type FavouriteRecord, type PracticeSessionRecord, type PreferencesRecord, type SyncBackend, type SyncSnapshot, type SyncUser } from "./backend";

interface UserData {
  preferences: PreferencesRecord | null;
  chartSettings: Map<string, ChartSettingsRecord>;
  favourites: Map<string, FavouriteRecord>;
  practiceSessions: Map<string, PracticeSessionRecord>;
}

const emptyUser = (): UserData => ({ preferences: null, chartSettings: new Map(), favourites: new Map(), practiceSessions: new Map() });

/**
 * An in-memory SyncBackend for tests. Rows are kept per user, as the real
 * database does under RLS. It can be taken offline, made to fail every call
 * with a status (401 or 403), or made to answer after a delay. Every call is
 * counted so tests can assert that nothing was sent.
 */
export class FakeSyncBackend implements SyncBackend {
  private users = new Map<string, UserData>();
  private user: SyncUser | null = null;
  private offline = false;
  private failStatus: number | null = null;
  private delayMs = 0;
  /** Method names in the order they were called, including failed calls. */
  readonly calls: string[] = [];

  signIn(user: SyncUser): void {
    this.user = user;
  }

  signOut(): void {
    this.user = null;
  }

  /** While offline every call throws a SyncError of kind "offline". */
  setOffline(offline: boolean): void {
    this.offline = offline;
  }

  /** Make every call fail with an HTTP status; 401 and 403 map to their kinds, anything else to "unknown". Null clears it. */
  failWith(status: number | null): void {
    this.failStatus = status;
  }

  /** Answer each call after this many milliseconds. */
  setDelay(ms: number): void {
    this.delayMs = ms;
  }

  /** What the store holds for a user, for assertions. */
  rowsFor(userId: string): SyncSnapshot {
    return snapshot(this.users.get(userId) ?? emptyUser());
  }

  async currentUser(): Promise<SyncUser | null> {
    this.calls.push("currentUser");
    await this.wait();
    if (this.offline) return null;
    return this.user;
  }

  async pullAll(): Promise<SyncSnapshot> {
    const data = await this.begin("pullAll");
    return snapshot(data);
  }

  async pushPreferences(record: PreferencesRecord): Promise<void> {
    const data = await this.begin("pushPreferences");
    data.preferences = { ...record };
  }

  async pushChartSettings(records: readonly ChartSettingsRecord[]): Promise<void> {
    const data = await this.begin("pushChartSettings");
    for (const r of records) data.chartSettings.set(r.chartId, { ...r });
  }

  async pushFavourites(records: readonly FavouriteRecord[]): Promise<void> {
    const data = await this.begin("pushFavourites");
    for (const r of records) data.favourites.set(r.chartId, { ...r });
  }

  async appendPracticeSessions(records: readonly PracticeSessionRecord[]): Promise<void> {
    const data = await this.begin("appendPracticeSessions");
    for (const r of records) if (!data.practiceSessions.has(r.id)) data.practiceSessions.set(r.id, { ...r });
  }

  /** Common entry: record the call, wait, then fail or hand back the signed-in user's rows. */
  private async begin(name: string): Promise<UserData> {
    this.calls.push(name);
    await this.wait();
    if (this.offline) throw new SyncError("offline", "network unreachable");
    if (this.failStatus !== null) {
      const kind = this.failStatus === 401 ? "unauthorized" : this.failStatus === 403 ? "forbidden" : "unknown";
      throw new SyncError(kind, `request failed with ${this.failStatus}`, this.failStatus);
    }
    if (!this.user) throw new SyncError("signed_out", "no user is signed in");
    let data = this.users.get(this.user.id);
    if (!data) {
      data = emptyUser();
      this.users.set(this.user.id, data);
    }
    return data;
  }

  private wait(): Promise<void> {
    return this.delayMs > 0 ? new Promise((r) => setTimeout(r, this.delayMs)) : Promise.resolve();
  }
}

function snapshot(data: UserData): SyncSnapshot {
  return {
    preferences: data.preferences ? { ...data.preferences } : null,
    chartSettings: [...data.chartSettings.values()].map((r) => ({ ...r })),
    favourites: [...data.favourites.values()].map((r) => ({ ...r })),
    practiceSessions: [...data.practiceSessions.values()].map((r) => ({ ...r })),
  };
}
