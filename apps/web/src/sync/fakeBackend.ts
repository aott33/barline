import type { Chart } from "@barline/chart-schema";
import { validateChart } from "barline-engrave";
import type { PhotoReading } from "../photo/reading";
import type { AuthBackend, AuthUser } from "./auth";
import { PULL_LIMIT, SyncError, httpErrorKind, type ChartSettingsRecord, type FavouriteRecord, type LastChartRecord, type PhotoMediaType, type PracticeDayRecord, type PreferencesRecord, type PrivateChartList, type PrivateChartRecord, type PullOptions, type SyncBackend, type SyncSnapshot, type SyncUser } from "./backend";
import { validatePrivateChartRecord } from "./records";

/** A stored practice day with the fake's server time of the write, for the pull cursor. */
interface StoredDay { record: PracticeDayRecord; syncedAt: number }
/** A stored private chart with the fake's server time of the write, for the list cursor. */
interface StoredChart { record: PrivateChartRecord; syncedAt: number }

interface UserData {
  preferences: PreferencesRecord | null;
  lastChart: LastChartRecord | null;
  chartSettings: Map<string, ChartSettingsRecord>;
  favourites: Map<string, FavouriteRecord>;
  practiceDays: Map<string, StoredDay>;
  charts: Map<string, StoredChart>;
}

const emptyUser = (): UserData => ({ preferences: null, lastChart: null, chartSettings: new Map(), favourites: new Map(), practiceDays: new Map(), charts: new Map() });

/** The cap migration 0004 puts on charts per account, which the fake's API enforces too. */
export const CHART_CAP = 200;

