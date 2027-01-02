// @vitest-environment jsdom
import {cleanup,render,screen} from "@testing-library/react";
import {afterEach,expect,it} from "vitest";
import {HousingAuthorityStatus} from "@/components/platform/HousingAuthorityStatus";
afterEach(cleanup);
const officer={id:"qa",name:"Servidor fictício"};
it("orienta sem conceder autoridade para a pessoa apenas nomeada",()=>{
 render(<HousingAuthorityStatus authorities={[]} selected="old" pending={[{...officer,status:"assignment"}]}/>);
 expect(screen.getByText(/Falta uma lotação/)).toBeTruthy();
 expect(screen.getByRole("status").textContent).toContain("Não há supervisor");
 expect(screen.queryByRole("button")).toBeNull();
});
it("distingue a troca de pasta da permissão de gestão",()=>{
 const {rerender}=render(<HousingAuthorityStatus authorities={[]} pending={[{...officer,status:"switch"}]}/>);
 expect(screen.getByText(/selecionar Habitação/)).toBeTruthy();
 rerender(<HousingAuthorityStatus authorities={[]} pending={[{...officer,status:"permission"}]}/>);
 expect(screen.getByText(/Habilite a gestão/)).toBeTruthy();
 rerender(<HousingAuthorityStatus authorities={[officer]} selected="qa"/>);
 expect(screen.queryByRole("status")).toBeNull();
});
