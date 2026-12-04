import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppBootstrapProvider, useAppBootstrap } from "@/hooks/useAppBootstrap";

const neonMock = vi.hoisted(() => {
  const municipalityId = "49dac0b6-6352-4744-9aab-9ff91c59d970";
  const profileId = "d5434b4e-e1f5-46fd-a95c-dedc9631d9d2";
  const authUser = {
    id: "f0a659b0-395f-48ad-a29f-70362d9cf4a6",
    email: "prefeitura@example.test",
    app_metadata: {},
    user_metadata: {},
  };
  let listener: ((event: string, session: { user: typeof authUser } | null) => unknown) | null = null;

  const makeMembershipBuilder = () => {
    const result = {
      data: [{
        tenant_id: municipalityId,
        role_id: "ad993d53-631d-4640-802e-76bb310ce8c7",
        level_name: "Nivel 3",
        is_active: true,
        deleted_at: null,
      }],
      error: null,
    };
    const builder: {is: ReturnType<typeof vi.fn>; eq: ReturnType<typeof vi.fn>; then: (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) => Promise<unknown>} = {
      is: vi.fn(() => builder),
      eq: vi.fn(() => builder),
      then: (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(result).then(resolve, reject),
    };
    return builder;
  };

  const client = {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null } })),
      getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
      signOut: vi.fn(async () => ({ error: null })),
      signInWithPassword: vi.fn(async () => ({
        data: { user: authUser, session: { user: authUser } },
        error: null,
      })),
      onAuthStateChange: vi.fn((callback: typeof listener) => {
        listener = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
    },
    rpc: vi.fn(async (name: string): Promise<{ data: unknown; error: null }> => {
      if (name === "get_current_profile_context") return { data: { profile_id: profileId, auth_subject: authUser.id, role: "prefeitura_admin", municipality_id: municipalityId, account_status: "active", email: authUser.email, full_name: "Prefeitura Admin", access_level: 3 }, error: null };
      if (name === "mark_current_profile_access") return { data: true, error: null };
      throw new Error(`Unexpected RPC: ${name}`);
    }),
    from: vi.fn((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              limit: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: profileId,
                    role: "prefeitura_admin",
                    municipality_id: municipalityId,
                    account_status: "active",
                    email: authUser.email,
                    full_name: "Prefeitura Admin",
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "tenant_memberships") {
        return { select: () => makeMembershipBuilder() };
      }
      if (table === "roles") {
        return {
          select: () => ({
            in: async () => ({
              data: [{
                id: "ad993d53-631d-4640-802e-76bb310ce8c7",
                code: "prefeitura_admin",
              }],
              error: null,
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    }),
  };

  const accountClient = {
    requestPasswordReset: vi.fn(async () => ({ data: { status: true }, error: null })),
    resetPassword: vi.fn(async () => ({ data: { status: true }, error: null })),
    changePassword: vi.fn(async () => ({ data: { status: true }, error: null })),
    changeEmail: vi.fn(async () => ({ data: { status: true }, error: null })),
  };

  return {
    client,
    accountClient,
    authUser,
    profileId,
    municipalityId,
    emit: (event: string, session: { user: typeof authUser } | null) => listener?.(event, session),
  };
});

vi.mock("@/integrations/backend/databaseClient", () => ({
  hasBackendEnv: true,
  backendClient: neonMock.client,
  neonAccountClient: neonMock.accountClient,
}));
vi.mock("@/integrations/backend/config", () => ({
  isNeonBackend: true,
  isSupabaseBackend: false,
  backendMode: "neon",
}));
vi.mock("@/lib/tenant", () => ({
  resolveTenantFromLocation: () => ({
    hostname: "sigapromunicipal.com.br",
    mode: "platform",
    subdomain: null,
    isLocalhost: false,
  }),
}));
vi.mock("@/integrations/backend/municipality", () => ({
  loadCurrentMunicipalityBundle: vi.fn(async () => null),
  loadMunicipalityBundleById: vi.fn(async (id: string) => ({
    municipality: { id },
    branding: null,
    settings: null,
  })),
}));
vi.mock("@/integrations/backend/platform", () => ({
  registerRemoteExternalAccount: vi.fn(),
  registerRemoteOwnerAccount: vi.fn(),
}));

function Probe() {
  const { signIn, resetPassword, updatePassword, authUserId, role, profile } = useAppBootstrap();
  const [status, setStatus] = useState("idle");
  return (
    <>
      <button onClick={async () => setStatus((await signIn(neonMock.authUser.email, "password")).ok ? "signed-in" : "failed")}>
        Sign in Neon
      </button>
      <span>{status}</span>
      <span data-testid="auth-id">{authUserId ?? "none"}</span>
      <span data-testid="role">{role ?? "none"}</span>
      <span data-testid="profile-role">{profile?.role ?? "none"}</span>
      <span data-testid="profile-id">{profile?.userId ?? "none"}</span>
      <button onClick={async () => setStatus((await resetPassword("USER@Example.Test")).ok ? "reset-requested" : "reset-failed")}>
        Reset Neon
      </button>
      <button onClick={async () => setStatus((await updatePassword("NovaSenha123!")).ok ? "password-reset" : "password-failed")}>
        Apply reset
      </button>
    </>
  );
}

describe("AppBootstrapProvider Neon-first login", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.cookie = "sigapro_browser_session_v1=; Path=/; Max-Age=0; SameSite=Lax";
    vi.clearAllMocks();
    neonMock.client.auth.getSession.mockResolvedValue({data:{session:null}});
    neonMock.client.auth.getUser.mockResolvedValue({data:{user:null},error:null});
    neonMock.client.auth.signOut.mockResolvedValue({error:null});
    neonMock.client.auth.signInWithPassword.mockResolvedValue({data:{user:neonMock.authUser,session:{user:neonMock.authUser}},error:null});
    neonMock.client.rpc.mockImplementation(async(name:string)=>{
      if(name==="mark_current_profile_access")return {data:true,error:null};
      if(name==="get_current_profile_context")return {data:{profile_id:neonMock.profileId,auth_subject:neonMock.authUser.id,role:"prefeitura_admin",municipality_id:neonMock.municipalityId,account_status:"active",email:neonMock.authUser.email,access_level:3},error:null};
      throw new Error(`Unexpected RPC: ${name}`);
    });
  });

  it("resolves the authenticated Neon subject through get_current_profile_context", async () => {
    render(
      <AppBootstrapProvider>
        <Probe />
      </AppBootstrapProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign in Neon" }));

    expect(await screen.findByText("signed-in")).toBeInTheDocument();
    expect(screen.getByTestId("auth-id")).toHaveTextContent(neonMock.authUser.id);
    expect(screen.getByTestId("role")).toHaveTextContent("prefeitura_admin");
    expect(screen.getByTestId("profile-role")).toHaveTextContent("prefeitura_admin");
    expect(screen.getByTestId("profile-id")).toHaveTextContent(neonMock.profileId);
    expect(neonMock.client.rpc).toHaveBeenCalledWith("get_current_profile_context");
  });
  it("rejects the previous authenticated subject rather than granting its municipal permissions", async () => {
    neonMock.client.rpc.mockImplementation(async (name:string)=>{
      if(name==="get_current_profile_context")return {data:{profile_id:neonMock.profileId,auth_subject:"another-subject",role:"prefeitura_admin",municipality_id:neonMock.municipalityId,account_status:"active"},error:null};
      if(name==="mark_current_profile_access")return {data:true,error:null};
      throw new Error(`Unexpected RPC: ${name}`);
    });
    render(<AppBootstrapProvider><Probe /></AppBootstrapProvider>);
    fireEvent.click(screen.getByRole("button",{name:"Sign in Neon"}));
    expect(await screen.findByText("failed",{},{timeout:3000})).toBeInTheDocument();
    expect(screen.getByTestId("profile-id")).toHaveTextContent("none");
    expect(screen.getByTestId("role")).toHaveTextContent("none");
    expect(neonMock.client.rpc).not.toHaveBeenCalledWith("mark_current_profile_access");
  });
  it("retries get_current_profile_context when Neon auth propagation is transient", async () => {
    let profileRpcAttempt = 0;
    neonMock.client.rpc.mockImplementation(async (name: string) => {
      if (name === "mark_current_profile_access") return { data: true, error: null };
      if (name !== "get_current_profile_context") throw new Error(`Unexpected RPC: ${name}`);
      profileRpcAttempt += 1;
      if (profileRpcAttempt === 1) {
        return { data: null, error: null };
      }
      return { data: { profile_id: neonMock.profileId, auth_subject: neonMock.authUser.id, role: "prefeitura_admin", municipality_id: neonMock.municipalityId, account_status: "active", email: neonMock.authUser.email, access_level: 3 }, error: null };
    });

    render(
      <AppBootstrapProvider>
        <Probe />
      </AppBootstrapProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign in Neon" }));

    expect(await screen.findByText("signed-in", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByTestId("profile-id")).toHaveTextContent(neonMock.profileId);
    expect(profileRpcAttempt).toBeGreaterThanOrEqual(2);
  });

  it("does not block a fresh Neon login when stale-session cleanup fails", async () => {
    neonMock.client.auth.getSession.mockResolvedValueOnce({
      data: { session: { user: neonMock.authUser } },
    });
    neonMock.client.auth.signOut.mockResolvedValueOnce({
      error: new Error("stale session cleanup failed"),
    });

    render(
      <AppBootstrapProvider>
        <Probe />
      </AppBootstrapProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign in Neon" }));

    expect(await screen.findByText("signed-in", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByTestId("role")).toHaveTextContent("prefeitura_admin");
    expect(neonMock.client.auth.signInWithPassword).toHaveBeenCalled();
  });

  it("preserves a stable authenticated session through a transient SIGNED_OUT event", async () => {
    render(
      <AppBootstrapProvider>
        <Probe />
      </AppBootstrapProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign in Neon" }));
    expect(await screen.findByText("signed-in")).toBeInTheDocument();
    expect(screen.getByTestId("auth-id")).toHaveTextContent(neonMock.authUser.id);

    neonMock.client.auth.getSession.mockResolvedValue({
      data: { session: { user: neonMock.authUser } },
    });

    await act(async () => {
      neonMock.emit("SIGNED_OUT", null);
      await new Promise((resolve) => setTimeout(resolve, 300));
    });

    expect(screen.getByTestId("auth-id")).toHaveTextContent(neonMock.authUser.id);
    expect(screen.getByTestId("profile-id")).toHaveTextContent(neonMock.profileId);
    expect(screen.getByTestId("role")).toHaveTextContent("prefeitura_admin");
  });

  it("never clears a stable UI when the Neon adapter emits automatic SIGNED_OUT with an empty transient session", async () => {
    render(
      <AppBootstrapProvider>
        <Probe />
      </AppBootstrapProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign in Neon" }));
    expect(await screen.findByText("signed-in")).toBeInTheDocument();
    expect(screen.getByTestId("auth-id")).toHaveTextContent(neonMock.authUser.id);

    neonMock.client.auth.getSession.mockResolvedValue({
      data: { session: null },
    });

    await act(async () => {
      neonMock.emit("SIGNED_OUT", null);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(screen.getByTestId("auth-id")).toHaveTextContent(neonMock.authUser.id);
    expect(screen.getByTestId("profile-id")).toHaveTextContent(neonMock.profileId);
    expect(screen.getByTestId("role")).toHaveTextContent("prefeitura_admin");
  });

  it("warm-renders the last valid Neon session immediately after remount and revalidates without clearing it", async () => {
    const first = render(
      <AppBootstrapProvider>
        <Probe />
      </AppBootstrapProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign in Neon" }));
    expect(await screen.findByText("signed-in")).toBeInTheDocument();
    expect(screen.getByTestId("auth-id")).toHaveTextContent(neonMock.authUser.id);
    first.unmount();

    const rpcCallsBeforeRemount = neonMock.client.rpc.mock.calls.length;
    neonMock.client.auth.getSession.mockResolvedValue({
      data: { session: { user: neonMock.authUser } },
    });

    render(
      <AppBootstrapProvider>
        <Probe />
      </AppBootstrapProvider>,
    );

    // O snapshot de sessionStorage pinta a identidade na primeira renderização,
    // sem voltar para "none"/skeleton durante um F5.
    expect(screen.getByTestId("auth-id")).toHaveTextContent(neonMock.authUser.id);
    expect(screen.getByTestId("profile-id")).toHaveTextContent(neonMock.profileId);
    expect(screen.getByTestId("role")).toHaveTextContent("prefeitura_admin");

    await act(async () => {
      neonMock.emit("INITIAL_SESSION", { user: neonMock.authUser });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(neonMock.client.rpc.mock.calls.length).toBeGreaterThan(rpcCallsBeforeRemount);
    expect(screen.getByTestId("auth-id")).toHaveTextContent(neonMock.authUser.id);
    expect(screen.getByTestId("profile-id")).toHaveTextContent(neonMock.profileId);
  });

  it("keeps the authenticated Neon session when only the browser tab is closed and reopened", async () => {
    const first = render(
      <AppBootstrapProvider>
        <Probe />
      </AppBootstrapProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign in Neon" }));
    expect(await screen.findByText("signed-in")).toBeInTheDocument();
    expect(screen.getByTestId("auth-id")).toHaveTextContent(neonMock.authUser.id);
    expect(window.localStorage.getItem("sigapro.bootstrap.neon-browser.v1")).toBeTruthy();
    expect(document.cookie).toContain("sigapro_browser_session_v1=1");

    first.unmount();

    // Fechar uma guia elimina sessionStorage, mas a sessão do navegador continua.
    window.sessionStorage.clear();

    const second = render(
      <AppBootstrapProvider>
        <Probe />
      </AppBootstrapProvider>,
    );

    expect(screen.getByTestId("auth-id")).toHaveTextContent(neonMock.authUser.id);
    expect(screen.getByTestId("profile-id")).toHaveTextContent(neonMock.profileId);
    expect(screen.getByTestId("role")).toHaveTextContent("prefeitura_admin");

    second.unmount();
  });

  it("requires a fresh login when a previous authenticated browser session is reopened without its session marker", async () => {
    const first = render(
      <AppBootstrapProvider>
        <Probe />
      </AppBootstrapProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Sign in Neon" }));
    expect(await screen.findByText("signed-in")).toBeInTheDocument();
    expect(window.localStorage.getItem("sigapro.bootstrap.neon-browser.v1")).toBeTruthy();
    first.unmount();

    // Simula uma nova sessão do navegador após encerramento/reinicialização:
    // localStorage permanece, mas sessionStorage e cookie de sessão desaparecem.
    window.sessionStorage.clear();
    document.cookie = "sigapro_browser_session_v1=; Path=/; Max-Age=0; SameSite=Lax";

    render(
      <AppBootstrapProvider>
        <Probe />
      </AppBootstrapProvider>,
    );

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(screen.getByTestId("auth-id")).toHaveTextContent("none");
    expect(screen.getByTestId("role")).toHaveTextContent("none");
    expect(window.localStorage.getItem("sigapro.bootstrap.neon-browser.v1")).toBeNull();
    expect(neonMock.client.auth.signOut).toHaveBeenCalled();
  });

  it("uses the Neon password recovery contract with redirect token flow", async () => {
    window.history.replaceState(null, "", "/recuperar-senha?token=valid-reset-token");

    render(
      <AppBootstrapProvider>
        <Probe />
      </AppBootstrapProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Reset Neon" }));
    expect(await screen.findByText("reset-requested")).toBeInTheDocument();
    expect(neonMock.accountClient.requestPasswordReset).toHaveBeenCalledWith({
      email: "user@example.test",
      redirectTo: `${window.location.origin}/recuperar-senha`,
    });

    fireEvent.click(screen.getByRole("button", { name: "Apply reset" }));
    expect(await screen.findByText("password-reset")).toBeInTheDocument();
    expect(neonMock.accountClient.resetPassword).toHaveBeenCalledWith({
      newPassword: "NovaSenha123!",
      token: "valid-reset-token",
    });
  });
});