/** The token `FakeAuthBackend.accessToken` hands out for a user, and the only kind the fake's API accepts. */
export const fakeTokenFor = (userId: string): string => `fake-token:${userId}`;
const userOfToken = (token: string): string | null => (token.startsWith("fake-token:") ? token.slice("fake-token:".length) || null : null);
/** The table's primary key beside the user: chart, day and device. */
const dayKey = (r: { chartId: string; day: string; deviceId: string }) => `${r.chartId}\n${r.day}\n${r.deviceId}`;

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
  private serverClock: (() => number) | null = null;
  private clampAheadMs = 300_000;
  private chartSync = true;
  private photoAllowed = new Set<string>();
  private photoReading: PhotoReading | null = null;
  private photoRefusal: string | null = null;
  private paidAccounts = new Set<string>();
  /** Method names in the order they were called, including failed calls. */
  readonly calls: string[] = [];
  /** Every photo sent, as the API would see it, for assertions that the right bytes went and nothing else did. */
  readonly photos: { image: string; mediaType: PhotoMediaType; userId: string }[] = [];
  /** The options of every pullAll call, in order, so a test can see which cursor a pull carried. */
  readonly pulls: (PullOptions | undefined)[] = [];
  /** The fake's server clock for `synced_at`: one tick per write, so cursors are small and deterministic. */
  private syncTick = 0;
  /**
   * How many ticks before the cursor a pull from a cursor still returns: the
   * fake's stand-in for the adapter's one-minute overlap window (see
   * `PRACTICE_PULL_OVERLAP_MS` in supabaseBackend.ts). Zero by default so
   * cursor tests read plainly; a test about the overlap sets it.
   */
  private pullOverlap = 0;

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
   * Make calls fail with an HTTP status. On the database calls 401 and 403
   * map to their kinds and anything else to "unknown"; on the API calls (the
   * chart writes) the statuses map through `httpErrorKind`, the same rule the
   * adapter uses, so the fake cannot drift away from what the app really does.
   * Null clears it. `methods` limits it to those method names and `times` to
   * that many failures before calls succeed again.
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

  /** Behave like the database trigger: a stored `updatedAt` is clamped to at most `aheadMs` past the server clock. Null turns it off. */
  clampStamps(serverClock: (() => number) | null, aheadMs = 300_000): void {
    this.serverClock = serverClock;
    this.clampAheadMs = aheadMs;
  }

  /** Pulls from a cursor also return rows up to this many ticks before it, as the adapter's overlap window does in seconds. */
  setPullOverlap(ticks: number): void {
    this.pullOverlap = ticks;
  }

  /** Behave like a build without `VITE_BARLINE_API_URL`: chart writes throw without a call. */
  setChartSync(enabled: boolean): void {
    this.chartSync = enabled;
  }

  /** The accounts the fake's API lists for photo import, as the real one reads them from its environment. */
  setPhotoAllowed(userIds: readonly string[]): void {
    this.photoAllowed = new Set(userIds);
  }

  /** What the fake's reader answers: a reading, or a refusal sentence (a 422 with that message). Null for both means the not-a-sheet sentence. */
  setPhotoReading(reading: PhotoReading | null, refusal: string | null = null): void {
    this.photoReading = reading;
    this.photoRefusal = refusal;
  }

  /** The accounts the fake's `entitlements` table holds a paid row for. Every other account is free, as no row is. */
  setPaid(userIds: readonly string[]): void {
    this.paidAccounts = new Set(userIds);
  }

  /** The charts a user holds, deleted ones included, for assertions. */
  chartsFor(userId: string): PrivateChartRecord[] {
    return [...(this.users.get(userId)?.charts.values() ?? [])].map((c) => ({ ...c.record }));
  }

  /** What the store holds for a user, for assertions. Every practice day, whatever the cursor. */
  rowsFor(userId: string): SyncSnapshot {
    return snapshot(this.users.get(userId) ?? emptyUser(), null, 0, Infinity);
  }

  /** The current server tick, for tests that backdate a write relative to it. */
  get serverTick(): number {
    return this.syncTick;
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

  /** The named user's rows, refused like a push when the session belongs to someone else. Each table is capped at `PULL_LIMIT` rows, as the real API caps a request, and the snapshot says so. */
  async pullAll(userId: string, options?: PullOptions): Promise<SyncSnapshot> {
    this.pulls.push(options);
    const data = await this.begin("pullAll", userId);
    return snapshot(data, options?.practiceSince ?? null, this.pullOverlap, PULL_LIMIT);
  }

  async pushPreferences(record: PreferencesRecord, userId: string): Promise<void> {
    const data = await this.begin("pushPreferences", userId);
    data.preferences = this.clamp(record);
  }

  async pushLastChart(record: LastChartRecord, userId: string): Promise<void> {
    const data = await this.begin("pushLastChart", userId);
    data.lastChart = this.clamp(record);
  }

  async pushChartSettings(records: readonly ChartSettingsRecord[], userId: string): Promise<void> {
    const data = await this.begin("pushChartSettings", userId);
    for (const r of records) data.chartSettings.set(r.chartId, this.clamp(r));
  }

  async pushFavourites(records: readonly FavouriteRecord[], userId: string): Promise<void> {
    const data = await this.begin("pushFavourites", userId);
    for (const r of records) data.favourites.set(r.chartId, this.clamp(r));
  }

  /** A plain upsert on chart, day and device, as the real table is: the merge with the account's copy happened on the device before the push. */
  async pushPracticeDays(records: readonly PracticeDayRecord[], userId: string): Promise<void> {
    await this.pushPracticeDaysAt(records, userId, null);
  }

  /**
   * The same upsert, but the rows carry the given `syncedAt` instead of the
   * next tick: a write whose transaction began at that earlier server time
   * and only commits now, as Postgres stamps `synced_at` with the transaction
   * start. The tick still advances, so later writes are later. Null means the
   * next tick, as a plain push.
   */
  async pushPracticeDaysAt(records: readonly PracticeDayRecord[], userId: string, syncedAt: number | null): Promise<void> {
    const data = await this.begin("pushPracticeDays", userId);
    const tick = ++this.syncTick;
    for (const r of records) data.practiceDays.set(dayKey(r), { record: this.clamp(r), syncedAt: syncedAt ?? tick });
  }

  chartSyncEnabled(): boolean {
    return this.chartSync;
  }

  /** The named user's charts from the cursor on, deleted ones included, capped at `PULL_LIMIT` like every list. */
  async listCharts(userId: string, since: number | null = null): Promise<PrivateChartList> {
    const data = await this.begin("listCharts", userId);
    const rows = [...data.charts.values()].filter((c) => since === null || c.syncedAt > since - this.pullOverlap).slice(0, PULL_LIMIT);
    const out: PrivateChartList = {
      charts: rows.map((c) => ({ ...c.record })),
      cursor: rows.length ? Math.max(...rows.map((c) => c.syncedAt)) : null,
    };
    if (rows.length >= PULL_LIMIT) out.truncated = true;
    return out;
  }

  /**
   * The fake's API: the owner comes from the token and never from the record
   * or the session, an id another account holds is refused, the record is
   * validated as the API validates it (a 422 there), and the cap holds.
   */
  async pushChart(record: PrivateChartRecord, token: string): Promise<void> {
    const data = await this.beginApi("pushChart", token);
    const owner = this.ownerOf(record.id);
    if (owner && owner !== data.id) throw new SyncError("forbidden", "That chart id is already taken.", 409);
    if (!validatePrivateChartRecord(record)) throw new SyncError("forbidden", "The chart did not pass validation.", 422);
    if (!owner && data.user.charts.size >= CHART_CAP) throw new SyncError("forbidden", `This account already holds ${CHART_CAP} charts, which is the most it can hold.`, 409);
    data.user.charts.set(record.id, { record: { ...this.clamp(record), deletedAt: null }, syncedAt: ++this.syncTick });
  }

  async deleteChart(id: string, token: string): Promise<void> {
    const data = await this.beginApi("deleteChart", token);
    const held = data.user.charts.get(id);
    if (!held) throw new SyncError("forbidden", "No chart with that id in this account.", 404);
    const now = this.serverClock ? this.serverClock() : held.record.updatedAt + 1;
    data.user.charts.set(id, { record: { ...held.record, updatedAt: now, deletedAt: now }, syncedAt: ++this.syncTick });
  }

  private ownerOf(chartId: string): string | null {
    for (const [userId, data] of this.users) if (data.charts.has(chartId)) return userId;
    return null;
  }

  async photoAccess(token: string): Promise<boolean> {
    const { id } = await this.beginApi("photoAccess", token);
    return this.photoAllowed.has(id);
  }

  /** The fake's reader: the gate first, as the route has it, then the reading it was given or the refusal. */
  async readPhoto(image: string, mediaType: PhotoMediaType, token: string): Promise<PhotoReading> {
    const { id } = await this.beginApi("readPhoto", token);
    if (!this.photoAllowed.has(id)) throw new SyncError("forbidden", "Not Found", 404);
    this.photos.push({ image, mediaType, userId: id });
    if (!this.photoReading) throw new SyncError("forbidden", this.photoRefusal ?? "That does not look like a drum sheet.", 422);
    return JSON.parse(JSON.stringify(this.photoReading)) as PhotoReading;
  }

  /** The paid flag for the token's account. No row is free, as the table has it. */
  async entitlement(token: string): Promise<boolean> {
    const { id } = await this.beginApi("entitlement", token);
    return this.paidAccounts.has(id);
  }

  /** The API's validator, which is the engraver's on this side: the same nine rules. */
  async checkChart(chart: Chart, token: string): Promise<boolean> {
    await this.beginApi("checkChart", token);
    return validateChart(chart).length === 0;
  }

  /**
   * The API half of `begin`: no session needed, the token names the user; a
   * token the fake did not issue is a 401. A forced failure is mapped as the
   * adapter maps the API's answer (`apiErrorKind`): 401 refreshes, any other
   * 4xx is the device's own mistake and is dropped, 5xx waits.
   */
  private async beginApi(name: string, token: string): Promise<{ id: string; user: UserData }> {
    this.calls.push(name);
    if (!this.chartSync) throw new SyncError("unknown", "chart sync is off: no API URL");
    await this.wait();
    if (this.offline) throw new SyncError("offline", "network unreachable");
    if (this.failStatus !== null && this.failTimes > 0 && (!this.failMethods || this.failMethods.includes(name))) {
      this.failTimes -= 1;
      const status = this.failStatus;
      const kind = httpErrorKind(status);
      throw new SyncError(kind, `request failed with ${status}`, status);
    }
    const id = userOfToken(token);
    if (!id) throw new SyncError("unauthorized", "The sign-in has expired. Sign in again.", 401);
    let user = this.users.get(id);
    if (!user) {
      user = emptyUser();
      this.users.set(id, user);
    }
    return { id, user };
  }

  /**
   * Common entry: record the call, wait, then fail or hand back the signed-in
   * user's rows. The session is read after the wait, as the real client reads
   * it when the request goes out, so a user switch during the delay is seen.
   * A push or pull names its user; when the session belongs to someone else
   * it fails as signed out and nothing is stored or handed back.
   */
  private async begin(name: string, userId?: string): Promise<UserData> {
    this.calls.push(name);
    await this.wait();
    if (this.offline) throw new SyncError("offline", "network unreachable");
    if (this.failStatus !== null && this.failTimes > 0 && (!this.failMethods || this.failMethods.includes(name))) {
      this.failTimes -= 1;
      const kind = httpErrorKind(this.failStatus);
      throw new SyncError(kind, `request failed with ${this.failStatus}`, this.failStatus);
    }
    if (!this.user) throw new SyncError("signed_out", "no user is signed in");
    if (userId !== undefined && userId !== this.user.id) throw new SyncError("signed_out", "the session belongs to another user");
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

  private clamp<T extends { updatedAt: number }>(record: T): T {
    const copy = { ...record };
    if (this.serverClock) copy.updatedAt = Math.min(copy.updatedAt, this.serverClock() + this.clampAheadMs);
    return copy;
  }
}

function snapshot(data: UserData, practiceSince: number | null, overlap: number, limit: number): SyncSnapshot {
  const days = [...data.practiceDays.values()].filter((d) => practiceSince === null || d.syncedAt > practiceSince - overlap).slice(0, limit);
  const chartSettings = [...data.chartSettings.values()].slice(0, limit);
  const favourites = [...data.favourites.values()].slice(0, limit);
  const out: SyncSnapshot = {
    preferences: data.preferences ? { ...data.preferences } : null,
    lastChart: data.lastChart ? { ...data.lastChart } : null,
    chartSettings: chartSettings.map((r) => ({ ...r })),
    favourites: favourites.map((r) => ({ ...r })),
    practiceDays: days.map((d) => ({ ...d.record })),
    practiceCursor: days.length ? Math.max(...days.map((d) => d.syncedAt)) : null,
  };
  if (chartSettings.length >= limit || favourites.length >= limit || days.length >= limit) out.truncated = true;
  return out;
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
  private refreshDead = false;
  private refreshStatus: number | null = null;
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

  /** When set, `refresh` answers null (the server no longer knows the session) and the local session is dropped quietly. */
  failRefresh(dead: boolean): void {
    this.refreshDead = dead;
  }

  /** When set, `refresh` throws SyncError("unknown") with this status (a 429 or 500, say) and keeps the session, as the adapter does for any status but 400, 401 and 403. Null clears it. */
  failRefreshWith(status: number | null): void {
    this.refreshStatus = status;
  }

  /** The address a code was last requested for, or null. */
  get pending(): string | null {
    return this.pendingEmail;
  }

  async getUser(): Promise<AuthUser | null> {
    this.calls.push("getUser");
    return this.offline ? null : this.user;
  }

  async refresh(): Promise<AuthUser | null> {
    this.calls.push("refresh");
    if (this.offline) throw new SyncError("offline", "network unreachable");
    if (!this.user) return null;
    if (this.refreshStatus !== null) throw new SyncError("unknown", `refresh failed with ${this.refreshStatus}`, this.refreshStatus);
    if (this.refreshDead) {
      // Dropped without an onChange event, as the contract says: the controller ends the sign-in and says why.
      this.user = null;
      this.data?.signOut();
      return null;
    }
    return this.user;
  }

  /** Set to make the next code request answer 429, the way Supabase does when one was just sent. */
  rateLimited = false;

  async requestCode(email: string): Promise<void> {
    this.calls.push("requestCode");
    if (this.offline) throw new SyncError("offline", "network unreachable");
    if (this.rateLimited) throw new SyncError("busy", "rate limited", 429);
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

  /** The token the fake's API accepts for the signed-in user; null signed out or offline. */
  async accessToken(): Promise<string | null> {
    this.calls.push("accessToken");
    return this.user && !this.offline ? fakeTokenFor(this.user.id) : null;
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
