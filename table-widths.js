function normalizeColumnWidths(value,total) {
  if(value?.mode==='px')return Array.isArray(value.cols)&&value.cols.length&&value.cols.every(n=>Number.isFinite(n)&&n>=80)?value.cols:null;
  if(!Array.isArray(value)||value.length<2||value.length>12||!value.every(n=>Number.isFinite(n)&&n>=6)||Math.abs(value.reduce((a,b)=>a+b,0)-100)>1)return null;
  return value.map(n=>Math.max(80,n*total/100));
}
