import {fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import {PropertyDetail} from "@/pages/saas/MunicipalPropertyDetail";
import {MunicipalCollectionSettings} from "@/components/platform/MunicipalCollectionSettings";
const mock=vi.hoisted(()=>({download:vi.fn(),request:vi.fn()}));
vi.mock("@/integrations/backend/databaseClient",()=>({backendClient:{rpc:async()=>({data:{property:{id:"a",iptu_code:"001",address:"Rua Central"},version:1,history:[]}})}}));
vi.mock("@/hooks/useMunicipality",()=>({useMunicipality:()=>({name:"Prefeitura de Teste",scopeId:"city"})}));
vi.mock("@/lib/guideAssets",()=>({prepareGuideInstitutionalLogo:async()=>"data:image/png;base64,AA=="}));
vi.mock("@/integrations/r2/client",()=>({getMunicipalityLogoOpenUrl:()=>""}));
vi.mock("@/lib/propertyInformationPdf",()=>({buildPropertyInformationPdf:async()=>new Blob(["%PDF-"],{type:"application/pdf"}),downloadPropertyInformationPdf:mock.download}));
vi.mock("@/lib/municipalCollectionApi",()=>({municipalCollectionApiRequest:mock.request}));
vi.mock("@/components/platform/MunicipalPaymentSettings",()=>({MunicipalPaymentSettings:()=>null}));
vi.mock("@/components/platform/MunicipalBankDetailsSettings",()=>({MunicipalBankDetailsSettings:()=>null}));

it("confirma a inscrição e permite cancelar antes de baixar uma única vez",async()=>{
 render(<PropertyDetail municipalityId="city" propertyId="a" onBack={()=>{}}/>);
 const trigger=await screen.findByRole("button",{name:"Boletim cadastral (PDF)"});
 fireEvent.click(trigger);
 const prompt=within(await screen.findByRole("alertdialog"));
 expect(prompt.getByText("001")).toBeVisible();
 fireEvent.click(prompt.getByRole("button",{name:"Cancelar"}));
 expect(mock.download).not.toHaveBeenCalled();
 fireEvent.click(trigger);
 fireEvent.click(await screen.findByRole("button",{name:"Baixar PDF"}));
 await waitFor(()=>expect(mock.download).toHaveBeenCalledWith(expect.any(Blob),"001"));
 expect(mock.download).toHaveBeenCalledTimes(1);
});
it("não confunde falha da consulta da modalidade vigente com falta de configuração",async()=>{
 mock.request.mockImplementation(async(_api, _city, action)=>{
  if(action==="effective")throw Error("Rede indisponível");
  return {mode:"sigapro"};
 });
 render(<MunicipalCollectionSettings municipalityId="city"/>);
 expect(await screen.findByText(/Não foi possível confirmar a modalidade em operação/)).toBeVisible();
 expect(screen.queryByText(/Nenhuma nova modalidade ativa/)).toBeNull();
});
