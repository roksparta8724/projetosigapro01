export function normalizeCpf(value: string) {
  return value.replace(/\D/g, "").slice(0, 11);
}

export function formatCpf(value: string) {
  const digits = normalizeCpf(value);
  return digits
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1-$2");
}

export function isValidCpf(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;

  for (const position of [9, 10]) {
    const weightedSum = digits
      .slice(0, position)
      .split("")
      .reduce((sum, digit, index) => sum + Number(digit) * (position + 1 - index), 0);
    const remainder = (weightedSum * 10) % 11;
    if (Number(digits[position]) !== (remainder === 10 ? 0 : remainder)) return false;
  }

  return true;
}

export function normalizeCnpj(value:string){return value.replace(/[^0-9A-Za-z]/g,"").toUpperCase().slice(0,14);}
export function formatCnpj(value:string){
 const d=normalizeCnpj(value);
 return d.slice(0,2)+(d.length>2?"."+d.slice(2,5):"")+(d.length>5?"."+d.slice(5,8):"")+(d.length>8?"/"+d.slice(8,12):"")+(d.length>12?"-"+d.slice(12):"");
}
export function isValidCnpj(value:string){const d=value.replace(/[^0-9A-Za-z]/g,"").toUpperCase();if(!/^[0-9A-Z]{12}[0-9]{2}$/.test(d)||/^(.)\1{13}$/.test(d))return false;const check=(prefix:string,weights:number[])=>{const r=[...prefix].reduce((sum,x,i)=>sum+(x.charCodeAt(0)-48)*weights[i],0)%11;return r<2?0:11-r;};const a=check(d.slice(0,12),[5,4,3,2,9,8,7,6,5,4,3,2]);return a===Number(d[12])&&check(d.slice(0,13),[6,5,4,3,2,9,8,7,6,5,4,3,2])===Number(d[13]);}
