import {describe,it,expect} from "vitest";
import {formatMunicipalStorageBytes as format} from "@/lib/municipalStorageFormat";
describe("Unidades de armazenamento decimal",()=>{
 it("usa unidades SI, com vírgula decimal brasileira",()=>{
  expect(format(0)).toBe("0 bytes");
  expect(format(1000)).toBe("1 KB");
  expect(format(1000000)).toBe("1,00 MB");
  expect(format(9100000)).toBe("9,10 MB");
  expect(format(1000000000)).toBe("1,00 GB");
  expect(format(1000000000000)).toBe("1,00 TB");
 });
 it("trata limites e dados inválidos sem apresentar volumes incorretos",()=>{
  expect(format(999999999)).toBe("1,00 GB");
  expect(format(-1)).toBe("Não informado");
  expect(format(NaN)).toBe("Não informado");
  expect(format(Infinity)).toBe("Não informado");
 });
});
