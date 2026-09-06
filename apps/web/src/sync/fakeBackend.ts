import type { AuthBackend, AuthUser } from "./auth";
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
  private failMethods: readonly string[] | null = null;
  private failTimes = Infinity;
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

  /**
   * Make calls fail with an HTTP status; 401 and 403 map to their kinds,
   * anything else to "unknown". Null clears it. `methods` limits it to those
   * method names and `times` to that many failures before calls succeed again.
   */
  failWith(status: number | null, options: { methods?: readonly string[]; times?: number } = {}): void {
    this.failStatus = status;
    this.failMethods = options.methods ?? null;
    this.failTimes = options.times ?? Infinity;
  }

  /** Answer each call after this many milliseconds. */
  setDelay(ms: number): void {
    this.delayMs = ms;
  }

  /** What the store holds for a user, for assertions. */
  rowsFor(userId: string): SyncSnapshot {
    return snapshot(this.users.get(userId) ?? emptyUser());
  }

  /** Removes every row of a user, as the foreign keys cascade when the auth user is deleted. */
  deleteRows(userId: string): void {
    this.users.delete(userId);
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
    if (this.failStatus !== null && this.failTimes > 0 && (!this.failMethods || this.failMethods.includes(name))) {
      this.failTimes -= 1;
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

/**
 * An in-memory AuthBackend for tests. Every code sent is `code` ("123456"
 * unless changed), a wrong code fails with SyncError("unauthorized"), and the
 * account for an address is created on its first successful sign-in and keeps
 * its id afterwards. Linked to a FakeSyncBackend, it signs that backend in
 * and out alongside and wipes the user's rows on deleteAccount, so a test
 * sees the two halves behave like the real pair. Every call is logged.
 */
export class FakeAuthBackend implements AuthBackend {
  /** The six-digit code every email "receives". */
  code = "123456";
  /** Method names in the order they were called, including failed calls. */
  readonly calls: string[] = [];
  private users = new Map<string, AuthUser>();
  private user: AuthUser | null = null;
  private pendingEmail: string | null = null;
  private offline = false;
  private listeners = new Set<(user: AuthUser | null) => void>();

  constructor(private readonly data?: FakeSyncBackend) {}

  /** Start a test signed in, without going through the code flow. */
  setUser(user: AuthUser | null): void {
    if (user) this.users.set(user.email ?? user.id, user);
    this.setSession(user);
  }

  /** While offline, requesting and checking codes fails with kind "offline" and getUser answers null. */
  setOffline(offline: boolean): void {
    this.offline = offline;
  }

  /** The address a code was last requested for, or null. */
  get pending(): string | null {
    return this.pendingEmail;
  }

  async getUser(): Promise<AuthUser | null> {
    this.calls.push("getUser");
    return this.offline ? null : this.user;
  }

  async requestCode(email: string): Promise<void> {
    this.calls.push("requestCode");
    if (this.offline) throw new SyncError("offline", "network unreachable");
    if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw new SyncError("unknown", "not an email address", 422);
    this.pendingEmail = email;
  }

  async verifyCode(email: string, code: string): Promise<AuthUser> {
    this.calls.push("verifyCode");
    if (this.offline) throw new SyncError("offline", "network unreachable");
    if (email !== this.pendingEmail || code !== this.code) throw new SyncError("unauthorized", "wrong or expired code", 403);
    this.pendingEmail = null;
    let user = this.users.get(email);
    if (!user) {
      user = { id: `user-${this.users.size + 1}`, email };
      this.users.set(email, user);
    }
    this.setSession(user);
    return user;
  }

  async signOut(): Promise<void> {
    this.calls.push("signOut");
    this.setSession(null);
  }

  onChange(listener: (user: AuthUser | null) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async deleteAccount(): Promise<void> {
    this.calls.push("deleteAccount");
    if (this.offline) throw new SyncError("offline", "network unreachable");
    if (!this.user) throw new SyncError("signed_out", "no user is signed in");
    const gone = this.user;
    this.users.delete(gone.email ?? gone.id);
    this.data?.deleteRows(gone.id);
    this.setSession(null);
  }

  private setSession(user: AuthUser | null): void {
    const changed = (this.user?.id ?? null) !== (user?.id ?? null);
    this.user = user;
    if (user) this.data?.signIn(user);
    else this.data?.signOut();
    if (changed) for (const l of this.listeners) l(user);
  }
}
