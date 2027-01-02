// @vitest-environment jsdom
import {cleanup,render,screen} from "@testing-library/react";
import {afterEach,describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {MunicipalDepartmentName} from "@/components/platform/MunicipalDepartmentName";
afterEach(cleanup);
describe("V207 — sigla oficial antes do nome da unidade",()=>{
 it("preserva a sigla exata e a ordem em ambos os temas",()=>{
  for(const dark of [false,true]){
   const {container,unmount}=render(<MunicipalDepartmentName code="DIR-OBR" name="Diretoria de Obras" dark={dark}/>);
   const label=container.querySelector('[data-municipal-department-label="true"]');
   expect(label?.firstElementChild?.textContent).toBe("DIR-OBR");
   expect(label?.lastElementChild?.textContent).toBe("Diretoria de Obras");
   unmount();
  }
 });
 it("não inventa sigla para unidade sem código",()=>{
  const {container}=render(<MunicipalDepartmentName code=" " name="Unidade municipal"/>);
  expect(screen.getByText("Unidade municipal")).toBeInTheDocument();
  expect(container.querySelector('[data-department-organogram-code="true"]')).toBeNull();
 });
 it("usa códigos oficiais nos cargos e lotações em vez de códigos fixos",()=>{
  const read=(p:string)=>readFileSync("src/components/platform/"+p+".tsx","utf8");
  expect(read("MunicipalDepartmentSwitcher")).toContain("code={item.departmentCode} name={item.departmentName}");
  expect(read("MunicipalLeadershipSummary").match(/code=\{row.departmentCode\} name=\{row.departmentName\}/g)).toHaveLength(2);
  expect(read("MunicipalDepartmentLeadershipEditor")).toContain("code={unit.code} name={unit.name}");
 });
});
