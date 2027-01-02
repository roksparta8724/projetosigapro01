import {fireEvent,render,screen,waitFor} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import {RealBoletoPayerDialog} from "@/components/platform/RealBoletoPayerDialog";
import {buildGuiaRecolhimentoOficialHtml,type GuiaRecolhimentoOficialProps} from "@/components/GuiaRecolhimentoOficial";

const contact={email:"qa@example.org",street_name:"Rua QA",street_number:"10",zip_code:"12345678",neighborhood:"Bairro QA",city:"São Paulo",state:"SP"};
const dialog=(initialValues:Partial<typeof contact>,onConfirm=vi.fn(async()=>{}))=>
 <RealBoletoPayerDialog open onOpenChange={()=>{}} guideCode="DAM-QA" payerName="Titular QA" busy={false} onConfirm={onConfirm} initialValues={initialValues}/>;

it("recupera o endereço cadastrado e exige somente confirmação explícita",async()=>{
 const confirm=vi.fn(async()=>{});
 render(dialog(contact,confirm));
 expect(screen.getByText("qa@example.org")).toBeVisible();
 expect(screen.queryByLabelText("CEP")).toBeNull();
 expect(screen.queryByLabelText("E-mail do pagador")).toBeNull();
 expect(confirm).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Confirmar emissão bancária"}));
 await waitFor(()=>expect(confirm).toHaveBeenCalledWith(contact));
});
it("solicita somente campos ausentes ou inválidos, e permite editar os recuperados",()=>{
 render(dialog({email:contact.email,zip_code:"123"}));
 expect(screen.queryByLabelText("E-mail do pagador")).toBeNull();
 expect(screen.getByLabelText("CEP")).toHaveValue("123");
 expect(screen.getByLabelText("Rua ou avenida")).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"Editar"}));
 expect(screen.getByLabelText("E-mail do pagador")).toHaveValue(contact.email);
});
it("não oferece emissão se a identidade do titular ainda não foi recuperada",()=>{
 const confirm=vi.fn(async()=>{});
 render(<RealBoletoPayerDialog open onOpenChange={()=>{}} guideCode="DAM-QA" payerName="Titular QA" busy={false} onConfirm={confirm} loading/>);
 expect(screen.getByRole("status")).toHaveTextContent("Consultando cadastro");
 expect(screen.queryByRole("button",{name:"Confirmar emissão bancária"})).toBeNull();
 expect(confirm).not.toHaveBeenCalled();
});
it("gera uma prévia administrativa de produção sem elementos bancários nem indicação de homologação",()=>{
 const props:GuiaRecolhimentoOficialProps={
 prefeitura:{nome:"Prefeitura QA",secretaria:"Finanças"},
 contribuinte:{nome:"Titular QA",cpfCnpj:"000.000.000-00"},
 guia:{numeroGuia:"DAM-PRE-QA",dataDocumento:"2026-12-27",vencimento:"2026-12-30",bankEnvironment:"production",nonPayablePreview:true,valorDocumento:1,valorCobrado:1,bankReference:"ORDEM-FICTICIA",bankPaymentId:"PAGAMENTO-FICTICIO",pixPayload:"PIX-FICTICIO",linhaDigitavel:"23793388096060157364540663333335168400000300000",codigoBarras:"23791684000003000003388060601573644066333333"},
 itens:[{ano:2026,divida:"Taxa de protocolo",principal:1,total:1}],
 };
 const html=buildGuiaRecolhimentoOficialHtml(props,{autoPrint:false});
 expect(html).toContain("PRÉVIA ADMINISTRATIVA — NÃO PAGÁVEL");
 expect(html).toContain("VALOR REFERENCIAL");
 for(const forbidden of ["PRÉVIA DE TESTE","PRÉVIA ADMINISTRATIVA DE HOMOLOGAÇÃO","VALOR TOTAL A PAGAR","ORDEM-FICTICIA","PAGAMENTO-FICTICIO","PIX-FICTICIO",props.guia.linhaDigitavel,props.guia.codigoBarras])expect(html).not.toContain(forbidden);
});
