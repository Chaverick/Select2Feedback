import type {
  CreatePinPayload,
  CreateRatingPayload,
  FeedbackPin,
  FeedbackReply,
  FeedbackStatus,
  HelpfulnessRating,
  HelpfulnessSummary,
  NotificationLogRecord,
  ProjectConfig,
  PublicProjectConfig,
} from "./types.js";

export interface ClientOptions {
  apiBase: string;
  adminToken?: string;
  fetchImpl?: typeof fetch;
}

export class Select2FeedbackApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "Select2FeedbackApiError";
    this.status = status;
  }
}

export class Select2FeedbackClient {
  private apiBase: string;
  private adminToken?: string;
  private fetchImpl: typeof fetch;

  constructor(options: ClientOptions) {
    this.apiBase = options.apiBase.replace(/\/+$/, "");
    this.adminToken = options.adminToken;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  setAdminToken(token?: string): void {
    this.adminToken = token?.trim() || undefined;
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    const h: Record<string, string> = {
      Accept: "application/json",
      ...extra,
    };
    if (this.adminToken) {
      h["Authorization"] = `Bearer ${this.adminToken}`;
    }
    return h;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await this.fetchImpl(`${this.apiBase}${path}`, {
      ...init,
      headers: this.headers(init?.headers as Record<string, string> | undefined),
    });

    const contentType = res.headers.get("content-type") || "";
    const isJson = contentType.includes("application/json");
    const data = isJson ? await res.json() : await res.text();

    if (!res.ok) {
      const msg =
        isJson && data && typeof data === "object" && "error" in data
          ? String((data as { error: unknown }).error)
          : `Request failed with HTTP ${res.status}`;
      throw new Select2FeedbackApiError(msg, res.status);
    }

    return data as T;
  }

  async getProjectConfig(projectId: string): Promise<PublicProjectConfig | null> {
    const qs = new URLSearchParams({ project: projectId });
    const data = await this.request<{ ok: boolean; project: PublicProjectConfig | null }>(
      `/api/config?${qs.toString()}`
    );
    return data.project;
  }

  async listPins(params: {
    projectId?: string;
    pageUrl?: string;
    status?: FeedbackStatus | "all";
    category?: string;
    anchorType?: string;
    sentiment?: string;
    q?: string;
    limit?: number;
  }): Promise<FeedbackPin[]> {
    const qs = new URLSearchParams();
    if (params.projectId) qs.set("project", params.projectId);
    if (params.pageUrl) qs.set("pageUrl", params.pageUrl);
    if (params.status) qs.set("status", params.status);
    if (params.category) qs.set("category", params.category);
    if (params.anchorType) qs.set("anchorType", params.anchorType);
    if (params.sentiment) qs.set("sentiment", params.sentiment);
    if (params.q) qs.set("q", params.q);
    if (params.limit) qs.set("limit", String(params.limit));

    const data = await this.request<{ ok: boolean; pins: FeedbackPin[] }>(
      `/api/pins?${qs.toString()}`
    );
    return data.pins;
  }

  async createPin(payload: CreatePinPayload): Promise<FeedbackPin> {
    const data = await this.request<{ ok: boolean; pin: FeedbackPin }>("/api/pins", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return data.pin;
  }

  async updatePin(
    pinId: string,
    patch: { status?: FeedbackStatus; category?: string; categoryLabel?: string }
  ): Promise<FeedbackPin> {
    const data = await this.request<{ ok: boolean; pin: FeedbackPin }>(
      `/api/pins/${encodeURIComponent(pinId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      }
    );
    return data.pin;
  }

  async deletePin(pinId: string): Promise<void> {
    await this.request<{ ok: boolean }>(`/api/pins/${encodeURIComponent(pinId)}`, {
      method: "DELETE",
    });
  }

  async addReply(
    pinId: string,
    payload: { author?: string; body: string }
  ): Promise<FeedbackReply> {
    const data = await this.request<{ ok: boolean; reply: FeedbackReply }>(
      `/api/pins/${encodeURIComponent(pinId)}/replies`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    return data.reply;
  }

  async upvotePin(pinId: string): Promise<FeedbackPin> {
    const data = await this.request<{ ok: boolean; pin: FeedbackPin }>(
      `/api/pins/${encodeURIComponent(pinId)}/upvote`,
      { method: "POST" }
    );
    return data.pin;
  }

  async promoteToGitHubIssue(
    pinId: string,
    options?: { repo?: string; labels?: string[] }
  ): Promise<{ pin: FeedbackPin; issueUrl: string; issueNumber: number }> {
    return this.request(`/api/pins/${encodeURIComponent(pinId)}/github-issue`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(options ?? {}),
    });
  }

  async submitRating(payload: CreateRatingPayload): Promise<HelpfulnessRating> {
    const data = await this.request<{ ok: boolean; rating: HelpfulnessRating }>("/api/ratings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return data.rating;
  }

  async getRatingsSummary(params: {
    projectId?: string;
    pageUrl?: string;
    days?: number;
  }): Promise<HelpfulnessSummary> {
    const qs = new URLSearchParams();
    if (params.projectId) qs.set("project", params.projectId);
    if (params.pageUrl) qs.set("pageUrl", params.pageUrl);
    if (params.days) qs.set("days", String(params.days));
    const data = await this.request<{ ok: boolean; summary: HelpfulnessSummary }>(
      `/api/ratings/summary?${qs.toString()}`
    );
    return data.summary;
  }

  async getMarkdownReport(params: {
    projectId?: string;
    status?: FeedbackStatus | "all";
    days?: number;
  }): Promise<string> {
    const qs = new URLSearchParams();
    if (params.projectId) qs.set("project", params.projectId);
    if (params.status) qs.set("status", params.status);
    if (params.days) qs.set("days", String(params.days));
    const res = await this.fetchImpl(
      `${this.apiBase}/api/reports/markdown?${qs.toString()}`,
      { headers: this.headers({ Accept: "text/markdown" }) }
    );
    if (!res.ok) {
      throw new Select2FeedbackApiError(`Failed to generate report (HTTP ${res.status})`, res.status);
    }
    return res.text();
  }

  async listProjects(): Promise<{
    projects: ProjectConfig[];
    recentNotifications: NotificationLogRecord[];
    adminProtected: boolean;
  }> {
    return this.request("/api/projects");
  }

  async upsertProject(project: {
    id: string;
    name: string;
    allowedOrigins: string[];
    categories?: ProjectConfig["categories"];
    notifyConfig?: ProjectConfig["notifyConfig"];
    githubRepo?: string;
  }): Promise<ProjectConfig> {
    const data = await this.request<{ ok: boolean; project: ProjectConfig }>("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(project),
    });
    return data.project;
  }
}
