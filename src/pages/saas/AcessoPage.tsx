import { FormEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { retryLoginTransport } from "@/lib/loginTransport";
import {
  BadgeCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  ShieldCheck,
  Sparkles,
  UserRound,
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuthGateway } from "@/hooks/useAuthGateway";
import { useTenant } from "@/hooks/useTenant";

import { verifyLoginLandingAccess } from "@/lib/loginLandingAccess";
import { backendClient } from "@/integrations/backend/databaseClient";
import { SigaproLogo } from "@/components/platform/SigaproLogo";
import "@/styles/sigapro-access-brand.css";
import { normalizeInvitedProtocol, rememberOwnerInvitation } from "@/lib/ownerInvitation";

const institutionalHighlights = [
  {
    title: "Protocolo e triagem",
    description: "Entrada tecnica, conferencia documental e controle por fila.",
    icon: ShieldCheck,
  },
  {
    title: "Analise e tramitacao",
    description: "Pareceres, exigencias e despacho institucional em fluxo unico.",
    icon: Sparkles,
  },
  {
    title: "Financeiro e guias",
    description: "Cobranca, DAM, ISSQN e acompanhamento operacional integrado.",
    icon: CheckCircle2,
  },
  {
    title: "Acesso por perfil",
    description: "Prefeitura, analista, financeiro e profissional externo com escopo claro.",
    icon: UserRound,
  },
] as const;

export function AcessoPage() {
  const navigate = useNavigate();
  const { signIn } = useAuthGateway();
  const tenant = useTenant();
  const [searchParams] = useSearchParams();

  const tenantSlug = searchParams.get("tenant");
  const invitationProtocol = normalizeInvitedProtocol(searchParams.get("protocolo"));
  useEffect(() => {
    const effectiveSlug = tenantSlug || tenant.subdomain || "";
    if (invitationProtocol && effectiveSlug) rememberOwnerInvitation(effectiveSlug, invitationProtocol);
  }, [invitationProtocol, tenantSlug, tenant.subdomain]);
  const createAccountParams = new URLSearchParams();
  if (invitationProtocol && (tenantSlug || tenant.subdomain)) {
    createAccountParams.set("tenant", tenantSlug || tenant.subdomain || "");
  } else if (tenant.mode !== "tenant" && tenantSlug) {
    createAccountParams.set("tenant", tenantSlug);
  }
  if (invitationProtocol) {
    createAccountParams.set("perfil", "proprietario");
    createAccountParams.set("protocolo", invitationProtocol);
  }
  const tenantQuery = createAccountParams.toString() ? `?${createAccountParams.toString()}` : "";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  // Avoid inheriting the previous process page's scroll offset on login.
  useLayoutEffect(() => {
    const prior = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    window.scrollTo(0, 0);
    return () => { window.history.scrollRestoration = prior; };
  }, []);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError("");

    try {
      const result = await signIn(email, password);
      if (!result.ok) {
        setError(result.message ?? "Não foi possível autenticar.");
        return;
      }

      if (!backendClient) {
        setError("O banco institucional está indisponível para validar o acesso.");
        return;
      }

      const role = result.role ?? null;
      // Resolve the permission check BEFORE asking the browser to download
      // the authenticated page. Eagerly fetching a multi-MB dashboard bundle
      // competes with Neon Auth on slow connections and blocks the main thread.
      // React.lazy loads only the permitted route immediately after navigation.
      // O login NÃO precisa esperar 30+ consultas do store operacional, guias
      // e histórico. Para prefeitura/externo, a RPC oficial confirma tanto
      // vínculo ativo quanto o módulo do contrato. Master usa perfil já
      // validado no get_current_profile_context. Permissões de rota/API
      // continuam independentes desta verificação de entrada.
      const decision = await verifyLoginLandingAccess(
        role,
        result.municipalityId ?? null,
        async (method, args) => {
          const response = await retryLoginTransport(async () => await backendClient.rpc(method, args), (r) => r?.error);
          return {
            data: response.data,
            error: response.error ? { message: response.error.message } : null,
          };
        },
        async () => {
          const response=await retryLoginTransport(async()=>await backendClient.rpc("municipal_ti_login_context_v1",{m:result.municipalityId??""}),(r)=>r?.error);
          if(response.error)throw Error(response.error.message||"Lotação não confirmada.");
          const data=response.data as {isTi?:boolean;allowed?:boolean;serviceMode?:"fiscal"|"cadastro"|null;housing?:boolean}|null;
          if(!data||typeof data.isTi!=="boolean"||typeof data.allowed!=="boolean")throw Error("Lotação não confirmada.");
          return {isTi:data.isTi,allowed:data.allowed,serviceMode:data.serviceMode,housing:data.housing===true};
        },
      );
      if (decision.ok === false) {
        setError(decision.message);
        return;
      }

      navigate(decision.path, { replace: true, state:{sigaproContextLanding:true} });
    } catch {
      setError("Não foi possível concluir o acesso institucional. Confirme sua conexão e tente novamente.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div data-sigapro-public-login="true" className="min-h-screen bg-[#06111d] text-slate-100">
      <div className="relative min-h-screen overflow-hidden">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage:
              "linear-gradient(120deg, rgba(3,10,18,0.92) 0%, rgba(5,18,31,0.88) 28%, rgba(7,24,40,0.84) 58%, rgba(6,18,32,0.90) 100%), url('https://images.unsplash.com/photo-1541888946425-d81bb19240f5?q=80&w=1600&auto=format&fit=crop')",
          }}
        />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(56,189,248,0.12),transparent_22%),radial-gradient(circle_at_bottom_right,rgba(14,165,233,0.10),transparent_24%),linear-gradient(180deg,rgba(2,6,12,0.16),rgba(2,6,12,0.44))]" />

        <div className="pointer-events-none absolute inset-0 hidden items-center justify-center px-6 py-6 sm:px-8 min-[900px]:flex lg:px-10 xl:px-12">
          <div className="grid w-full max-w-[1420px] grid-cols-[minmax(0,1.18fr)_400px] items-stretch gap-10 min-[1200px]:max-w-[1460px] min-[1200px]:grid-cols-[minmax(0,1.35fr)_minmax(420px,440px)] min-[1200px]:gap-14 xl:gap-16">
            <div />
            <div className="h-full rounded-[36px] bg-[linear-gradient(180deg,rgba(248,250,252,0.98)_0%,rgba(255,255,255,0.995)_100%)] shadow-[0_0_0_1px_rgba(255,255,255,0.18)]" />
          </div>
        </div>

        <div className="relative z-10 flex min-h-screen w-full items-start justify-center px-6 py-5 sm:px-8 lg:px-10 xl:px-12">
          <div className="grid w-full max-w-[1420px] grid-cols-1 items-start gap-10 min-[900px]:grid-cols-[minmax(0,1.18fr)_400px] min-[900px]:gap-10 min-[1200px]:max-w-[1460px] min-[1200px]:grid-cols-[minmax(0,1.35fr)_minmax(420px,440px)] min-[1200px]:gap-14 xl:gap-16">
            <section className="min-w-0 overflow-hidden">
              <div className="flex w-full max-w-[760px] flex-col items-start gap-5 min-[1200px]:max-w-[880px] min-[1200px]:gap-6">
                <div className="inline-flex h-9 w-fit items-center rounded-full border border-white/20 bg-white/[0.07] px-5 text-[11px] font-semibold uppercase tracking-[0.24em] text-white shadow-[0_10px_28px_rgba(3,8,15,0.16)] backdrop-blur-md">
                  Plataforma institucional de aprovacao de projetos
                </div>

                <div className="sig-access-brand-panel grid w-full max-w-[760px] grid-cols-[104px_minmax(0,1fr)] items-center gap-5 rounded-[24px] border border-white/18 bg-[linear-gradient(180deg,rgba(255,255,255,0.10)_0%,rgba(255,255,255,0.06)_100%)] px-5 py-4 shadow-[0_18px_40px_rgba(2,6,23,0.18)] backdrop-blur-[10px]">
                  <div className="sig-access-brand-icon flex h-[104px] w-[104px] shrink-0 items-center justify-center rounded-[20px] bg-white p-3 shadow-[0_18px_36px_rgba(15,23,42,0.18)]">
                    <SigaproLogo
                      bare
                      compact
                      showInternalWordmark
                      className="scale-[1.75]"
                    />
                  </div>

                  <div className="sig-access-brand-copy min-w-0">
                    <p className="sig-access-brand-title font-semibold leading-none tracking-[-0.02em] text-white">
                      SIGAPRO <span className="sig-access-brand-qualifier">Municipal</span>
                    </p>
                    <p className="sig-access-brand-subtitle mt-2 font-medium text-slate-200">
                      Sistema Integrado de Gestão e Aprovação de Projetos
                    </p>
                  </div>
                </div>

                <div className="max-w-[860px] space-y-3">
                  <h1 className="sig-public-display max-w-[28ch] text-[clamp(2rem,2.6vw,2.75rem)] leading-[1.11] text-white">
                    Aprovação digital de projetos com padrão institucional e operação integrada.
                  </h1>

                  <p className="max-w-[700px] text-[15px] leading-[1.82] text-slate-100 min-[1200px]:text-[16px] xl:text-[17px]">
                    O SIGAPRO conecta protocolo, analise tecnica, tramitacao entre setores, guias de
                    pagamento e acompanhamento externo em uma experiencia unica, confiavel e pronta para a
                    rotina da Prefeitura.
                  </p>
                </div>

                <div className="grid w-full max-w-[650px] grid-cols-1 gap-3 sm:grid-cols-2 min-[1200px]:max-w-[690px]">
                  {institutionalHighlights.map((item) => {
                    const Icon = item.icon;

                    return (
                      <div
                        key={item.title}
                        className="group flex min-h-[136px] w-full min-w-0 flex-col justify-between overflow-hidden rounded-[26px] border border-white/25 bg-[linear-gradient(180deg,rgba(13,35,60,0.98)_0%,rgba(10,27,46,0.95)_100%)] px-5 py-5 shadow-[0_24px_60px_rgba(2,8,15,0.35)] backdrop-blur-xl transition-all duration-300 hover:-translate-y-[2px] hover:border-white/35 hover:shadow-[0_30px_70px_rgba(4,12,20,0.42)] min-[1200px]:min-h-[142px] min-[1200px]:px-6 min-[1200px]:py-6"
                      >
                        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-[16px] bg-white text-slate-950 shadow-md">
                          <Icon className="h-[18px] w-[18px]" />
                        </div>

                        <div className="space-y-2.5">
                          <p className="text-[17px] font-semibold leading-tight text-white min-[1200px]:text-[18px]">
                            {item.title}
                          </p>

                          <p className="max-w-[24ch] text-[14px] leading-[1.68] text-slate-200 min-[1200px]:text-[15px]">
                            {item.description}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            <section className="flex min-w-0 items-start justify-center pt-0">
              <div className="flex w-full justify-center self-start">
                <div className="w-full max-w-[392px] min-[1200px]:max-w-[424px]">
                  <div className="mb-5 flex items-center justify-center lg:hidden">
                    <div className="sig-access-brand-mobile flex w-full min-w-0 items-center gap-2 rounded-[20px] border border-slate-200 bg-white px-3 py-3 shadow-xl backdrop-blur">
                      <SigaproLogo bare compact showInternalWordmark={false} className="sig-access-mobile-icon shrink-0" />
                      <div className="sig-access-brand-copy flex-1 min-w-0">
                        <p className="sig-access-brand-title font-bold text-slate-900">SIGAPRO <span className="sig-access-brand-qualifier">Municipal</span></p>
                        <p className="sig-access-brand-subtitle mt-1 text-slate-600">Sistema Integrado de Gestão e Aprovação de Projetos</p>
                      </div>
                    </div>
                  </div>

                  <Card className="mx-auto overflow-hidden rounded-[25px] border border-slate-200/90 bg-white shadow-[0_40px_104px_rgba(15,23,42,0.18)]">
                    <CardHeader className="space-y-4 px-7 pb-0 pt-6">
                      <div className="flex h-[50px] w-[50px] items-center justify-center rounded-[16px] bg-[linear-gradient(135deg,#0f172a_0%,#16365a_100%)] text-white shadow-[0_18px_36px_rgba(15,23,42,0.16)]">
                        <BadgeCheck className="h-6 w-6" />
                      </div>

                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-slate-500">
                          ACESSO SEGURO
                        </p>

                        <CardTitle className="text-[1.5rem] font-semibold leading-tight tracking-[-0.03em] text-slate-950">
                          ENTRAR NO SISTEMA
                        </CardTitle>

                        <p className="max-w-md text-[15px] leading-[1.72] text-slate-700">
                          Acesse seu ambiente institucional com suas credenciais ja vinculadas ao SIGAPRO.
                        </p>
                      </div>

                    </CardHeader>

                    <CardContent className="px-7 pb-7 pt-5">
                        <form className="w-full space-y-4 border-t border-slate-200 pt-5" onSubmit={handleSubmit}>
                          <div className="space-y-2">
                            <Label htmlFor="email" className="text-sm font-medium text-slate-500">
                              E-mail
                            </Label>
                            <Input
                              id="email"
                              type="email"
                              value={email}
                              onChange={(event) => setEmail(event.target.value)}
                              className="h-12 w-full rounded-lg border border-slate-300 px-4 py-3 text-slate-900 shadow-sm focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                            />
                          </div>

                          <div className="space-y-2">
                            <Label htmlFor="senha" className="text-sm font-medium text-slate-500">
                              Senha
                            </Label>

                            <div className="relative">
                              <Input
                                id="senha"
                                type={showPassword ? "text" : "password"}
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                                className="h-12 w-full rounded-lg border border-slate-300 px-4 py-3 pr-11 text-slate-900 shadow-sm focus:border-slate-400 focus:ring-2 focus:ring-slate-200"
                              />

                              <button
                                type="button"
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 transition hover:text-slate-800"
                                onClick={() => setShowPassword((value) => !value)}
                              >
                                {showPassword ? (
                                  <EyeOff className="h-4 w-4" />
                                ) : (
                                  <Eye className="h-4 w-4" />
                                )}
                              </button>
                            </div>

                            <div className="text-right text-sm text-muted-foreground">
                              <Link to={`/recuperar-senha${tenantQuery}`}>Esqueceu a senha?</Link>
                            </div>
                          </div>

                          {error ? (
                            <div role="alert" className="rounded-lg border border-amber-300/40 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                              <p>{error}</p>
                              {/serviço de autenticação indisponível|neon auth indisponível/i.test(error) ? (
                                <button type="button" className="mt-2 font-semibold underline underline-offset-2"
                                  onClick={() => window.location.reload()}>
                                  Carregar versão atual da homologação
                                </button>
                              ) : null}
                            </div>
                          ) : null}

                          <Button
                            type="submit"
                            className="h-12 w-full rounded-lg bg-slate-900 text-white hover:bg-slate-800"
                            disabled={submitting}
                          >
                            {submitting ? "Validando acesso..." : "Acessar ambiente"}
                          </Button>

                          <Button
                            asChild
                            type="button"
                            variant="outline"
                            className="h-12 w-full rounded-lg border"
                          >
                            <Link to={`/criar-conta${tenantQuery}`}>Criar conta</Link>
                          </Button>

                          <div className="mt-6 space-y-2 rounded-xl border bg-muted/40 p-4">
                            <p className="text-sm font-medium">Acesso inicial</p>
                            <p className="text-sm leading-relaxed text-muted-foreground">
                              Profissionais externos podem criar a propria conta. Usuarios internos da
                              Prefeitura sao cadastrados pelo administrador municipal. Contas existentes
                              migradas para o novo ambiente devem usar "Esqueceu a senha?" uma unica vez
                              para definir a nova senha de acesso.
                            </p>
                          </div>

                          <div className="mt-6 flex items-center justify-between text-xs text-muted-foreground">
                            <span>Ambiente institucional protegido</span>
                            <span className="font-medium">SIGAPRO</span>
                          </div>
                        </form>
                    </CardContent>
                  </Card>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

