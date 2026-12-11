import { FormEvent, useEffect, useState } from "react";
import { ArrowLeft, KeyRound, Mail, ShieldCheck } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuthGateway } from "@/hooks/useAuthGateway";
import { backendClient as supabase, hasBackendEnv as hasSupabaseEnv } from "@/integrations/backend/databaseClient";
import { isNeonBackend } from "@/integrations/backend/config";

export function RecuperarSenhaPage() {
  const navigate = useNavigate();
  const { resetPassword, updatePassword, signOut } = useAuthGateway();
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [linkStep, setLinkStep] = useState(true);

  useEffect(() => {
    if (!hasSupabaseEnv || !supabase) return;

    const openPasswordStep = () => setLinkStep(false);

    if (isNeonBackend) {
      const params =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search)
          : null;
      const token = params?.get("token");
      const recoveryError = params?.get("error");

      if (token) {
        openPasswordStep();
      } else if (recoveryError) {
        setError("O link de recuperação é inválido ou expirou. Solicite um novo link.");
      }
      return;
    }

    const hash = typeof window !== "undefined" ? window.location.hash : "";
    if (hash.includes("type=recovery")) {
      void supabase.auth.getSession().then(({ data }) => {
        if (data.session) openPasswordStep();
      });
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event: string) => {
      if (event === "PASSWORD_RECOVERY") {
        openPasswordStep();
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleRequestLink = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setStatus("");

    if (!email.trim()) {
      setError("Informe o e-mail.");
      return;
    }

    if (submitting) return;
    setSubmitting(true);
    try {
      const result = await resetPassword(email.trim().toLowerCase());
      if (!result.ok) {
        setError(result.message ?? "Não foi possível confirmar o envio do e-mail.");
      } else {
        setStatus(result.message ?? "Verifique seu e-mail.");
      }
    } catch {
      setError("O serviço de autenticação está indisponível. Tente novamente mais tarde.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetNewPassword = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setStatus("");

    if (newPassword.length < 8) {
      setError("A nova senha deve ter pelo menos 8 caracteres.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("A confirmacao da senha nao confere.");
      return;
    }

    setSubmitting(true);
    const result = await updatePassword(newPassword);
    if (!result.ok) {
      setError(result.message ?? "Nao foi possivel atualizar a senha.");
      setSubmitting(false);
      return;
    }

    await signOut();
    navigate("/acesso", { replace: true });
    setSubmitting(false);
  };

  return (
    <div className="min-h-screen bg-[#07111b] px-4 py-8 text-slate-100">
      <div className="relative mx-auto max-w-[1120px] overflow-hidden rounded-[36px] border border-white/10 bg-[linear-gradient(135deg,#101e2d_0%,#142b40_56%,#243b50_100%)] px-5 py-5 shadow-[0_30px_84px_rgba(2,6,23,0.24)] md:px-7 md:py-7">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(125,211,252,0.10),transparent_35%)]" />

        <div className="relative grid gap-8 lg:grid-cols-[minmax(0,1.12fr)_420px] lg:gap-12">
          <div className="hidden flex-col justify-between rounded-[30px] border border-white/15 bg-[#101e2d] p-8 lg:flex">
            <div className="space-y-7">
              <div className="inline-flex h-10 w-fit items-center rounded-full border border-white/18 bg-white/[0.04] px-4 text-[11px] font-semibold uppercase tracking-[0.2em] text-white">
                Recuperação institucional
              </div>
              <div className="space-y-4">
                <h1 className="max-w-[11ch] text-[clamp(34px,3.2vw,50px)] font-semibold leading-[0.95] tracking-[-0.06em] text-white">
                  {linkStep ? "Receba o link no seu e-mail." : "Defina sua nova senha."}
                </h1>
                <p className="max-w-[48ch] text-[15px] leading-7 !text-[#dbe5ef]">
                  {linkStep
                    ? "Informe o e-mail da conta. Se ela existir, enviamos um link seguro para você criar uma nova senha."
                    : "Você entrou pelo link do e-mail. Escolha uma senha forte e confirme para concluir."}
                </p>
              </div>
            </div>

            <div className="rounded-[24px] border border-white/14 bg-[#1b3046] p-5 text-sm text-slate-100 shadow-[0_18px_40px_rgba(4,12,20,0.18)]">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
                <ShieldCheck className="h-4 w-4" />
                Por segurança
              </div>
              <p className="!text-[#e2e8f0]">Nunca pedimos sua senha atual por e-mail. Só usamos um link temporário e criptografado.</p>
              <p className="mt-1.5 !text-[#cbd5e1]">
                O link expira após um período; se precisar, solicite outro na primeira etapa.
              </p>
            </div>
          </div>

          <Card data-surface="fixed-light" className="relative min-w-0 rounded-[32px] !border-slate-200 !bg-white !text-[#0f172a] shadow-[0_40px_100px_rgba(15,23,42,0.16)]">
            <CardHeader className="space-y-4 px-5 pb-0 pt-6 sm:px-8 sm:pt-8">
              <div className="flex items-center justify-between gap-3">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-950 text-white">
                  {linkStep ? <Mail className="h-6 w-6" /> : <KeyRound className="h-6 w-6" />}
                </div>
                <Button asChild type="button" variant="outline" className="rounded-full !border-[#cbd5e1] !bg-white !text-[#15314f] hover:!bg-[#f1f5f9]">
                  <Link to="/acesso">
                    <ArrowLeft className="mr-2 h-4 w-4" />
                    Voltar ao login
                  </Link>
                </Button>
              </div>
              <CardTitle className="max-w-sm !text-[1.7rem] !font-semibold !normal-case !leading-tight !tracking-[-0.03em] !text-[#0f172a]">
                {linkStep ? "Esqueci minha senha" : "Nova senha"}
              </CardTitle>
              <p className="max-w-md text-sm leading-6 !text-[#475569]">
                {linkStep
                  ? "Digite o e-mail cadastrado. Enviaremos as instruções para redefinir a senha."
                  : "Crie uma nova senha para a sua conta."}
              </p>
            </CardHeader>

            <CardContent className="px-5 pb-6 pt-6 sm:px-8 sm:pb-8">
              {linkStep ? (
                <form className="space-y-5" onSubmit={handleRequestLink}>
                  <div className="space-y-2">
                    <Label className="!font-semibold !text-[#334155]" htmlFor="email">E-mail</Label>
                    <Input
                      id="email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      className="h-[54px] rounded-[18px] !border-[#64748b] !bg-[#f8fafc] !text-[#0f172a] focus-visible:!ring-[#2563eb]"
                    />
                  </div>

                  {error ? (
                    <div role="alert" className="rounded-2xl border border-red-200 !bg-red-50 p-4 text-sm !text-[#991b1b]">
                      {error}
                    </div>
                  ) : null}
                  {status ? (
                    <div role="status" className="rounded-2xl border border-emerald-200 !bg-emerald-50 p-4 text-sm !text-[#065f46]">{status}</div>
                  ) : null}

                  <Button
                    type="submit"
                    className="h-[56px] w-full rounded-[18px] bg-[linear-gradient(135deg,#0f172a_0%,#16365a_55%,#1a4269_100%)] text-white hover:brightness-[1.03]"
                    disabled={submitting}
                  >
                    {submitting ? "Enviando..." : "Enviar link por e-mail"}
                  </Button>

                  <div className="rounded-[20px] border border-slate-200 bg-[linear-gradient(180deg,rgba(248,250,252,0.96)_0%,rgba(241,245,249,0.92)_100%)] p-4 text-sm text-slate-600 lg:hidden">
                    <div className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-900">
                      <ShieldCheck className="h-4 w-4" />
                      Por segurança
                    </div>
                    <p className="!text-[#475569]">Você só define a nova senha depois de abrir o link enviado ao e-mail.</p>
                  </div>
                </form>
              ) : (
                <form className="space-y-5" onSubmit={handleSetNewPassword}>
                  <div className="space-y-2">
                    <Label className="!font-semibold !text-[#334155]" htmlFor="nova-senha">Nova senha</Label>
                    <Input
                      id="nova-senha"
                      type="password"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      className="h-[54px] rounded-[18px] !border-[#64748b] !bg-[#f8fafc] !text-[#0f172a] focus-visible:!ring-[#2563eb]"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label className="!font-semibold !text-[#334155]" htmlFor="confirmar-senha">Confirmar nova senha</Label>
                    <Input
                      id="confirmar-senha"
                      type="password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      className="h-[54px] rounded-[18px] !border-[#64748b] !bg-[#f8fafc] !text-[#0f172a] focus-visible:!ring-[#2563eb]"
                    />
                  </div>

                  {error ? (
                    <div role="alert" className="rounded-2xl border border-red-200 !bg-red-50 p-4 text-sm !text-[#991b1b]">
                      {error}
                    </div>
                  ) : null}

                  <Button
                    type="submit"
                    className="h-[56px] w-full rounded-[18px] bg-[linear-gradient(135deg,#0f172a_0%,#16365a_55%,#1a4269_100%)] text-white hover:brightness-[1.03]"
                    disabled={submitting}
                  >
                    {submitting ? "Salvando..." : "Salvar nova senha"}
                  </Button>

                  {hasSupabaseEnv ? (
                    <button
                      type="button"
                      className="w-full text-center text-sm !text-[#475569] underline-offset-2 hover:!text-[#0f172a] hover:underline"
                      onClick={async () => {
                        await signOut();
                        setLinkStep(true);
                        setError("");
                        setNewPassword("");
                        setConfirmPassword("");
                        if (typeof window !== "undefined") {
                          window.history.replaceState(null, "", window.location.pathname);
                        }
                      }}
                    >
                      Não recebeu o e-mail? Solicitar novo link
                    </button>
                  ) : null}
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
