import {describe,it,expect} from "vitest";
import {commercialPlanChoices,commercialPlanPrice} from "@/lib/municipalPlanScope";
describe("Catálogo comercial V170",()=>{
 it("preserva registros antigos sem oferecê-los em contratos ou PDFs",()=>{
  const current=["Basic","Pro","Premium","Enterprise"].map(name=>({name,isActive:true,isVisibleInMaster:true}));
  const legacy=["Starter Governo","Growth Governo","Enterprise Governo"].map(name=>({name,isActive:false,isVisibleInMaster:false}));
  const all=[...legacy,...current,{name:"Desativado",isActive:false,isVisibleInMaster:true},{name:"Oculto",isActive:true,isVisibleInMaster:false}];
  expect(commercialPlanChoices(all)).toEqual(current);
  expect(all).toHaveLength(9);
 });
 it("não anuncia contrato personalizado como gratuito",()=>{
  expect(commercialPlanPrice({price:0,billingCycle:"personalizado"})).toBe("Sob consulta");
  expect(commercialPlanPrice({price:1490,billingCycle:"mensal"})).toContain("1.490,00");
 });
});
