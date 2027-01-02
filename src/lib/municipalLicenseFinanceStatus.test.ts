import {describe,it,expect} from "vitest";
import {licenseDisplayStatus} from "./municipalLicenses";

describe("Fila e detalhe de alvarás",()=>{
  const row={status:"retorno",tax_required:true};
  it("diferencia taxa pendente de não incidência e de dados antigos",()=>{
    expect(licenseDisplayStatus(row)).toBe("conferencia_financeira");
    expect(licenseDisplayStatus({...row,tax_required:false})).toBe("retorno");
    expect(licenseDisplayStatus({status:"retorno"})).toBe("retorno");
  });
  it("mantém o mesmo resultado na fila e no detalhe",()=>{
    for(const [status,expected] of [["documented_payment","retorno"],["exempt","retorno"],["rejected","comprovante_recusado"]]){
      expect(licenseDisplayStatus({...row,fee_review_status:status})).toBe(expected);
      expect(licenseDisplayStatus({...row,fee_review_v100:{status}})).toBe(expected);
    }
    expect(licenseDisplayStatus({...row,status:"deferido"})).toBe("deferido");
  });
});
