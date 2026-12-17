BEGIN;
-- Refresh only known seed wording. Preserve all custom edits, prices, limits and assignments.
UPDATE public.plans SET
subtitle=CASE WHEN subtitle IS NOT DISTINCT FROM 'Entrada institucional controlada' THEN 'Projetos e aprovação digital' ELSE subtitle END,
description=CASE WHEN description IS NOT DISTINCT FROM 'Fluxo essencial para prefeituras que estão iniciando a digitalização do protocolo e da análise técnica.' THEN 'Protocolo, triagem, análise técnica e emissão de alvarás de obras, com acesso externo e assinatura operacional vinculada.' ELSE description END,
features_included=CASE WHEN features_included IS NOT DISTINCT FROM '["Protocolo digital institucional","Triagem documental guiada","Acesso externo para profissionais","Branding municipal essencial"]'::jsonb THEN '["Protocolo digital de projetos","Triagem e análise técnica","Alvarás de obras e assinatura operacional","Portal externo e comunicação vinculada","Configuração institucional"]'::jsonb ELSE features_included END,
features_excluded=CASE WHEN features_excluded IS NOT DISTINCT FROM '["Módulo financeiro avançado","Automação ampliada de operação","Atendimento enterprise dedicado"]'::jsonb THEN '["Financeiro integrado, numeração predial e fiscalização","Alvarás diversos, Vigilância Sanitária, REURB e IA externa","Gestão documental geral"]'::jsonb ELSE features_excluded END,
notes=CASE WHEN notes IS NOT DISTINCT FROM 'Ideal para municípios com operação inicial e baixa complexidade de análise.' THEN 'Licença Municipal de entrada. Unidades operacionais e capacidade conforme contrato; integrações sujeitas à configuração e homologação.' ELSE notes END
WHERE code='plan-basic' AND is_active AND modules_included @> '["Escopo municipal v1"]'::jsonb;

UPDATE public.plans SET
subtitle=CASE WHEN subtitle IS NOT DISTINCT FROM 'Operação municipal completa' THEN 'Gestão urbana e arrecadação integrada' ELSE subtitle END,
description=CASE WHEN description IS NOT DISTINCT FROM 'Plano de tração para prefeituras com análise técnica, financeiro e histórico institucional integrados.' THEN 'Amplia os fluxos de projetos com financeiro, numeração predial, fiscalização e modalidades de alvarás licenciadas.' ELSE description END,
features_included=CASE WHEN features_included IS NOT DISTINCT FROM '["Protocolo, análise e financeiro integrados","Histórico e trilha operacional","Filas por responsável e gestão por equipe","Painéis executivos e alertas"]'::jsonb THEN '["Recursos de projetos do Basic","Financeiro integrado","Numeração predial e fiscalização","Alvarás e licenças diversas","Comunicação vinculada e assinatura operacional"]'::jsonb ELSE features_included END,
features_excluded=CASE WHEN features_excluded IS NOT DISTINCT FROM '["Customizações enterprise profundas"]'::jsonb THEN '["Vigilância Sanitária, Habitação e REURB","IA urbanística externa e integrações personalizadas","Gestão documental geral"]'::jsonb ELSE features_excluded END,
notes=CASE WHEN notes IS NOT DISTINCT FROM 'Plano recomendado para a maior parte das prefeituras da carteira.' THEN 'Integrações financeiras dependem de contratação, parametrização bancária e aceite operacional.' ELSE notes END
WHERE code='plan-pro' AND is_active AND modules_included @> '["Escopo municipal v1"]'::jsonb;

UPDATE public.plans SET
subtitle=CASE WHEN subtitle IS NOT DISTINCT FROM 'Governança ampliada e multi-secretaria' THEN 'Operação multissetorial e inteligência urbanística' ELSE subtitle END,
description=CASE WHEN description IS NOT DISTINCT FROM 'Camada premium com maior capacidade operacional, monitoramento gerencial e personalização institucional estendida.' THEN 'Amplia os serviços do Pro com Vigilância Sanitária, Habitação e REURB, IA urbanística externa e maior capacidade operacional.' ELSE description END,
features_included=CASE WHEN features_included IS NOT DISTINCT FROM '["Tudo do plano Pro","Operação multi-secretaria","Dashboards ampliados por área","Políticas e fluxos institucionais refinados","Mais capacidade documental e de usuários"]'::jsonb THEN '["Recursos de gestão urbana do Pro","Vigilância Sanitária","Habitação e REURB","Análise urbanística com IA externa, sujeita à configuração","Capacidade ampliada conforme contrato"]'::jsonb ELSE features_included END,
features_excluded=CASE WHEN features_excluded IS NOT DISTINCT FROM '["SLA enterprise dedicado 24/7"]'::jsonb THEN '["Integrações personalizadas Enterprise","Gestão documental geral"]'::jsonb ELSE features_excluded END,
notes=CASE WHEN notes IS NOT DISTINCT FROM 'Voltado a cidades com maior volume operacional e necessidade de governança ampliada.' THEN 'A IA auxilia a análise; validação humana e aceite operacional permanecem necessários.' ELSE notes END
WHERE code='plan-premium' AND is_active AND modules_included @> '["Escopo municipal v1"]'::jsonb;

UPDATE public.plans SET
subtitle=CASE WHEN subtitle IS NOT DISTINCT FROM 'Estrutura customizada e comercial' THEN 'Licenciamento institucional sob medida' ELSE subtitle END,
description=CASE WHEN description IS NOT DISTINCT FROM 'Plano corporativo com desenho contratual próprio, camadas extras de atendimento e pacote de implantação dedicado.' THEN 'Escopo Municipal ampliado, capacidade conforme contrato e integrações personalizadas. Complemento Documental opcional, com contratação independente e liberação sujeita à homologação.' ELSE description END,
features_included=CASE WHEN features_included IS NOT DISTINCT FROM '["Ambiente e módulos configuráveis","Regras comerciais personalizadas","Atendimento e implantação dedicados","Possibilidade de pricing customizado"]'::jsonb THEN '["Recursos licenciados do Premium","Integrações personalizadas sob escopo contratado","Capacidade operacional conforme contrato","Condições comerciais e implantação personalizadas"]'::jsonb ELSE features_included END,
features_excluded=CASE WHEN features_excluded IS NOT DISTINCT FROM '[]'::jsonb THEN '["Gestão documental geral na licença base","Complemento Documental não incluído na mensalidade base"]'::jsonb ELSE features_excluded END,
notes=CASE WHEN notes IS NOT DISTINCT FROM 'Usado para propostas comerciais especiais e contratos sob medida.' THEN 'Documental: oferta complementar futura, valor separado e ativação condicionada à homologação. Não implica SLA, integração ou serviço não contratado.' ELSE notes END
WHERE code='plan-enterprise' AND is_active AND modules_included @> '["Escopo municipal v1"]'::jsonb;
COMMIT;
